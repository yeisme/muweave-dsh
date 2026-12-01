import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { publishMuweaveDataChanged } from '../data-events'
import { setFloatingAgentMode, setFloatingAgentTargetBot } from '../floating-agent'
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

const FILTERS: ReadonlyArray<readonly [InboxLabelFilter, string, string]> = [
  ['all', '全部', 'All'], ['needs_approval', '待批准', 'Needs Approval'], ['needs_info', '待补充', 'Needs Info'], ['needs_reconcile', '待对账', 'Needs Reconcile'], ['circuit_open', '熔断', 'Circuit Open'],
]

const arr = <T,>(r: { ok?: boolean; data?: Record<string, unknown> } | null, k: string): T[] =>
  r?.ok && Array.isArray(r.data?.[k]) ? (r.data[k] as T[]) : []

export function AgentControlDrawer({ open, onClose, rpc, t, workspaceId, onChanged, onFocusBot }: AgentControlDrawerProps) {
  const client = useMemo(() => rpc ?? getSharedMuweaveRpcClient(), [rpc])
  const en = t('langCode') === 'en'
  const L = (z: string, e: string) => (en ? e : z)
  const sc = useMemo(() => (workspaceId ? { workspaceId } : {}), [workspaceId])
  const closeRef = useRef<HTMLButtonElement | null>(null)
  const retRef = useRef<Element | null>(null)

  const [d, setD] = useState<{ items: InboxItemView[]; bots: BotRow[]; tasks: TaskRow[] }>({ items: [], bots: [], tasks: [] })
  const [flt, setFlt] = useState<InboxLabelFilter>('all')
  const [idleOpen, setIdleOpen] = useState(false)
  const [ui, setUi] = useState<{ l?: boolean; b?: string; e?: string; m?: string }>({})

  const load = useCallback(async () => {
    setUi((s) => ({ ...s, l: true }))
    const [a, b, c] = await Promise.all((['inbox.list', 'bot.roster', 'task.list'] as const).map((m) => client.call<Record<string, unknown>>(m as never, sc).catch(() => null)))
    setD({ items: arr(a, 'items'), bots: arr(b, 'bots'), tasks: arr(c, 'tasks') })
    setUi((s) => ({ ...s, l: false }))
  }, [client, sc])

  useEffect(() => {
    if (!open) return undefined
    setUi((s) => ({ ...s, e: undefined }))
    void load()
    retRef.current = typeof document === 'undefined' ? null : document.activeElement
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => closeRef.current?.focus()) : 0
    const onKey = (ev: KeyboardEvent) => { if (!ev.isComposing && ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); onClose() } }
    window.addEventListener('keydown', onKey, true)
    return () => {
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

  const run = async (k: string, okText: string, action: string, payload: Record<string, unknown>) => {
    setUi({ b: k })
    const r = await client.call(action as never, payload)
    if (!r.ok) { setUi({ e: r.error.message || r.error.code }); return }
    setUi({ m: okText })
    await load()
    publishMuweaveDataChanged({ source: 'bot-task' })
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
  const Row = ({ children, ...p }: { children: ReactNode; [k: string]: unknown }) => <div className="mw-row" data-gap="xs" {...p}>{children}</div>

  const rstLbl = L('重置断路器', 'Reset Breaker')
  const Stack = ({ children, ...p }: { children: ReactNode; [k: string]: unknown }) => <ul className="mw-stack" data-gap="xs" {...p}>{children}</ul>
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
    if (isRec(it)) {
      const id = it.taskId ?? it.jobId ?? it.itemId, ok = Boolean(it.taskId || it.kind === 'task_reconcile')
      return btn(L('对账', 'Reconcile'), () => void run(`r:${it.itemId}`, id, ok ? 'task.reconcile' : 'operation.reconcile', ok ? { taskId: id, ...opt(it.revision, it.workspaceId) } : { operationRef: id }), { 'data-ac-reconcile-btn': it.itemId }, 'primary', ui.b === `r:${it.itemId}`)
    }
    if (k === 'circuit_open' && it.botId) return btn(rstLbl, () => void resetCir(it.botId!, it.revision, it.workspaceId), { 'data-ac-reset-circuit': it.botId }, 'primary', ui.b === `c:${it.botId}`)
    const snz = btn(L('稍后', 'Snooze'), () => void run(`s:${it.itemId}`, it.title, 'inbox.list', { ...sc, snoozeItem: { itemId: it.itemId, snoozeUntil: new Date(Date.now() + 900_000).toISOString() } }), { 'data-ac-snooze-btn': it.itemId }, 'ghost', ui.b === `s:${it.itemId}`)
    if (k === 'needs_approval') return <>{btn(L('去生成台审批', 'Review in Desk'), () => { onClose(); openGeneration({ capabilityId: it.capabilityId }) }, { 'data-ac-open-approval': it.jobId ?? it.itemId }, 'primary')}{snz}</>
    return <>{it.botId ? btn(L('打开会话', 'Open Thread'), () => goBot(it.botId!), { 'data-ac-answer-bot': it.botId }) : null}{snz}</>
  }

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
        {ui.e ? <Callout tone="bad" role="alert">{ui.e}</Callout> : null}
        {ui.m ? <Callout tone="ok" role="status">{ui.m}</Callout> : null}
        <Row role="group" aria-label={L('筛选', 'Filter')}>
          {FILTERS.map(([id, z, e]) => (
            <button key={id} type="button" className="mw-ac-filter-btn" data-ac-filter={id} aria-pressed={flt === id} data-selected={flt === id ? 'true' : 'false'} onClick={() => setFlt(id)}>
              {L(z, e)} <span className="mw-dsh-code">{vw.cnt[id]}</span>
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
                  {it.summary ? <p className="mw-dsh-muted">{it.summary}</p> : null}
                  <Row><span className="mw-chip" data-mono="true">{k}</span>{it.botId ? <span className="mw-chip">{it.botId}</span> : null}{it.taskId || it.jobId ? <span className="mw-dsh-code">{it.taskId ?? it.jobId}</span> : null}</Row>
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
