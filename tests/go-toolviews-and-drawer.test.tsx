import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AgentControlDrawer,
  FloatingAgentOverlay,
  NeedsYouPill,
  clearFloatingAgentStaged,
  createFallbackTranslator,
  setFloatingAgentMode,
  setFloatingAgentTargetBot,
  type MuweaveRpcClient,
} from '@yeisme/dsh-muweave-core/client'
import { registerMuweavePanelId, setFloatingAgentDraft } from '../packages/dsh-muweave-core/src/client/floating-agent'
import { DualGateCard, InternalTraceCard, QcTrafficLightCard, TasteRuleCard } from '../packages/dsh-muweave-kit/src/toolviews'
import { containsHostPath, findPlaintextCredential } from '@yeisme/muweave-bundle/consumer'
import * as core from '@yeisme/dsh-muweave-core/client'

const tZh = createFallbackTranslator('zh')
const cleanups: Array<() => void> = []

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  while (cleanups.length) cleanups.pop()?.()
  clearFloatingAgentStaged()
  setFloatingAgentDraft('')
  setFloatingAgentMode('pill')
  setFloatingAgentTargetBot('muweave-manager')
})

function mockRpc(impl: (action: string, payload?: Record<string, unknown>, opts?: unknown) => unknown) {
  const calls: Array<{ action: string; payload?: Record<string, unknown>; opts?: unknown }> = []
  const rpc = {
    async call(action: string, payload?: Record<string, unknown>, _sig?: unknown, opts?: unknown) {
      calls.push({ action, payload, opts })
      return await impl(action, payload, opts)
    },
  } as unknown as MuweaveRpcClient
  return { rpc, calls }
}

