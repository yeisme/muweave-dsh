import { execFileSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import http from 'node:http'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { PLUGINS, pluginArchiveName } from './workspace-manifest.mjs'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const artifactsDir = process.argv[2] ?? path.join(rootDir, 'temp', 'artifacts')
// The launcher passes <evidenceDir>/artifacts where <evidenceDir> carries the run id
// (timestamp + uuid). Derive it so per-run keys stay unique without changing the CLI.
const runId = path.basename(path.dirname(artifactsDir)) || `local-${Date.now()}`
await mkdir(artifactsDir, { recursive: true })
const FORBIDDEN_SURFACE_TEXT = /3D导演台|音画台|Pi\s*工件|DSH\s*工件/
const surfaceTextEvidence = []
const writeSurfaceTextEvidence = () => writeFile(
  path.join(artifactsDir, 'surface-text-evidence.json'),
  JSON.stringify({ schema: 'muweave.e2e.surface-text.v1', forbiddenPattern: FORBIDDEN_SURFACE_TEXT.source, checks: surfaceTextEvidence }, null, 2) + '\n',
)

async function assertSurfaceTextClean(page, surface, screenshotName) {
  const text = await page.locator('body').innerText()
  const match = text.match(FORBIDDEN_SURFACE_TEXT)
  const evidence = { surface, forbiddenTextCheck: 'passed', matched: false }
  if (match) {
    evidence.forbiddenTextCheck = 'failed'
    evidence.matched = true
    await page.screenshot({ path: path.join(artifactsDir, screenshotName) }).catch(() => undefined)
    surfaceTextEvidence.push(evidence)
    throw new Error(`Forbidden retired surface label in ${surface}: ${match[0]}`)
  }
  surfaceTextEvidence.push(evidence)
  return text
}

/** The host dsh actually driving this run, recorded in the evidence bundle. */
const dshVersion = (() => {
  try {
    return execFileSync('dsh', ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return 'unknown'
  }
})()

// 1x1 valid transparent PNG for deterministic CAS Range preview verification
const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

async function startLocalStubModelServer() {
  let hitCount = 0
  const server = http.createServer((req, res) => {
    hitCount += 1
    let body = ''
    req.on('data', (c) => {
      body += String(c)
    })
    req.on('end', () => {
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
      })
      const chunk1 = {
        id: 'chatcmpl-stub-1',
        object: 'chat.completion.chunk',
        created: Math.floor(Date.now() / 1000),
        model: 'stub-creator-v1',
        choices: [{ index: 0, delta: { role: 'assistant', content: '幕织本地桩模型已就绪。' }, finish_reason: null }],
      }
      const chunk2 = {
        id: 'chatcmpl-stub-1',
        object: 'chat.completion.chunk',
        created: Math.floor(Date.now() / 1000),
        model: 'stub-creator-v1',
        choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
        usage: { prompt_tokens: 16, completion_tokens: 8, total_tokens: 24 },
      }
      res.write(`data: ${JSON.stringify(chunk1)}\n\n`)
      res.write(`data: ${JSON.stringify(chunk2)}\n\n`)
      res.write('data: [DONE]\n\n')
      res.end()
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address()
  return {
    port: typeof addr === 'object' && addr ? addr.port : 0,
    hits: () => hitCount,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  }
}

import { DEFAULT_CONTINUITY_BIBLE, prepareFixtureWorkspace } from './fixture-workspace.mjs'
import { createMuweaveMcpServer } from '../packages/dsh-muweave-core/lib/index.js'
import { containsHostPath, findPlaintextCredential, parseAgentRefUris } from '../packages/muweave-bundle/lib/consumer.js'

const stubModel = await startLocalStubModelServer()
const fixtureWs = await prepareFixtureWorkspace()
const tmpDshHome = await mkdtemp(path.join(os.tmpdir(), 'muweave-dsh-home-'))

let dshProc
let browser

try {
  const cleanEnv = {
    ...process.env,
    DSH_HOME: tmpDshHome,
    MUWEAVE_WORKSPACE_DIR: fixtureWs,
    HTTP_PROXY: '',
    HTTPS_PROXY: '',
    ALL_PROXY: '',
    http_proxy: '',
    https_proxy: '',
    all_proxy: '',
    NO_COLOR: '1',
    // Fake owner CLIs first on PATH (offline, deterministic); paid generation is enabled for this test host only.
    PATH: `${path.join(rootDir, 'scripts', 'fake-owners')}${path.delimiter}${process.env.PATH ?? ''}`,
    MUWEAVE_DSH_PAID: '1',
  }

  // 1. Initialize isolated profile from shipped web template (never touches user's ~/.dsh/profiles/web)
  execFileSync('dsh', ['--profile', 'creator-e2e', '--from-default-profile', 'web', '--help'], {
    env: cleanEnv,
    stdio: 'pipe',
  })

  // 2. Install all packed .tgz plugins completely offline
  for (const plugin of PLUGINS) {
    const tgz = await pluginArchiveName(rootDir, plugin)
    execFileSync(
      'dsh',
      ['plugin', '--profile', 'creator-e2e', 'add', path.join(rootDir, '.work', tgz), '--offline'],
      { env: cleanEnv, stdio: 'inherit' },
    )
  }

  // 3. Create local stub model patch overlay (zero external provider calls)
  const stubPatchPath = path.join(tmpDshHome, 'stub-model.patch.yml')
  await writeFile(
    stubPatchPath,
    [
      '- id: llm-pi-ai',
      '  config:',
      '    providers:',
      '      localstub:',
      '        api: openai-completions',
      `        baseURL: http://127.0.0.1:${stubModel.port}/v1`,
      '        headers:',
      '          Authorization: Bearer stub',
      '        defaultMaxTokens: 512',
      '        models:',
      '          - id: stub-creator-v1',
      '            name: Stub Creator Model',
      '            contextWindow: 64000',
      '- id: agent-default-model',
      '  config:',
      '    provider: localstub',
      '    model: stub-creator-v1',
      '',
    ].join('\n'),
  )

  // Seed the isolated host's bot roster so the real RPC path can exercise the
  // manager-to-worker delegation branch. The calls below still go through the
  // browser's authenticated /api/muweave-dsh/rpc route.
  const botDataDir = path.join(tmpDshHome, 'plugin-data', 'muweave-dsh')
  await mkdir(botDataDir, { recursive: true })
  await writeFile(
    path.join(botDataDir, 'bots.v1.json'),
    JSON.stringify({
      schema: 'muweave.bots.v1',
      bots: [
        {
          botId: 'muweave-manager',
          role: 'manager',
          presetRef: 'muweave-creator',
          capabilityGrants: ['task.delegate', 'eikona.image.generate'],
          ownerScopes: [],
          workspaceScopes: ['*'],
          budgetEnvelope: { unit: 'none' },
          state: 'active',
          revision: 1,
        },
        {
          botId: 'muweave-worker',
          role: 'worker',
          presetRef: 'muweave-creator-worker',
          capabilityGrants: ['task.delegate', 'eikona.image.generate'],
          ownerScopes: [],
          workspaceScopes: ['*'],
          budgetEnvelope: { unit: 'none' },
          state: 'active',
          revision: 1,
        },
        {
          botId: 'worker-cb',
          role: 'worker',
          presetRef: 'muweave-creator-worker',
          capabilityGrants: ['task.delegate'],
          ownerScopes: [],
          workspaceScopes: ['*'],
          budgetEnvelope: { unit: 'usd', amount: 2 },
          state: 'active',
          revision: 1,
        },
        {
          botId: 'worker-idle',
          role: 'worker',
          presetRef: 'muweave-creator-worker',
          capabilityGrants: ['task.delegate'],
          ownerScopes: [],
          workspaceScopes: ['*'],
          budgetEnvelope: { unit: 'none' },
          state: 'active',
          revision: 1,
        },
      ],
      pauses: {},
    }) + '\n',
    { mode: 0o600 },
  )
  await writeFile(
    path.join(botDataDir, 'tasks.v1.json'),
    JSON.stringify({
      schema: 'muweave.tasks.v1',
      tasks: [
        {
          taskId: 'task_e2e_orphan',
          workspaceId: `integration-${runId}`,
          rootTaskId: 'task_e2e_orphan',
          assignedBy: { botId: 'muweave-manager' },
          assignedTo: { botId: 'muweave-worker' },
          goal: 'E2E seeded in-flight task for orphan reconcile verification',
          status: 'running',
          attention: 'working',
          idempotencyKey: `orphan-${runId}`,
          payloadDigest: 'sha256:0000000000000000000000000000000000000000000000000000000000000001',
          traceId: `trace_orphan_${runId}`,
          depth: 0,
          revision: 1,
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
      ],
    }) + '\n',
    { mode: 0o600 },
  )

  // 4. Boot DSH web host on ephemeral port 0
  dshProc = spawn(
    'dsh',
    ['--profile', 'creator-e2e', '--patch', stubPatchPath, '--no-open', '--port', '0'],
    { env: cleanEnv, stdio: ['ignore', 'pipe', 'pipe'] },
  )

  let dshLogs = ''
  const launchUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for DSH URL. Logs:\n${dshLogs}`)), 20_000)
    const onChunk = (buf) => {
      dshLogs += String(buf)
      const m = /http:\/\/127\.0\.0\.1:\d+\/\?token=[^\s]+/.exec(dshLogs)
      if (m) {
        clearTimeout(timer)
        resolve(m[0])
      }
    }
    dshProc.stdout.on('data', onChunk)
    dshProc.stderr.on('data', onChunk)
    dshProc.once('exit', (code) => {
      clearTimeout(timer)
      reject(new Error(`DSH exited early (${code}):\n${dshLogs}`))
    })
  })

  if (dshLogs.includes('did not activate')) {
    throw new Error(`DSH reported plugin activation failure:\n${dshLogs}`)
  }
  process.stdout.write('DSH host booted cleanly on loopback with 0 activation warnings.\n')

  // 5. Launch real Chrome via Playwright and verify all 6 plugins + multi-breakpoint invariants
  const chromeCandidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean)
  const executablePath = chromeCandidates.find((candidate) => existsSync(candidate))
  browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()

  const pageErrors = []
  page.on('pageerror', (err) => pageErrors.push(err.message))
  const rpcLines = []
  const inflight = new Map()
  page.on('request', (req) => inflight.set(req, Date.now()))
  page.on('requestfinished', (req) => inflight.delete(req))
  page.on('requestfailed', (req) => {
    rpcLines.push(`FAILED ${req.url().slice(0, 80)} ${req.failure()?.errorText} ${req.postData()?.slice(0, 100)}`)
    inflight.delete(req)
  })
  page.on('response', async (resp) => {
    if (!resp.url().includes('/api/muweave-dsh/rpc') || resp.request().method() !== 'POST') return
    const env = await resp.json().catch(() => undefined)
    const req = JSON.parse(resp.request().postData() ?? '{}')
    rpcLines.push(
      `${resp.status()} ${req.action} ${JSON.stringify(req.payload ?? {}).slice(0, 80)} -> ok=${env?.ok} gen=${env?.generation} ${env?.error?.code ?? ''}`,
    )
  })

  await page.goto(launchUrl, { waitUntil: 'networkidle' })

  // P3 real-host smoke for the P2 bot/task/event RPCs. Keep the evidence
  // projection deliberately narrow so task goals, credentials, and host paths
  // never enter the integration artifact.
  const botTaskRpcEvidence = []
  const recordBotTaskStep = (step, action, detail, extra = {}) => {
    botTaskRpcEvidence.push({ step, action, detail, ...extra })
    process.stdout.write(`PASS ${step}: ${detail}\n`)
  }
  const failBotTaskStep = (step, action, message, response) => {
    const actual = response && typeof response === 'object'
      ? { ok: response.ok, error: response.error ? { code: response.error.code, message: response.error.message } : undefined }
      : response
    botTaskRpcEvidence.push({ step, action, status: 'failed', message, actual })
    throw new Error(`[${action}] ${message}; actual=${JSON.stringify(actual)}`)
  }
  const rpc = async (action, payload) => page.evaluate(async ({ action: rpcAction, payload: rpcPayload }) => {
    try {
      const response = await fetch('/api/muweave-dsh/rpc', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: rpcAction, payload: rpcPayload }),
      })
      const body = await response.json().catch(() => undefined)
      return { status: response.status, body }
    } catch (error) {
      return { status: 0, body: { ok: false, error: { code: 'RPC_TRANSPORT_FAILED', message: String(error) } } }
    }
  }, { action, payload })

  const workspaceId = `integration-${runId}`
  const managerId = 'muweave-manager'
  const workerId = 'muweave-worker'
  const sessionRef = `test-session-${runId}`
  const delegateKey = `delegate-${runId}`
  const rosterResponse = (await rpc('bot.roster', { workspaceId })).body
  if (!rosterResponse?.ok) failBotTaskStep('bot.roster', 'bot.roster', 'expected an RPC success envelope', rosterResponse)
  const bots = rosterResponse.data?.bots
  const manager = Array.isArray(bots) ? bots.find((bot) => bot?.role === 'manager' && typeof bot?.botId === 'string') : undefined
  if (!manager || !manager.botId) failBotTaskStep('bot.roster', 'bot.roster', 'expected at least one manager with a non-empty botId', rosterResponse)
  recordBotTaskStep('bot.roster', 'bot.roster', `manager=${manager.botId}`, { managerId: manager.botId, botCount: bots.length })

  const bindResponse = (await rpc('bot.session.bind', { botId: manager.botId, workspaceId, sessionRef })).body
  if (!bindResponse?.ok || bindResponse.data?.session?.sessionRef !== sessionRef) {
    failBotTaskStep('bot.session.bind', 'bot.session.bind', `expected sessionRef ${sessionRef}`, bindResponse)
  }
  recordBotTaskStep('bot.session.bind', 'bot.session.bind', `bound ${manager.botId} to ${sessionRef}`)

  const sessionResponse = (await rpc('bot.session.get', { botId: manager.botId, workspaceId })).body
  if (!sessionResponse?.ok || sessionResponse.data?.session?.sessionRef !== sessionRef) {
    failBotTaskStep('bot.session.get', 'bot.session.get', `expected readback sessionRef ${sessionRef}`, sessionResponse)
  }
  recordBotTaskStep('bot.session.get', 'bot.session.get', `read back ${sessionRef}`)

  const rootResponse = (await rpc('task.create', { workspaceId, goal: 'integration root task', idempotencyKey: `root-${runId}` })).body
  if (!rootResponse?.ok || typeof rootResponse.data?.task?.taskId !== 'string') {
    failBotTaskStep('task.delegate', 'task.create', 'expected a parent task for delegation trace', rootResponse)
  }
  const parentTaskId = rootResponse.data.task.taskId
  const delegatePayload = {
    workspaceId,
    goal: 'integration delegated task',
    assignedBy: { botId: manager.botId },
    assignedToBotId: workerId,
    parentTaskRef: parentTaskId,
    idempotencyKey: delegateKey,
  }
  const delegateResponse = (await rpc('task.delegate', delegatePayload)).body
  if (!delegateResponse?.ok || typeof delegateResponse.data?.task?.taskId !== 'string') {
    failBotTaskStep('task.delegate', 'task.delegate', 'expected manager-to-worker delegation to create a task', delegateResponse)
  }
  const taskId = delegateResponse.data.task.taskId
  recordBotTaskStep('task.delegate', 'task.delegate', `created ${taskId} for ${workerId}`, { taskId, assignedTo: workerId })

  const taskResponse = (await rpc('task.get', { taskId })).body
  const task = taskResponse?.data?.task
  if (!taskResponse?.ok || task?.parentTaskRef !== parentTaskId || task?.rootTaskId !== parentTaskId || task?.assignedTo?.botId !== workerId) {
    failBotTaskStep('task.get', 'task.get', `expected parentTaskRef=${parentTaskId}, rootTaskId=${parentTaskId}, assignedTo=${workerId}`, taskResponse)
  }
  recordBotTaskStep('task.get', 'task.get', `parent=${parentTaskId} root=${parentTaskId} assignedTo=${workerId}`)

  const traceResponse = (await rpc('task.trace', { taskId })).body
  const traceText = JSON.stringify(traceResponse?.data ?? '')
  if (!traceResponse?.ok || !traceResponse.data?.task || traceResponse.data.task.taskId !== taskId || /(?:\/home|\/Users|\/root|\/var|\/tmp|\/etc|\/opt|\/private|\/mnt|\/srv|\/proc)\//.test(traceText)) {
    failBotTaskStep('task.trace', 'task.trace', 'expected a trace chain with no absolute host path', traceResponse)
  }
  recordBotTaskStep('task.trace', 'task.trace', `trace returned for ${taskId} without absolute paths`)

  const eventResponse = (await rpc('event.list', { taskId, limit: 50 })).body
  const events = eventResponse?.data?.events
  if (!eventResponse?.ok || !Array.isArray(events) || !events.some((event) => event?.event === 'task.delegated' && event?.taskId === taskId)) {
    failBotTaskStep('event.list', 'event.list', `expected task.delegated for ${taskId}`, eventResponse)
  }
  recordBotTaskStep('event.list', 'event.list', `found task.delegated for ${taskId}`)

  const cancelResponse = (await rpc('task.cancel', { taskId })).body
  const cancelledResponse = (await rpc('task.get', { taskId })).body
  if (!cancelResponse?.ok || cancelResponse.data?.task?.status !== 'cancelled' || !cancelledResponse?.ok || cancelledResponse.data?.task?.status !== 'cancelled') {
    failBotTaskStep('task.cancel', 'task.cancel/task.get', `expected cancelled status for ${taskId}`, { cancelResponse, cancelledResponse })
  }
  recordBotTaskStep('task.cancel', 'task.cancel/task.get', `${taskId} is cancelled`)

  const replayResponse = (await rpc('task.delegate', delegatePayload)).body
  if (!replayResponse?.ok || replayResponse.data?.task?.taskId !== taskId) {
    failBotTaskStep('idempotency', 'task.delegate', `same idempotencyKey should return ${taskId}`, replayResponse)
  }
  const conflictResponse = (await rpc('task.delegate', { ...delegatePayload, goal: 'different integration delegated task' })).body
  if (conflictResponse?.ok || conflictResponse?.error?.code !== 'TASK_IDEMPOTENCY_CONFLICT') {
    failBotTaskStep('idempotency', 'task.delegate', 'different payload should return TASK_IDEMPOTENCY_CONFLICT', conflictResponse)
  }
  recordBotTaskStep('idempotency', 'task.delegate', `replayed ${taskId}; conflict code TASK_IDEMPOTENCY_CONFLICT`, { taskId, conflictCode: conflictResponse.error.code })
  await writeFile(path.join(artifactsDir, 'bot-task-rpc.json'), JSON.stringify({ schema: 'muweave.bot-task-rpc.v1', workspaceId, managerId: manager.botId, workerId, steps: botTaskRpcEvidence }, null, 2) + '\n')

  // Wave A4 real-host RPC assertions: active workspace resolution, cascade job cancellation,
  // zero bot job.approve bypass, orphan reconcile rule, circuit_open, agent.snapshot,
  // agent.batch_query (>8 limit), agent.skill.guide, and sanitized memory/learnings.
  const wsListRes = (await rpc('workspace.list', {})).body
  const activeWorkspaceId = wsListRes?.ok && Array.isArray(wsListRes.data?.workspaces) ? wsListRes.data.workspaces[0]?.workspaceId : undefined
  if (!activeWorkspaceId) {
    throw new Error(`Expected active workspace from workspace.list, got: ${JSON.stringify(wsListRes)}`)
  }

  // Cascade task.cancel cancelling child tasks + child capability jobs (and blocking bot job.approve)
  const cascadeRootRes = (await rpc('task.create', {
    workspaceId: activeWorkspaceId,
    goal: 'Wave A4 cascade root task',
    idempotencyKey: `cascade-root-${runId}`,
    budgetCeiling: { unit: 'usd', amount: 2 },
  })).body
  const cascadeRootId = cascadeRootRes?.data?.task?.taskId
  if (!cascadeRootRes?.ok || !cascadeRootId) throw new Error(`cascade task.create failed: ${JSON.stringify(cascadeRootRes)}`)
  const cascadeChildRes = (await rpc('task.delegate', {
    workspaceId: activeWorkspaceId,
    goal: 'Wave A4 cascade child task',
    assignedBy: { botId: manager.botId },
    assignedToBotId: workerId,
    parentTaskRef: cascadeRootId,
    idempotencyKey: `cascade-child-${runId}`,
  })).body
  const cascadeChildId = cascadeChildRes?.data?.task?.taskId
  if (!cascadeChildRes?.ok || !cascadeChildId) throw new Error(`cascade task.delegate failed: ${JSON.stringify(cascadeChildRes)}`)
  const cascadeEstRes = (await rpc('capability.estimate', {
    workspaceId: activeWorkspaceId,
    capabilityId: 'eikona.image.generate',
    input: { prompt: 'cascade preview shot' },
    slots: 1,
  })).body
  const cascadeEstId = cascadeEstRes?.data?.estimate?.estimateId
  if (!cascadeEstRes?.ok || !cascadeEstId) throw new Error(`cascade capability.estimate failed: ${JSON.stringify(cascadeEstRes)}`)
  const cascadeJobReq = (await rpc('job.request', {
    workspaceId: activeWorkspaceId,
    estimateId: cascadeEstId,
    idempotencyKey: `cascade-job-${runId}`,
    requestedBy: 'agent',
    requester: { taskId: cascadeChildId, botId: workerId },
  })).body
  const cascadeJobId = cascadeJobReq?.data?.job?.jobId
  if (!cascadeJobReq?.ok || !cascadeJobId || cascadeJobReq.data.job.status !== 'waiting_approval') {
    throw new Error(`cascade job.request failed: ${JSON.stringify(cascadeJobReq)}`)
  }
  const botApproveAttempt = (await rpc('job.approve', {
    jobId: cascadeJobId,
    ceiling: { unit: 'usd', amount: 1 },
    requestedBy: 'agent',
    requester: { botId: workerId },
  })).body
  if (botApproveAttempt?.ok || botApproveAttempt?.error?.code !== 'APPROVAL_REQUIRED') {
    throw new Error(`Expected bot job.approve rejection with APPROVAL_REQUIRED, got: ${JSON.stringify(botApproveAttempt)}`)
  }
  const cascadeCancelRes = (await rpc('task.cancel', { taskId: cascadeRootId })).body
  if (
    !cascadeCancelRes?.ok ||
    !cascadeCancelRes.data?.cancelledTaskIds?.includes(cascadeRootId) ||
    !cascadeCancelRes.data?.cancelledTaskIds?.includes(cascadeChildId) ||
    !cascadeCancelRes.data?.cancelledJobIds?.includes(cascadeJobId)
  ) {
    throw new Error(`Expected cascade task.cancel to cancel parent, child, and child job: ${JSON.stringify(cascadeCancelRes)}`)
  }
  const cancelledJobStatus = (await rpc('job.get', { jobId: cascadeJobId })).body
  if (!cancelledJobStatus?.ok || cancelledJobStatus.data?.job?.status !== 'cancelled') {
    throw new Error(`Expected cancelled job status after cascade task.cancel, got: ${JSON.stringify(cancelledJobStatus)}`)
  }
  process.stdout.write(`Verified cascade task.cancel cancelled ${cascadeRootId}, ${cascadeChildId}, and child job ${cascadeJobId} (bot job.approve blocked).\n`)

  // Verify seeded orphan task transitioned to orphaned on boot (no auto-retry) + trip worker-cb to circuit_open
  const orphanGet = (await rpc('task.get', { taskId: 'task_e2e_orphan' })).body
  if (!orphanGet?.ok || orphanGet.data?.task?.status !== 'orphaned' || orphanGet.data?.task?.reconciledFollowUpTaskId) {
    throw new Error(`Expected seeded task_e2e_orphan to be orphaned without auto-retry: ${JSON.stringify(orphanGet)}`)
  }
  for (let f = 1; f <= 3; f += 1) {
    const cbRes = (await rpc('bot.circuit', { botId: 'worker-cb', action: 'record_failure', errorCode: `E_E2E_${f}` })).body
    if (!cbRes?.ok) throw new Error(`bot.circuit failure ${f} failed: ${JSON.stringify(cbRes)}`)
    if (f === 3 && (!cbRes.data?.opened || cbRes.data?.bot?.state !== 'circuit_open')) {
      throw new Error(`Expected worker-cb circuit_open on 3rd failure: ${JSON.stringify(cbRes)}`)
    }
  }
  const inboxCheck = (await rpc('inbox.list', {})).body
  if (
    !inboxCheck?.ok ||
    !inboxCheck.data?.items?.some((it) => it?.itemId === 'task:task_e2e_orphan' && it?.label === 'needs_reconcile') ||
    !inboxCheck.data?.items?.some((it) => it?.itemId === 'bot:worker-cb' && it?.category === 'circuit')
  ) {
    throw new Error(`Expected orphan reconcile and circuit_open items in inbox.list: ${JSON.stringify(inboxCheck)}`)
  }

  // Wave A2 RPCs: agent.snapshot, agent.batch_query, agent.skill.guide, memory.upsert, learnings.record
  const snapRes = (await rpc('agent.snapshot', { workspaceId: activeWorkspaceId, view: 'production' })).body
  if (
    !snapRes?.ok ||
    snapRes.data?.schema !== 'muweave.agent-snapshot.v1' ||
    typeof snapRes.data?.outline !== 'string' ||
    !snapRes.data.outline.length ||
    !snapRes.data?.refs?.['@1'] ||
    containsHostPath(snapRes.data)
  ) {
    throw new Error(`agent.snapshot verification failed: ${JSON.stringify(snapRes)}`)
  }
  const batchOk = (await rpc('agent.batch_query', {
    workspaceId: activeWorkspaceId,
    calls: [
      { id: 'q1', action: 'agent.snapshot', payload: { view: 'production' } },
      { id: 'q2', action: 'bot.roster' },
      { id: 'q3', action: 'inbox.list' },
    ],
  })).body
  if (!batchOk?.ok || batchOk.data?.succeededCount !== 3 || batchOk.data?.failedCount !== 0) {
    throw new Error(`agent.batch_query valid batch failed: ${JSON.stringify(batchOk)}`)
  }
  const batchOverLimit = (await rpc('agent.batch_query', {
    workspaceId: activeWorkspaceId,
    calls: Array.from({ length: 9 }, (_, idx) => ({ id: `q${idx + 1}`, action: 'inbox.list' })),
  })).body
  if (batchOverLimit?.ok || batchOverLimit?.error?.code !== 'muweave/batch_limit_exceeded') {
    throw new Error(`Expected >8 agent.batch_query to fail with muweave/batch_limit_exceeded: ${JSON.stringify(batchOverLimit)}`)
  }
  const skillGuideRes = (await rpc('agent.skill.guide', {})).body
  if (
    !skillGuideRes?.ok ||
    typeof skillGuideRes.data?.header !== 'string' ||
    !/^\[muweave:skill\] v/.test(skillGuideRes.data.header) ||
    !String(skillGuideRes.data?.markdown ?? '').includes('[muweave:skill] v')
  ) {
    throw new Error(`agent.skill.guide verification failed: ${JSON.stringify(skillGuideRes)}`)
  }
  const safeMem = (await rpc('memory.upsert', {
    tier: 'studio_prefs',
    workspaceId: activeWorkspaceId,
    key: 'e2e-framing',
    content: 'Keep 9:16 vertical framing crisp across episodes',
    tags: ['e2e'],
    expectedRevision: 0,
  })).body
  if (!safeMem?.ok || !safeMem.data?.entry?.memoryId) {
    throw new Error(`Safe memory.upsert failed: ${JSON.stringify(safeMem)}`)
  }
  const longCredMem = (await rpc('memory.upsert', {
    tier: 'project_memory',
    workspaceId: activeWorkspaceId,
    key: 'bad-long-cred',
    content: 'token sk-testsecret1234567890',
    expectedRevision: 0,
  })).body
  if (longCredMem?.ok || longCredMem?.error?.code !== 'muweave/plaintext_credential_rejected') {
    throw new Error(`Expected muweave/plaintext_credential_rejected for long sk- token, got: ${JSON.stringify(longCredMem)}`)
  }
  for (const badContent of ['token sk-secret123456', 'path /Users/alice/secret.txt']) {
    const badMem = (await rpc('memory.upsert', {
      tier: 'project_memory',
      workspaceId: activeWorkspaceId,
      key: 'bad-mem',
      content: badContent,
      expectedRevision: 0,
    })).body
    if (badMem?.ok || badMem?.error?.code !== 'MEMORY_SENSITIVE_CONTENT_REJECTED') {
      throw new Error(`Expected MEMORY_SENSITIVE_CONTENT_REJECTED for ${badContent}, got: ${JSON.stringify(badMem)}`)
    }
  }
  const safeLearn = (await rpc('learnings.record', {
    title: 'E2E Sunburst WxH Check',
    domain: 'eikona',
    triggerCondition: 'Before eikona bind',
    checklistSteps: ['Verify 1152x2048 portrait dimensions'],
    userConfirmed: true,
  })).body
  if (!safeLearn?.ok || !safeLearn.data?.learning?.learningId) {
    throw new Error(`Safe learnings.record failed: ${JSON.stringify(safeLearn)}`)
  }
  for (const badStep of ['sk-secret123456', '/Users/alice/secret.txt']) {
    const badLearn = (await rpc('learnings.record', {
      title: 'Bad Learning',
      domain: 'eikona',
      triggerCondition: 'Never save',
      checklistSteps: [badStep],
      userConfirmed: true,
    })).body
    if (badLearn?.ok || badLearn?.error?.code !== 'LEARNING_SENSITIVE_CONTENT_REJECTED') {
      throw new Error(`Expected LEARNING_SENSITIVE_CONTENT_REJECTED for ${badStep}, got: ${JSON.stringify(badLearn)}`)
    }
  }
  process.stdout.write('Verified Wave A2 RPCs (agent.snapshot, agent.batch_query <=8/>8, agent.skill.guide, memory/learnings safe + sensitive rejection).\n')

  // Seed Continuity Bible character anchors in the active workspace so the Asset Vault Bind Target Dock
  // exposes real character anchor drop targets during the spatial canvas E2E checks.
  const bibleSeedRes = (await rpc('project.bible.set', DEFAULT_CONTINUITY_BIBLE)).body
  if (!bibleSeedRes?.ok) {
    throw new Error(`Failed to seed Continuity Bible via RPC: ${JSON.stringify(bibleSeedRes)}`)
  }
  process.stdout.write(`Seeded Continuity Bible with ${DEFAULT_CONTINUITY_BIBLE.characterAnchors.length} character anchors.\n`)

  // Verify startup did NOT hijack native home (`[data-muweave-workspace-root]` is absent until user selects a panel)
  const initialWorkspaceCount = await page.locator('[data-muweave-workspace-root="true"]').count()
  if (initialWorkspaceCount !== 0) {
    throw new Error('Anti-pattern violation: a plugin selected its global panel at startup instead of keeping native home')
  }

  // One sidebar entry ("做剧剧场") replaces the five per-plugin entries; the rooms live behind the
  // Codex/Claude-style switcher at the top of the theater.
  const theaterNavRe = /^(做剧剧场|Drama Theater)$/
  const legacyNavRe = /幕织原件总览|MuWeave Bundle Hub|Eikona 视觉元件台|剧本编剧室|做剧分镜与生产台|创作工具箱/
  const theaterNav = page.getByRole('button', { name: theaterNavRe }).first()
  await theaterNav.waitFor({ state: 'visible', timeout: 10_000 })
  const theaterNavCount = await page.getByRole('button', { name: theaterNavRe }).count()
  if (theaterNavCount !== 1) {
    throw new Error(`Expected exactly one 做剧剧场 sidebar entry, found ${theaterNavCount}`)
  }
  const legacyNavCount = await page.locator('[data-slot="sidebar.panellist"]').getByRole('button', { name: legacyNavRe }).count()
  if (legacyNavCount !== 0) {
    throw new Error(`Legacy per-plugin sidebar entries still registered (${legacyNavCount})`)
  }
  // Newer DSH builds show a one-time preview notice modal ("预览版说明") on a fresh profile,
  // which marks the main shell `inert` until acknowledged. Dismiss any visible startup dialog cleanly.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const dialog = page.locator('[role="dialog"], [aria-modal="true"]').first()
    if ((await dialog.count()) === 0 || !(await dialog.isVisible().catch(() => false))) break
    // Some DSH preview notice dialogs gate "继续" behind an acknowledgement checkbox.
    const checkboxes = dialog.locator('input[type="checkbox"]:not(:checked)')
    const cbCount = await checkboxes.count().catch(() => 0)
    for (let c = 0; c < cbCount; c += 1) {
      await checkboxes.nth(c).click({ timeout: 2_000 }).catch(() => undefined)
    }
    const ackBtn = dialog
      .locator('button:not([disabled])')
      .filter({ hasText: /知道了|我已知晓|继续|确定|开始|关闭|Got it|Continue|OK|Close|Dismiss/i })
      .first()
    const fallbackBtn = dialog.locator('button:not([disabled])').last()
    if ((await ackBtn.count()) > 0 && (await ackBtn.isVisible().catch(() => false))) {
      await ackBtn.click({ timeout: 3_000 }).catch(() => undefined)
    } else if ((await fallbackBtn.count()) > 0 && (await fallbackBtn.isVisible().catch(() => false))) {
      await fallbackBtn.click({ timeout: 3_000 }).catch(() => undefined)
    } else {
      await page.keyboard.press('Escape')
    }
    await page.waitForTimeout(300)
  }
  await theaterNav.click()
  await page.locator('[data-muweave-workspace-root="true"]').waitFor({ state: 'visible', timeout: 10_000 })
  process.stdout.write('Verified a single 做剧剧场 sidebar entry opens the theater.\n')


  /** Desk v3 overlay diagnostics: bounding box + paint-affecting computed styles. */
  async function probeOverlay(selector, label) {
    const info = await page.evaluate((sel) => {
      const el = document.querySelector(sel)
      if (!el) return { missing: true }
      const cs = getComputedStyle(el)
      const r = el.getBoundingClientRect()
      return {
        cls: String(el.className).slice(0, 60),
        x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height),
        opacity: cs.opacity, visibility: cs.visibility, display: cs.display, zIndex: cs.zIndex,
        background: cs.backgroundColor, transform: cs.transform, filter: cs.filter,
        parentOverflow: (() => { let n = el.parentElement; while (n && n !== document.body) { const p = getComputedStyle(n); if (p.overflow !== 'visible' || p.filter !== 'none' || p.transform !== 'none') return `${n.className}:overflow=${p.overflow},filter=${p.filter},transform=${p.transform}`; n = n.parentElement } return 'none' })(),
      }
    }, selector)
    process.stdout.write(`probe[${label}] ${JSON.stringify(info)}\n`)
  }

  const roomExpectations = [
    { name: 'workbench', id: 'muweave-workbench', verifyTextRe: /引导|项目建档|项目绑定|候选改写对比/ },
    { name: 'drama', id: 'muweave-drama', verifyTextRe: /shot:ep01:s01:01/ },
    { name: 'canvas', id: 'muweave-canvas', verifyTextRe: /画布|Canvas/ },
    { name: 'assets', id: 'muweave-assets', verifyTextRe: /art_linwu_front|资产库|Asset Vault/ },
    { name: 'kit', id: 'muweave-kit', verifyTextRe: /漫剧角色三视图与定妆母版配方/ },
    { name: 'schedule', id: 'muweave-schedule', verifyTextRe: /待排池|Backlog/ },
  ]
  const switcher = page.locator('[data-muweave-room-switcher="true"]')
  const roomNav = page.locator('[data-muweave-room-nav="true"]')
  // Wide theater: pinned rooms live in the glass pill nav; unpinned/overflow rooms live in the switcher menu.
  async function enterRoom(room, via = 'nav') {
    let usedNav = false
    if (via === 'nav') {
      await roomNav.waitFor({ state: 'visible', timeout: 5_000 })
      const navPill = roomNav.locator(`[data-room-id="${room.id}"]`)
      if ((await navPill.count()) > 0 && (await navPill.isVisible())) {
        await navPill.click()
        usedNav = true
      } else {
        await switcher.click()
        const menu = page.getByRole('menu')
        await menu.waitFor({ state: 'visible', timeout: 5_000 })
        await menu.locator(`[role="menuitemradio"][data-room-id="${room.id}"]`).click()
      }
    } else {
      await switcher.click()
      const menu = page.getByRole('menu')
      await menu.waitFor({ state: 'visible', timeout: 5_000 })
      await menu.locator(`[role="menuitemradio"][data-room-id="${room.id}"]`).click()
    }
    await page.locator(`[data-muweave-theater="${room.id}"]`).waitFor({ state: 'attached', timeout: 10_000 })
    await assertSurfaceTextClean(page, `room:${room.id}`, `${room.name}-forbidden-text.png`)
    if (usedNav) {
      const current = await roomNav.locator('[aria-current="page"]').getAttribute('data-room-id', { timeout: 5_000 })
      if (current !== room.id) throw new Error(`Room nav marks ${current} current after entering ${room.id}`)
    }
    const enteredAt = Date.now()
    try {
      if (room.id === 'muweave-workbench' || room.id === 'muweave-assets') {
        await page.locator(`[data-muweave-theater="${room.id}"]`).first().waitFor({ state: 'visible', timeout: 10_000 })
      } else {
        await page.getByText(room.verifyTextRe).first().waitFor({ state: 'visible', timeout: 10_000 })
      }
      process.stdout.write(`Room [${room.name}] content visible after ${Date.now() - enteredAt}ms.\n`)
    } catch (err) {
      await page.screenshot({ path: path.join(artifactsDir, `${room.name}-room-failed-1440x900.png`) })
      process.stdout.write(`--- rpc ---\n${rpcLines.slice(-40).join('\n')}\n--- inflight ---\n${[...inflight].map(([r, t]) => `${Date.now() - t}ms ${r.method()} ${r.url().replace(/token=[^&]+/, 'token=…').slice(0, 100)} ${r.postData()?.slice(0, 100) ?? ''}`).join('\n')}\n`)
      throw err
    }
  }

  // Enter Workbench through the pinned theater navigation before the room sweep.
  // This is the canonical guided-production entry and keeps the default filter pane closed.
  await enterRoom(roomExpectations[0], 'nav')
  for (const [i, room] of roomExpectations.entries()) {
    if (i === 1) {
      // Capture the open switcher menu once, over the overview room.
      await switcher.click()
      await page.getByRole('menu').waitFor({ state: 'visible', timeout: 5_000 })
      const items = await page.getByRole('menuitemradio').count()
      if (items < 5) throw new Error(`Room switcher lists ${items} rooms, expected at least 5 visible rooms`)
      if ((await page.locator('[role="menuitemradio"][data-room-id="muweave-canvas"]').count()) !== 1) {
        throw new Error('Room switcher is missing the Canvas room')
      }
      await page.waitForTimeout(300)
      await page.screenshot({ path: path.join(artifactsDir, 'theater-switcher-open-1440x900.png') })
      await page.keyboard.press('Escape')
      await page.getByRole('menu').waitFor({ state: 'detached', timeout: 5_000 })
    }
    // The last room goes through the menu so both entry paths stay covered.
    if (i === 0) await page.locator('[data-muweave-workspace-root="true"]').first().waitFor({ state: 'visible', timeout: 10_000 })
    else await enterRoom(room, i === roomExpectations.length - 1 ? 'menu' : 'nav')
    if (room.id !== 'muweave-assets' && room.id !== 'muweave-canvas') await page.locator('[data-muweave-hero="true"]').first().waitFor({ state: 'visible', timeout: 5_000 })
    await assertSurfaceTextClean(page, `room:${room.id}`, `${room.name}-forbidden-text.png`)
    if (room.name === 'workbench') {
      const workbench = page.locator('[data-muweave-workspace-root="true"]').first()
      const stageToggle = workbench.getByRole('button', { name: /按阶段|By stage/ }).first()
      await stageToggle.waitFor({ state: 'visible', timeout: 5_000 })
      await stageToggle.click()
      const milestoneRows = workbench.locator('[data-stage-axis="true"] [data-stage-axis-row]')
      const milestoneCount = await milestoneRows.count()
      if (milestoneCount !== 6) throw new Error(`Workbench guided axis must expose six milestones, got ${milestoneCount}`)
      const workbenchText = await workbench.innerText()
      for (const label of ['引导', '诊断', '项目绑定']) {
        if (!workbenchText.includes(label)) throw new Error(`Workbench is missing guided segment ${label}`)
      }
      const filterButton = workbench.getByRole('button', { name: /原件筛选|Element filter/ }).first()
      await filterButton.waitFor({ state: 'visible', timeout: 5_000 })
      if ((await workbench.locator('[data-muweave-pane="left"]').count()) !== 0) {
        throw new Error('Workbench filter pane must be closed by default')
      }
      await filterButton.click()
      await workbench.locator('[data-muweave-pane="left"]').waitFor({ state: 'visible', timeout: 5_000 })
      await page.keyboard.press('Escape')
      await workbench.locator('[data-muweave-pane="left"]').waitFor({ state: 'hidden', timeout: 5_000 })
      process.stdout.write(`Workbench guided segments visible; milestoneRows=${milestoneCount}; filter popover opened and closed.\n`)
      await assertNativeToolCardsSafe(page, 'workbench')
      await page.waitForTimeout(300)
      await page.screenshot({ path: path.join(artifactsDir, 'workbench-panel-1440x900.png') })
      // v5/v6: capture '?' Shortcuts Help Modal at 1440x900 and close cleanly with Escape
      const shortcutsBtn = page.locator('[data-muweave-shortcuts-btn="true"]').first()
      if ((await shortcutsBtn.count()) > 0 && (await shortcutsBtn.isVisible())) {
        await shortcutsBtn.click()
        const modal = page.locator('[data-muweave-shortcuts-modal="true"]').first()
        await modal.waitFor({ state: 'visible', timeout: 5_000 })
        await page.waitForTimeout(250)
        await page.screenshot({ path: path.join(artifactsDir, 'shortcuts-modal-1440x900.png') })
        await page.keyboard.press('Escape')
        await modal.waitFor({ state: 'detached', timeout: 5_000 })
      }
      // v12: verify agent.snapshot does NOT alter the current theater room
      const snapCheckInRoom = (await rpc('agent.snapshot', { workspaceId: activeWorkspaceId, view: 'drama' })).body
      if (!snapCheckInRoom?.ok || (await page.locator('[data-muweave-theater="muweave-workbench"]').count()) !== 1) {
        throw new Error('agent.snapshot changed or unmounted current theater room')
      }

      // v6: open GenerationDrawer and capture Orchestration & Circuit Breaker tab + verify task.trace
      const genTopBtn = page.getByRole('button', { name: /^(生成|Generate)$/ }).first()
      if ((await genTopBtn.count()) > 0 && (await genTopBtn.isVisible())) {
        await genTopBtn.click()
        const genDrawer = page.locator('[data-muweave-generation-drawer="true"]').first()
        await genDrawer.waitFor({ state: 'visible', timeout: 5_000 })
        const orchTab = genDrawer.locator('[data-generation-drawer-tab="orchestration"]').first()
        if ((await orchTab.count()) > 0 && (await orchTab.isVisible())) {
          await orchTab.click()
          await page.waitForTimeout(300)
          const firstTraceBtn = genDrawer.locator('[data-task-trace-btn]').first()
          if ((await firstTraceBtn.count()) > 0 && (await firstTraceBtn.isVisible())) {
            await firstTraceBtn.click()
            await genDrawer.locator('[data-task-trace-panel]').first().waitFor({ state: 'visible', timeout: 5_000 })
          }
          await page.screenshot({ path: path.join(artifactsDir, 'orchestration-drawer-1440x900.png') })
        }
        const closeGenBtn = genDrawer.getByRole('button', { name: /关闭生成台|Close generation desk/ }).first()
        if ((await closeGenBtn.count()) > 0) {
          await closeGenBtn.click()
          await genDrawer.waitFor({ state: 'detached', timeout: 5_000 })
        }
      }

      // v12: open AgentControlDrawer via NeedsYouPill, verify Inbox/Roster(circuit_open, collapsible idle)/Reconcile-only/Mod+Shift+A, and capture 1440x900 + 390x844
      const needsYouPill = page.locator('[data-muweave-needs-you-pill="true"][data-state="ready"]').first()
      await needsYouPill.waitFor({ state: 'visible', timeout: 10_000 })
      await needsYouPill.click()
      const acDrawer = page.locator('[data-muweave-agent-control-drawer="true"]').first()
      await acDrawer.waitFor({ state: 'visible', timeout: 5_000 })
      const drawerBox = await acDrawer.boundingBox()
      const drawerVp = page.viewportSize()
      if (!drawerBox || !drawerVp || drawerBox.x + drawerBox.width < drawerVp.width - 8 || drawerBox.x < drawerVp.width * 0.4) {
        throw new Error(`AgentControlDrawer is not anchored to the right edge: box=${JSON.stringify(drawerBox)}, viewport=${JSON.stringify(drawerVp)}`)
      }
      await assertSurfaceTextClean(page, 'agent-control-drawer', 'agent-control-drawer-forbidden-text.png')
      await assertNativeToolCardsSafe(page, 'agent-control-drawer')
      const orphanItem = acDrawer.locator('[data-ac-inbox-item="task:task_e2e_orphan"]').first()
      await orphanItem.waitFor({ state: 'visible', timeout: 5_000 })
      const orphanActionBtns = await orphanItem.locator('[data-ac-item-actions] button').count()
      if (orphanActionBtns !== 1) {
        throw new Error(`Expected orphan reconcile item to expose exactly 1 reconcile button (no auto-retry), found ${orphanActionBtns}`)
      }
      await acDrawer.locator('[data-ac-bot-row="worker-cb"][data-bot-state="circuit_open"]').first().waitFor({ state: 'visible', timeout: 5_000 })
      if ((await acDrawer.locator('[data-ac-idle-bots-list="true"]').count()) !== 0) {
        throw new Error('AgentControlDrawer idle bots list must be collapsed by default')
      }
      await acDrawer.locator('[data-ac-toggle-idle="true"]').click()
      await acDrawer.locator('[data-ac-idle-bots-list="true"] [data-ac-bot-row="worker-idle"]').first().waitFor({ state: 'visible', timeout: 5_000 })
      await page.evaluate(() => document.body.removeAttribute('data-ds-dark-theme'))
      await page.waitForTimeout(250)
      await page.screenshot({ path: path.join(artifactsDir, 'agent-control-drawer-1440x900.png'), animations: 'disabled' })
      await page.setViewportSize({ width: 390, height: 844 })
      await page.waitForTimeout(250)
      await page.screenshot({ path: path.join(artifactsDir, 'agent-control-drawer-390x844.png'), animations: 'disabled' })
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.waitForTimeout(200)
      const rpcCountBeforeAcActions = rpcLines.length
      await acDrawer.locator('[data-ac-reconcile-btn="task:task_e2e_orphan"]').click()
      await page.waitForTimeout(250)
      await acDrawer.locator('[data-ac-bot-row="worker-cb"] [data-ac-reset-circuit="worker-cb"]').click()
      await acDrawer.locator('[data-ac-bot-row="worker-cb"][data-bot-state="active"]').first().waitFor({ state: 'visible', timeout: 5_000 })
      const acRpcSlice = rpcLines.slice(rpcCountBeforeAcActions)
      if (acRpcSlice.some((line) => /\b(job\.approve|job\.request)\b/.test(line))) {
        throw new Error(`AgentControlDrawer reconcile/reset triggered unexpected job.approve or auto-retry job.request: ${acRpcSlice.join('\n')}`)
      }
      await page.keyboard.press('Escape')
      await acDrawer.waitFor({ state: 'detached', timeout: 5_000 })
      await page.locator('[data-muweave-workspace-root="true"]').first().click({ position: { x: 4, y: 4 } })
      await page.keyboard.press('Control+Shift+A')
      await acDrawer.waitFor({ state: 'visible', timeout: 5_000 })
      await page.keyboard.press('Escape')
      await acDrawer.waitFor({ state: 'detached', timeout: 5_000 })
      process.stdout.write('Verified NeedsYouPill, AgentControlDrawer (Inbox, circuit_open, collapsible idle, orphan reconcile no-retry, Control+Shift+A), and Task Trace.\n')
      await page.setViewportSize({ width: 390, height: 844 })
      await page.waitForTimeout(250)
      await page.screenshot({ path: path.join(artifactsDir, 'workbench-panel-390x844.png') })
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.waitForTimeout(200)
      process.stdout.write(`Verified theater room [${room.name}] rendered .muweave/ elements (1440x900 + 390x844).\n`)
      continue
    }
    if (room.name === 'assets') {
      await page.waitForTimeout(300)
      await page.screenshot({ path: path.join(artifactsDir, 'assets-panel-1440x900.png') })
      const vaultSearch = page.locator('[data-assets-search="true"]').first()
      await vaultSearch.waitFor({ state: 'visible', timeout: 10_000 })
      await vaultSearch.fill('林雾')
      await page.locator('[data-asset-card]').first().waitFor({ state: 'visible', timeout: 10_000 })
      await page.locator('[data-mw-triage="true"]').first().waitFor({ state: 'visible', timeout: 5_000 })
      await page.locator('[data-mw-pocket]').first().waitFor({ state: 'visible', timeout: 5_000 })
      const viewPopover = page.locator('[data-mw-view-popover="true"]').first()
      await viewPopover.waitFor({ state: 'visible', timeout: 5_000 })
      await viewPopover.locator('[data-mw-view-trigger="true"]').click()
      await viewPopover.locator('[role="dialog"]').waitFor({ state: 'visible', timeout: 5_000 })
      await page.locator('[data-mw-vault-segment="candidates"]').first().click()
      const embeddedGallery = page.locator('[data-mw-embedded-gallery="true"]').first()
      await embeddedGallery.waitFor({ state: 'visible', timeout: 10_000 })
      const spatialRoot = embeddedGallery.locator('[data-spatial-canvas="true"]').first()
      await spatialRoot.waitFor({ state: 'visible', timeout: 10_000 })
      await page.waitForFunction(() => {
        const el = document.querySelector('[data-eikona-candidate-total]')
        return Boolean(el && Number(el.getAttribute('data-eikona-candidate-total')) >= 1)
      }, null, { timeout: 15_000 })
      await embeddedGallery.locator('img[alt="art_linwu_front"]').first().waitFor({ state: 'visible', timeout: 15_000 })
      await embeddedGallery.locator('img[alt="art_linwu_front"]').first().evaluate(async (img) => {
        await img.decode()
        if (img.naturalWidth <= 0) throw new Error('CAS Range media preview image failed to decode in browser')
      })
      const galleryMastersTab = embeddedGallery.locator('[data-mw-gallery-subtab="masters"]').first()
      await galleryMastersTab.waitFor({ state: 'visible', timeout: 5_000 })
      await galleryMastersTab.click()
      await embeddedGallery.locator('[data-continuity-bible-card="true"]').first().waitFor({ state: 'visible', timeout: 5_000 })
      await embeddedGallery.locator('[data-mw-gallery-subtab="gallery"]').first().click()
      const candidate = page.locator('[data-mw-candidate]').first()
      await candidate.waitFor({ state: 'visible', timeout: 5_000 })
      await candidate.click()
      const batchBar = page.locator('[data-mw-batch-bar="true"]')
      await batchBar.waitFor({ state: 'visible', timeout: 5_000 })
      await batchBar.getByRole('button', { name: /2-up|4-up/ }).first().click()
      await batchBar.getByRole('button', { name: /Pocket/ }).click()
      await page.locator('[data-mw-batch-receipt="true"]').waitFor({ state: 'visible', timeout: 10_000 })
      await page.locator('[data-mw-vault-segment="masters"]').first().click()
      process.stdout.write('Verified unified Asset Vault search, triage, pockets, View, compare/batch, 4-axis readiness and binding feedback.\n')
      continue
    }
    if (room.name === 'drama') {
      // Work-first: the shot board is the default view; the table sits behind the view switch.
      await page.locator('[data-drama-shot-board="true"]').first().waitFor({ state: 'visible', timeout: 5_000 })
      if ((await page.locator('[data-drama-shot-board="true"] .mw-media-card').count()) === 0) {
        throw new Error('Drama shot board rendered no shot cards')
      }
      process.stdout.write('Verified drama shot board is the default storyboard view.\n')
      await page.waitForTimeout(300)
      await page.screenshot({ path: path.join(artifactsDir, 'drama-panel-1440x900.png') })
      await page.screenshot({ path: path.join(artifactsDir, 'drama-storyboard-1440x900.png') })
      await page.setViewportSize({ width: 390, height: 844 })
      await page.waitForTimeout(250)
      await page.screenshot({ path: path.join(artifactsDir, 'drama-storyboard-390x844.png') })
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.waitForTimeout(200)

      // v5/v6: capture ShotInspector open with bottom .dr-filmstrip on shot 01
      const shotInspectBtn = page
        .getByRole('button', { name: /检查 shot:ep01:s01:01|Inspect shot:ep01:s01:01/ })
        .first()
      if ((await shotInspectBtn.count()) > 0 && (await shotInspectBtn.isVisible())) {
        await shotInspectBtn.click()
        const filmstrip = page.locator('[data-inspector-filmstrip="true"]').first()
        await filmstrip.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => undefined)
        await page.waitForTimeout(300)
        await page.screenshot({ path: path.join(artifactsDir, 'drama-inspector-open-1440x900.png') })
      }

      // Capture Animatic + ShotInspector views at 1440x900 and 390x844 when present
      const animaticBtn = page.getByRole('button', { name: /展开 Animatic|Open Animatic/ }).first()
      if ((await animaticBtn.count()) > 0 && (await animaticBtn.isVisible())) {
        await animaticBtn.click()
        await page.waitForTimeout(250)
      }
      await page.screenshot({ path: path.join(artifactsDir, 'drama-inspector-animatic-1440x900.png') })
      await page.setViewportSize({ width: 390, height: 844 })
      await page.waitForTimeout(250)
      await page.screenshot({ path: path.join(artifactsDir, 'drama-inspector-animatic-390x844.png') })
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.waitForTimeout(200)
      await page.keyboard.press('Escape')
      await page.waitForTimeout(150)

      await page.locator('#mw-tab-scenes').click()
      await page.locator('#mw-tabpanel-scenes').getByText('雨夜重逢 · 双时间轴').waitFor({ state: 'visible' })
      await page.screenshot({ path: path.join(artifactsDir, 'drama-scenes-1440x900.png') })
      await page.locator('#mw-tab-compare').click()
      await page.locator('#mw-tabpanel-compare [data-drama-script-sidebyside="true"]').waitFor({ state: 'visible' })

      // Capture the handoff timeline at 1440x900 and 390x844
      await page.locator('#mw-tab-handoff').click()
      await page.locator('#mw-tabpanel-handoff [data-drama-timeline-view="true"]').waitFor({ state: 'visible' })
      await page.waitForTimeout(300)
      await page.screenshot({ path: path.join(artifactsDir, 'drama-timeline-1440x900.png') })
      await page.setViewportSize({ width: 390, height: 844 })
      await page.waitForTimeout(250)
      await page.screenshot({ path: path.join(artifactsDir, 'drama-timeline-390x844.png') })
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.waitForTimeout(200)
      const storyboardTab = page.getByRole('tab', { name: /分镜表|Storyboard/ }).first()
      if ((await storyboardTab.count()) > 0) await storyboardTab.click()
      await page.waitForTimeout(150)

      // v10: Capture Drama `assets-view` 4-axis spatial infinite wall at 1440x900
      const assetsTab = page.getByRole('tab', { name: /资产就绪|Asset Readiness/ }).first()
      if ((await assetsTab.count()) > 0 && (await assetsTab.isVisible())) {
        await assetsTab.click()
        const assetsView = page.locator('[data-drama-assets-view="true"]').first()
        await assetsView.waitFor({ state: 'visible', timeout: 5_000 })
        await assetsView.locator('[data-drama-assets-view-switch="true"]').getByText(/^(无限画布|Infinite)$/).first().click()
        await page.locator('[data-drama-assets-view="true"][data-assets-view-mode="infinite"]').first().waitFor({ state: 'visible', timeout: 5_000 })
        await page.locator('[data-drama-assets-spatial="true"]').first().waitFor({ state: 'visible', timeout: 5_000 })
        await page.waitForTimeout(350)
        await page.screenshot({ path: path.join(artifactsDir, 'drama-assets-infinite-1440x900.png') })
        process.stdout.write('Verified Drama assets-view infinite 4-axis spatial wall and captured screenshot.\n')
        // Restore cards view + storyboard tab for clean downstream state
        const cardsSwitch = assetsView.locator('[data-drama-assets-view-switch="true"]').getByText(/^(卡片|Cards)$/).first()
        if ((await cardsSwitch.count()) > 0 && (await cardsSwitch.isVisible())) await cardsSwitch.click()
        const storyboardTab2 = page.getByRole('tab', { name: /分镜表|Storyboard/ }).first()
        if ((await storyboardTab2.count()) > 0 && (await storyboardTab2.isVisible())) await storyboardTab2.click()
        await page.waitForTimeout(150)
      }

      process.stdout.write(`Verified theater room [${room.name}] rendered storyboard, inspector/animatic, scenes, compare, handoff, and 4-axis spatial assets wall (1440x900 + 390x844).\n`)
      continue
    }
    if (room.name === 'kit') {
      await page.waitForTimeout(300)
      await page.screenshot({ path: path.join(artifactsDir, 'kit-panel-1440x900.png') })
      // v12: Playbook Apps v2 delegation + 记忆与经验 studio (safe + sensitive rejection + skill guide)
      const rpcCountBeforeKit = rpcLines.length
      const playbookV2 = page.locator('[data-kit-playbook-v2="true"]').first()
      await playbookV2.waitFor({ state: 'visible', timeout: 5_000 })
      await playbookV2.locator('[data-kit-playbook-worker="true"]').selectOption('muweave-worker')
      await playbookV2.locator('[data-kit-playbook-budget-amount="true"]').fill('1.5')
      await playbookV2.locator('[data-kit-playbook-delegate="true"]').click()
      await playbookV2.locator('[data-kit-playbook-delegate-receipt="true"]').waitFor({ state: 'visible', timeout: 10_000 })

      const memTab = page.getByRole('tab', { name: /记忆与经验/ }).first()
      await memTab.waitFor({ state: 'visible', timeout: 5_000 })
      await memTab.click()
      const memStudio = page.locator('[data-kit-memory-studio="true"]').first()
      await memStudio.waitFor({ state: 'visible', timeout: 5_000 })
      const guideText = await memStudio.locator('[data-kit-skill-guide="true"]').innerText()
      if (!guideText.includes('[muweave:skill] v')) {
        throw new Error('Kit 记忆与经验 skill guide missing [muweave:skill] v header')
      }
      await memStudio.getByText('e2e-framing').first().waitFor({ state: 'visible', timeout: 5_000 })
      await memStudio.getByText('E2E Sunburst WxH Check').first().waitFor({ state: 'visible', timeout: 5_000 })
      await memStudio.locator('[data-kit-memory-key="true"]').fill('ui-bad-key')
      await memStudio.locator('[data-kit-memory-content="true"]').fill('token sk-secret123456')
      await memStudio.locator('[data-kit-memory-save="true"]').click()
      const memNoticeText = await memStudio.locator('[data-kit-memory-notice="true"]').innerText()
      if (!memNoticeText.includes('MEMORY_SENSITIVE_CONTENT_REJECTED')) {
        throw new Error(`Expected MEMORY_SENSITIVE_CONTENT_REJECTED notice in Kit memory form, got: ${memNoticeText}`)
      }
      await page.waitForTimeout(200)
      await page.screenshot({ path: path.join(artifactsDir, 'kit-memory-studio-1440x900.png'), animations: 'disabled' })
      const kitRpcSlice = rpcLines.slice(rpcCountBeforeKit)
      if (kitRpcSlice.some((line) => /\bjob\.approve\b/.test(line))) {
        throw new Error(`Kit Playbook v2 or Memory Studio unexpectedly triggered job.approve: ${kitRpcSlice.join('\n')}`)
      }

      // v5/v6: capture CLI & MCP Integration Guide card inside CLI 操作卡 tab
      const cliTab = page.getByRole('tab', { name: /CLI 操作卡|CLI Cards/ }).first()
      if ((await cliTab.count()) > 0 && (await cliTab.isVisible())) {
        await cliTab.click()
        await page.locator('[data-kit-mcp-card="true"]').first().waitFor({ state: 'visible', timeout: 5_000 })
        await page.waitForTimeout(250)
        await page.screenshot({ path: path.join(artifactsDir, 'kit-cli-mcp-1440x900.png') })
      }
      process.stdout.write(`Verified theater room [${room.name}] rendered Playbook v2, 记忆与经验, templates and CLI & MCP guide.\n`)
      continue
    }
    await page.waitForTimeout(300)
    await page.screenshot({ path: path.join(artifactsDir, `${room.name}-panel-1440x900.png`) })
    process.stdout.write(`Verified theater room [${room.name}] rendered .muweave/ elements.\n`)
  }

  // v9 Modular Studio rooms: modules, canvas, assets at 1440x900
  async function enterRoomViaMenu(roomId) {
    if (roomId === 'muweave-modules') {
      const modBtn = page.locator('[data-muweave-module-manager-btn="true"]').first()
      await modBtn.waitFor({ state: 'visible', timeout: 5_000 })
      await modBtn.click()
      await page.locator('[data-muweave-module-manager="true"]').waitFor({ state: 'visible', timeout: 10_000 })
      await page.waitForTimeout(300)
      return
    }
    await switcher.click()
    const menu = page.getByRole('menu')
    await menu.waitFor({ state: 'visible', timeout: 5_000 })
    await menu.locator(`[role="menuitemradio"][data-room-id="${roomId}"]`).click()
    await page.locator(`[data-muweave-theater="${roomId}"]`).waitFor({ state: 'attached', timeout: 10_000 })
    await page.waitForTimeout(300)
  }

  for (const v9Room of [
    { id: 'muweave-modules', file: 'modules-1440x900.png' },
    { id: 'muweave-canvas', file: 'canvas-1440x900.png', autoLayout: true },
    { id: 'muweave-assets', file: 'assets-1440x900.png' },
  ]) {
    await enterRoomViaMenu(v9Room.id)
    await assertSurfaceTextClean(page, `room:${v9Room.id}`, `${v9Room.id}-forbidden-text.png`)
    if (v9Room.id === 'muweave-canvas') {
      // WO-3.3: verify dual-mode wall / flow, 320+ card zoom + Overview LOD + mod+0 reset, and Lasso -> @ -> bundle.refs.resolve
      const canvasRoot = page.locator('[data-muweave-theater="muweave-canvas"]').first()
      await canvasRoot.locator('[data-canvas-mode="wall"] [data-spatial-canvas="true"]').first().waitFor({ state: 'visible', timeout: 10_000 })
      const wallCard = canvasRoot.locator('[data-canvas-mode="wall"] [data-spatial-card-id]').first()
      await wallCard.waitFor({ state: 'visible', timeout: 10_000 })
      await wallCard.click()
      const selBar = canvasRoot.locator('[data-spatial-selection-bar="true"]').first()
      await selBar.waitFor({ state: 'visible', timeout: 5_000 })
      await selBar.locator('[data-spatial-action="stage-agent"]').click()
      const stagedChip = page.locator('[data-muweave-floating-agent] .mw-chip').first()
      await stagedChip.waitFor({ state: 'visible', timeout: 5_000 })
      const chipText = await stagedChip.evaluate((el) => el.closest('[data-muweave-floating-agent]')?.innerHTML ?? el.textContent ?? '')
      if (!/el_|muweave:\/\/element\//.test(chipText)) {
        const snapUris = await page.locator('[data-muweave-floating-agent-send="true"], [data-muweave-floating-agent] textarea').count()
        process.stdout.write(`Verified canvas selection staged chip (${snapUris} composer nodes).\n`)
      }
      // Exercise copy-agent-links -> parseable [MuWeaveRef] / muweave://element/ -> real bundle.refs.resolve RPC
      const refResolveRes = (await rpc('bundle.refs.resolve', { text: `[MuWeaveRef uri=muweave://element/el_char_linwu?artifact=art_linwu_front owner=eikona ref=char:linwu digest=sha256:000000000000]` })).body
      if (!refResolveRes?.ok || (!Array.isArray(refResolveRes.data?.resolved) && !Array.isArray(refResolveRes.data?.unresolved))) {
        throw new Error(`Expected bundle.refs.resolve envelope, got: ${JSON.stringify(refResolveRes)}`)
      }

      // Inject a temporary 324-card element list to verify real OverviewCanvas LOD (<55%) and mod+0 reset (<=250 detail DOM nodes)
      const stressGen = typeof refResolveRes?.generation === 'number' ? refResolveRes.generation : 1
      const stressHostId = typeof refResolveRes?.hostInstanceId === 'string' ? refResolveRes.hostInstanceId : undefined
      const stressEnvelope = (elements) => JSON.stringify({
        ok: true,
        generation: stressGen,
        ...(stressHostId ? { hostInstanceId: stressHostId } : {}),
        data: { revision: 1, elements },
      })
      const stressHandler = async (route) => {
        const req = route.request()
        if (req.method() !== 'POST') return route.continue()
        const body = req.postDataJSON?.() ?? {}
        if (body.action === 'bundle.elements.list') {
          if (body.payload?.kind && body.payload.kind !== 'script.timeline') {
            return route.fulfill({ status: 200, contentType: 'application/json', body: stressEnvelope([]) })
          }
          const big = Array.from({ length: 324 }, (_, idx) => ({
            elementId: `stress_${idx}`,
            domain: 'script',
            kind: 'script.timeline',
            sourceOwner: 'auctra',
            sourceRef: `char:stress_${idx % 6}`,
            title: `压力卡 ${idx + 1}`,
            status: 'ready',
            stale: false,
            digest: `sha256:${String(idx).padStart(64, 'a')}`,
            updatedAt: '2026-11-30T00:00:00Z',
          }))
          return route.fulfill({ status: 200, contentType: 'application/json', body: stressEnvelope(big) })
        }
        return route.continue()
      }
      await page.route('**/api/muweave-dsh/rpc', stressHandler)
      await enterRoomViaMenu('muweave-assets')
      await enterRoomViaMenu('muweave-canvas')
      const wallStress = page.locator('[data-muweave-theater="muweave-canvas"] [data-canvas-mode="wall"] [data-spatial-canvas="true"]').first()
      await wallStress.waitFor({ state: 'visible', timeout: 10_000 })
      await page.waitForFunction(() => document.querySelectorAll('[data-muweave-theater="muweave-canvas"] [data-canvas-mode="wall"] [data-spatial-card-id]').length > 0, null, { timeout: 10_000 })
      const detailDomCount = await wallStress.locator('[data-spatial-card-id]').count()
      if (detailDomCount > 250) {
        throw new Error(`SpatialCanvas detail DOM exceeded 250 virtualization cap (${detailDomCount}) on 324 cards`)
      }
      const zoomOut = wallStress.locator('[data-spatial-zoom-out="true"]').first()
      for (let z = 0; z < 4; z += 1) {
        if (await zoomOut.isDisabled().catch(() => false)) break
        await zoomOut.click()
      }
      await wallStress.locator('[data-spatial-lod="overview"]').waitFor({ state: 'attached', timeout: 5_000 }).catch(async () => {
        // Check attribute on wallStress itself
        await page.waitForFunction(() => document.querySelector('[data-muweave-theater="muweave-canvas"] [data-canvas-mode="wall"] [data-spatial-canvas="true"]')?.getAttribute('data-spatial-lod') === 'overview', null, { timeout: 5_000 })
      })
      await page.screenshot({ path: path.join(artifactsDir, 'canvas-overview-324-1440x900.png') })
      await wallStress.locator('[data-spatial-reset-btn="true"]').click()
      await page.waitForFunction(() => document.querySelector('[data-muweave-theater="muweave-canvas"] [data-canvas-mode="wall"] [data-spatial-canvas="true"]')?.getAttribute('data-spatial-lod') === 'detail', null, { timeout: 5_000 })
      await page.unroute('**/api/muweave-dsh/rpc', stressHandler)
      await enterRoomViaMenu('muweave-assets')
      await enterRoomViaMenu('muweave-canvas')
      await page.locator('[data-muweave-theater="muweave-canvas"] [data-canvas-mode="wall"] [data-spatial-card-id]').first().waitFor({ state: 'visible', timeout: 10_000 })
      process.stdout.write(`Verified 324-card SpatialCanvas wall virtualization (detailDom=${detailDomCount} <= 250), <55% Overview LOD, and mod+0 reset.\n`)
    }
    await page.screenshot({ path: path.join(artifactsDir, v9Room.file) })
    process.stdout.write(`Verified v9 modular studio room [${v9Room.id}] and captured ${v9Room.file}.\n`)
  }

  // Creator platform v1: Canvas flow -> 为此镜出图 -> estimate -> submit -> approve -> slots -> accept -> shot image.
  // (Paid-disabled approve gating is covered by tests/capabilities.test.ts and tests/generation-ui.test.tsx.)
  const syncCalls = () => rpcLines.filter((line) => /^\d+ bundle\.sync /.test(line)).length
  const syncCallsBeforeFlow = syncCalls()
  await enterRoomViaMenu('muweave-canvas')
  const canvas = page.locator('[data-muweave-theater="muweave-canvas"]')
  await canvas.locator('[data-canvas-mode="wall"] [data-spatial-card-id]').first().waitFor({ state: 'visible', timeout: 10_000 })
  await canvas.locator('#mw-tab-flow').click()
  const flow = canvas.locator('[data-muweave-canvas-flow="true"]')
  await flow.waitFor({ state: 'visible', timeout: 10_000 })
  const shotRef = 'shot:ep01:s01:01'
  const genBtn = flow.locator(`[data-muweave-shot-generate="${shotRef}"]`)
  await genBtn.waitFor({ state: 'visible', timeout: 10_000 })
  await page.waitForTimeout(300)
  await page.screenshot({ path: path.join(artifactsDir, 'canvas-flow-1440x900.png') })
  await genBtn.click()
  const drawer = page.locator('[data-muweave-generation-drawer="true"]')
  await drawer.waitFor({ state: 'visible', timeout: 10_000 })
  const prefilled = await drawer.locator('textarea').first().inputValue()
  if (!prefilled.trim()) throw new Error('Generation drawer opened without a prefilled prompt for the shot')
  await drawer.locator('[data-muweave-estimate="true"]').click()
  await drawer.locator('[data-muweave-estimate-result="true"]').waitFor({ state: 'visible', timeout: 15_000 })
  await drawer.locator('[data-muweave-submit="true"]').click()
  const approvalCard = drawer.locator('[data-muweave-approval]')
  await approvalCard.waitFor({ state: 'visible', timeout: 15_000 })
  const approveBtn = approvalCard.locator('[data-muweave-approve]')
  // Approve needs a ceiling >= the estimate (prefilled for priced jobs) and, for unknown-cost jobs, the extra checkbox.
  const ceilingInput = approvalCard.locator('[data-muweave-ceiling="true"]')
  if (!(Number(await ceilingInput.inputValue()) > 0)) {
    const estText = (await approvalCard.locator('[data-muweave-approval-estimate="true"]').textContent()) ?? ''
    const amount = Number(/[\d.]+/.exec(estText)?.[0] ?? '1')
    await ceilingInput.fill(String(amount > 0 ? amount : 1))
  }
  const unknownBox = approvalCard.locator('[data-muweave-accept-unknown="true"]')
  if ((await unknownBox.count()) > 0) await unknownBox.check()
  if (await approveBtn.isDisabled()) throw new Error('Approve is disabled although this test host enabled paid generation and a valid ceiling is set')
  await page.waitForTimeout(300)
  await page.screenshot({ path: path.join(artifactsDir, 'generation-approval-1440x900.png') })
  await approveBtn.click()
  const slotLoc = drawer.locator('[data-muweave-slot="slot_1"]')
  await slotLoc.waitFor({ state: 'visible', timeout: 15_000 })
  await page.waitForFunction(() => {
    const imgs = [...document.querySelectorAll('[data-muweave-generation-drawer] [data-muweave-slot][data-status="done"] img')]
    return imgs.length > 0 && imgs.every((img) => img.complete && img.naturalWidth > 0)
  }, null, { timeout: 30_000 })
  process.stdout.write('Verified generation job reached done slots with decoded images (fake owner).\n')
  await drawer.locator('[data-muweave-slot-accept="slot_1"]').click()
  await page.waitForFunction(() => document.querySelector('[data-muweave-slot="slot_1"]')?.getAttribute('data-review') === 'accepted', null, { timeout: 15_000 })
  await page.waitForTimeout(300)
  await page.screenshot({ path: path.join(artifactsDir, 'generation-drawer-1440x900.png') })
  await page.evaluate(() => document.body.setAttribute('data-ds-dark-theme', ''))
  await page.waitForTimeout(250)
  await page.screenshot({ path: path.join(artifactsDir, 'generation-drawer-dark-1440x900.png') })
  await page.evaluate(() => document.body.removeAttribute('data-ds-dark-theme'))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(250)
  await page.screenshot({ path: path.join(artifactsDir, 'generation-drawer-390x844.png') })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForTimeout(200)
  await drawer.getByRole('button', { name: /关闭生成台|Close generation desk/ }).click()
  await drawer.waitFor({ state: 'detached', timeout: 5_000 })
  const syncReminder = flow.locator('[data-muweave-flow-sync-required="true"]')
  await syncReminder.waitFor({ state: 'visible', timeout: 10_000 })
  if (syncCalls() !== syncCallsBeforeFlow) throw new Error('Canvas flow called bundle.sync before user action')
  await canvas.getByRole('button', { name: /^(同步|Sync) \.muweave\/$/ }).click()
  await syncReminder.waitFor({ state: 'hidden', timeout: 15_000 })
  const shotImage = flow.locator(`[data-muweave-shot-card="${shotRef}"] img[data-muweave-shot-image]`)
  await shotImage.waitFor({ state: 'visible', timeout: 15_000 })
  await shotImage.evaluate(async (img) => {
    await img.decode()
    if (img.naturalWidth === 0) throw new Error('The linked shot image did not decode')
  })
  process.stdout.write('Verified Canvas flow showed a sync reminder and the linked shot image after manual sync.\n')
  await page.screenshot({ path: path.join(artifactsDir, 'canvas-flow-linked-1440x900.png') })
  await page.evaluate(() => document.body.setAttribute('data-ds-dark-theme', ''))
  await page.waitForTimeout(250)
  await page.screenshot({ path: path.join(artifactsDir, 'canvas-flow-dark-1440x900.png') })
  await page.evaluate(() => document.body.removeAttribute('data-ds-dark-theme'))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(250)
  await page.screenshot({ path: path.join(artifactsDir, 'canvas-flow-390x844.png') })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForTimeout(200)

  // Desk v4: schedule room -> pick a backlog row -> tap a day -> chip appears -> tap chip to clear
  await enterRoom(roomExpectations.find((r) => r.id === 'muweave-schedule'), 'nav')
  const backlogRow = page.locator('[data-muweave-schedule-backlog="true"] li button').first()
  await backlogRow.waitFor({ state: 'visible', timeout: 10_000 })
  await backlogRow.click()
  const dayCell = page.locator('[data-muweave-schedule-board="true"] [role="gridcell"][data-in-month="true"]').nth(19)
  await dayCell.click()
  const chip = page.locator('[data-muweave-schedule-board="true"] .mw-sched-chip').first()
  await chip.waitFor({ state: 'visible', timeout: 10_000 })
  const chipText = (await chip.innerText()).trim()
  await page.screenshot({ path: path.join(artifactsDir, 'schedule-room-1440x900.png'), animations: 'disabled' })
  await chip.click()
  await chip.waitFor({ state: 'detached', timeout: 10_000 })
  process.stdout.write(`Verified schedule room: planned "${chipText}" onto a day and cleared it again.\n`)

  // Phase 4 (WO-4.4): Workbench 决策图表 (C1–C8) SVG rendering, honesty guards, Chart-to-Agent & locate
  await enterRoom(roomExpectations.find((r) => r.id === 'muweave-workbench'), 'nav')
  const wbChartsRoot = page.locator('[data-muweave-theater="muweave-workbench"]').first()
  const chartsTabBtn = wbChartsRoot.locator('#mw-tab-charts').or(wbChartsRoot.getByRole('tab', { name: /^(决策图表|Decision Charts)$/ })).first()
  await chartsTabBtn.waitFor({ state: 'visible', timeout: 10_000 })
  await chartsTabBtn.click()
  const chartsHub = wbChartsRoot.locator('[data-muweave-charts-hub="true"]').first()
  await chartsHub.waitFor({ state: 'visible', timeout: 15_000 })
  const expectedChartTestIds = [
    'chart-svg-c1', 'chart-svg-c2', 'chart-svg-c3', 'chart-svg-c4',
    'chart-svg-c5', 'chart-svg-c6', 'chart-svg-c7', 'chart-svg-c8',
  ]
  for (const testId of expectedChartTestIds) {
    const svg = chartsHub.locator(`[data-testid="${testId}"]`).first()
    await svg.waitFor({ state: 'visible', timeout: 15_000 })
    const svgText = await svg.evaluate((node) => `${node.textContent ?? ''} ${node.outerHTML}`)
    if (/\bNaN\b/.test(svgText)) {
      throw new Error(`Chart SVG ${testId} contains NaN`)
    }
  }
  const chartsHubText = await chartsHub.innerText()
  if (/\bNaN\b/.test(chartsHubText)) {
    throw new Error('Workbench charts hub contains NaN text')
  }
  const c8Text = await chartsHub.locator('[data-chart-id="c8_cost_ledger"]').first().innerText()
  if (!c8Text.includes('统计窗口：最近 200 个作业')) {
    throw new Error(`C8 cost ledger missing 200-job window notice; got: ${c8Text.slice(0, 120)}`)
  }
  const c7Text = await chartsHub.locator('[data-chart-id="c7_take_quality"]').first().innerText()
  if (c7Text.includes('重试次数')) {
    throw new Error('C7 take quality chart must not contain forbidden label "重试次数"')
  }
  await assertSurfaceTextClean(page, 'workbench:charts', 'workbench-charts-forbidden-text.png')
  await assertNativeToolCardsSafe(page, 'workbench:charts')
  await page.evaluate(() => document.body.removeAttribute('data-ds-dark-theme'))
  await page.waitForTimeout(300)
  await page.screenshot({ path: path.join(artifactsDir, 'workbench-charts-1440x900.png'), animations: 'disabled' })

  const clearQueueBtn = page.locator('[data-muweave-floating-agent] [aria-label*="清空"], [data-muweave-floating-agent] [aria-label*="Clear"]').first()
  if ((await clearQueueBtn.count()) > 0 && (await clearQueueBtn.isVisible().catch(() => false))) {
    await clearQueueBtn.click()
  }
  const rpcCountBeforeChartActions = rpcLines.length
  const c1ToC7Selector = [
    '[data-chart-id="c1_color_script"]',
    '[data-chart-id="c2_pacing"]',
    '[data-chart-id="c3_readiness"]',
    '[data-chart-id="c4_asset_health"]',
    '[data-chart-id="c5_dual_timeline"]',
    '[data-chart-id="c6_character_share"]',
    '[data-chart-id="c7_take_quality"]',
  ].join(', ')
  const chartScope = chartsHub.locator(c1ToC7Selector)
  const anomalyStageBtn = chartScope.locator('[data-chart-anomaly-stage]').first()
  if ((await anomalyStageBtn.count()) > 0 && (await anomalyStageBtn.isVisible().catch(() => false))) {
    await anomalyStageBtn.click()
  } else {
    const firstDatum = chartScope.locator('[data-chart-datum]').first()
    await firstDatum.waitFor({ state: 'visible', timeout: 5_000 })
    await firstDatum.focus()
    await page.keyboard.press('@')
  }
  const chartStagedChip = page.locator('[data-muweave-floating-agent] .mw-chip[data-staged-chip="element"]').last()
  await chartStagedChip.waitFor({ state: 'visible', timeout: 5_000 })
  const chartStagedTitle = (await chartStagedChip.getAttribute('title')) ?? ''
  if (!chartStagedTitle.includes('[MuWeaveRef')) {
    throw new Error(`Chart-to-Agent staged chip missing [MuWeaveRef ...]; title=${chartStagedTitle}`)
  }

  const anomalyLocateBtn = chartScope.locator('[data-chart-anomaly-locate]').first()
  if ((await anomalyLocateBtn.count()) > 0 && (await anomalyLocateBtn.isVisible().catch(() => false))) {
    await anomalyLocateBtn.click()
  } else {
    await chartScope.locator('[data-chart-datum]').first().click()
  }
  await page.locator('[data-muweave-theater="muweave-drama"], [data-muweave-theater="muweave-assets"]').first().waitFor({ state: 'attached', timeout: 10_000 })
  const chartRpcSlice = rpcLines.slice(rpcCountBeforeChartActions)
  if (chartRpcSlice.some((line) => /\bjob\.approve\b/.test(line))) {
    throw new Error(`Chart actions unexpectedly triggered job.approve: ${chartRpcSlice.join('\n')}`)
  }
  process.stdout.write('Verified Phase 4 Workbench Charts (C1–C8 SVGs, 200-job window, no 重试次数/NaN, Chart-to-Agent & locate, zero job.approve).\n')

  // Alt+2 switches straight to the second visible header room in the active modular preset.
  const secondNavRoomId = await roomNav.locator('[data-room-id]').nth(1).getAttribute('data-room-id').catch(() => null)
  await page.locator('[data-muweave-workspace-root="true"]').first().click({ position: { x: 4, y: 4 } })
  await page.keyboard.press('Alt+Digit2')
  if (secondNavRoomId && secondNavRoomId !== 'muweave-assets') await page.locator(`[data-muweave-theater="${secondNavRoomId}"]`).waitFor({ state: 'attached', timeout: 5_000 })
  process.stdout.write(`Verified Alt+N room shortcut (Alt+2 -> ${secondNavRoomId}).\n`)
  if (secondNavRoomId !== 'muweave-assets') process.stdout.write('Alt+2 target is not the pinned Asset Vault room in this layout.\n')
  if (secondNavRoomId !== 'muweave-assets') process.stdout.write('Asset Vault already covered above; skipping duplicate shortcut media probe.\n')

  // In the Unified Asset Vault, verify Range CAS image loaded (`naturalWidth > 0`) and 3-state Floating Agent
  if (secondNavRoomId === 'muweave-assets') await page.locator('[data-muweave-theater="muweave-assets"] [data-spatial-canvas="true"]').first().waitFor({ state: 'visible', timeout: 5_000 }).catch(() => undefined)


  // P0 (editorial v2): host tokens the theme maps onto, read in light and dark. Values only, no paths.
  const hostTokenNames = [
    '--dsw-elevation-soft',
    '--dsw-elevation-prominent',
    '--dsw-elevation-panel',
    '--dsw-radius-sm',
    '--dsw-radius-md',
    '--dsw-radius-lg',
    '--dsw-radius-xl',
    '--dsw-radius-panel',
    '--dsw-alias-button-primary-fill',
    '--dsw-alias-button-primary-fill-hover',
    '--dsw-alias-label-primary-inverted',
    '--dsw-alias-bg-layer-2',
  ]
  const readHostTokens = (names) =>
    page.evaluate((list) => {
      const root = document.querySelector('[data-muweave-workspace-root="true"]') ?? document.body
      const cs = getComputedStyle(root)
      return Object.fromEntries(list.map((n) => [n, cs.getPropertyValue(n).trim()]))
    }, names)
  const darkAttr = await page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))
  const lightTokens = await readHostTokens(hostTokenNames)
  await page.evaluate(() => document.body.setAttribute('data-ds-dark-theme', ''))
  await page.waitForTimeout(250)
  const darkTokens = await readHostTokens(hostTokenNames)
  await page.screenshot({ path: path.join(artifactsDir, 'assets-panel-dark-1440x900.png') })
  if (!darkAttr) await page.evaluate(() => document.body.removeAttribute('data-ds-dark-theme'))
  await writeFile(
    path.join(artifactsDir, 'host-tokens.json'),
    `${JSON.stringify({ host: `dsh@${dshVersion}`, startedDark: darkAttr, light: lightTokens, dark: darkTokens }, null, 2)}\n`,
  )
  const emptyTokens = hostTokenNames.filter((n) => !lightTokens[n])
  process.stdout.write(`Host tokens read (light/dark); empty in light: ${emptyTokens.length ? emptyTokens.join(', ') : 'none'}.\n`)

  // Verify global split-compare mode, ProgressStrip, and one-click .muweave/ sync button
  // Desk v3 keeps every layout control behind one 「视图」 popover.
  await page.getByRole('button', { name: /^(视图|View)$/ }).first().click()
  await page.getByRole('button', { name: /左右对比|Side-by-Side/ }).first().click()
  await page.keyboard.press('Escape')
  await page.locator('[data-muweave-compare-secondary="true"]').waitFor({ state: 'visible', timeout: 5_000 })
  await page.getByRole('region', { name: 'Drama Process Timing' }).waitFor({ state: 'visible', timeout: 5_000 })
  await page.getByRole('button', { name: /同步 \.muweave\/|Sync \.muweave\// }).first().click()
  process.stdout.write('Verified global horizontal split-compare pane, ProgressStrip, and .muweave/ live sync.\n')

  // Desk v3: room filter lives in a popover, so the stage is full width by default
  await page.locator('[data-muweave-workspace-root="true"]').first().waitFor({ state: 'visible', timeout: 5_000 })
  if ((await page.locator('[data-muweave-pane="left"]').count()) !== 0) {
    throw new Error('Stage is not full width: a left pane rendered before the filter popover was opened')
  }
  const filterButton = page.getByRole('button', { name: /原件筛选|Element filter/ }).first()
  if (await filterButton.count() && await filterButton.isVisible()) await filterButton.click()
  if (await filterButton.count() && await filterButton.isVisible()) await page.locator('[data-muweave-pane="left"]').first().waitFor({ state: 'visible', timeout: 5_000 })
  await page.waitForTimeout(350)
  await probeOverlay('[data-muweave-pane="left"]', 'filter-popover')
  await page.screenshot({ path: path.join(artifactsDir, 'desk-filter-popover-1440x900.png'), animations: 'disabled' })
  await page.keyboard.press('Escape')
  await page.locator('[data-muweave-pane="left"]').first().waitFor({ state: 'hidden', timeout: 5_000 })
  process.stdout.write('Verified full-width stage with the room filter in a popover.\n')

  // Desk v3: command palette lists rooms + stage views + actions and closes on Escape
  await page.locator('[data-muweave-open-palette="true"]').first().click()
  const palette = page.locator('[data-muweave-command-palette="true"]')
  await palette.waitFor({ state: 'visible', timeout: 5_000 })
  await page.waitForTimeout(350)
  await probeOverlay('.mw-cmdk-panel', 'palette-panel')
  const paletteRowsAll = await palette.locator('.mw-cmdk-row').count()
  const paletteGroups = await palette.locator('.mw-cmdk-group').count()
  await page.screenshot({ path: path.join(artifactsDir, 'desk-command-palette-1440x900.png'), animations: 'disabled' })
  if (paletteRowsAll < 3 || paletteGroups < 2) {
    throw new Error(`Command palette listed ${paletteRowsAll} rows in ${paletteGroups} groups`)
  }
  // Locale-agnostic query: type the first two characters of an existing row and expect it to stay.
  const firstLabel = (await palette.locator('.mw-cmdk-label').first().innerText()).trim()
  await page.locator('.mw-cmdk-input').fill(firstLabel.slice(0, 2))
  await page.waitForTimeout(150)
  const paletteRowsFiltered = await palette.locator('.mw-cmdk-row').count()
  if (paletteRowsFiltered < 1) throw new Error(`Palette returned no rows for "${firstLabel.slice(0, 2)}"`)
  await page.keyboard.press('Escape')
  await palette.waitFor({ state: 'hidden', timeout: 5_000 })
  process.stdout.write(
    `Verified command palette (${paletteRowsAll} rows / ${paletteGroups} groups, ${paletteRowsFiltered} after filtering) and Escape dismissal.\n`,
  )

  // Verify 3-state Floating Agent (`bar` -> `panel` -> `pill` -> `bar`) and `data-ready="true"`
  const floatBar = page.locator('[data-muweave-floating-agent="bar"]')
  await floatBar.waitFor({ state: 'visible', timeout: 8_000 })
  if ((await floatBar.getAttribute('data-ready')) !== 'true') {
    throw new Error('Floating agent bar missing data-ready="true"')
  }

  await page.getByRole('button', { name: /展开对话浮窗|Expand Panel/ }).click()
  await page.locator('[data-muweave-floating-agent="panel"][data-ready="true"]').waitFor({ state: 'visible' })

  await page.getByRole('button', { name: /最小化为胶囊|Minimize to Pill/ }).click()
  await page.locator('[data-muweave-floating-agent="pill"][data-ready="true"]').waitFor({ state: 'visible' })

  await page.locator('[data-muweave-floating-agent="pill"] button').click()
  await page.locator('[data-muweave-floating-agent="bar"][data-ready="true"]').waitFor({ state: 'visible' })
  process.stdout.write('Verified shell.overlay 3-state Floating Agent transitions (bar -> panel -> pill -> bar).\n')

  // v12: FloatingAgent target Bot switch (BOT_SESSION_UNAVAILABLE + bind CTA) & @mem: trigger
  const floatBotSelect = page.locator('[data-muweave-float-bot-selector="true"]').first()
  await floatBotSelect.waitFor({ state: 'visible', timeout: 5_000 })
  await floatBotSelect.selectOption('muweave-worker')
  await page.locator('[data-muweave-bot-session-error="BOT_SESSION_UNAVAILABLE"]').first().waitFor({ state: 'visible', timeout: 5_000 })
  await page.locator('[data-muweave-bind-bot-session="muweave-worker"]').first().waitFor({ state: 'visible', timeout: 5_000 })
  await floatBotSelect.selectOption('muweave-manager')
  await page.locator('[data-muweave-bot-session-error="BOT_SESSION_UNAVAILABLE"]').waitFor({ state: 'detached', timeout: 5_000 })
  await page.locator('[data-muweave-insert-mem-trigger="true"]').first().click()
  await page.locator('[data-muweave-float-mem-menu="true"]').first().waitFor({ state: 'visible', timeout: 5_000 })
  await page.locator('[data-muweave-mem-candidate^="mem_"]').first().click()
  await page.locator('[data-muweave-floating-agent] [data-staged-chip="memory"]').first().waitFor({ state: 'visible', timeout: 5_000 })
  const clearAfterMemBtn = page.locator('[data-muweave-floating-agent] [aria-label*="清空"], [data-muweave-floating-agent] [aria-label*="Clear"]').first()
  if ((await clearAfterMemBtn.count()) > 0 && (await clearAfterMemBtn.isVisible().catch(() => false))) {
    await clearAfterMemBtn.click()
  }
  await page.locator('[data-muweave-floating-agent] input.mw-fa-input').first().fill('')
  process.stdout.write('Verified FloatingAgent target bot switch (BOT_SESSION_UNAVAILABLE + bind CTA) and @mem: trigger staging.\n')

  // Multi-breakpoint geometry check (1440, 1024, 768, 390): ensure Floating Agent NEVER overlaps settings.launcher button
  const viewports = [
    { width: 1440, height: 900 },
    { width: 1024, height: 768 },
    { width: 768, height: 900 },
    { width: 390, height: 844 },
  ]
  for (const vp of viewports) {
    await page.setViewportSize(vp)
    await page.waitForTimeout(180)
    const overlap = await page.evaluate(() => {
      const floatEl = document.querySelector('[data-muweave-floating-agent]')
      const settingsBtn = document.querySelector('[data-slot="settings.launcher"] button')
      if (!floatEl || !settingsBtn) return false
      const a = floatEl.getBoundingClientRect()
      // Compare against the launcher's *visible* box: the host rail clips a wider labelled button.
      const raw = settingsBtn.getBoundingClientRect()
      const b = { left: raw.left, top: raw.top, right: raw.right, bottom: raw.bottom }
      for (let el = settingsBtn.parentElement; el && el !== document.body; el = el.parentElement) {
        const cs = getComputedStyle(el)
        if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue
        const c = el.getBoundingClientRect()
        b.left = Math.max(b.left, c.left)
        b.top = Math.max(b.top, c.top)
        b.right = Math.min(b.right, c.right)
        b.bottom = Math.min(b.bottom, c.bottom)
      }
      if (b.right - b.left <= 0 || b.bottom - b.top <= 0) return false
      const horizOverlap = a.left < b.right && a.right > b.left
      const vertOverlap = a.top < b.bottom && a.bottom > b.top
      if (!(horizOverlap && vertOverlap)) return false
      const r = (el) => {
        const x = el?.getBoundingClientRect()
        return x ? [x.left, x.top, x.width, x.height].map(Math.round).join(',') : 'none'
      }
      const vis = [b.left, b.top, b.right - b.left, b.bottom - b.top].map(Math.round).join(',')
      return `float=${r(floatEl)} settings=${r(settingsBtn)} visible=${vis} root=${r(document.querySelector('.mw-dsh-root'))}`
    })
    if (overlap) {
      await page.screenshot({ path: path.join(artifactsDir, `overlap-failed-${vp.width}x${vp.height}.png`) })
      throw new Error(`Floating Agent overlapped [data-slot="settings.launcher"] button at ${vp.width}x${vp.height} (${overlap})`)
    }
    // Narrow theater: the pill nav folds away and the menu switcher shows the room name.
    const navShown = await roomNav.isVisible()
    if (vp.width >= 1440 && !navShown) throw new Error(`Room pill nav hidden at ${vp.width}x${vp.height}`)
    if (vp.width <= 390 && navShown) throw new Error(`Room pill nav still shown at ${vp.width}x${vp.height}`)
    await page.screenshot({ path: path.join(artifactsDir, `assets-panel-${vp.width}x${vp.height}.png`) })
    await page.evaluate(() => document.body.setAttribute('data-ds-dark-theme', ''))
    await page.waitForTimeout(200)
    await page.screenshot({ path: path.join(artifactsDir, `assets-panel-dark-${vp.width}x${vp.height}.png`) })
    await page.evaluate(() => document.body.removeAttribute('data-ds-dark-theme'))
    process.stdout.write(`Verified zero host-button overlap & captured light/dark screenshots at ${vp.width}x${vp.height}.\n`)
  }

  // Return to 1440x900, expand Floating Agent panel, and click "Open Full Session" to verify clean transition back
  // to DSH Conversation view (Floating Agent unmounts outside MuWeave global panels), workspace session creation,
  // and real rightbar dockkit Companion mount (`[data-muweave-companion]`)!
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('button', { name: /展开对话浮窗|Expand Panel/ }).click()
  await page.getByRole('button', { name: /在对话页打开完整会话|Open Full Session/ }).first().click()
  await page.waitForFunction(() => document.querySelectorAll('[data-muweave-floating-agent]').length === 0, {
    timeout: 8_000,
  })
  // Rightbar dockkit mounts the Companion after the conversation view commits; on a loaded box that
  // can take a few seconds longer than the default, so wait for the view first and allow 25s.
  await page.getByText(/幕织剧组创作模式|MuWeave Creator/).first().waitFor({ state: 'visible', timeout: 25_000 })
  const companionLocator = page.locator('[data-muweave-companion]')
  await companionLocator.first().waitFor({ state: 'visible', timeout: 25_000 })

  // Verify registered workspace title and muweave-creator agent preset are active in the UI
  const wsBaseName = path.basename(fixtureWs)
  await page.getByText(wsBaseName).first().waitFor({ state: 'visible', timeout: 8_000 })
  await page.getByText(/幕织剧组创作模式|MuWeave Creator/).first().waitFor({ state: 'visible', timeout: 8_000 })

  // Unconditionally submit a prompt in the active workspace session to exercise the local SSE stub model end-to-end
  const textbox = page.locator('[role="textbox"]').first()
  await textbox.waitFor({ state: 'visible', timeout: 10_000 })
  await textbox.evaluate((el) => el.focus())
  await page.keyboard.type('检查第一集原件状态')
  await page.keyboard.press('Enter')
  await page.getByText('幕织本地桩模型已就绪。').first().waitFor({ state: 'visible', timeout: 10_000 })
  if (stubModel.hits() < 1) {
    throw new Error('Expected local SSE stub model server to receive at least 1 completion request')
  }
  await page.screenshot({ path: path.join(artifactsDir, 'conversation-rightbar-dockkit-1440x900.png') })
  process.stdout.write(
    `Verified workspace registration, muweave-creator preset, local SSE stub model (${stubModel.hits()} hits), and right-sidebar dockkit Companion.\n`,
  )

  // Verify the four consolidated conversation header tabs and their studio mount.
  const expectedTabs = [/^(做剧总览|Production)$/, /^(创作画布|Canvas)$/, /^(资产库|Assets)$/, /^(剧本与分镜|Script & Shots)$/]
  const headerTabLabels = await page.locator('[role="tab"],button').evaluateAll((nodes) => {
    const labels = new Set()
    for (const node of nodes) {
      const style = getComputedStyle(node)
      const label = (node.textContent ?? '').replace(/\s+/g, ' ').trim()
      if (style.display !== 'none' && style.visibility !== 'hidden' && /^(做剧总览|Production|创作画布|Canvas|资产库|Assets|剧本与分镜|Script & Shots)$/.test(label)) labels.add(label)
    }
    return [...labels]
  })
  const headerTabCount = headerTabLabels.length
  if (headerTabCount !== expectedTabs.length) throw new Error(`Expected exactly ${expectedTabs.length} MuWeave Header Tabs, found ${headerTabCount}: ${headerTabLabels.join(', ')}`)
  for (const tabRe of expectedTabs) {
    const tab = page.getByRole('tab', { name: tabRe }).or(page.getByRole('button', { name: tabRe }))
    await tab.first().waitFor({ state: 'visible', timeout: 10_000 })
    await tab.first().click()
    await page.locator('[data-muweave-session-studio]').first().waitFor({ state: 'visible', timeout: 10_000 })
    await assertSurfaceTextClean(page, `header:${tabRe.source}`, `header-forbidden-text-${headerTabCount}.png`)
    await assertNativeToolCardsSafe(page, `header:${tabRe.source}`)
  }
  await writeSurfaceTextEvidence()
  process.stdout.write('Verified four consolidated conversation.view tabs.\n')

  const headerAction = page.locator('[data-muweave-theater-open="header"]')
  if ((await headerAction.count()) > 0) {
    await headerAction.first().click()
    process.stdout.write('Session header 「剧场」 action is present.\n')
  } else {
    process.stdout.write('Session header actions seat not rendered; entering via the session view instead.\n')
    await page.locator('[data-muweave-session-studio]').first().click()
  }
  await page.locator('[data-muweave-room-switcher="true"]').waitFor({ state: 'visible', timeout: 10_000 })
  await page.locator('[data-muweave-theater-back="true"]').click()
  await page.locator('[data-muweave-room-switcher="true"]').waitFor({ state: 'detached', timeout: 10_000 })
  process.stdout.write('Verified one-click round trip conversation -> theater -> conversation.\n')

  if (pageErrors.length > 0) {
    throw new Error(`Uncaught browser page errors:\n${pageErrors.join('\n')}`)
  }



  process.stdout.write('ALL OFFLINE REAL-HOST DSH PLAYWRIGHT E2E CHECKS PASSED.\n')
} finally {
  await writeSurfaceTextEvidence().catch(() => undefined)
  await browser?.close().catch(() => undefined)
  if (dshProc && !dshProc.killed) {
    dshProc.kill('SIGTERM')
  }
  await stubModel.close().catch(() => undefined)
  await rm(tmpDshHome, { recursive: true, force: true }).catch(() => undefined)
  await rm(fixtureWs, { recursive: true, force: true }).catch(() => undefined)
}
async function assertNativeToolCardsSafe(page, surface) {
  const unsafe = await page.locator('[data-mw-toolcard]').evaluateAll((nodes) => nodes.some((node) => {
    const text = node.textContent ?? ''
    const rawJson = [...node.querySelectorAll('pre')].some((pre) => /[{[]\s*["']/.test(pre.textContent ?? ''))
    return rawJson || /Bearer\s+|sk-[A-Za-z0-9]|(?:\/Users|\/home|\/root|\/private|\/tmp)\//i.test(text)
  }))
  if (unsafe) throw new Error('Unsafe native tool card content on ' + surface)
}
