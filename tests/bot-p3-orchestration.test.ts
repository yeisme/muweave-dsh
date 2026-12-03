import { afterEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { CliRunner } from '@yeisme/muweave-bundle'
import { CreatorHostService, isMuweaveRpcAction } from '@yeisme/dsh-muweave-core'
import {
  BOT_TASK_RPC_ACTIONS,
  BotTaskService,
  routingLabelOfTaskStatus,
  type HandoffBriefV1,
  type InboxListResultV1,
  type TaskRecordV1,
} from '../packages/dsh-muweave-core/src/bot-task'
import { computeSubtreeBudget } from '../packages/dsh-muweave-core/src/capabilities/settings'
import type { JobRecordV1 } from '../packages/dsh-muweave-core/src/capability-protocol'

const dirs: string[] = []
const services: Array<{ dispose(): void }> = []

afterEach(async () => {
  for (const s of services.splice(0)) s.dispose()
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true })
})

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

function makeRunner(options: {
  onGenerate?: (args: string[]) => { exitCode: number; stdout: string; stderr: string }
  onStatus?: (args: string[]) => { exitCode: number; stdout: string; stderr: string }
} = {}): CliRunner {
  return async (bin, args) => {
    const a = [...args]
    if (a[0] === '--version') return { exitCode: 0, stdout: `${bin} 1.0.0`, stderr: '' }
    if (a[0] === 'generate' && a.includes('--dry-run')) {
      return { exitCode: 0, stdout: JSON.stringify({ data: { estimated_usd: 0.4 } }), stderr: '' }
    }
    if (a[0] === 'generate') {
      return options.onGenerate
        ? options.onGenerate(a)
        : { exitCode: 0, stdout: JSON.stringify({ data: { run_id: a[a.indexOf('--run-id') + 1] } }), stderr: '' }
    }
    if (a[0] === 'status') {
      return options.onStatus
        ? options.onStatus(a)
        : { exitCode: 0, stdout: JSON.stringify({ data: { status: 'running' } }), stderr: '' }
    }
    return { exitCode: 1, stdout: '', stderr: 'not mocked' }
  }
}

async function makeHost(runner = makeRunner()): Promise<{
  host: CreatorHostService
  wsDir: string
  pluginDataDir: string
  workspaceId: string
}> {
  const wsDir = await makeTempDir('muweave-p3-host-')
  const pluginDataDir = path.join(wsDir, 'plugin-data')
  await mkdir(pluginDataDir, { recursive: true })
  await writeFile(path.join(pluginDataDir, 'settings.v1.json'), JSON.stringify({ paidEnabled: true }))
  const host = new CreatorHostService({ defaultWorkspaceDir: wsDir, pluginDataDir, runner })
  services.push(host)
  const wsRes = await host.handleRpcAction('workspace.list', {})
  if (!wsRes.ok) throw new Error('workspace.list failed')
  const workspaceId = (wsRes.data as { workspaces: Array<{ workspaceId: string }> }).workspaces[0]!.workspaceId
  return { host, wsDir, pluginDataDir, workspaceId }
}

function errCode(res: unknown): string {
  return (res as { ok: false; error: { code: string } }).error.code
}

