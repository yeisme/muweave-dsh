import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { formatLocalStageLabel, formatProductionStepCount, recommendedWorkshopRouteForStage } from '../../go-kernel/stage-labels'
import { sanitizeGoString, type GoProjectsListResult } from '../../go-kernel/types'
import { STUDIO_V12_APPS, buildStudioDeepLink } from '../../studio-link'
import { publishMuweaveDataChanged, subscribeMuweaveDataChanged } from '../data-events'
import { openSafeStudio, setFloatingAgentMode, setFloatingAgentTargetBot } from '../floating-agent'
import { openGeneration } from '../generation-store'
import type { MuweaveTranslator } from '../i18n'
import { formatKeyHint } from '../keymap'
import { getSharedMuweaveRpcClient, type MuweaveRpcClient } from '../rpc-client'
import { Callout, EmptyState, Icon, StatusTag } from '../ui'

export type InboxLabelFilter = 'all' | 'needs_approval' | 'needs_info' | 'needs_reconcile' | 'circuit_open'

export interface InboxItemView {
  itemId: string
  priority?: 1 | 2 | 3 | 4
  category?: 'approval' | 'info' | 'reconcile' | 'circuit'
  label?: string
  kind?: string
  workspaceId?: string
  title: string
  summary?: string
  createdAt?: string
  updatedAt?: string
  snoozeUntil?: string
  jobId?: string
  taskId?: string
  botId?: string
  capabilityId?: string
  traceId?: string
  revision?: number
  status: string
  nextAction?: string
  source?: 'dsh' | 'go-kernel'
  gateCode?: 'waiting_bible_lock' | 'waiting_spend_approval'
  approvalId?: string
  tasteRuleId?: string
  estimatedMinor?: number
  shotCount?: number
  sourceTag?: string
  studioUrl?: string
}

interface GoKernelSummaryView {
  status: 'ready' | 'offline' | 'unavailable'
  studioBaseUrl: string
  projectId?: string
  workspaceProjectId?: string
  projectMatch?: 'matched' | 'mismatch' | 'unbound'
  stage?: string
  projectTitle?: string
  bibleLocked?: number
  bibleTotal?: number
  activeTasteRuleCount?: number
  estimatedMinor?: number
  confirmedMinor?: number
  remainingMinor?: number
  currency?: string
  reason?: string
}

interface BotRow { botId: string; role: string; state: string; revision?: number }
interface TaskRow { status: string; assignedTo?: { botId?: string } }

export interface AgentControlDrawerProps {
  open: boolean
  onClose: () => void
  rpc?: MuweaveRpcClient
  t: MuweaveTranslator
  workspaceId?: string
  onChanged?: () => void
  onFocusBot?: (botId: string) => void
}

const isRec = (x: InboxItemView) =>
  x.status === 'orphaned' || x.status === 'stale' || x.kind === 'task_reconcile' || x.kind === 'job_reconcile' || x.category === 'reconcile' || x.label === 'needs_reconcile'

function lblOf(x: InboxItemView): Exclude<InboxLabelFilter, 'all'> {
  if (x.category === 'circuit' || x.kind === 'bot_circuit' || x.status === 'circuit_open') return 'circuit_open'
  if (isRec(x)) return 'needs_reconcile'
  return x.category === 'approval' || x.kind === 'job_approval' || x.label === 'needs_approval' ? 'needs_approval' : 'needs_info'
}

const FILTER_LABELS = {
  all: ['全部', 'All'],
  needs_approval: ['待批准', 'Needs Approval'],
  needs_info: ['待补充', 'Needs Info'],
  needs_reconcile: ['待对账', 'Needs Reconcile'],
  circuit_open: ['熔断', 'Circuit Open'],
} as const satisfies Record<InboxLabelFilter, readonly [string, string]>
const FILTERS = Object.keys(FILTER_LABELS) as InboxLabelFilter[]