describe('Wave 2 & 3 Toolviews, Drawer, Pill, and FloatingAgent Go-Kernel UI', () => {
  it('renders InternalTraceCard with collapsible steps, safe_refs, Studio deep-link, and zero secret leaks', () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const view = render(
      <InternalTraceCard
        phase="result"
        toolName="muweave_producer_ask"
        callId="c1"
        block={{
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                reply: '第 2 集语法检查通过，注意 sk-secret123456 /Users/alice/secret',
                internal_trace: [
                  {
                    step_id: 's1',
                    sub_role: 'grammar_lint',
                    label: '执行分镜语法检查',
                    tool: 'lint_shots',
                    status: 'done',
                    duration_ms: 12,
                    retry_count: 1,
                    gate_code: 'PASS',
                    safe_refs: ['ep02_shot_001'],
                    summary: '20 镜全部合规',
                  },
                ],
                pending_actions: [
                  {
                    id: 'a1',
                    label: '去分镜台定位',
                    target_route: '#/app/storyboard',
                    safe_ref: 'ep02_shot_001',
                  },
                ],
              }),
            },
          ],
        }}
      />,
    )
    const toggle = view.container.querySelector('[data-trace-toggle="true"]')!
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(view.container.querySelector('[data-trace-step="s1"]')).toBeTruthy()

    const linkBtn = screen.getByRole('button', { name: '去分镜台定位' })
    expect(linkBtn.getAttribute('data-studio-deeplink')).toBe('http://127.0.0.1:4196/#/app/storyboard?focus=shot%3Aep02_shot_001')
    fireEvent.click(linkBtn)
    expect(openSpy).toHaveBeenCalledWith('http://127.0.0.1:4196/#/app/storyboard?focus=shot%3Aep02_shot_001', '_blank', 'noopener,noreferrer')

    const bodyText = view.container.textContent ?? ''
    expect(findPlaintextCredential(bodyText)).toBeUndefined()
    expect(containsHostPath(bodyText)).toBe(false)
  })

  it('renders DualGateCard for Gate 1 & Gate 2 and sends humanAction spend approve', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const { rpc, calls } = mockRpc(async () => ({ ok: true, generation: 2, data: { approval: { status: 'approved' } } }))
    vi.spyOn(core, 'getSharedMuweaveRpcClient').mockReturnValue(rpc)

    render(
      <DualGateCard
        phase="result"
        toolName="muweave_project_status"
        callId="c2"
        block={{
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                title: '雨夜回声',
                stage: 'waiting_spend_approval',
                bible_locked: 3,
                bible_total: 4,
                estimated_minor: 2100,
                confirmed_minor: 2600,
                remaining_minor: 47400,
                pending_approvals: [{ approval_id: 'appr_ep2', status: 'pending' }],
              }),
            },
          ],
        }}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: '去 Studio 锁定圣经' }))
    expect(openSpy).toHaveBeenCalledWith('http://127.0.0.1:4196/#/app/canvas?view=bible', '_blank', 'noopener,noreferrer')

    fireEvent.click(screen.getByRole('button', { name: '确认批复费用' }))
    await waitFor(() => {
      expect(calls.some((c) => c.action === 'closure.spend.approve' && c.payload?.approvalId === 'appr_ep2' && (c.opts as { humanAction?: boolean })?.humanAction === true)).toBe(true)
    })
  })

  it('renders TasteRuleCard and toggles candidate rules to active', async () => {
    const { rpc, calls } = mockRpc(async () => ({ ok: true, generation: 2, data: { rule: { id: 'r_cand', status: 'active' } } }))
    vi.spyOn(core, 'getSharedMuweaveRpcClient').mockReturnValue(rpc)

    const view = render(
      <TasteRuleCard
        phase="result"
        toolName="muweave_list_taste_rules"
        callId="c3"
        block={{
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                rules: [
                  { id: 'r_act', kind: 'avoid', domain: 'face', summary: '保持人脸比例一致', status: 'active' },
                  { id: 'r_cand', kind: 'avoid', domain: 'lighting', summary: '避免冷暖色温跳变', status: 'candidate', source_tag: '色温漂移' },
                ],
              }),
            },
          ],
        }}
      />,
    )

    expect(view.container.textContent).toContain('已注入后续集次')
    fireEvent.click(view.container.querySelector('[data-taste-adopt="r_cand"]')!)
    await waitFor(() => {
      expect(calls.some((c) => c.action === 'closure.taste_rule.toggle' && c.payload?.id === 'r_cand' && c.payload?.status === 'active')).toBe(true)
    })
  })

  it('surfaces Go gates + taste candidates in NeedsYouPill & AgentControlDrawer (and honest offline strip)', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const { rpc, calls } = mockRpc(async (action) => {
      if (action === 'inbox.list') {
        return {
          ok: true,
          generation: 1,
          data: {
            schema: 'muweave.inbox.v1',
            items: [
              {
                itemId: 'go:gate:bible',
                priority: 1,
                category: 'approval',
                label: 'needs_approval',
                kind: 'go_gate_bible',
                title: '硬闸 1 · 锁定剧集圣经 (3/4)',
                summary: '请锁定全部剧集圣经条目',
                status: 'waiting_bible_lock',
                studioUrl: 'http://127.0.0.1:4196/#/app/canvas?focus=bible%3Achar_1&view=bible',
              },
              {
                itemId: 'go:spend:appr_2',
                priority: 1,
                category: 'approval',
                label: 'needs_approval',
                kind: 'go_gate_spend',
                title: '硬闸 2 · 批复费用 (21.00 CNY)',
                summary: '第 2 集 · 20 镜头',
                status: 'waiting_spend_approval',
                approvalId: 'appr_2',
                studioUrl: 'http://127.0.0.1:4196/#/app/storyboard?focus=shot%3Aep02_shot_001&view=cost',
              },
              {
                itemId: 'go:taste:r_cand',
                priority: 2,
                category: 'info',
                label: 'needs_info',
                kind: 'go_taste_candidate',
                title: '候选品味规则 · lighting',
                summary: '统一主光方向',
                status: 'candidate',
                tasteRuleId: 'r_cand',
              },
            ],
            counts: { total: 3, approval: 2, info: 1, reconcile: 0, circuit: 0, snoozed: 0 },
            goKernel: {
              status: 'ready',
              studioBaseUrl: 'http://127.0.0.1:4196',
              stage: 'waiting_spend_approval',
              projectTitle: '雨夜回声',
              bibleLocked: 3,
              bibleTotal: 4,
              activeTasteRuleCount: 4,
              confirmedMinor: 2600,
            },
          },
        }
      }
      if (action === 'bot.roster') return { ok: true, generation: 1, data: { bots: [] } }
      if (action === 'task.list') return { ok: true, generation: 1, data: { tasks: [] } }
      if (action === 'closure.spend.approve') return { ok: true, generation: 2, data: { approval: { status: 'approved' } } }
      if (action === 'closure.taste_rule.toggle') return { ok: true, generation: 3, data: { rule: { id: 'r_cand', status: 'active' } } }
      return { ok: true, generation: 1, data: {} }
    })

    const pill = render(<NeedsYouPill rpc={rpc} t={tZh} open={false} onToggle={() => undefined} />)
    await waitFor(() => {
      const el = pill.container.querySelector('[data-muweave-needs-you-pill]')
      expect(el?.getAttribute('data-tone')).toBe('bad')
      expect(pill.container.querySelector('[data-muweave-needs-you-count]')?.textContent).toBe('3')
    })
    pill.unmount()

    const drawer = render(<AgentControlDrawer open rpc={rpc} t={tZh} onClose={() => undefined} />)
    await waitFor(() => {
      expect(document.querySelector('[data-ac-go-status="ready"]')).toBeTruthy()
      expect(document.querySelector('[data-ac-open-studio-bible="go:gate:bible"]')).toBeTruthy()
    })

    for (const app of ['analysis', 'script', 'breakdown', 'canvas', 'storyboard'] as const) {
      expect(document.querySelector(`[data-ac-studio-app="${app}"]`)).toBeTruthy()
    }
    fireEvent.click(document.querySelector('[data-ac-studio-app="analysis"]')!)
    expect(openSpy).toHaveBeenCalledWith('http://127.0.0.1:4196/#/app/analysis', '_blank', 'noopener,noreferrer')

    fireEvent.click(document.querySelector('[data-ac-open-studio-bible="go:gate:bible"]')!)
    expect(openSpy).toHaveBeenCalledWith('http://127.0.0.1:4196/#/app/canvas?focus=bible%3Achar_1&view=bible', '_blank', 'noopener,noreferrer')

    fireEvent.click(document.querySelector('[data-ac-approve-spend="appr_2"]')!)
    await waitFor(() => {
      expect(calls.some((c) => c.action === 'closure.spend.approve' && c.payload?.approvalId === 'appr_2' && (c.opts as { humanAction?: boolean })?.humanAction === true)).toBe(true)
    })

    fireEvent.click(document.querySelector('[data-ac-adopt-taste="r_cand"]')!)
    await waitFor(() => {
      expect(calls.some((c) => c.action === 'closure.taste_rule.toggle' && c.payload?.id === 'r_cand' && c.payload?.status === 'active')).toBe(true)
    })
    drawer.unmount()

    // Honest offline indicator when Go kernel is down
    const offlineRpc = mockRpc(async (action) => {
      if (action === 'inbox.list') {
        return {
          ok: true,
          generation: 1,
          data: {
            schema: 'muweave.inbox.v1',
            items: [],
            counts: { total: 0, approval: 0, info: 0, reconcile: 0, circuit: 0, snoozed: 0 },
            goKernel: { status: 'offline', studioBaseUrl: 'http://127.0.0.1:4196' },
          },
        }
      }
      return { ok: true, generation: 1, data: { bots: [], tasks: [] } }
    }).rpc
    render(<AgentControlDrawer open rpc={offlineRpc} t={tZh} onClose={() => undefined} />)
    await waitFor(() => {
      expect(document.querySelector('[data-ac-go-status="offline"]')?.textContent).toContain('未连接')
    })
  })

  it('supports FloatingAgent go-producer mode, live trace collapse, active taste badge & Studio deep links', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    cleanups.push(registerMuweavePanelId('muweave-theater'))
    setFloatingAgentMode('panel')
    setFloatingAgentTargetBot('go-producer')
    setFloatingAgentDraft('查看第2集进度')

    const { rpc, calls } = mockRpc(async (action) => {
      if (action === 'closure.status') {
        return {
          ok: true,
          generation: 1,
          data: {
            available: true,
            studioBaseUrl: 'http://127.0.0.1:4196',
            activeTasteRules: [{ id: 'r1' }, { id: 'r2' }],
          },
        }
      }
      if (action === 'closure.assistant.turn') {
        return {
          ok: true,
          generation: 2,
          data: {
            sessionId: 'asess_1',
            studioBaseUrl: 'http://127.0.0.1:4196',
            turn: {
              id: 'aturn_1',
              role: 'assistant',
              content: '第 2 集已就绪 20 镜',
              trace: [{ id: 's1', sub_role: 'producer', label: '读取项目实时状态', tool: 'project_status', status: 'done' }],
              pending_actions: [
                { id: 'pa1', label: '去 Studio 查看分镜', studioUrl: 'http://127.0.0.1:4196/#/app/storyboard?focus=shot%3Aep02_shot_001' },
              ],
            },
          },
        }
      }
      return { ok: true, generation: 1, data: { bots: [], tasks: [] } }
    })

    const view = render(<FloatingAgentOverlay t={tZh} rpc={rpc} activePanelIdFallback="muweave-theater" />)
    await waitFor(() => {
      expect(view.container.querySelector('[data-muweave-float-taste-badge]')?.textContent).toContain('2 条')
    })

    fireEvent.click(screen.getByRole('button', { name: '发送到对话' }))
    await waitFor(() => {
      expect(calls.some((c) => c.action === 'closure.assistant.turn' && c.payload?.message === '查看第2集进度')).toBe(true)
      expect(view.container.querySelector('[data-muweave-float-trace]')?.textContent).toContain('第 2 集已就绪 20 镜')
    })

    fireEvent.click(screen.getByRole('button', { name: '查看轨迹' }))
    expect(view.container.querySelector('[data-fa-trace-step="s1"]')).toBeTruthy()

    fireEvent.click(view.container.querySelector('[data-fa-pending-action="pa1"]')!)
    expect(openSpy).toHaveBeenCalledWith('http://127.0.0.1:4196/#/app/storyboard?focus=shot%3Aep02_shot_001', '_blank', 'noopener,noreferrer')
  })

  it('renders live Go MCP muweave_project_status & muweave_lint_shots schemas accurately in DualGateCard and QcTrafficLightCard', () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const gateView = render(
      <DualGateCard
        phase="result"
        toolName="muweave_project_status"
        callId="c-live-gate"
        block={{
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                project: { project_id: 'proj_live', title: '雨夜回声', stage: 'exported', revision: 4, episode_number: 2 },
                all_bible_locked: false,
                bible_locked: 3,
                bible_total: 4,
                ledger: { estimated_minor: 500, confirmed_minor: 300, remaining_minor: 49700 },
                pending_approvals: 1,
                shot_count: 20,
                taste_rules_active: 4,
                projectMatch: 'mismatch',
              }),
            },
          ],
        }}
      />,
    )
    expect(gateView.container.textContent).toContain('雨夜回声')
    expect(gateView.container.textContent).toContain('exported')
    expect(gateView.container.textContent).toContain('预估 ¥5.00')
    expect(gateView.container.textContent).toContain('20 镜')
    expect(gateView.container.textContent).toContain('品味规则 4')
    expect(gateView.container.textContent).toContain('硬闸 2 待批复：1 项')
    expect(gateView.container.querySelector('[data-gate-mismatch="true"]')).toBeTruthy()
    expect(screen.getByRole('button', { name: '去 Studio 锁定圣经' })).toBeTruthy()
    gateView.unmount()

    const greenQc = render(
      <QcTrafficLightCard
        phase="result"
        toolName="muweave_lint_shots"
        callId="c-qc-green"
        block={{
          content: [{ type: 'text', text: JSON.stringify({ passed: true, shot_count: 20, error_count: 0, warning_count: 0, issues: [] }) }],
        }}
      />,
    )
    expect(greenQc.container.querySelectorAll('.mw-toolcard__light[data-tone="ok"]')).toHaveLength(1)
    expect(greenQc.container.textContent).toContain('20 镜')
    greenQc.unmount()

    const redQc = render(
      <QcTrafficLightCard
        phase="result"
        toolName="muweave_lint_shots"
        callId="c-qc-red"
        block={{
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                passed: false,
                shot_count: 12,
                error_count: 1,
                warning_count: 2,
                issues: [{ shot_id: 'ep02_shot_003', code: 'DURATION_BOUNDS', message: '镜头时长越界' }],
                studioDeepLink: 'http://127.0.0.1:4196/#/app/breakdown',
              }),
            },
          ],
        }}
      />,
    )
    expect(redQc.container.querySelectorAll('.mw-toolcard__light[data-tone="bad"]')).toHaveLength(1)
    expect(redQc.container.textContent).toContain('ep02_shot_003')
    fireEvent.click(redQc.container.querySelector('[data-qc-studio-link="true"]')!)
    expect(openSpy).toHaveBeenCalledWith('http://127.0.0.1:4196/#/app/breakdown', '_blank', 'noopener,noreferrer')
  })

  it('auto-resumes latest go-producer session, creates new session, opens Studio #/agent, and shows drawer project mismatch', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    cleanups.push(registerMuweavePanelId('muweave-theater'))
    setFloatingAgentMode('panel')
    setFloatingAgentTargetBot('go-producer')

    const { rpc, calls } = mockRpc(async (action) => {
      if (action === 'closure.status') return { ok: true, generation: 1, data: { available: true, activeTasteRules: [] } }
      if (action === 'closure.assistant.sessions.list') {
        return { ok: true, generation: 1, data: { sessions: [{ id: 'sess_latest', title: '第2集复审', updated_at: '2026-12-01T12:00:00Z' }] } }
      }
      if (action === 'closure.assistant.sessions.get') {
        return {
          ok: true,
          generation: 1,
          data: {
            session: {
              id: 'sess_latest',
              title: '第2集复审',
              updated_at: '2026-12-01T12:00:00Z',
              turns: [
                { id: 'u1', role: 'user', content: '上一轮检查结果？', created_at: '2026-12-01T11:59:00Z' },
                { id: 'a1', role: 'assistant', content: '上一轮 S2 通过率 100%', created_at: '2026-12-01T12:00:00Z' },
              ],
            },
          },
        }
      }
      if (action === 'closure.assistant.sessions.create') {
        return { ok: true, generation: 2, data: { session: { id: 'sess_new', title: 'DSH 协作会话', updated_at: '2026-12-01T12:05:00Z', turns: [] } } }
      }
      if (action === 'inbox.list') {
        return {
          ok: true,
          generation: 1,
          data: {
            schema: 'muweave.inbox.v1',
            items: [],
            counts: { total: 0, approval: 0, info: 0, reconcile: 0, circuit: 0, snoozed: 0 },
            goKernel: { status: 'ready', studioBaseUrl: 'http://127.0.0.1:4196', projectId: 'proj_a', workspaceProjectId: 'proj_b', projectMatch: 'mismatch' },
          },
        }
      }
      return { ok: true, generation: 1, data: { bots: [], tasks: [] } }
    })

    const faView = render(<FloatingAgentOverlay t={tZh} rpc={rpc} activePanelIdFallback="muweave-theater" />)
    await waitFor(() => {
      expect(faView.container.querySelector('[data-muweave-float-go-session="true"]')?.textContent).toContain('第2集复审')
      expect(faView.container.querySelector('[data-fa-go-history="true"]')?.textContent).toContain('上一轮检查结果？')
    })

    fireEvent.click(faView.container.querySelector('[data-fa-open-studio-agent="true"]')!)
    expect(openSpy).toHaveBeenCalledWith('http://127.0.0.1:4196/#/agent', '_blank', 'noopener,noreferrer')

    fireEvent.click(faView.container.querySelector('[data-fa-new-go-session="true"]')!)
    await waitFor(() => {
      expect(calls.some((c) => c.action === 'closure.assistant.sessions.create')).toBe(true)
      expect(faView.container.querySelector('[data-fa-go-history="true"]')).toBeNull()
    })
    faView.unmount()

    render(<AgentControlDrawer open rpc={rpc} t={tZh} onClose={() => undefined} />)
    await waitFor(() => {
      expect(document.querySelector('[data-ac-go-mismatch="true"]')).toBeTruthy()
    })
  })
})
