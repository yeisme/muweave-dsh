import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import net from 'node:net'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { CreatorHostService, MUWEAVE_MEDIA_PATH } from '@yeisme/dsh-muweave-core'
import { containsHostPath, findPlaintextCredential } from '@yeisme/muweave-bundle'

const goBin = process.env.MUWEAVE_BIN?.trim() || path.join(homedir(), '.yeisme', 'bin', 'muweave')
const goldenBundleDir = '/tmp/muweave-golden-90s/.muweave'
const canRunLive = existsSync(goBin) && existsSync(path.join(goldenBundleDir, 'project.json'))

const cleanupFns: Array<() => Promise<void> | void> = []

afterEach(async () => {
  while (cleanupFns.length) {
    await cleanupFns.pop()?.()
  }
})

async function freeLoopbackPort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address() as net.AddressInfo
      srv.close(() => resolve(addr.port))
    })
  })
}

async function waitForGoServe(baseUrl: string): Promise<void> {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/project`)
      if (res.ok) return
    } catch {
      // keep polling until listener ready
    }
    await new Promise((r) => setTimeout(r, 80))
  }
  throw new Error(`Timed out waiting for Go muweave serve at ${baseUrl}`)
}

describe('Zero-Mock Golden-90s Live Go Kernel Integration', () => {
  it.skipIf(!canRunLive)('integrates live muweave serve: closure.status, assistant turns + SSE, inbox gates, taste toggle, 403 spend guard, media 304, and honest offline', async () => {
    const ws = await mkdtemp(path.join(tmpdir(), 'mw-golden-copy-'))
    const pd = await mkdtemp(path.join(tmpdir(), 'mw-golden-pd-'))
    cleanupFns.push(() => rm(ws, { recursive: true, force: true }))
    cleanupFns.push(() => rm(pd, { recursive: true, force: true }))

    await cp(goldenBundleDir, path.join(ws, '.muweave'), { recursive: true })

    // Prepare 1 candidate taste rule & 1 unlocked bible entry in isolated temp copy so P1/P2 inbox surfaces them.
    const tasteFile = path.join(ws, '.muweave', 'taste_rules.json')
    const tasteRows = JSON.parse(await readFile(tasteFile, 'utf8')) as Array<{ id: string; status: string }>
    expect(tasteRows.length).toBeGreaterThan(0)
    const targetRuleId = tasteRows[0]!.id
    tasteRows[0]!.status = 'candidate'
    await writeFile(tasteFile, JSON.stringify(tasteRows, null, 2))

    const port = await freeLoopbackPort()
    const baseUrl = `http://127.0.0.1:${port}`
    let child: ChildProcess | null = spawn(goBin, ['serve', '--addr', `127.0.0.1:${port}`, '--project-dir', ws], {
      stdio: 'ignore',
    })
    cleanupFns.push(async () => {
      if (child && !child.killed) {
        child.kill('SIGTERM')
        await new Promise((r) => setTimeout(r, 150))
        child = null
      }
    })

    await waitForGoServe(baseUrl)

    const service = new CreatorHostService({
      defaultWorkspaceDir: ws,
      pluginDataDir: pd,
      goKernelBaseUrl: baseUrl,
      studioBaseUrl: baseUrl,
      goBinPath: goBin,
      enableGoKernelInTest: true,
    })
    cleanupFns.push(() => service.dispose())

    // 1. Live closure.status reads real golden project without second TS state machine
    const statusRes = await service.handleRpcAction('closure.status', {})
    expect(statusRes.ok).toBe(true)
    if (!statusRes.ok) return
    const snap = statusRes.data as {
      available: boolean
      status: string
      project?: { project_id?: string; title?: string; stage?: string }
      bibleLocked: number
      bibleTotal: number
      candidateTasteRules: Array<{ id: string }>
      activeTasteRules: Array<{ id: string }>
    }
    expect(snap.available).toBe(true)
    expect(snap.status).toBe('ready')
    expect(snap.project?.title).toBe('雨夜回声')
    expect(snap.bibleLocked).toBe(4)
    expect(snap.bibleTotal).toBe(4)
    expect(snap.candidateTasteRules.some((r) => r.id === targetRuleId)).toBe(true)

    // 2. Live inbox.list surfaces P2 candidate taste rule and Go kernel summary
    const inboxRes = await service.handleRpcAction('inbox.list', {})
    expect(inboxRes.ok).toBe(true)
    if (!inboxRes.ok) return
    const inboxData = inboxRes.data as {
      items: Array<{ kind: string; tasteRuleId?: string; studioUrl?: string }>
      goKernel?: { status: string; bibleLocked: number; bibleTotal: number }
    }
    expect(inboxData.goKernel?.status).toBe('ready')
    expect(inboxData.items.some((it) => it.kind === 'go_taste_candidate' && it.tasteRuleId === targetRuleId)).toBe(true)

    // 3. Attach upstream SSE relay and execute a real Producer Agent turn
    service.goEventRelay.poll(0, 10)
    await new Promise((r) => setTimeout(r, 150))

    const turnRes = await service.handleRpcAction('closure.assistant.turn', {
      message: '检查当前第2集镜头状态',
      route: '#/app/storyboard',
    })
    expect(turnRes.ok).toBe(true)
    if (!turnRes.ok) return
    const turnPayload = turnRes.data as {
      sessionId: string
      turn: {
        content: string
        trace?: Array<{ sub_role: string; label: string }>
        pending_actions?: Array<{ label: string; studioUrl?: string }>
      }
    }
    expect(turnPayload.turn.content.length).toBeGreaterThan(0)
    expect((turnPayload.turn.trace ?? []).length).toBeGreaterThan(0)
    expect(containsHostPath(JSON.stringify(turnPayload))).toBe(false)
    expect(findPlaintextCredential(JSON.stringify(turnPayload))).toBeUndefined()

    // Verify SSE relay received real assistant.step / assistant.turn_done from live Go kernel
    let ssePolled = service.goEventRelay.poll(0, 50)
    for (let i = 0; i < 15 && !ssePolled.events.some((e) => e.type === 'assistant.turn_done'); i++) {
      await new Promise((r) => setTimeout(r, 80))
      ssePolled = service.goEventRelay.poll(0, 50)
    }
    expect(ssePolled.events.some((e) => e.type === 'assistant.step')).toBe(true)
    expect(ssePolled.events.some((e) => e.type === 'assistant.turn_done')).toBe(true)

    // 4. Same-origin HTTP closure.taste_rule.toggle activates candidate rule cleanly in temp copy
    const rpc = service.createRpcFetchHandler()
    const toggleHttp = await rpc({
      method: 'POST',
      headers: { get: (k) => (k === 'sec-fetch-site' ? 'same-origin' : null) },
      text: async () => JSON.stringify({ action: 'closure.taste_rule.toggle', payload: { id: targetRuleId, status: 'active' } }),
    })
    expect(toggleHttp.status).toBe(200)
    const toggleJson = (await toggleHttp.json()) as { ok: boolean; data?: { rule?: { id: string; status: string } } }
    expect(toggleJson).toMatchObject({ ok: true, data: { rule: { id: targetRuleId, status: 'active' } } })

    // 5. Spend approval without human header or non-same-origin returns 403 APPROVAL_REQUIRED
    const blockedSpend = await rpc({
      method: 'POST',
      headers: { get: (k) => (k === 'sec-fetch-site' ? 'same-origin' : null) },
      text: async () => JSON.stringify({ action: 'closure.spend.approve', payload: { approvalId: 'appr_1882152ba562' } }),
    })
    expect(blockedSpend.status).toBe(403)

    // 6. Media thumbnail passthrough returns 200 with ETag and 304 on If-None-Match
    const mediaHandler = service.createMediaFetchHandler()
    const thumbRes = await mediaHandler({
      method: 'GET',
      url: `http://127.0.0.1${MUWEAVE_MEDIA_PATH}?source=go-kernel&rel=bible/char_888822b8.png&w=360&fmt=webp`,
      headers: { get: (k) => (k === 'sec-fetch-site' ? 'same-origin' : null) },
      text: async () => '',
    })
    expect(thumbRes.status).toBe(200)
    const etag = thumbRes.headers.get('etag')
    expect(etag).toBeTruthy()
    await thumbRes.arrayBuffer()

    const cachedRes = await mediaHandler({
      method: 'GET',
      url: `http://127.0.0.1${MUWEAVE_MEDIA_PATH}?source=go-kernel&rel=bible/char_888822b8.png&w=360&fmt=webp`,
      headers: {
        get: (k) => (k === 'sec-fetch-site' ? 'same-origin' : k === 'if-none-match' ? etag : null),
      },
      text: async () => '',
    })
    expect(cachedRes.status).toBe(304)

    // 7. Stopping live Go serve transitions closure.status honestly to offline (zero mock)
    child.kill('SIGTERM')
    await new Promise((r) => setTimeout(r, 200))
    child = null

    const offlineStatus = await service.handleRpcAction('closure.status', {})
    expect(offlineStatus.ok).toBe(true)
    if (offlineStatus.ok) {
      expect(offlineStatus.data).toMatchObject({ available: false, status: 'offline' })
    }
  })
})
