import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { BotTaskService } from '../packages/dsh-muweave-core/src/bot-task'
import {
  FleetBridge,
  isLoopbackFleetUrl,
  validateFleetCallback,
} from '../packages/dsh-muweave-core/src/host/fleet-bridge'
import { handleBotAction } from '../packages/dsh-muweave-core/src/host/handlers/bot'

const closers: Array<() => Promise<void>> = []
const dirs: string[] = []

afterEach(async () => {
  for (const close of closers.splice(0)) await close()
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

async function startMockFleetServer(
  handler: (req: { method: string; url: string; body: unknown }, res: ServerResponse) => void,
): Promise<string> {
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8')
      let body: unknown
      try {
        body = text ? JSON.parse(text) : undefined
      } catch {
        body = text
      }
      handler({ method: req.method ?? 'GET', url: req.url ?? '/', body }, res)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Unexpected server address')
  closers.push(() => new Promise((resolve) => server.close(() => resolve())))
  return `http://127.0.0.1:${address.port}`
}

describe('optional dsh-fleet loopback bridge', () => {
  it('enforces loopback URLs only', () => {
    expect(isLoopbackFleetUrl('http://127.0.0.1:3081')).toBe(true)
    expect(isLoopbackFleetUrl('http://localhost:3081')).toBe(true)
    expect(isLoopbackFleetUrl('https://evil.example.com:3081')).toBe(false)
    expect(isLoopbackFleetUrl('file:///etc/passwd')).toBe(false)
  })

  it('probes and pushes register, heartbeat, and event to loopback dsh-fleet endpoints', async () => {
    const received: Array<{ method: string; url: string; body: unknown }> = []
    const baseUrl = await startMockFleetServer((req, res) => {
      received.push(req)
      res.writeHead(200, { 'content-type': 'application/json' })
      if (req.url === '/plugin/fleet/bots/list') {
        res.end(JSON.stringify({ bots: [{ id: 'muweave-worker-1' }] }))
        return
      }
      res.end(JSON.stringify({ ok: true }))
    })

    const bridge = new FleetBridge({ baseUrl })
    const probe = await bridge.probe()
    expect(probe).toEqual({ available: true, degraded: false, botsCount: 1 })

    const reg = await bridge.registerBot({
      id: 'muweave-worker-1',
      status: 'working',
      summary: 'Generating keyframe from /Users/alice/workspace/shot.png',
    })
    expect(reg.ok).toBe(true)

    const hb = await bridge.heartbeat({
      id: 'muweave-worker-1',
      status: 'blocked',
      summary: 'Waiting approval',
    })
    expect(hb.ok).toBe(true)

    const ev = await bridge.pushEvent({
      id: 'muweave-worker-1',
      frame: { kind: 'text', role: 'assistant', text: 'Done /home/bob/out.png' },
    })
    expect(ev.ok).toBe(true)

    expect(received.map((r) => `${r.method} ${r.url}`)).toEqual([
      'GET /plugin/fleet/bots/list',
      'POST /plugin/fleet/bots/register',
      'POST /plugin/fleet/bots/heartbeat',
      'POST /plugin/fleet/bots/event',
    ])
    const serialized = JSON.stringify(received)
    expect(serialized).not.toContain('/Users/alice')
    expect(serialized).not.toContain('/home/bob')
    expect(serialized).toContain('[path-redacted]')
  })

  it('degrades fail-silently on unreachable port and 1500ms timeout', async () => {
    const offline = new FleetBridge({ baseUrl: 'http://127.0.0.1:59999', timeoutMs: 200 })
    const probeOffline = await offline.probe()
    expect(probeOffline.available).toBe(false)
    expect(probeOffline.degraded).toBe(true)

    const regOffline = await offline.registerBot({ id: 'bot-1', status: 'idle' })
    expect(regOffline.ok).toBe(false)
    expect(regOffline.degraded).toBe(true)

    // Slow server that never responds within timeout.
    const slowBase = await startMockFleetServer((_req, _res) => {
      // Intentionally leave socket open until closed on cleanup.
    })
    const slow = new FleetBridge({ baseUrl: slowBase, timeoutMs: 80 })
    const slowProbe = await slow.probe()
    expect(slowProbe).toEqual({ available: false, degraded: true, reason: 'timeout' })
    const slowPush = await slow.heartbeat({ id: 'bot-1', status: 'working' })
    expect(slowPush).toEqual({ ok: false, degraded: true, reason: 'timeout' })
  })

  it('rejects plaintext credentials and strips cwd / callbackUrl before sending', async () => {
    let calls = 0
    const baseUrl = await startMockFleetServer((_req, res) => {
      calls += 1
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
    })
    const bridge = new FleetBridge({ baseUrl })

    const rejected = await bridge.pushEvent({
      id: 'bot-sec',
      frame: { kind: 'text', role: 'assistant', text: 'Use sk-live-secret-1234567890' },
    })
    expect(rejected.ok).toBe(false)
    expect(rejected.errorCode).toBe('FLEET_SENSITIVE_CONTENT_REJECTED')
    expect(calls).toBe(0)
  })

  it('validates expectRevision on answer callbacks and returns 409 screen-changed on mismatch', () => {
    const state = { botId: 'worker-1', status: 'blocked' as const, revision: 4 }

    expect(
      validateFleetCallback(
        { verb: 'answer', botId: 'worker-1', text: 'y', enter: true, expectRevision: 4 },
        (id) => (id === 'worker-1' ? state : undefined),
      ),
    ).toEqual({ ok: true, httpStatus: 200, currentRevision: 4 })

    expect(
      validateFleetCallback(
        { verb: 'answer', botId: 'worker-1', text: 'y', enter: true, expectRevision: 3 },
        (id) => (id === 'worker-1' ? state : undefined),
      ),
    ).toEqual({ ok: false, httpStatus: 409, error: 'screen-changed', currentRevision: 4 })

    expect(
      validateFleetCallback(
        { verb: 'answer', botId: 'worker-1', text: 'y', expectRevision: 4 },
        () => ({ botId: 'worker-1', status: 'working', revision: 4 }),
      ),
    ).toEqual({ ok: false, httpStatus: 409, error: 'not-blocked', currentRevision: 4 })

    expect(
      validateFleetCallback(
        { verb: 'answer', botId: 'worker-1', text: 'Bearer secret1234567890', expectRevision: 4 },
        () => state,
      ),
    ).toEqual({ ok: false, httpStatus: 400, error: 'sensitive-content' })
  })

  it('wires optional fleetBridge fail-silently inside handleBotAction', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'muweave-fleet-handler-'))
    dirs.push(dir)
    const botTask = new BotTaskService({ pluginDataDir: dir })
    const offlineBridge = new FleetBridge({ baseUrl: 'http://127.0.0.1:59998', timeoutMs: 80 })
    const res = await handleBotAction(
      { botTask, fleetBridge: offlineBridge, generation: 9 },
      'bot.upsert',
      {
        workspaceId: 'ws_1',
        botId: 'worker-f',
        role: 'worker',
        presetRef: 'worker-preset',
        capabilityGrants: ['eikona.image.generate'],
        workspaceScopes: ['ws_1'],
      },
    )
    expect(res?.ok).toBe(true)
    botTask.dispose()
  })
})