describe('P3 orchestration, inbox, delegation budget, handoff, and circuit breaker', () => {
  it('registers the 5 new actions and routing labels cleanly', () => {
    for (const action of ['bot.upsert', 'bot.circuit', 'task.reconcile', 'task.handoff', 'inbox.list']) {
      expect(BOT_TASK_RPC_ACTIONS).toContain(action)
      expect(isMuweaveRpcAction(action)).toBe(true)
    }
    expect(routingLabelOfTaskStatus('waiting_approval')).toBe('needs_approval')
    expect(routingLabelOfTaskStatus('waiting_for_human')).toBe('needs_info')
    expect(routingLabelOfTaskStatus('orphaned')).toBe('needs_reconcile')
    expect(routingLabelOfTaskStatus('stale')).toBe('needs_reconcile')
    expect(routingLabelOfTaskStatus('running')).toBe('auto_working')
    expect(routingLabelOfTaskStatus('succeeded')).toBe('done')
  })

  it('validates bot.upsert grants, budgetEnvelope, roster limits (1 manager + max 6 workers), and backward compatibility', async () => {
    const dataDir = await makeTempDir('muweave-p3-roster-')
    // Legacy v1 file without upserts or circuit fields loads cleanly.
    await writeFile(
      path.join(dataDir, 'bots.v1.json'),
      JSON.stringify({
        schema: 'muweave.bots.v1',
        bots: [
          {
            botId: 'muweave-manager',
            role: 'manager',
            presetRef: 'muweave-creator',
            capabilityGrants: ['eikona.image.generate'],
            ownerScopes: [],
            workspaceScopes: ['*'],
            budgetEnvelope: { unit: 'none' },
            state: 'active',
            revision: 1,
          },
        ],
        pauses: {},
      }),
    )

    const svc = new BotTaskService({ pluginDataDir: dataDir })
    services.push(svc)

    // Reject job.approve in capabilityGrants.
    const forbidden = await svc.handle('bot.upsert', {
      workspaceId: 'ws_1',
      botId: 'bad-worker',
      role: 'worker',
      presetRef: 'worker-preset',
      capabilityGrants: ['eikona.image.generate', 'job.approve'],
      workspaceScopes: ['ws_1'],
      budgetEnvelope: { unit: 'usd', amount: 2 },
    })
    expect(forbidden.ok).toBe(false)
    expect(errCode(forbidden)).toBe('BOT_CAPABILITY_FORBIDDEN')

    // Reject empty grants on worker and invalid budgetEnvelope.
    const emptyGrants = await svc.handle('bot.upsert', {
      workspaceId: 'ws_1',
      botId: 'w0',
      role: 'worker',
      presetRef: 'worker-preset',
      capabilityGrants: [],
      workspaceScopes: ['ws_1'],
    })
    expect(errCode(emptyGrants)).toBe('muweave/invalid_grants')

    const badBudget = await svc.handle('bot.upsert', {
      workspaceId: 'ws_1',
      botId: 'w0',
      role: 'worker',
      presetRef: 'worker-preset',
      capabilityGrants: ['eikona.image.generate'],
      workspaceScopes: ['ws_1'],
      budgetEnvelope: { unit: 'usd' },
    })
    expect(errCode(badBudget)).toBe('muweave/invalid_budget_envelope')

    // Reject second manager.
    const secondMgr = await svc.handle('bot.upsert', {
      botId: 'mgr-2',
      role: 'manager',
      presetRef: 'muweave-creator',
      capabilityGrants: ['eikona.image.generate'],
      workspaceScopes: ['*'],
    })
    expect(errCode(secondMgr)).toBe('BOT_ROSTER_LIMIT')

    // Create 6 workers including a read_only worker; 7th worker is rejected.
    for (let i = 1; i <= 6; i += 1) {
      const res = await svc.handle('bot.upsert', {
        workspaceId: 'ws_1',
        botId: `worker-${i}`,
        role: 'worker',
        presetRef: 'worker-preset',
        capabilityGrants: ['eikona.image.generate'],
        workspaceScopes: ['ws_1'],
        budgetEnvelope: { unit: 'usd', amount: 5 },
        state: i === 6 ? 'read_only' : 'active',
        idempotencyKey: `upsert-${i}`,
      })
      expect(res.ok).toBe(true)
    }

    const seventh = await svc.handle('bot.upsert', {
      workspaceId: 'ws_1',
      botId: 'worker-7',
      role: 'worker',
      presetRef: 'worker-preset',
      capabilityGrants: ['eikona.image.generate'],
      workspaceScopes: ['ws_1'],
      budgetEnvelope: { unit: 'none' },
    })
    expect(errCode(seventh)).toBe('BOT_ROSTER_LIMIT')

    // Update worker-1 with expectedRevision CAS.
    const conflict = await svc.handle('bot.upsert', {
      workspaceId: 'ws_1',
      botId: 'worker-1',
      role: 'worker',
      presetRef: 'worker-preset-v2',
      capabilityGrants: ['eikona.image.generate'],
      workspaceScopes: ['ws_1'],
      expectedRevision: 99,
    })
    expect(errCode(conflict)).toBe('muweave/revision_conflict')

    const updated = await svc.handle('bot.upsert', {
      workspaceId: 'ws_1',
      botId: 'worker-1',
      role: 'worker',
      presetRef: 'worker-preset-v2',
      capabilityGrants: ['eikona.image.generate'],
      workspaceScopes: ['ws_1'],
      expectedRevision: 1,
    })
    expect(updated.ok).toBe(true)
    expect((updated as { ok: true; data: { bot: { revision: number; presetRef: string }; created: boolean } }).data).toMatchObject({
      created: false,
      bot: { presetRef: 'worker-preset-v2', revision: 2 },
    })
  })

  it('bot.circuit opens after 3 consecutive failures and requires expectedRevision to reset', async () => {
    const dataDir = await makeTempDir('muweave-p3-circuit-')
    const svc = new BotTaskService({ pluginDataDir: dataDir })
    services.push(svc)

    await svc.handle('bot.upsert', {
      workspaceId: 'ws_1',
      botId: 'worker-cb',
      role: 'worker',
      presetRef: 'worker-preset',
      capabilityGrants: ['eikona.image.generate'],
      workspaceScopes: ['ws_1'],
    })

    const f1 = await svc.handle('bot.circuit', { workspaceId: 'ws_1', botId: 'worker-cb', action: 'record_failure', errorCode: 'E_NET' })
    const f2 = await svc.handle('bot.circuit', { workspaceId: 'ws_1', botId: 'worker-cb', action: 'record_failure', errorCode: 'E_NET' })
    expect((f1 as { ok: true; data: { opened: boolean } }).data.opened).toBe(false)
    expect((f2 as { ok: true; data: { opened: boolean } }).data.opened).toBe(false)

    // Success before threshold resets failure streak.
    const okBeforeOpen = await svc.handle('bot.circuit', { workspaceId: 'ws_1', botId: 'worker-cb', action: 'record_success' })
    expect((okBeforeOpen as { ok: true; data: { bot: { consecutiveFailures?: number } } }).data.bot.consecutiveFailures).toBeUndefined()

    // 3 consecutive failures open the circuit.
    await svc.handle('bot.circuit', { workspaceId: 'ws_1', botId: 'worker-cb', action: 'record_failure', errorCode: 'E_1' })
    await svc.handle('bot.circuit', { workspaceId: 'ws_1', botId: 'worker-cb', action: 'record_failure', errorCode: 'E_2' })
    const f3 = await svc.handle('bot.circuit', { workspaceId: 'ws_1', botId: 'worker-cb', action: 'record_failure', errorCode: 'E_3' })
    expect(f3.ok).toBe(true)
    const openedBot = (f3 as { ok: true; data: { bot: { state: string; revision: number }; opened: boolean } }).data
    expect(openedBot.opened).toBe(true)
    expect(openedBot.bot.state).toBe('circuit_open')

    // Circuit open blocks pause, session bind, and record_success.
    expect(errCode(await svc.handle('bot.pause', { workspaceId: 'ws_1', botId: 'worker-cb', paused: false }))).toBe('BOT_CIRCUIT_OPEN')
    expect(errCode(await svc.handle('bot.session.bind', { workspaceId: 'ws_1', botId: 'worker-cb', sessionRef: 'sess-1' }))).toBe('BOT_SESSION_UNAVAILABLE')
    expect(errCode(await svc.handle('bot.circuit', { workspaceId: 'ws_1', botId: 'worker-cb', action: 'record_success' }))).toBe('BOT_CIRCUIT_OPEN')

    // Reset rejects stale revision and succeeds with exact expectedRevision.
    expect(
      errCode(await svc.handle('bot.circuit', { workspaceId: 'ws_1', botId: 'worker-cb', action: 'reset', expectedRevision: openedBot.bot.revision - 1 })),
    ).toBe('muweave/revision_conflict')

    const reset = await svc.handle('bot.circuit', {
      workspaceId: 'ws_1',
      botId: 'worker-cb',
      action: 'reset',
      expectedRevision: openedBot.bot.revision,
    })
    expect(reset.ok).toBe(true)
    expect((reset as { ok: true; data: { bot: { state: string }; reset: boolean } }).data).toMatchObject({
      reset: true,
      bot: { state: 'active' },
    })

    const events = await svc.handle('event.list', {})
    expect(events.ok).toBe(true)
    const evNames = ((events as { ok: true; data: { events: Array<{ event: string }> } }).data.events).map((e) => e.event)
    expect(evNames).toContain('bot.circuit_opened')
    expect(evNames).toContain('bot.circuit_reset')
  })

  it('cascade cancel cancels queued/waiting_approval jobs and marks running jobs reconcile_required', async () => {
    const { host, workspaceId } = await makeHost()
    const rootRes = await host.handleRpcAction('task.create', {
      workspaceId,
      goal: 'Cascade test task',
      idempotencyKey: 'cascade-root',
    })
    if (!rootRes.ok) throw new Error('task.create failed')
    const taskId = (rootRes.data as { task: TaskRecordV1 }).task.taskId

    const makeJob = async (key: string) => {
      const est = await host.handleRpcAction('capability.estimate', {
        workspaceId,
        capabilityId: 'eikona.image.generate',
        input: { prompt: `scene ${key}` },
        slots: 1,
      })
      if (!est.ok) throw new Error('estimate failed')
      const estimateId = (est.data as { estimate: { estimateId: string } }).estimate.estimateId
      const req = await host.handleRpcAction('job.request', {
        workspaceId,
        estimateId,
        idempotencyKey: key,
        requestedBy: 'agent',
        requester: { taskId, botId: 'worker-1' },
      })
      if (!req.ok) throw new Error('job.request failed')
      return (req.data as { job: JobRecordV1 }).job
    }

    const waitingJob = await makeJob('j-wait')
    const queuedJob = await makeJob('j-queued')
    const runningJob = await makeJob('j-run')

    // Approve runningJob so it enters running; manually mark queuedJob as queued in engine.
    const apRun = await host.handleRpcAction('job.approve', { jobId: runningJob.jobId, ceiling: { unit: 'usd', amount: 0.5 } })
    expect(apRun.ok).toBe(true)
    const engine = (host as unknown as {
      capabilities: {
        engine: {
          require(id: string): JobRecordV1
          markReconcileRequired(id: string, code?: string): Promise<JobRecordV1>
        }
      }
    }).capabilities.engine
    engine.require(queuedJob.jobId).status = 'queued'

    const cancelRes = await host.handleRpcAction('task.cancel', { taskId })
    expect(cancelRes.ok).toBe(true)
    const cancelData = (cancelRes as { ok: true; data: { cancelledJobIds: string[] } }).data
    expect(cancelData.cancelledJobIds).toContain(waitingJob.jobId)
    expect(cancelData.cancelledJobIds).toContain(queuedJob.jobId)
    expect(cancelData.cancelledJobIds).not.toContain(runningJob.jobId)

    expect(engine.require(waitingJob.jobId).status).toBe('cancelled')
    expect(engine.require(queuedJob.jobId).status).toBe('cancelled')
    expect(engine.require(runningJob.jobId).status).toBe('reconcile_required')
    expect(engine.require(runningJob.jobId).nextAction).toBe('reconcile')
  })

  it('marks stale running tasks after STALE_TASK_MS and reconciles without auto-retry', async () => {
    let ownerPolled = 0
    let ownerDone = false
    const generateCalls: string[][] = []
    const runner = makeRunner({
      onGenerate: (args) => {
        generateCalls.push(args)
        return { exitCode: 0, stdout: JSON.stringify({ data: { run_id: args[args.indexOf('--run-id') + 1] } }), stderr: '' }
      },
      onStatus: () => {
        ownerPolled += 1
        return ownerDone
          ? { exitCode: 0, stdout: JSON.stringify({ data: { status: 'failed' } }), stderr: '' }
          : { exitCode: 0, stdout: JSON.stringify({ data: { status: 'running' } }), stderr: '' }
      },
    })

    const { host, pluginDataDir, workspaceId } = await makeHost(runner)
    const tRes = await host.handleRpcAction('task.create', {
      workspaceId,
      goal: 'Long render job',
      idempotencyKey: 'stale-1',
    })
    if (!tRes.ok) throw new Error('task.create failed')
    const taskId = (tRes.data as { task: TaskRecordV1 }).task.taskId

    // Request + approve a job linked to taskId, then simulate reconcile_required job and stale task.
    const est = await host.handleRpcAction('capability.estimate', {
      workspaceId,
      capabilityId: 'eikona.image.generate',
      input: { prompt: 'stale shot' },
      slots: 1,
    })
    if (!est.ok) throw new Error('estimate failed')
    const req = await host.handleRpcAction('job.request', {
      workspaceId,
      estimateId: (est.data as { estimate: { estimateId: string } }).estimate.estimateId,
      idempotencyKey: 'stale-job-1',
      requestedBy: 'agent',
      requester: { taskId },
    })
    if (!req.ok) throw new Error('job.request failed')
    const jobId = (req.data as { job: JobRecordV1 }).job.jobId
    await host.handleRpcAction('job.approve', { jobId, ceiling: { unit: 'usd', amount: 0.5 } })
    const genCountAfterApprove = generateCalls.length

    const engine = (host as unknown as {
      capabilities: {
        engine: {
          require(id: string): JobRecordV1
          markReconcileRequired(id: string, code?: string): Promise<JobRecordV1>
        }
      }
    }).capabilities.engine
    await engine.markReconcileRequired(jobId, 'OWNER_STATUS_UNKNOWN')

    // Mark task running with old updatedAt (> 2h) directly inside TaskLedger.
    const botTask = (host as unknown as { botTask: BotTaskService }).botTask
    const tasksMap = (botTask.tasks as unknown as { tasks: Map<string, TaskRecordV1> }).tasks
    const rec = tasksMap.get(taskId)!
    rec.status = 'running'
    rec.updatedAt = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString()

    // task.list sweeps and marks it stale.
    const listed = await host.handleRpcAction('task.list', { workspaceId })
    expect(listed.ok).toBe(true)
    expect((listed as { ok: true; data: { tasks: TaskRecordV1[]; staleCount: number } }).data.staleCount).toBe(1)
    expect((listed as { ok: true; data: { tasks: TaskRecordV1[] } }).data.tasks[0]!.status).toBe('stale')

    // First reconcile pass verifies linked job (polls status), sees unresolved running job, NEVER auto-retries.
    const rec1 = await host.handleRpcAction('task.reconcile', { taskId })
    expect(rec1.ok).toBe(true)
    const rec1Data = (rec1 as { ok: true; data: { hasUnresolvedJobs: boolean; followUpTask?: TaskRecordV1; linkedJobs: Array<{ currentStatus: string }> } }).data
    expect(ownerPolled).toBe(1)
    expect(rec1Data.hasUnresolvedJobs).toBe(true)
    expect(rec1Data.followUpTask).toBeUndefined()
    expect(generateCalls.length).toBe(genCountAfterApprove)

    // Explicit confirmFollowUp is blocked while job is still unresolved.
    await engine.markReconcileRequired(jobId, 'OWNER_STATUS_UNKNOWN')
    const blockedFollowUp = await host.handleRpcAction('task.reconcile', {
      taskId,
      confirmFollowUp: true,
      idempotencyKey: 'follow-up-1',
    })
    expect(errCode(blockedFollowUp)).toBe('RECONCILE_JOBS_UNRESOLVED')

    // Once owner reports terminal status, confirmFollowUp creates one idempotent follow-up task.
    ownerDone = true
    await engine.markReconcileRequired(jobId, 'OWNER_STATUS_UNKNOWN')
    const confirmed = await host.handleRpcAction('task.reconcile', {
      taskId,
      confirmFollowUp: true,
      idempotencyKey: 'follow-up-1',
    })
    expect(confirmed.ok).toBe(true)
    const followUp = (confirmed as { ok: true; data: { task: TaskRecordV1; followUpTask?: TaskRecordV1 } }).data
    expect(followUp.followUpTask).toBeDefined()
    expect(followUp.followUpTask?.reconciledFromTaskId).toBe(taskId)
    expect(followUp.task.status).toBe('cancelled')

    // Replaying confirmFollowUp with same idempotencyKey returns the exact same followUpTask.
    const replay = await host.handleRpcAction('task.reconcile', {
      taskId,
      confirmFollowUp: true,
      idempotencyKey: 'follow-up-1',
    })
    expect(replay.ok).toBe(true)
    expect((replay as { ok: true; data: { followUpTask?: TaskRecordV1 } }).data.followUpTask?.taskId).toBe(followUp.followUpTask?.taskId)
    expect(generateCalls.length).toBe(genCountAfterApprove)
    expect(pluginDataDir).toBeTruthy()
  })

  it('enforces computeSubtreeBudget (cross-day, unit-separated), DELEGATION_BUDGET_EXCEEDED, and blocks bot job.approve', async () => {
    const jobFixtures: JobRecordV1[] = [
      {
        jobId: 'j1',
        workspaceId: 'ws_1',
        capabilityId: 'eikona.image.generate',
        owner: 'eikona',
        kind: 'image',
        title: 'Day 1 USD',
        promptDigest: 'sha256:1',
        requestedBy: 'agent',
        requester: { taskId: 't_root' },
        status: 'completed',
        estimate: { unit: 'usd', amount: 0.4 },
        approvedCeiling: { unit: 'usd', amount: 0.5 },
        actualCost: { unit: 'usd', amount: 0.45 },
        idempotencyKey: 'k1',
        slots: [],
        createdAt: '2026-11-01T10:00:00.000Z',
        updatedAt: '2026-11-01T10:01:00.000Z',
        approvedAt: '2026-11-01T10:00:05.000Z',
        nextAction: 'none',
      },
      {
        jobId: 'j2',
        workspaceId: 'ws_1',
        capabilityId: 'scaena.video.generate',
        owner: 'scaena',
        kind: 'video',
        title: 'Day 2 Credits',
        promptDigest: 'sha256:2',
        requestedBy: 'agent',
        requester: { taskId: 't_child' },
        status: 'completed',
        estimate: { unit: 'credits', amount: 10 },
        approvedCeiling: { unit: 'credits', amount: 12 },
        actualCost: { unit: 'credits', amount: 10 },
        idempotencyKey: 'k2',
        slots: [],
        createdAt: '2026-11-28T10:00:00.000Z',
        updatedAt: '2026-11-28T10:01:00.000Z',
        approvedAt: '2026-11-28T10:00:05.000Z',
        nextAction: 'none',
      },
    ]
    const subtree = computeSubtreeBudget(jobFixtures, ['t_root', 't_child'])
    expect(subtree.lines).toEqual([
      { unit: 'usd', committed: 0, spent: 0.45, pending: 0, total: 0.45 },
      { unit: 'credits', committed: 0, spent: 10, pending: 0, total: 10 },
    ])

    const { host, workspaceId } = await makeHost()
    const rootRes = await host.handleRpcAction('task.create', {
      workspaceId,
      goal: 'Budget root',
      idempotencyKey: 'b-root',
      budgetCeiling: { unit: 'usd', amount: 0.5 },
    })
    if (!rootRes.ok) throw new Error('root create failed')
    const rootTaskId = (rootRes.data as { task: TaskRecordV1 }).task.taskId

    const childRes = await host.handleRpcAction('task.create', {
      workspaceId,
      parentTaskRef: rootTaskId,
      goal: 'Budget child',
      idempotencyKey: 'b-child',
    })
    if (!childRes.ok) throw new Error('child create failed')
    const childTaskId = (childRes.data as { task: TaskRecordV1 }).task.taskId

    // First request (0.4 USD <= 0.5 USD) succeeds.
    const est1 = await host.handleRpcAction('capability.estimate', {
      workspaceId,
      capabilityId: 'eikona.image.generate',
      input: { prompt: 'shot 1' },
      slots: 1,
    })
    if (!est1.ok) throw new Error('est1 failed')
    const req1 = await host.handleRpcAction('job.request', {
      workspaceId,
      estimateId: (est1.data as { estimate: { estimateId: string } }).estimate.estimateId,
      idempotencyKey: 'req-1',
      requestedBy: 'agent',
      requester: { taskId: childTaskId, botId: 'worker-1' },
    })
    expect(req1.ok).toBe(true)

    // Replay with same idempotencyKey still succeeds.
    const replay1 = await host.handleRpcAction('job.request', {
      workspaceId,
      estimateId: (est1.data as { estimate: { estimateId: string } }).estimate.estimateId,
      idempotencyKey: 'req-1',
      requestedBy: 'agent',
      requester: { taskId: childTaskId, botId: 'worker-1' },
    })
    expect(replay1.ok).toBe(true)

    // Second request (0.4 + 0.4 = 0.8 USD > 0.5 USD ancestor ceiling) fails with DELEGATION_BUDGET_EXCEEDED.
    const est2 = await host.handleRpcAction('capability.estimate', {
      workspaceId,
      capabilityId: 'eikona.image.generate',
      input: { prompt: 'shot 2' },
      slots: 1,
    })
    if (!est2.ok) throw new Error('est2 failed')
    const req2 = await host.handleRpcAction('job.request', {
      workspaceId,
      estimateId: (est2.data as { estimate: { estimateId: string } }).estimate.estimateId,
      idempotencyKey: 'req-2',
      requestedBy: 'agent',
      requester: { taskId: childTaskId, botId: 'worker-1' },
    })
    expect(req2.ok).toBe(false)
    expect(errCode(req2)).toBe('DELEGATION_BUDGET_EXCEEDED')

    // Bots can NEVER invoke job.approve.
    const job1Id = (req1 as { ok: true; data: { job: JobRecordV1 } }).data.job.jobId
    const botApprove = await host.handleRpcAction('job.approve', {
      jobId: job1Id,
      ceiling: { unit: 'usd', amount: 0.45 },
      requestedBy: 'agent',
      requester: { botId: 'worker-1' },
    })
    expect(errCode(botApprove)).toBe('APPROVAL_REQUIRED')
  })

  it('task.handoff validates permission intersection and emits redacted HandoffBriefV1 + event', async () => {
    const { host, workspaceId } = await makeHost()

    await host.handleRpcAction('bot.upsert', {
      workspaceId,
      botId: 'muweave-manager',
      role: 'manager',
      presetRef: 'muweave-creator',
      capabilityGrants: ['eikona.image.generate', 'shots.read'],
      workspaceScopes: ['*'],
      expectedRevision: 1,
    })
    await host.handleRpcAction('bot.upsert', {
      workspaceId,
      botId: 'worker-a',
      role: 'worker',
      presetRef: 'worker-preset',
      capabilityGrants: ['eikona.image.generate', 'shots.read'],
      workspaceScopes: [workspaceId],
    })
    await host.handleRpcAction('bot.upsert', {
      workspaceId,
      botId: 'worker-b',
      role: 'worker',
      presetRef: 'worker-preset',
      capabilityGrants: ['eikona.image.generate'],
      workspaceScopes: [workspaceId],
    })
    await host.handleRpcAction('bot.upsert', {
      workspaceId,
      botId: 'worker-disjoint',
      role: 'worker',
      presetRef: 'worker-preset',
      capabilityGrants: ['auctra.script.read'],
      workspaceScopes: [workspaceId],
    })

    const delegated = await host.handleRpcAction('task.delegate', {
      workspaceId,
      goal: 'Generate shot 1',
      assignedBy: { botId: 'muweave-manager' },
      assignedToBotId: 'worker-a',
      idempotencyKey: 'handoff-task-1',
      budgetCeiling: { unit: 'usd', amount: 1.5 },
    })
    if (!delegated.ok) throw new Error('delegate failed')
    const taskId = (delegated.data as { task: TaskRecordV1 }).task.taskId

    // Disjoint grants rejected.
    const badHandoff = await host.handleRpcAction('task.handoff', {
      taskId,
      workspaceId,
      toBotId: 'worker-disjoint',
      summary: 'Need help',
    })
    expect(errCode(badHandoff)).toBe('BOT_CAPABILITY_NOT_GRANTED')

    // Valid handoff redacts host paths & credentials, computes remainingBudget, and writes task.handed_off event.
    const okHandoff = await host.handleRpcAction('task.handoff', {
      taskId,
      workspaceId,
      toBotId: 'worker-b',
      summary: 'Completed /Users/alice/secret/shot.png with key sk-abc1234567890xyz',
      completedCheckpoints: ['Generated /Users/alice/draft.png'],
      refs: ['muweave://element/eikona/el_1'],
      openQuestions: ['Should we keep Bearer token1234567890?'],
      requiredCapabilities: ['eikona.image.generate'],
      idempotencyKey: 'handoff-op-1',
    })
    expect(okHandoff.ok).toBe(true)
    const handoffData = (okHandoff as { ok: true; data: { task: TaskRecordV1; handoffBrief: HandoffBriefV1 } }).data
    expect(handoffData.task.assignedTo?.botId).toBe('worker-b')
    expect(handoffData.handoffBrief.summary).not.toContain('/Users/alice')
    expect(handoffData.handoffBrief.summary).not.toContain('sk-abc1234567890xyz')
    expect(handoffData.handoffBrief.summary).toContain('[path-redacted]')
    expect(handoffData.handoffBrief.summary).toContain('[credential-redacted]')
    expect(handoffData.handoffBrief.completedCheckpoints[0]).toContain('[path-redacted]')
    expect(handoffData.handoffBrief.openQuestions[0]).toContain('[credential-redacted]')
    expect(handoffData.handoffBrief.remainingBudget).toEqual({
      unit: 'usd',
      ceiling: 1.5,
      committed: 0,
      spent: 0,
      remaining: 1.5,
    })

    const traceRes = await host.handleRpcAction('task.trace', { taskId })
    expect(traceRes.ok).toBe(true)
    const evList = (traceRes as { ok: true; data: { events: Array<{ event: string }> } }).data.events
    expect(evList.some((e) => e.event === 'task.handed_off')).toBe(true)
  })

  it('inbox.list aggregates P1->P4 items in priority order and supports snoozeUntil & label filters', async () => {
    const { host, workspaceId } = await makeHost()

    // P1: waiting_approval job
    const est = await host.handleRpcAction('capability.estimate', {
      workspaceId,
      capabilityId: 'eikona.image.generate',
      input: { prompt: 'inbox shot' },
      slots: 1,
    })
    if (!est.ok) throw new Error('estimate failed')
    const req = await host.handleRpcAction('job.request', {
      workspaceId,
      estimateId: (est.data as { estimate: { estimateId: string } }).estimate.estimateId,
      idempotencyKey: 'inbox-job-1',
      requestedBy: 'agent',
    })
    if (!req.ok) throw new Error('job.request failed')

    // P2: waiting_for_human task, P3: orphaned task
    const tInfoRes = await host.handleRpcAction('task.create', {
      workspaceId,
      goal: 'Need user choice on palette',
      idempotencyKey: 'inbox-info-1',
    })
    const tOrphanRes = await host.handleRpcAction('task.create', {
      workspaceId,
      goal: 'Orphaned task',
      idempotencyKey: 'inbox-orphan-1',
    })
    if (!tInfoRes.ok || !tOrphanRes.ok) throw new Error('task.create failed')
    const tInfoId = (tInfoRes.data as { task: TaskRecordV1 }).task.taskId
    const tOrphanId = (tOrphanRes.data as { task: TaskRecordV1 }).task.taskId

    const botTask = (host as unknown as { botTask: BotTaskService }).botTask
    const tasksMap = (botTask.tasks as unknown as { tasks: Map<string, TaskRecordV1> }).tasks
    tasksMap.get(tInfoId)!.status = 'waiting_for_human'
    tasksMap.get(tOrphanId)!.status = 'orphaned'

    // P4: circuit_open bot
    await host.handleRpcAction('bot.upsert', {
      workspaceId,
      botId: 'worker-inbox',
      role: 'worker',
      presetRef: 'worker-preset',
      capabilityGrants: ['eikona.image.generate'],
      workspaceScopes: [workspaceId],
    })
    await host.handleRpcAction('bot.circuit', { workspaceId, botId: 'worker-inbox', action: 'open', errorCode: 'E_FAIL' })

    const now = '2026-12-01T10:00:00.000Z'
    const allRes = await host.handleRpcAction('inbox.list', { workspaceId, now })
    expect(allRes.ok).toBe(true)
    const inbox = (allRes as { ok: true; data: InboxListResultV1 }).data
    expect(inbox.counts).toEqual({ total: 4, approval: 1, info: 1, reconcile: 1, circuit: 1, snoozed: 0 })
    expect(inbox.items.map((item) => item.priority)).toEqual([1, 2, 3, 4])
    expect(inbox.items.map((item) => item.kind)).toEqual(['job_approval', 'task_info', 'task_reconcile', 'bot_circuit'])

    // Label filter
    const infoOnly = await host.handleRpcAction('inbox.list', { workspaceId, label: 'needs_info', now })
    expect((infoOnly as { ok: true; data: InboxListResultV1 }).data.items).toHaveLength(1)
    expect((infoOnly as { ok: true; data: InboxListResultV1 }).data.items[0]!.taskId).toBe(tInfoId)

    // Snooze P2 item until 11:00 -> hidden at 10:00, visible again at 12:00.
    const snoozed = await host.handleRpcAction('inbox.list', {
      workspaceId,
      snoozeItem: { itemId: `task:${tInfoId}`, snoozeUntil: '2026-12-01T11:00:00.000Z' },
      now,
    })
    const snoozedData = (snoozed as { ok: true; data: InboxListResultV1 }).data
    expect(snoozedData.counts).toMatchObject({ total: 3, snoozed: 1 })
    expect(snoozedData.items.some((i) => i.taskId === tInfoId)).toBe(false)

    const afterExpiry = await host.handleRpcAction('inbox.list', {
      workspaceId,
      now: '2026-12-01T12:00:00.000Z',
    })
    expect((afterExpiry as { ok: true; data: InboxListResultV1 }).data.counts.total).toBe(4)

    // Clear snooze explicitly.
    const cleared = await host.handleRpcAction('inbox.list', {
      workspaceId,
      snoozeItem: { itemId: `task:${tInfoId}`, snoozeUntil: null },
      now,
    })
    expect((cleared as { ok: true; data: InboxListResultV1 }).data.counts).toMatchObject({ total: 4, snoozed: 0 })
    expect(await readFile(path.join((botTask as unknown as { deps: { pluginDataDir: string } }).deps.pluginDataDir, 'inbox-snoozes.v1.json'), 'utf8')).toBeTruthy()
  })
})