function inboxSummary(summary: string, en: boolean) {
  const safe = sanitizeGoString(summary)
  if (en) return safe
  if (safe === 'Orphaned task requires reconcile') return '任务已失去关联，需要对账。'
  if (safe === 'Stale running task requires reconcile') return '运行中的任务长时间未更新，需要对账。'
  if (safe === 'Circuit open after repeated failures') return '连续失败，断路器已熔断。'
  return safe.replace(/^Circuit open \((.+)\)$/, '断路器已熔断（$1）')
}

const arr = <T,>(r: { ok?: boolean; data?: Record<string, unknown> } | null, k: string): T[] =>
  r?.ok && Array.isArray(r.data?.[k]) ? (r.data[k] as T[]) : []

const Row = ({ children, ...p }: { children: ReactNode; [k: string]: unknown }) => <div className="mw-row" data-gap="xs" {...p}>{children}</div>
const Stack = ({ children, ...p }: { children: ReactNode; [k: string]: unknown }) => <ul className="mw-stack" data-gap="xs" {...p}>{children}</ul>

export function AgentControlDrawer({ open, onClose, rpc, t, workspaceId, onChanged, onFocusBot }: AgentControlDrawerProps) {
  const client = useMemo(() => rpc ?? getSharedMuweaveRpcClient(), [rpc])
  const en = t('langCode') === 'en'
  const L = (z: string, e: string) => (en ? e : z)
  const sc = useMemo(() => (workspaceId ? { workspaceId } : {}), [workspaceId])
  const closeRef = useRef<HTMLButtonElement | null>(null)
  const retRef = useRef<Element | null>(null)
  const latestLoad = useRef(0)

  const [d, setD] = useState<{ items: InboxItemView[]; bots: BotRow[]; tasks: TaskRow[]; goKernel?: GoKernelSummaryView }>({ items: [], bots: [], tasks: [] })
  const [flt, setFlt] = useState<InboxLabelFilter>('all')
  const [directory, setDirectory] = useState<GoProjectsListResult>()
  const [idleOpen, setIdleOpen] = useState(false)
  const [ui, setUi] = useState<{ l?: boolean; b?: string; e?: string; m?: string }>({})

  const load = useCallback(async () => {
    const request = ++latestLoad.current
    setUi((s) => ({ ...s, l: true }))
    const [a, b, c] = await Promise.all((['inbox.list', 'bot.roster', 'task.list'] as const).map((m) => client.call<Record<string, unknown>>(m as never, sc).catch(() => null)))
    const gk = a?.ok && a.data && typeof a.data.goKernel === 'object' && a.data.goKernel !== null ? (a.data.goKernel as GoKernelSummaryView) : undefined
    if (request !== latestLoad.current) return
    setDirectory(undefined)
    setD({ items: arr(a, 'items'), bots: arr(b, 'bots'), tasks: arr(c, 'tasks'), goKernel: gk })
    setUi((s) => ({ ...s, l: false }))
    if (gk?.status === 'ready') {
      const res = await client.call<GoProjectsListResult>('closure.projects.list', sc).catch(() => null)
      if (request === latestLoad.current && res?.ok) setDirectory(res.data)
    }
  }, [client, sc])

  useEffect(() => {
    if (!open) return undefined
    setUi((s) => ({ ...s, e: undefined }))
    void load()
    const unsubscribe = subscribeMuweaveDataChanged(({ source }) => { if (source === 'go-kernel') void load() })
    retRef.current = typeof document === 'undefined' ? null : document.activeElement
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => closeRef.current?.focus()) : 0
    const onKey = (ev: KeyboardEvent) => { if (!ev.isComposing && ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); onClose() } }
    window.addEventListener('keydown', onKey, true)
    return () => {
      latestLoad.current++
      unsubscribe()
      if (typeof cancelAnimationFrame === 'function' && raf) cancelAnimationFrame(raf)
      window.removeEventListener('keydown', onKey, true)
      if (retRef.current instanceof HTMLElement && retRef.current.isConnected) retRef.current.focus()
    }
  }, [open, load, onClose])

  const vw = useMemo(() => {
    const cnt: Record<InboxLabelFilter, number> = { all: d.items.length, needs_approval: 0, needs_info: 0, needs_reconcile: 0, circuit_open: 0 }
    for (const it of d.items) cnt[lblOf(it)] += 1
    const act = new Set(d.tasks.filter((tk) => tk.assignedTo?.botId && /^(?:running|assigned|waiting_)/.test(tk.status)).map((tk) => tk.assignedTo!.botId!))
    const attn: BotRow[] = [], idle: BotRow[] = []
    for (const b of d.bots) if (b.state !== 'retired') (b.state === 'circuit_open' || b.state === 'paused' || b.state === 'read_only' || act.has(b.botId) ? attn : idle).push(b)
    return { cnt, vis: flt === 'all' ? d.items : d.items.filter((it) => lblOf(it) === flt), attn, idle }
  }, [d, flt])

  const run = async (k: string, okText: string, action: string, payload: Record<string, unknown>, humanAction = false) => {
    setUi({ b: k })
    const r = await client.call(action as never, payload, undefined, humanAction ? { humanAction: true } : undefined)
    if (!r.ok) { setUi({ e: r.error.message || r.error.code }); return }
    setUi({ m: okText })
    const goAction = action.startsWith('closure.')
    if (!goAction) await load()
    publishMuweaveDataChanged({ source: goAction ? 'go-kernel' : 'bot-task' })
    onChanged?.()
  }

  const opt = (r?: number, ws?: string) => ({ ...(typeof r === 'number' ? { expectedRevision: r } : {}), ...(ws ? { workspaceId: ws } : sc) })
  const resetCir = (botId: string, rev?: number, ws?: string) =>
    run(`c:${botId}`, L(`已重置 ${botId}`, `Reset ${botId}`), 'bot.circuit', { botId, action: 'reset', targetState: 'active', ...opt(rev ?? d.bots.find((b) => b.botId === botId)?.revision, ws) })
  const goBot = (botId: string) => { setFloatingAgentTargetBot(botId); setFloatingAgentMode('panel'); onFocusBot?.(botId); onClose() }
  if (!open) return null
  const title = L('Agent 控制中心', 'Agent Control'), lang = en ? 'en' : 'zh'
  const btn = (lbl: string, fn: () => void, attrs: Record<string, string>, v = 'quiet', dis?: boolean) => (
    <button key={lbl} type="button" className="mw-dsh-btn" data-variant={v} data-size="sm" disabled={dis} onClick={fn} {...attrs}>{lbl}</button>
  )

  const rstLbl = L('重置断路器', 'Reset Breaker')
  const botRow = (b: BotRow) => {
    const cir = b.state === 'circuit_open', p = b.state === 'paused'
    return (
      <li key={b.botId} className="mw-dsh-card" data-ac-bot-row={b.botId} data-bot-state={b.state}>
        <div className="mw-spread">
          <Row><span className="mw-title">{b.botId}</span><span className="mw-chip">{b.role}</span><StatusTag status={cir ? 'blocked' : b.state} lang={lang} label={cir ? L('熔断', 'Circuit Open') : undefined} /></Row>
          <Row>
            {cir
              ? btn(rstLbl, () => void resetCir(b.botId, b.revision), { 'data-ac-reset-circuit': b.botId }, 'primary', ui.b === `c:${b.botId}`)
              : btn(p ? L('恢复', 'Resume') : L('暂停', 'Pause'), () => void run(`p:${b.botId}`, b.botId, 'bot.pause', { botId: b.botId, paused: !p, ...opt(b.revision), idempotencyKey: `ac-${b.botId}-${Date.now()}` }), { 'data-ac-toggle-pause': b.botId }, 'quiet', ui.b === `p:${b.botId}`)}
            {btn(L('会话', 'Thread'), () => goBot(b.botId), { 'data-ac-switch-bot': b.botId }, 'ghost')}
          </Row>
        </div>
      </li>
    )
  }

  const acts = (it: InboxItemView, k: Exclude<InboxLabelFilter, 'all'>) => {
    if (k === 'circuit_open' && it.botId) return btn(rstLbl, () => void resetCir(it.botId!, it.revision, it.workspaceId), { 'data-ac-reset-circuit': it.botId }, 'primary', ui.b === `c:${it.botId}`)
    if (isRec(it)) {
      const id = it.taskId ?? it.jobId ?? it.itemId, ok = Boolean(it.taskId || it.kind === 'task_reconcile')
      return btn(L('对账', 'Reconcile'), () => void run(`r:${it.itemId}`, id, ok ? 'task.reconcile' : 'operation.reconcile', ok ? { taskId: id, ...opt(it.revision, it.workspaceId) } : { operationRef: id }), { 'data-ac-reconcile-btn': it.itemId }, 'primary', ui.b === `r:${it.itemId}`)
    }
    const snz = btn(L('稍后', 'Snooze'), () => void run(`s:${it.itemId}`, it.title, 'inbox.list', { ...sc, snoozeItem: { itemId: it.itemId, snoozeUntil: new Date(Date.now() + 900_000).toISOString() } }), { 'data-ac-snooze-btn': it.itemId }, 'ghost', ui.b === `s:${it.itemId}`)
    if (it.kind === 'go_gate_bible') {
      const link = it.studioUrl ?? buildStudioDeepLink({ baseUrl: d.goKernel?.studioBaseUrl, app: 'canvas', view: 'bible' })
      return <>{btn(L('去 Studio 锁圣经', 'Lock in Studio'), () => openSafeStudio(link), { 'data-ac-open-studio-bible': it.itemId }, 'primary')}{snz}</>
    }
    if (it.kind === 'go_gate_spend') {
      const link = it.studioUrl ?? buildStudioDeepLink({ baseUrl: d.goKernel?.studioBaseUrl, app: 'storyboard', view: 'cost' })
      return (
        <>
          {btn(L('去 Studio 批复', 'Review in Studio'), () => openSafeStudio(link), { 'data-ac-open-studio-spend': it.approvalId ?? it.itemId }, 'primary')}
          {it.approvalId ? btn(L('确认批复', 'Approve Spend'), () => void run(`g:${it.approvalId}`, L('已批复生成费用', 'Spend approved'), 'closure.spend.approve', { approvalId: it.approvalId }, true), { 'data-ac-approve-spend': it.approvalId }, 'quiet', ui.b === `g:${it.approvalId}`) : null}
          {snz}
        </>
      )
    }
    if (it.kind === 'go_taste_candidate' && it.tasteRuleId) {
      return (
        <>
          {btn(L('采纳跨集', 'Adopt Rule'), () => void run(`ta:${it.tasteRuleId}`, L('已纳入跨集品味规则', 'Taste rule activated'), 'closure.taste_rule.toggle', { id: it.tasteRuleId, status: 'active' }), { 'data-ac-adopt-taste': it.tasteRuleId }, 'primary', ui.b === `ta:${it.tasteRuleId}`)}
          {btn(L('忽略', 'Dismiss'), () => void run(`td:${it.tasteRuleId}`, L('已忽略候选规则', 'Taste rule dismissed'), 'closure.taste_rule.toggle', { id: it.tasteRuleId, status: 'dismissed' }), { 'data-ac-dismiss-taste': it.tasteRuleId }, 'ghost', ui.b === `td:${it.tasteRuleId}`)}
          {snz}
        </>
      )
    }
    if (k === 'needs_approval') return <>{btn(L('去生成台审批', 'Review in Desk'), () => { onClose(); openGeneration({ capabilityId: it.capabilityId }) }, { 'data-ac-open-approval': it.jobId ?? it.itemId }, 'primary')}{snz}</>
    return <>{it.botId ? btn(L('打开会话', 'Open Thread'), () => goBot(it.botId!), { 'data-ac-answer-bot': it.botId }) : null}{snz}</>
  }

  const gk = d.goKernel
  const projects = directory?.available && Array.isArray(directory.projects) ? directory.projects : undefined
  const stage = gk?.stage
  const recommended = recommendedWorkshopRouteForStage(stage)
  const projectTitle = sanitizeGoString(gk?.projectTitle ?? L('本地闭环', 'Go Closure'))
  const match = gk?.projectMatch
  const workspaceProject = sanitizeGoString(gk?.workspaceProjectId ?? '')
  const projectsUrl = gk && buildStudioDeepLink({ baseUrl: gk.studioBaseUrl, app: 'projects' })
  const studioHome = gk ? buildStudioDeepLink({ baseUrl: gk.studioBaseUrl, app: 'storyboard' }) : undefined
  const node = (
    <div className="mw-dsh-root mw-ac-drawer-portal" role="presentation" data-ac-portal>
      <div className="mw-ac-scrim" role="presentation" onClick={onClose} />
      <aside className="mw-ac-drawer" role="dialog" aria-modal="true" aria-label={title} data-muweave-agent-control-drawer="true">
        <header className="mw-spread">
          <div className="mw-stack" data-gap="xs"><h2 className="mw-dsh-title">{title}</h2><span className="mw-dsh-muted">{formatKeyHint('mod+shift+a')}</span></div>
          <Row>
            <button type="button" className="mw-dsh-btn" data-variant="ghost" data-size="sm" disabled={ui.l} aria-label={L('刷新', 'Refresh')} onClick={() => void load()}><Icon name="sync" /></button>
            <button ref={closeRef} type="button" className="mw-dsh-btn" data-icon="true" data-variant="ghost" data-size="sm" aria-label={L('关闭', 'Close')} onClick={onClose}><Icon name="close" /></button>
          </Row>
        </header>
        {gk ? (
          gk.status === 'ready' ? (
            <div className="mw-ac-go-bar" data-ac-go-status="ready">
              <div className="mw-spread">
                <Row><span className="mw-title">{projectTitle}</span><span className="mw-chip">{formatLocalStageLabel(stage, undefined, lang)} · {formatProductionStepCount(stage)}</span></Row>
                {studioHome ? btn(L('打开 Studio', 'Open Studio'), () => openSafeStudio(studioHome), { 'data-ac-open-studio': 'true' }, 'quiet') : null}
              </div>
              <Row>
                {typeof gk.bibleTotal === 'number' ? <span className="mw-chip">{L(`圣经 ${gk.bibleLocked ?? 0}/${gk.bibleTotal}`, `Bible ${gk.bibleLocked ?? 0}/${gk.bibleTotal}`)}</span> : null}
                {typeof gk.confirmedMinor === 'number' ? <span className="mw-chip">{L(`已确认 ¥${(gk.confirmedMinor / 100).toFixed(2)}`, `Spent ¥${(gk.confirmedMinor / 100).toFixed(2)}`)}</span> : null}
                {typeof gk.activeTasteRuleCount === 'number' ? <span className="mw-chip">{L(`品味规则 ${gk.activeTasteRuleCount}`, `Taste ${gk.activeTasteRuleCount}`)}</span> : null}
              </Row>
              <div className="mw-row" data-gap="xs" data-ac-studio-apps="true">
                {STUDIO_V12_APPS.map((item) => {
                  const appUrl = buildStudioDeepLink({ baseUrl: gk.studioBaseUrl, app: item.app })
                  const best = item.app === recommended
                  return btn(L(item.zh, item.en) + (best ? L(' · 推荐', ' · Recommended') : ''),
                    () => openSafeStudio(appUrl), { 'data-ac-studio-app': item.app }, best ? 'primary' : 'quiet', !appUrl)
                })}
              </div>
              {projects && (
                <details data-ac-go-projects="true">
                  <summary>{L('可用 Go 项目', 'Available Go projects')} ({projects.length})</summary>
                  <ul>{projects.map((p) => <li key={p.project_id}>{p.title}{p.stage && ' · ' + formatLocalStageLabel(p.stage, undefined, lang)}{p.active && L(' · 当前', ' · Active')}</li>)}</ul>
                </details>
              )}
              {directory?.available === false && <span className="mw-dsh-muted">{L('项目列表暂不可用', 'Project list unavailable')}</span>}
              {match === 'mismatch' || match === 'unbound' ? (
                <div data-ac-go-mismatch="true">
                  <Callout tone="warn" role="status">
                    {match === 'unbound' ? L('工作区尚未绑定。', 'This workspace is unbound. ') : L('工作区与 Go 项目不一致。', 'Workspace and Go projects differ. ')}
                    {workspaceProject && ' (' + workspaceProject + ') '}
                    {L(`请打开「${projectTitle}」的工作区，或在 Studio 选择对应项目。`, `Open the workspace for “${projectTitle}”, or choose the matching project in Studio.`)}
                    {projectsUrl && <a href={projectsUrl} target="_blank" rel="noopener noreferrer">{L('Studio 项目中心', 'Studio projects')}</a>}
                  </Callout>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="mw-ac-go-bar mw-dsh-muted" data-ac-go-status={gk.status}>
              {L('本地 Go 闭环未连接（127.0.0.1:4196）', 'Local Go closure offline (127.0.0.1:4196)')}
            </div>
          )
        ) : null}
        {ui.e ? <Callout tone="bad" role="alert">{ui.e}</Callout> : null}
        {ui.m ? <Callout tone="ok" role="status">{ui.m}</Callout> : null}
        <Row role="group" aria-label={L('筛选', 'Filter')}>
          {FILTERS.map((id) => (
            <button key={id} type="button" className="mw-ac-filter-btn" data-ac-filter={id} aria-pressed={flt === id} data-selected={flt === id ? 'true' : 'false'} onClick={() => setFlt(id)}>
              {FILTER_LABELS[id][en ? 1 : 0]} <span className="mw-dsh-code">{vw.cnt[id]}</span>
            </button>
          ))}
        </Row>
        {vw.vis.length === 0 ? <EmptyState icon="inbox">{L('暂无需要介入的事项。', 'No items.')}</EmptyState> : (
          <Stack>
            {vw.vis.map((it) => {
              const k = lblOf(it)
              return (
                <li key={it.itemId} className="mw-dsh-card" data-ac-inbox-item={it.itemId} data-ac-label={k}>
                  <div className="mw-spread"><span className="mw-title">{it.title}</span><StatusTag status={it.status} lang={lang} /></div>
                  {it.summary ? <p className="mw-dsh-muted">{inboxSummary(it.summary, en)}</p> : null}
                  <Row><span className="mw-chip">{FILTER_LABELS[k][en ? 1 : 0]}</span>{it.botId ? <span className="mw-chip">{it.botId}</span> : null}{it.taskId || it.jobId ? <span className="mw-dsh-code">{it.taskId ?? it.jobId}</span> : null}</Row>
                  <Row data-ac-item-actions={it.itemId}>{acts(it, k)}</Row>
                </li>
              )
            })}
          </Stack>
        )}
        <h3 className="mw-eyebrow">{L('Bot 状态与断路器', 'Bots & Breakers')}</h3>
        {vw.attn.length > 0 ? <Stack>{vw.attn.map(botRow)}</Stack> : null}
        {vw.idle.length > 0 ? (
          <>
            <button type="button" className="mw-ac-collapse-btn" aria-expanded={idleOpen} data-ac-toggle-idle="true" onClick={() => setIdleOpen((v) => !v)}>
              <span>{L(`空闲 Bot (${vw.idle.length})`, `Idle Bots (${vw.idle.length})`)}</span><Icon name={idleOpen ? 'collapse' : 'expand'} />
            </button>
            {idleOpen ? <Stack data-ac-idle-bots-list="true">{vw.idle.map(botRow)}</Stack> : null}
          </>
        ) : null}
      </aside>
    </div>
  )
  return typeof document !== 'undefined' && document.body ? createPortal(node, document.body) : node
}
