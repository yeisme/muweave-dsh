import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AgentControlDrawer,
  FloatingAgentOverlay,
  NeedsYouPill,
  clearFloatingAgentStaged,
  createFallbackTranslator,
  setFloatingAgentMode,
  setFloatingAgentTargetBot,
  stageItemToFloatingAgent,
  type MuweaveRpcClient,
} from '@yeisme/dsh-muweave-core/client'
import { registerMuweavePanelId, setFloatingAgentDraft } from '../packages/dsh-muweave-core/src/client/floating-agent'
import { ingestGoRelayEvent, resetGoClosureEventsForTest, subscribeGoClosureEvents } from '../packages/dsh-muweave-core/src/client/closure-events'
import { AGENT_CONTROL_CSS } from '../packages/dsh-muweave-core/src/client/styles/agent-control.css'
import { SHELL_CSS } from '../packages/dsh-muweave-core/src/client/styles/shell.css'
import { CostApprovalCard, DualGateCard, InternalTraceCard, QcTrafficLightCard, TasteRuleCard } from '../packages/dsh-muweave-kit/src/toolviews'
import { containsHostPath, findPlaintextCredential } from '@yeisme/muweave-bundle/consumer'
import * as core from '@yeisme/dsh-muweave-core/client'

const tZh = createFallbackTranslator('zh')
const cleanups: Array<() => void> = []

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  while (cleanups.length) cleanups.pop()?.()
  resetGoClosureEventsForTest()
  vi.unstubAllGlobals()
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
  it('keeps the drawer above the agent, tab labels scrollable, and bottom clearance outside the immersive canvas', () => {
    const sheet = document.createElement('style')
    sheet.textContent = SHELL_CSS + AGENT_CONTROL_CSS
    document.head.append(sheet)
    cleanups.push(() => sheet.remove())
    const { container } = render(<>
      <div className="mw-dsh-root mw-ac-drawer-portal"><aside className="mw-ac-drawer" /></div>
      <div className="mw-dsh-root"><header className="mw-dsh-topbar" /><div className="mw-dsh-notice" /><div className="mw-stale-host-banner" />
        <div className="mw-dsh-tablist"><button className="mw-dsh-tab" /></div><div className="mw-dsh-stage-scroll" />
      </div>
      <div className="mw-dsh-root" data-immersive-canvas="true"><div className="mw-dsh-stage-scroll" /></div>
      <select className="mw-fa-bot-select" />
    </>)
    const css = (selector: string) => getComputedStyle(container.querySelector(selector)!)
    const portal = css('.mw-ac-drawer-portal')
    expect([portal.flexDirection, portal.alignItems, portal.justifyContent, portal.zIndex]).toEqual(['row', 'stretch', 'flex-end', 'var(--mw-z-portal)'])
    expect(css('.mw-ac-drawer').animation).toContain('mw-ac-drawer-in')
    expect(AGENT_CONTROL_CSS).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^@]*\.mw-ac-drawer\s*\{[^}]*animation:\s*none/)
    for (const cls of ['mw-dsh-topbar', 'mw-dsh-notice', 'mw-stale-host-banner']) expect(css('.' + cls).flexShrink).toBe('0')
    const tabs = css('.mw-dsh-tablist')
    expect([tabs.flex, tabs.minWidth, tabs.overflowX, tabs.scrollbarWidth]).toEqual(['1 1 auto', '0', 'auto', 'none'])
    expect([css('.mw-dsh-tab').flexShrink, css('.mw-dsh-tab').whiteSpace]).toEqual(['0', 'nowrap'])
    expect(css('.mw-dsh-stage-scroll').paddingBottom).toBe('7.5rem')
    expect(css('[data-immersive-canvas] .mw-dsh-stage-scroll').paddingBottom).toBe('0px')
    cleanups.push(() => document.body.removeAttribute('data-ds-dark-theme'))
    for (const dark of [false, true]) {
      document.body.toggleAttribute('data-ds-dark-theme', dark)
      expect(css('select').background).toContain('var(--mw-fill-1)')
      expect(css('select').color).toBe('var(--mw-label)')
    }
  })

  it.each(['zh', 'en'] as const)('shows localized inbox labels, project mismatch details and the correct circuit action in %s', async (lang) => {
    const items = [
      { itemId: 'approval', label: 'needs_approval', title: 'Approval', status: 'waiting_approval' },
      { itemId: 'info', label: 'needs_info', title: 'Info', status: 'waiting_info' },
      { itemId: 'orphan', label: 'needs_reconcile', title: 'Task', status: 'orphaned', summary: 'Orphaned task requires reconcile' },
      { itemId: 'circuit', label: 'needs_reconcile', kind: 'bot_circuit', title: 'Worker', status: 'circuit_open', botId: 'worker',
        summary: 'Circuit open (TIMEOUT)', revision: 4, workspaceId: 'desk' },
    ]
    const goKernel = { status: 'ready', projectMatch: 'mismatch', workspaceProjectId: 'proj_b', projectTitle: '雨夜回声' }
    const { rpc, calls } = mockRpc((action) => ({ ok: true, data: action === 'inbox.list' ? { items, goKernel } : {} }))
    render(<AgentControlDrawer open rpc={rpc} t={createFallbackTranslator(lang)} onClose={() => undefined} />)
    const zh = lang === 'zh'
    const reset = await screen.findByRole('button', { name: zh ? '重置断路器' : 'Reset Breaker' })
    const labels = zh ? ['待批准', '待补充', '待对账', '熔断'] : ['Needs Approval', 'Needs Info', 'Needs Reconcile', 'Circuit Open']
    for (const [i, item] of items.entries()) {
      expect(document.querySelector(`[data-ac-inbox-item="${item.itemId}"] .mw-chip`)?.textContent).toBe(labels[i])
    }
    expect(reset.getAttribute('data-ac-reset-circuit')).toBe('worker')
    expect(document.querySelector('[data-ac-reconcile-btn="circuit"]')).toBeNull()
    expect(screen.getByText(zh ? '断路器已熔断（TIMEOUT）' : 'Circuit open (TIMEOUT)')).toBeTruthy()
    expect(screen.getByText(zh ? '任务已失去关联，需要对账。' : 'Orphaned task requires reconcile')).toBeTruthy()
    const mismatch = document.querySelector('[data-ac-go-mismatch]')?.textContent
    expect(mismatch).toContain('proj_b')
    expect(mismatch).toContain('雨夜回声')
    fireEvent.click(reset)
    await waitFor(() => expect(calls).toContainEqual(expect.objectContaining({
      action: 'bot.circuit', payload: { botId: 'worker', action: 'reset', targetState: 'active', workspaceId: 'desk', expectedRevision: 4 },
    })))
  })

  it('renders InternalTraceCard with collapsible steps, safe_refs, Studio deep-link, and zero secret leaks', () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const targets = [
      ['ep02_shot_001', 'storyboard', 'shot:ep02_shot_001'], ['shot:02', 'storyboard', 'shot:02'],
      ['char_1', 'canvas', 'bible:char_1'], ['prop_2', 'canvas', 'bible:prop_2'], ['bible_3', 'canvas', 'bible:bible_3'],
      ['sc_1', 'script', 'scene:sc_1'], ['scene_4', 'script', 'scene:scene_4'],
      ['beat_1', 'analysis', 'beat:beat_1'], ['clip_4', 'analysis', 'beat:clip_4'],
    ]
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
                reply: '第 2 集语法检查通过',
                promptExcerpt: 'OMITTED_TEST_FIELD',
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
                    safe_refs: [...targets.map(([ref]) => ref), 'shot_1?invalid'],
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
    expect(view.container.querySelector('[data-trace-saferef]')).toBeNull()
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const step = view.container.querySelector<HTMLElement>('[data-trace-step="s1"]')!
    expect(within(step).getByText('重抽 ×1')).toBeTruthy()
    expect(step.querySelectorAll('[data-trace-saferef]')).toHaveLength(targets.length)
    expect(step.textContent).not.toContain('shot_1?invalid')
    for (const [ref, app, focus] of targets) {
      const chip = within(step).getByRole('button', { name: ref })
      expect(chip.getAttribute('data-trace-saferef')).toBe(ref)
      fireEvent.click(chip)
      expect(openSpy).toHaveBeenLastCalledWith(`http://127.0.0.1:4196/#/app/${app}?focus=${encodeURIComponent(focus)}`, '_blank', 'noopener,noreferrer')
    }

    const linkBtn = screen.getByRole('button', { name: '去分镜台定位' })
    expect(linkBtn.getAttribute('data-studio-deeplink')).toBe('http://127.0.0.1:4196/#/app/storyboard?focus=shot%3Aep02_shot_001')
    fireEvent.click(linkBtn)
    expect(openSpy).toHaveBeenCalledWith('http://127.0.0.1:4196/#/app/storyboard?focus=shot%3Aep02_shot_001', '_blank', 'noopener,noreferrer')

    const bodyText = view.container.textContent ?? ''
    expect(view.container.innerHTML).not.toContain('OMITTED_TEST_FIELD')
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

  it.each([
    ['camera_video', '分镜成片'], ['bible_lock', '圣经锁定'], ['waiting_bible_lock', '待圣经锁定'],
    ['waiting_spend_approval', '待预算批复'], ['exported', '已导出'],
  ])('localizes %s in both card badges and serialized tool metadata', (stage, expected) => {
    for (const Card of [DualGateCard, CostApprovalCard]) {
      const summary = JSON.stringify({ status: stage, projectMatch: 'unbound', approval_id: 'appr_1' })
      const view = render(<Card phase="result" block={{ content: summary, meta: {
        v: 1, card: Card === DualGateCard ? 'gate' : 'job', summary,
      } }} />)
      expect(view.container.querySelector('.mw-toolcard__badge')?.textContent).toBe(expected)
      expect(view.container.textContent).not.toContain(stage)
      expect(view.container.textContent).toContain('尚未绑定')
      expect(view.getByRole('link', { name: 'Studio 项目中心' }).getAttribute('href')).toBe('http://127.0.0.1:4196/#/projects')
      expect(view.queryByRole('button', { name: /^(批准|确认批复费用)$/ })).toBeNull()
      view.unmount()
    }
  })

  it('hands off to the stage workshop on the configured Studio origin', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    for (const Card of [DualGateCard, CostApprovalCard]) {
      const view = render(<Card phase="result" block={{ content: JSON.stringify({
        stage: 'script_breakdown', studioDeepLink: 'http://localhost:4217/#/app/storyboard',
      }) }} />)
      fireEvent.click(view.getByRole('button'))
      expect(open).toHaveBeenLastCalledWith('http://localhost:4217/#/app/script', '_blank', 'noopener,noreferrer')
      open.mockClear()
      view.unmount()
    }
  })

  it('keeps job and Go spend approvals distinct on the cost card', async () => {
    const { rpc, calls } = mockRpc(() => ({ ok: true, generation: 1, data: {} }))
    vi.spyOn(core, 'getSharedMuweaveRpcClient').mockReturnValue(rpc)
    const block = { content: JSON.stringify({ status: 'waiting_spend_approval', projectMatch: 'matched', approval_id: 'appr_1' }) }
    const view = render(<CostApprovalCard phase="result" block={block} />)
    expect(view.getByText('待预算批复')).toBeTruthy()
    expect(calls).toHaveLength(0)
    await act(async () => { fireEvent.click(view.getByRole('button', { name: '批准' })) })
    expect(calls).toEqual([{ action: 'closure.spend.approve', payload: { approvalId: 'appr_1' }, opts: { humanAction: true } }])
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

  it.each([
    [390, '', false, 'pill'], [900, '', false, 'pill'], [1024, '', false, 'bar'],
    [390, 'shot_01', false, 'bar'], [390, '', true, 'bar'],
  ] as const)('mounts at width %i with draft %s and staged %s in %s mode', async (width, draft, staged, expected) => {
    vi.stubGlobal('innerWidth', width)
    cleanups.push(registerMuweavePanelId('theater'))
    setFloatingAgentMode('bar')
    setFloatingAgentDraft(draft)
    if (staged) stageItemToFloatingAgent({ kind: 'element', ref: 'shot_1', label: 'Shot 1', serializedLine: 'shot_1' })
    const { rpc } = mockRpc(() => ({ ok: true, data: {} }))
    const view = render(<FloatingAgentOverlay t={tZh} rpc={rpc} activePanelIdFallback="theater" />)
    await waitFor(() => expect(view.container.querySelector('[data-muweave-floating-agent]')?.getAttribute('data-muweave-floating-agent')).toBe(expected))
    if (expected === 'pill') {
      fireEvent.click(within(view.container).getByRole('button'))
      fireEvent(window, new Event('resize'))
      expect(view.container.querySelector('[data-muweave-floating-agent="bar"]')).toBeTruthy()
    }
  })

  it.each(['zh', 'en'] as const)('labels bots and offers a text Clear button only for multiple queued items in %s', async (lang) => {
    cleanups.push(registerMuweavePanelId('theater'))
    setFloatingAgentMode('bar')
    const t = createFallbackTranslator(lang)
    const { rpc } = mockRpc(() => ({ ok: true, data: { bots: [{ botId: 'worker', state: 'active' }] } }))
    render(<FloatingAgentOverlay t={t} rpc={rpc} activePanelIdFallback="theater" />)
    const zh = lang === 'zh'
    for (const [id, label] of [
      ['muweave-manager', zh ? '总控 Agent (DSH)' : 'Manager Agent (DSH)'],
      ['go-producer', zh ? '本地制片人 (Go 闭环)' : 'Local Producer (Go)'], ['worker', 'worker'],
    ]) expect((await screen.findByRole<HTMLOptionElement>('option', { name: label })).value).toBe(id)
    const add = (ref: string) => act(() => stageItemToFloatingAgent({ kind: 'element', ref, label: ref, serializedLine: ref }))
    add('shot_1')
    const clear = { name: t('agentClearQueue') }
    expect(screen.queryByRole('button', clear)).toBeNull()
    expect(document.querySelectorAll('[data-remove-staged-chip]')).toHaveLength(1)
    add('shot_2')
    const button = screen.getByRole('button', clear)
    expect(button.classList.contains('mw-float-quick-chip')).toBe(true)
    expect(button.textContent).toBe(zh ? '清空' : 'Clear')
    fireEvent.click(button)
    expect(document.querySelectorAll('[data-staged-chip]')).toHaveLength(0)
    expect(screen.queryByRole('button', clear)).toBeNull()
  })

  it('follows the Go event transport from ready to SSE to fallback polling', async () => {
    let source!: TestSource
    class TestSource extends EventTarget {
      onopen?: () => void
      onerror?: () => void
      constructor() { super(); source = this }
      close() {}
    }
    vi.stubGlobal('EventSource', TestSource)
    const { rpc } = mockRpc(() => ({ ok: true, data: {} }))
    cleanups.push(subscribeGoClosureEvents(() => undefined, rpc), registerMuweavePanelId('theater'))
    setFloatingAgentMode('panel')
    setFloatingAgentTargetBot('go-producer')
    render(<FloatingAgentOverlay t={tZh} rpc={rpc} activePanelIdFallback="theater" />)
    const status = await screen.findByRole('status')
    expect(status.textContent).toBe('就绪')
    expect(document.querySelector('[data-fa-go-session-select]')).toBeNull()
    act(() => source.onopen?.())
    expect(status.textContent).toBe('SSE 实时')
    await act(async () => { source.onerror?.(); source.onerror?.() })
    expect(status.textContent).toBe('轮询同步')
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
              trace: [{ id: 's1', sub_role: 'producer', label: '读取项目实时状态', tool: 'project_status', status: 'done', safe_refs: ['char_hero'] }],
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

    expect(screen.queryByRole('button', { name: 'char_hero' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '查看轨迹' }))
    const step = view.container.querySelector<HTMLElement>('[data-fa-trace-step="s1"]')!
    fireEvent.click(within(step).getByRole('button', { name: 'char_hero' }))
    expect(openSpy).toHaveBeenLastCalledWith('http://127.0.0.1:4196/#/app/canvas?focus=bible%3Achar_hero', '_blank', 'noopener,noreferrer')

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
    expect(gateView.container.textContent).toContain('已导出')
    expect(gateView.container.textContent).not.toContain('exported')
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

  it('resumes the latest session, switches history and send target, and selects the newly created session', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    cleanups.push(registerMuweavePanelId('muweave-theater'))
    setFloatingAgentMode('panel')
    setFloatingAgentTargetBot('go-producer')

    const sessions = Array.from({ length: 9 }, (_, i) => ({
      id: `sess_${i}`, title: `第${i}集复审`, updated_at: `2026-12-01T10:0${i}:00Z`,
    }))
    let finishSlowRead!: () => void
    const slowRead = new Promise<void>((resolve) => { finishSlowRead = resolve })
    const { rpc, calls } = mockRpc(async (action, payload) => {
      if (action === 'closure.status') return { ok: true, generation: 1, data: { available: true, activeTasteRules: [] } }
      if (action === 'closure.assistant.sessions.list') {
        return { ok: true, generation: 1, data: { sessions } }
      }
      if (action === 'closure.assistant.sessions.get') {
        const session = sessions.find((s) => s.id === payload?.sessionId)!
        if (session.id === 'sess_6') await slowRead
        if (session.id === 'sess_5') return { ok: false, error: { code: 'offline', message: '会话暂不可用' } }
        return {
          ok: true,
          generation: 1,
          data: {
            session: {
              ...session,
              title: `${session.title}（已归档）`,
              turns: [
                { id: 'a1', role: 'assistant', content: `${session.title}已开始`, created_at: session.updated_at },
                { id: 'a2', role: 'assistant', content: `${session.title}已完成`, created_at: session.updated_at },
              ],
            },
          },
        }
      }
      if (action === 'closure.assistant.sessions.create') {
        return { ok: true, generation: 2, data: { session: { id: 'sess_new', title: 'DSH 协作会话', updated_at: '2026-12-01T12:05:00Z', turns: [] } } }
      }
      if (action === 'closure.assistant.turn') return { ok: true, data: { sessionId: payload?.sessionId, turn: { id: 'a3', content: '镜头已定位' } } }
      return { ok: true, generation: 1, data: { bots: [], tasks: [] } }
    })

    const faView = render(<FloatingAgentOverlay t={tZh} rpc={rpc} activePanelIdFallback="muweave-theater" />)
    const select = await screen.findByRole<HTMLSelectElement>('combobox', { name: '制片人会话' })
    expect(select.matches('.mw-fa-bot-select[data-fa-go-session-select="true"]')).toBe(true)
    await waitFor(() => {
      expect(select.selectedOptions[0].textContent).toBe('第8集复审（已归档）')
      expect(faView.container.querySelector('[data-fa-go-history]')?.textContent).toContain('第8集复审已开始')
    })
    expect(Array.from(select.options, (o) => o.value)).toEqual(sessions.slice(1).reverse().map((s) => s.id))
    act(() => ingestGoRelayEvent({ seq: 1, type: 'assistant.step', data: { id: 's8', label: '第8集复审反馈', status: 'running' } }))
    expect(await screen.findByText(/第8集复审反馈/)).toBeTruthy()
    fireEvent.change(select, { target: { value: 'sess_6' } })
    expect((screen.getByRole('button', { name: tZh('agentSend') }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(select, { target: { value: 'sess_7' } })
    await screen.findByText('第7集复审已完成')
    await act(async () => finishSlowRead())
    expect(select.value).toBe('sess_7')
    expect(faView.container.querySelector('[data-fa-go-history]')?.textContent).toContain('第7集复审已开始')
    expect(screen.queryByText('第8集复审已完成')).toBeNull()
    expect(screen.queryByText(/第8集复审反馈/)).toBeNull()
    fireEvent.change(select, { target: { value: 'sess_5' } })
    expect(await screen.findByText('会话暂不可用')).toBeTruthy()
    expect(select.value).toBe('sess_7')
    expect(screen.getByText('第7集复审已完成')).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'shot_07' } })
    fireEvent.click(screen.getByRole('button', { name: tZh('agentSend') }))
    await screen.findByText('镜头已定位')
    expect(calls).toContainEqual(expect.objectContaining({ action: 'closure.assistant.turn', payload: expect.objectContaining({ sessionId: 'sess_7' }) }))

    fireEvent.click(faView.container.querySelector('[data-fa-open-studio-agent="true"]')!)
    expect(openSpy).toHaveBeenCalledWith('http://127.0.0.1:4196/#/agent', '_blank', 'noopener,noreferrer')

    fireEvent.click(faView.container.querySelector('[data-fa-new-go-session="true"]')!)
    await waitFor(() => {
      expect(calls.some((c) => c.action === 'closure.assistant.sessions.create')).toBe(true)
      expect(faView.container.querySelector('[data-fa-go-history="true"]')).toBeNull()
      expect(select.value).toBe('sess_new')
      expect(select.options).toHaveLength(8)
    })
  })
})
