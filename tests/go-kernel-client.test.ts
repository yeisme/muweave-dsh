import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  CreatorHostService,
  GoKernelConfigError,
  GoKernelEventRelay,
  GoKernelHttpClient,
  MUWEAVE_EVENTS_PATH,
  parseGoCapabilities,
  parseGoProjectsResponse,
  isGoClosureEventType,
  validateIncomingRpcBody,
  parseGoSession,
  parseGoTurn,
  resolveGoKernelBaseUrl,
} from '@yeisme/dsh-muweave-core'
import {
  getGoClosureEventsSnapshot,
  resetGoClosureEventsForTest,
  subscribeGoClosureEvents,
  type MuweaveRpcClient,
} from '@yeisme/dsh-muweave-core/client'
import { containsHostPath, findPlaintextCredential } from '@yeisme/muweave-bundle'
import { BATCH_QUERY_ALLOWLIST } from '../packages/dsh-muweave-core/src/agent-context/types'

const tempDirs: string[] = []
const services: CreatorHostService[] = []

afterEach(async () => {
  while (services.length) services.pop()?.dispose()
  while (tempDirs.length) {
    const dir = tempDirs.pop()!
    await rm(dir, { recursive: true, force: true })
  }
})

describe('GoKernelHttpClient, 7e038cd wire schema, SSE relay & 403/409 gates', () => {
  it('reads only the loopback directory and returns allowlisted, redacted project summaries', async () => {
    const project = {
      project_id: 'p1', title: 'Demo /Users/alice/demo', stage: 'camera_video', revision: 2, episode_number: 1,
      active: false, updated_at: '2026-12-01', shot_count: 0, bible_count: 4, confirmed_minor: 0,
      budget_limit_minor: 2500, currency: 'CNY', provider_payload: { prompt: 'private' },
      dir: '/Users/alice/demo', path: 'a', project_dir: 'b', workspace_path: 'c', media_root: 'd',
    }
    const fetchImpl = vi.fn(async () => Response.json({ active_project_id: 'p1', projects: [
      project, { project_id: '/Users/alice/unsafe' }, { project_id: 'C:\\test\\unsafe' },
      { project_id: 'p2', title: 'Other Bearer test_token_12345678', active: true },
    ] }))
    const client = new GoKernelHttpClient({ baseUrl: 'http://localhost:4396', fetchImpl })
    const result = await client.listProjects()
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith('http://localhost:4396/api/v1/projects', expect.objectContaining({ method: 'GET', redirect: 'manual' }))
    expect(result).toEqual({ status: 'ready', available: true, studioBaseUrl: client.studioBaseUrl, active_project_id: 'p1', projects: [
      { project_id: 'p1', title: 'Demo [path-redacted]', stage: 'camera_video', revision: 2, episode_number: 1,
        active: true, updated_at: '2026-12-01', shot_count: 0, bible_count: 4, confirmed_minor: 0, budget_limit_minor: 2500, currency: 'CNY' },
      { project_id: 'p2', title: expect.stringContaining('redacted'), active: false },
    ] })
    expect(containsHostPath(result)).toBe(false)
    expect(findPlaintextCredential(result)).toBeUndefined()
  })

  it('supports legacy arrays, items, nullable projects and absent or conflicting active flags', () => {
    const row = { project_id: 'a', active: true }
    for (const raw of [[row], { items: [row] }]) {
      expect(parseGoProjectsResponse(raw)).toEqual({ active_project_id: 'a', projects: [{ ...row, title: 'a' }] })
    }
    for (const raw of [[], { items: [] }, { projects: null }]) {
      expect(parseGoProjectsResponse(raw)).toEqual({ active_project_id: null, projects: [] })
    }
    for (const raw of [{ active_project_id: '/private/tmp/secret', projects: [row] }, [row, { ...row, project_id: 'b' }]]) {
      const result = parseGoProjectsResponse(raw)
      expect(result?.active_project_id).toBeNull()
      expect(result?.projects.some((p) => p.active)).toBe(false)
    }
  })

  it.each([404, 503, 302, 'invalid JSON', 'invalid shape', 'invalid rows', 'offline', 'timeout'])('degrades honestly for %s', async (failure) => {
    const client = new GoKernelHttpClient({ timeoutMs: 10, fetchImpl: async (_url, init) => {
      if (failure === 'offline') throw new Error('unreachable')
      if (failure === 'timeout') return new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)))
      if (typeof failure === 'number') return Response.json({ message: 'Error at /tmp/private/info' }, { status: failure })
      if (failure === 'invalid JSON') return new Response('{')
      return Response.json(failure === 'invalid rows' ? [123] : { projects: {} })
    } })
    const result = await client.listProjects()
    expect(result).toEqual({ available: false, status: failure === 'offline' || failure === 'timeout' ? 'offline' : 'unavailable',
      studioBaseUrl: client.studioBaseUrl, active_project_id: null, projects: [], reason: expect.any(String) })
    expect(containsHostPath(result.reason)).toBe(false)
  })

  it('rejects unsafe workspace IDs before fetching and reads the workspace binding without changing it', async () => {
    const ws = await mkdtemp(path.join(tmpdir(), 'mw-go-projects-'))
    const pd = await mkdtemp(path.join(tmpdir(), 'mw-go-plugin-'))
    tempDirs.push(ws, pd)
    const fetchImpl = vi.fn(async () => Response.json([{ project_id: 'p1', active: true }]))
    const host = new CreatorHostService({ defaultWorkspaceDir: ws, pluginDataDir: pd, goKernelFetchImpl: fetchImpl, enableGoKernelInTest: true })
    services.push(host)
    const action = 'closure.projects.list'
    expect(BATCH_QUERY_ALLOWLIST).toContain(action)
    for (const workspaceId of ['/Users/alice/private', 'Bearer test_token_12345678', { path: '/tmp/foo' }]) {
      expect(await host.handleRpcAction(action, { workspaceId })).toMatchObject({ ok: false, error: { code: 'muweave/invalid_workspace' } })
    }
    expect(validateIncomingRpcBody({ action, payload: { workspaceId: 'Bearer test_token_12345678' } })).toMatchObject({ ok: false, code: 'muweave/invalid_workspace' })
    expect(fetchImpl).not.toHaveBeenCalled()
    const generation = host.currentGeneration()
    expect(await host.handleRpcAction(action, {})).toMatchObject({ ok: true, data: { projectMatch: 'unbound' } })
    expect(await readdir(ws)).not.toContain('.muweave')
    const dir = path.join(ws, '.muweave')
    await mkdir(dir)
    for (const [project_id, projectMatch] of [['p1', 'matched'], ['p2', 'mismatch']]) {
      const contents = JSON.stringify({ project_id, revision: 51 })
      const filename = path.join(dir, 'project.json')
      await writeFile(filename, contents)
      expect(await host.handleRpcAction(action, {})).toMatchObject({ ok: true, data: { workspaceProjectId: project_id, projectMatch, active_project_id: 'p1' } })
      expect(await readFile(filename, 'utf8')).toBe(contents)
      expect(await readdir(dir)).toEqual(['project.json'])
    }
    expect(host.currentGeneration()).toBe(generation)
    expect(isGoClosureEventType('project.switched')).toBe(true)
  })

  it('enforces loopback-only URLs to prevent SSRF', () => {
    expect(resolveGoKernelBaseUrl('http://127.0.0.1:4196')).toBe('http://127.0.0.1:4196')
    expect(resolveGoKernelBaseUrl('http://localhost:4299')).toBe('http://localhost:4299')
    expect(() => resolveGoKernelBaseUrl('http://example.com:4196')).toThrow(GoKernelConfigError)
    expect(() => resolveGoKernelBaseUrl('https://127.0.0.1:4196')).toThrow(GoKernelConfigError)
    expect(() => resolveGoKernelBaseUrl('http://user:pass@127.0.0.1:4196')).toThrow(GoKernelConfigError)
  })

  it('parses 7e038cd wire schema (enabled, step_id, internal_trace, target_route, user_message pairs)', () => {
    const caps = parseGoCapabilities({
      enabled: true,
      mode: 'hybrid_local',
      project_mounted: true,
      sub_roles: ['producer', 'grammar_lint'],
      dual_gate_enforced: true,
    })
    expect(caps).toMatchObject({
      available: true,
      mode: 'hybrid_local',
      internal_agent: true,
      dual_gate_enforced: true,
      sub_roles: ['producer', 'grammar_lint'],
    })

    const session = parseGoSession({
      session_id: 'asess_1',
      title: 'golden-check',
      updated_at: '2026-12-01T10:00:00Z',
      turns: [
        {
          turn_id: 'aturn_1',
          user_message: '检查第2集镜头 /Users/alice/secret',
          reply: '已完成检查 sk-secret1234567890',
          created_at: '2026-12-01T10:00:01Z',
          internal_trace: [
            {
              step_id: 's1',
              sub_role: 'grammar_lint',
              label: '分镜语法检查',
              tool: 'lint_shots',
              status: 'done',
              duration_ms: 4,
              safe_refs: ['ep02_shot_001'],
            },
          ],
          pending_actions: [
            {
              kind: 'open_route',
              label: '查看镜头 ep02_shot_001',
              target_route: '#/app/storyboard',
              safe_ref: 'ep02_shot_001',
            },
          ],
        },
      ],
    })
    expect(session?.id).toBe('asess_1')
    expect(session?.turns).toHaveLength(2)
    expect(session?.turns[0]?.role).toBe('user')
    expect(session?.turns[0]?.content).not.toContain('/Users/alice')
    const assistant = session?.turns[1]
    expect(assistant?.role).toBe('assistant')
    expect(findPlaintextCredential(assistant?.content)).toBeUndefined()
    expect(assistant?.trace?.[0]).toMatchObject({ id: 's1', sub_role: 'grammar_lint', tool: 'lint_shots' })
    expect(assistant?.pending_actions?.[0]?.studioUrl).toBe('http://127.0.0.1:4196/#/app/storyboard?focus=shot%3Aep02_shot_001')

    const parsedTurn = parseGoTurn({ turn_id: 't2', reply: 'ok', internal_trace: [{ step_id: 'x', label: 'lint' }] })
    expect(parsedTurn?.id).toBe('t2')
    expect(parsedTurn?.trace?.[0]?.id).toBe('x')
  })

  it('reports honest offline state without fabricating data when unreachable', async () => {
    const client = new GoKernelHttpClient({
      baseUrl: 'http://127.0.0.1:49999',
      fetchImpl: async () => {
        throw new Error('ECONNREFUSED')
      },
    })
    const snap = await client.getClosureSnapshot()
    expect(snap.available).toBe(false)
    expect(snap.status).toBe('offline')
    expect(snap.activeTasteRules).toEqual([])
    expect(snap.pendingApprovals).toEqual([])
  })

  it('maps 409 dual hard gates cleanly and enforces 403 same-origin + human-action guards', async () => {
    const ws = await mkdtemp(path.join(tmpdir(), 'mw-gk-ws-'))
    const pd = await mkdtemp(path.join(tmpdir(), 'mw-gk-pd-'))
    tempDirs.push(ws, pd)

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      if (url.endsWith('/api/v1/assistant/sessions') && init?.method === 'POST') {
        return new Response(JSON.stringify({ session_id: 'asess_mock', title: 'test', turns: [] }), { status: 200 })
      }
      if (url.endsWith('/api/v1/assistant/sessions/asess_mock/turns')) {
        expect(JSON.parse(String(init?.body))).toMatchObject({
          message: '生成第2集',
          selected_refs: ['shot:ep02_shot_001'],
        })
        return new Response(
          JSON.stringify({ code: 'waiting_spend_approval', message: 'Human spend approval required' }),
          { status: 409 },
        )
      }
      if (url.endsWith('/api/v1/approvals/spend/appr_1/approve')) {
        return new Response(JSON.stringify({ approval_id: 'appr_1', status: 'approved' }), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'not found' }), { status: 404 })
    }

    const service = new CreatorHostService({
      defaultWorkspaceDir: ws,
      pluginDataDir: pd,
      goKernelBaseUrl: 'http://127.0.0.1:4196',
      goKernelFetchImpl: fakeFetch,
      enableGoKernelInTest: true,
    })
    services.push(service)

    const turnRes = await service.handleRpcAction('closure.assistant.turn', {
      message: '生成第2集',
      selectedRefs: ['shot:ep02_shot_001'],
    })
    expect(turnRes.ok).toBe(false)
    if (!turnRes.ok) {
      expect(turnRes.error.code).toBe('muweave/gate_spend_approval')
      expect(turnRes.error.details).toMatchObject({
        gateCode: 'waiting_spend_approval',
        studioUrl: 'http://127.0.0.1:4196/#/app/storyboard?view=cost',
      })
    }

    // Direct handleRpcAction without HTTP human browser guard fails closed with APPROVAL_REQUIRED
    const directApprove = await service.handleRpcAction('closure.spend.approve', { approvalId: 'appr_1' })
    expect(directApprove.ok).toBe(false)
    if (!directApprove.ok) expect(directApprove.error.code).toBe('APPROVAL_REQUIRED')

    const rpc = service.createRpcFetchHandler()
    const body = JSON.stringify({ action: 'closure.spend.approve', payload: { approvalId: 'appr_1' } })

    // Missing human-action header -> 403
    const noHumanRes = await rpc({
      method: 'POST',
      headers: { get: (k) => (k === 'sec-fetch-site' ? 'same-origin' : null) },
      text: async () => body,
    })
    expect(noHumanRes.status).toBe(403)

    // Cross-site even with human header -> 403
    const crossSiteRes = await rpc({
      method: 'POST',
      headers: {
        get: (k) => (k === 'sec-fetch-site' ? 'cross-site' : k === 'x-muweave-human-action' ? '1' : null),
      },
      text: async () => body,
    })
    expect(crossSiteRes.status).toBe(403)

    // Both same-origin AND human-action -> 200 approved
    const okRes = await rpc({
      method: 'POST',
      headers: {
        get: (k) => (k === 'sec-fetch-site' ? 'same-origin' : k === 'x-muweave-human-action' ? '1' : null),
      },
      text: async () => body,
    })
    expect(okRes.status).toBe(200)
    const okJson = await okRes.json()
    expect(okJson).toMatchObject({ ok: true, data: { approval: { approval_id: 'appr_1', status: 'approved' } } })

    // taste_rule.toggle also rejects non-same-origin
    const tasteCross = await rpc({
      method: 'POST',
      headers: { get: (k) => (k === 'sec-fetch-site' ? 'cross-site' : null) },
      text: async () => JSON.stringify({ action: 'closure.taste_rule.toggle', payload: { id: 'r1', status: 'active' } }),
    })
    expect(tasteCross.status).toBe(403)
  })

  it('redacts SSE relay events, caps ring buffer at 200, and serves /api/muweave-dsh/events', async () => {
    const relay = new GoKernelEventRelay({
      baseUrl: 'http://127.0.0.1:4196',
      fetchImpl: async () => new Response(null, { status: 404 }),
    })
    try {
      relay.ingestFrame(
        'assistant.step',
        JSON.stringify({
          step: {
            step_id: 's1',
            sub_role: 'producer',
            label: 'Read /Users/alice/.muweave/project.json sk-secret1234567890',
            status: 'running',
          },
        }),
      )
      for (let i = 0; i < 210; i++) {
        relay.ingestFrame('qa.progress', JSON.stringify({ step: i }))
      }
      const polled = relay.poll(0, 200)
      expect(polled.events).toHaveLength(200)
      expect(polled.latestSeq).toBe(211)
      expect(containsHostPath(JSON.stringify(polled.events))).toBe(false)
      expect(findPlaintextCredential(JSON.stringify(polled.events))).toBeUndefined()

      // Verify SSE endpoint rejects cross-site and streams events for same-origin
      const ws = await mkdtemp(path.join(tmpdir(), 'mw-sse-ws-'))
      const pd = await mkdtemp(path.join(tmpdir(), 'mw-sse-pd-'))
      tempDirs.push(ws, pd)
      const service = new CreatorHostService({
        defaultWorkspaceDir: ws,
        pluginDataDir: pd,
        goKernelFetchImpl: async () => new Response(null, { status: 404 }),
        enableGoKernelInTest: true,
      })
      services.push(service)
      service.goEventRelay.ingestFrame('bible.locked', JSON.stringify({ id: 'char_1' }))
      const sseHandler = service.createEventsFetchHandler()
      const blocked = await sseHandler({
        method: 'GET',
        url: `http://127.0.0.1${MUWEAVE_EVENTS_PATH}`,
        headers: { get: (k) => (k === 'sec-fetch-site' ? 'cross-site' : null) },
        text: async () => '',
      })
      expect(blocked.status).toBe(403)

      const ac = new AbortController()
      const ok = await sseHandler({
        method: 'GET',
        url: `http://127.0.0.1${MUWEAVE_EVENTS_PATH}?sinceSeq=0`,
        headers: { get: (k) => (k === 'sec-fetch-site' ? 'same-origin' : null) },
        signal: ac.signal,
        text: async () => '',
      })
      expect(ok.status).toBe(200)
      const reader = ok.body!.getReader()
      const chunk = await reader.read()
      const text = new TextDecoder().decode(chunk.value)
      expect(text).toContain(': connected seq=1')
      expect(text).toContain('event: bible.locked')
      expect(text).toContain('"id":"char_1"')
      ac.abort()
      await reader.cancel().catch(() => undefined)

      // Empty replay stream also flushes : connected immediately without waiting 15s keepalive
      const emptyRelay = new GoKernelEventRelay({
        baseUrl: 'http://127.0.0.1:4196',
        fetchImpl: async () => new Response(null, { status: 404 }),
      })
      const ac2 = new AbortController()
      const emptyReader = emptyRelay.createSseStream(0, ac2.signal).getReader()
      const firstChunk = await emptyReader.read()
      expect(new TextDecoder().decode(firstChunk.value)).toContain(': connected seq=0')
      ac2.abort()
      await emptyReader.cancel().catch(() => undefined)
      emptyRelay.dispose()
    } finally {
      relay.dispose()
    }
  })

  it('switches closure-events client to polling fallback after 3s if EventSource stays connecting', async () => {
    vi.useFakeTimers()
    const origEs = globalThis.EventSource
    class HangingEventSource {
      onopen: (() => void) | null = null
      onerror: (() => void) | null = null
      onmessage: ((ev: MessageEvent) => void) | null = null
      addEventListener() {}
      close() {}
    }
    ;(globalThis as unknown as { EventSource: unknown }).EventSource = HangingEventSource

    const pollCalls: number[] = []
    const rpc = {
      async call(action: string) {
        if (action === 'closure.events.poll') pollCalls.push(1)
        return { ok: true, generation: 1, data: { events: [], latestSeq: 2, connected: false } }
      },
    } as unknown as MuweaveRpcClient

    const unsub = subscribeGoClosureEvents(() => undefined, rpc)
    try {
      expect(getGoClosureEventsSnapshot().fallbackPolling).toBe(false)
      await vi.advanceTimersByTimeAsync(3100)
      expect(getGoClosureEventsSnapshot().fallbackPolling).toBe(true)
      expect(pollCalls.length).toBeGreaterThanOrEqual(1)
    } finally {
      unsub()
      resetGoClosureEventsForTest()
      ;(globalThis as unknown as { EventSource: unknown }).EventSource = origEs
      vi.useRealTimers()
    }
  })

  it('computes workspace vs :4196 projectMatch without creating .muweave/ and fails closed on unknown workspaceId', async () => {
    const ws = await mkdtemp(path.join(tmpdir(), 'mw-match-ws-'))
    const pd = await mkdtemp(path.join(tmpdir(), 'mw-match-pd-'))
    tempDirs.push(ws, pd)

    const fakeFetch: typeof fetch = async (input) => {
      const url = String(input)
      if (url.endsWith('/api/v1/project')) {
        return new Response(JSON.stringify({ project: { project_id: 'proj_live', title: '雨夜回声', stage: 'ready', revision: 1 } }), { status: 200 })
      }
      if (url.endsWith('/api/v1/bible')) return new Response(JSON.stringify({ entries: [] }), { status: 200 })
      if (url.endsWith('/api/v1/cost')) return new Response(JSON.stringify({ ledger: { currency: 'CNY', budget_limit_minor: 50000, estimated_minor: 0, confirmed_minor: 0, remaining_minor: 50000 }, approvals: [] }), { status: 200 })
      if (url.endsWith('/api/v1/taste_rules')) return new Response(JSON.stringify({ rules: [] }), { status: 200 })
      if (url.endsWith('/api/v1/assistant/capabilities')) return new Response(JSON.stringify({ enabled: true }), { status: 200 })
      return new Response('{}', { status: 404 })
    }

    const service = new CreatorHostService({
      defaultWorkspaceDir: ws,
      pluginDataDir: pd,
      goKernelBaseUrl: 'http://127.0.0.1:4196',
      goKernelFetchImpl: fakeFetch,
      enableGoKernelInTest: true,
    })
    services.push(service)

    const unbound = await service.handleRpcAction('closure.status', {})
    expect(unbound.ok).toBe(true)
    if (unbound.ok) expect((unbound.data as { projectMatch?: string }).projectMatch).toBe('unbound')

    await mkdir(path.join(ws, '.muweave'), { recursive: true })
    await writeFile(path.join(ws, '.muweave', 'project.json'), JSON.stringify({ project_id: 'proj_other' }))
    const mismatch = await service.handleRpcAction('closure.status', {})
    expect(mismatch.ok).toBe(true)
    if (mismatch.ok) {
      expect((mismatch.data as { projectMatch?: string; workspaceProjectId?: string }).projectMatch).toBe('mismatch')
      expect((mismatch.data as { workspaceProjectId?: string }).workspaceProjectId).toBe('proj_other')
    }

    const inboxRes = await service.handleRpcAction('inbox.list', {})
    expect(inboxRes.ok).toBe(true)
    if (inboxRes.ok) {
      expect((inboxRes.data as { goKernel?: { projectMatch?: string } }).goKernel?.projectMatch).toBe('mismatch')
    }

    await writeFile(path.join(ws, '.muweave', 'project.json'), JSON.stringify({ project_id: 'proj_live' }))
    const matched = await service.handleRpcAction('closure.status', {})
    expect(matched.ok).toBe(true)
    if (matched.ok) expect((matched.data as { projectMatch?: string }).projectMatch).toBe('matched')

    const unknownWsCall = await service.handleRpcAction('go.mcp.call', {
      name: 'muweave_project_status',
      arguments: { workspaceId: 'ws_nonexistent_xyz' },
    })
    expect(unknownWsCall.ok).toBe(false)
    if (!unknownWsCall.ok) expect(unknownWsCall.error.code).toBe('WORKSPACE_NOT_FOUND')
  })
})
