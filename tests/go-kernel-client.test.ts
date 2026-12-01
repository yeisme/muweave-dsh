import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  CreatorHostService,
  GoKernelConfigError,
  GoKernelEventRelay,
  GoKernelHttpClient,
  MUWEAVE_EVENTS_PATH,
  parseGoCapabilities,
  parseGoSession,
  parseGoTurn,
  resolveGoKernelBaseUrl,
} from '@yeisme/dsh-muweave-core'
import { containsHostPath, findPlaintextCredential } from '@yeisme/muweave-bundle'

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
      expect(text).toContain('event: bible.locked')
      expect(text).toContain('"id":"char_1"')
      ac.abort()
      await reader.cancel().catch(() => undefined)
    } finally {
      relay.dispose()
    }
  })
})
