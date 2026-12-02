import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { parseAgentRefUris } from '@yeisme/muweave-bundle/consumer'
import {
  sanitizeGoString,
  type GoAssistantSession,
  type GoAssistantSessionSummary,
  type GoAssistantTurn,
  type GoInternalTraceStep,
  type GoPendingAction,
  type GoTasteRule,
} from '../go-kernel/types'
import type { MuweaveElementSummaryV1 } from '../protocol'
import { buildStudioDeepLink, normalizeGoSafeRef, validateStudioBaseUrl, type StudioRouteId } from '../studio-link'
import { getGoClosureEventsSnapshot, subscribeGoClosureEvents } from './closure-events'
import { publishMuweaveDataChanged, subscribeMuweaveDataChanged } from './data-events'
import type { MuweaveTranslator } from './i18n'
import { getSharedMuweaveRpcClient, type MuweaveRpcClient } from './rpc-client'
import { elementIdFromRef } from './session-log'
import {
  getActiveTheaterRoomId,
  publishPendingFocusRef,
  roomIdForDomain,
  setActiveTheaterRoom,
  subscribeTheater,
} from './theater/registry'
import { createMuweaveMemoryAtSource, sessionRefFrom } from './triggers'
import { Icon, IconButton } from './ui'

export const FLOATING_AGENT_INDIVIDUAL_CHIP_LIMIT = 8
export const FLOATING_AGENT_MAX_STAGED_BYTES = 32 * 1024

export interface StageItemsResult {
  stagedCount: number
  grouped: boolean
  truncatedCount: number
}

export type FloatingAgentMode = 'pill' | 'bar' | 'panel'

export interface PageRectBounds {
  left: number
  width: number
}

export interface StagedComposerItem {
  id: string
  kind: 'element' | 'template' | 'skill' | 'memory' | 'learning'
  ref: string
  label: string
  serializedLine: string
}

interface FloatingAgentStoreState {
  activeMuweavePanelIds: Set<string>
  pageBounds: PageRectBounds | undefined
  mode: FloatingAgentMode
  staged: StagedComposerItem[]
  draftText: string
  knownElements: MuweaveElementSummaryV1[]
  targetBotId: string
  backgroundWorkerCount: number
}

interface SharedFloatingStoreHolder {
  state: FloatingAgentStoreState
  listeners: Set<() => void>
}

declare global {
  // eslint-disable-next-line no-var
  var __YEISME_MUWEAVE_FLOAT_STORE__: SharedFloatingStoreHolder | undefined
}

function getHolder(): SharedFloatingStoreHolder {
  if (!globalThis.__YEISME_MUWEAVE_FLOAT_STORE__) {
    globalThis.__YEISME_MUWEAVE_FLOAT_STORE__ = {
      state: {
        activeMuweavePanelIds: new Set<string>(),
        pageBounds: undefined,
        mode: 'bar',
        staged: [],
        draftText: '',
        knownElements: [],
        targetBotId: 'muweave-manager',
        backgroundWorkerCount: 0,
      },
      listeners: new Set<() => void>(),
    }
  }
  return globalThis.__YEISME_MUWEAVE_FLOAT_STORE__
}

function notifyListeners(): void {
  for (const fn of getHolder().listeners) fn()
}

export function subscribeFloatingAgent(listener: () => void): () => void {
  const h = getHolder()
  h.listeners.add(listener)
  return () => {
    h.listeners.delete(listener)
  }
}

export function getFloatingAgentSnapshot(): FloatingAgentStoreState {
  return getHolder().state
}

export function registerMuweavePanelId(panelId: string): () => void {
  const h = getHolder()
  const nextSet = new Set(h.state.activeMuweavePanelIds)
  nextSet.add(panelId)
  h.state = { ...h.state, activeMuweavePanelIds: nextSet }
  notifyListeners()
  return () => {
    const cur = getHolder()
    const afterSet = new Set(cur.state.activeMuweavePanelIds)
    afterSet.delete(panelId)
    cur.state = { ...cur.state, activeMuweavePanelIds: afterSet }
    notifyListeners()
  }
}

export function publishMuweavePageBounds(bounds: PageRectBounds | undefined): void {
  const h = getHolder()
  h.state = { ...h.state, pageBounds: bounds }
  notifyListeners()
}

export function publishKnownElementsForTriggers(elements: MuweaveElementSummaryV1[]): void {
  const h = getHolder()
  h.state = { ...h.state, knownElements: elements }
  notifyListeners()
}

export function setFloatingAgentMode(mode: FloatingAgentMode): void {
  const h = getHolder()
  h.state = { ...h.state, mode }
  notifyListeners()
}

export function setFloatingAgentDraft(text: string): void {
  const h = getHolder()
  h.state = { ...h.state, draftText: text }
  notifyListeners()
}

export function setFloatingAgentTargetBot(botId: string): void {
  const h = getHolder()
  const normalized = botId.trim() || 'muweave-manager'
  if (h.state.targetBotId === normalized) return
  h.state = { ...h.state, targetBotId: normalized }
  notifyListeners()
}

export function publishBackgroundWorkerCount(count: number): void {
  const h = getHolder()
  const safe = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0
  if (h.state.backgroundWorkerCount === safe) return
  h.state = { ...h.state, backgroundWorkerCount: safe }
  notifyListeners()
}

export function stageItemToFloatingAgent(item: Omit<StagedComposerItem, 'id'>): void {
  const h = getHolder()
  const exists = h.state.staged.some((s) => s.kind === item.kind && s.ref === item.ref)
  if (!exists) {
    const usedBytes = h.state.staged.reduce((acc, s) => acc + utf8ByteLength(s.serializedLine) + 1, 0)
    const nextSize = utf8ByteLength(item.serializedLine) + 1
    if (usedBytes + nextSize > FLOATING_AGENT_MAX_STAGED_BYTES) {
      return
    }
  }
  const nextStaged = exists
    ? h.state.staged
    : [...h.state.staged, { ...item, id: `${item.kind}:${item.ref}` }]
  const nextMode = h.state.mode === 'pill' ? 'bar' : h.state.mode
  h.state = { ...h.state, staged: nextStaged, mode: nextMode }
  notifyListeners()
}

function utf8ByteLength(text: string): number {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).byteLength
  return text.length * 2
}

/**
 * Stages 1+ references into the Floating Agent composer while strictly obeying the 32 KiB
 * per-send byte budget:
 * - `<= 8` unique items: appends individual deduplicated `@` chips.
 * - `> 8` unique items: folds into a single grouped manifest chip bounded to `maxBytes` (32 KiB).
 */
export function stageItemsToFloatingAgent(
  items: readonly Omit<StagedComposerItem, 'id'>[],
  options: { groupLabel?: string; maxBytes?: number } = {},
): StageItemsResult {
  const maxBytes = options.maxBytes ?? FLOATING_AGENT_MAX_STAGED_BYTES
  const unique: Array<Omit<StagedComposerItem, 'id'>> = []
  const seen = new Set<string>()
  for (const item of items) {
    const key = `${item.kind}:${item.ref}`
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(item)
  }
  if (unique.length === 0) return { stagedCount: 0, grouped: false, truncatedCount: 0 }

  const h = getHolder()
  const nextMode = h.state.mode === 'pill' ? 'bar' : h.state.mode

  if (unique.length <= FLOATING_AGENT_INDIVIDUAL_CHIP_LIMIT) {
    const existingIds = new Set(h.state.staged.map((s) => s.id))
    let usedBytes = h.state.staged.reduce((acc, s) => acc + utf8ByteLength(s.serializedLine) + 1, 0)
    const added: StagedComposerItem[] = []
    let truncatedCount = 0

    for (const item of unique) {
      const id = `${item.kind}:${item.ref}`
      if (existingIds.has(id)) continue
      const size = utf8ByteLength(item.serializedLine) + 1
      if (usedBytes + size > maxBytes) {
        truncatedCount += 1
        continue
      }
      usedBytes += size
      existingIds.add(id)
      added.push({ ...item, id })
    }

    h.state = { ...h.state, staged: [...h.state.staged, ...added], mode: nextMode }
    notifyListeners()
    return { stagedCount: added.length, grouped: false, truncatedCount }
  }

  // > 8 items: fold into one grouped manifest chip bounded to maxBytes
  const header = `# MuWeave Staged References (${unique.length} items)`
  const lines: string[] = [header]
  let usedBytes = utf8ByteLength(header)
  let included = 0
  let truncatedCount = 0
  const reserveFooter = 64

  for (const item of unique) {
    const bullet = `- ${item.serializedLine}`
    const cost = utf8ByteLength(bullet) + 1
    if (usedBytes + cost + reserveFooter > maxBytes) {
      truncatedCount += 1
      continue
    }
    usedBytes += cost
    lines.push(bullet)
    included += 1
  }
  if (truncatedCount > 0) {
    lines.push(`... (+${truncatedCount} truncated to stay within 32 KiB budget)`)
  }

  const groupRef = `muweave://group/${unique.length}/${encodeURIComponent(unique[0]!.ref.slice(0, 48))}`
  const groupChip: StagedComposerItem = {
    id: `element:${groupRef}`,
    kind: 'element',
    ref: groupRef,
    label: options.groupLabel ?? `${unique.length} 项参考图`,
    serializedLine: lines.join('\n'),
  }

  const filtered = h.state.staged.filter((s) => s.id !== groupChip.id)
  h.state = { ...h.state, staged: [...filtered, groupChip], mode: nextMode }
  notifyListeners()
  return { stagedCount: included, grouped: true, truncatedCount }
}

export function removeStagedItemFromFloatingAgent(id: string): void {
  const h = getHolder()
  const nextStaged = h.state.staged.filter((s) => s.id !== id)
  if (nextStaged.length === h.state.staged.length) return
  h.state = { ...h.state, staged: nextStaged }
  notifyListeners()
}

export function clearFloatingAgentStaged(): void {
  const h = getHolder()
  h.state = { ...h.state, staged: [] }
  notifyListeners()
}

interface QuickPromptChip {
  id: string
  labelZh: string
  labelEn: string
  promptZh: string
  promptEn: string
}

const ROOM_QUICK_CHIPS: Record<string, readonly QuickPromptChip[]> = {
  'muweave-drama': [
    { id: 'drama-missing', labelZh: '诊断缺媒镜头', labelEn: 'Diagnose missing media', promptZh: '请诊断当前剧集分镜中缺失关键帧、视频或音频的镜头，并按优先级给出补齐建议。', promptEn: 'Diagnose shots missing keyframe, video, or audio and prioritize fixes.' },
    { id: 'drama-revisions', labelZh: '汇总待修改批注', labelEn: 'Summarize revisions', promptZh: '请汇总当前所有标为「需修改」的镜头批注，整理成可执行返工清单。', promptEn: 'Summarize all needs_revision director notes into an actionable checklist.' },
  ],
  'muweave-script': [
    { id: 'script-hook', labelZh: '精修前3秒钩子', labelEn: 'Polish 3s hook', promptZh: '请检查本集开场前 3 秒钩子与核心冲突，给出更有张力的竖屏短剧改写建议。', promptEn: 'Review and sharpen the opening 3-second hook and conflict for vertical drama.' },
    { id: 'script-breakdown', labelZh: '按本场拆解 9:16 分镜', labelEn: 'Break down 9:16 shots', promptZh: '请按当前剧本场次拆解 9:16 竖屏分镜表，注明景别、运镜与建议时长。', promptEn: 'Break down the current script scene into a 9:16 vertical storyboard with timing.' },
  ],
  'muweave-assets': [
    { id: 'eikona-style-census', labelZh: '对比选中参考图画风一致性', labelEn: 'Compare visual style consistency', promptZh: '请对比当前选中的参考图，分析画风、色板断层与角色造型一致性，并给出建议保留的母版候选。', promptEn: 'Compare selected reference images for visual style, palette drift, and character consistency.' },
    { id: 'eikona-turnaround', labelZh: '角色三视图配方', labelEn: 'Character turnaround', promptZh: '请为当前主角生成一致性角色三视图提示词配方（正面/侧面/背面）。', promptEn: 'Draft a consistent 3-view character turnaround prompt recipe.' },
    { id: 'eikona-sunburst', labelZh: '核对 Sunburst 规格', labelEn: 'Check Sunburst spec', promptZh: '请核对当前视觉候选的 Sunburst 像素尺寸（WxH）与画幅比例是否合规。', promptEn: 'Verify Sunburst WxH pixel dimensions and aspect ratios for current candidates.' },
  ],
  'muweave-schedule': [
    { id: 'sched-week', labelZh: '建议本周排期', labelEn: 'Suggest weekly plan', promptZh: '请结合待排池与当前交付节点，建议本周最优发布排期方案。', promptEn: 'Suggest an optimal publishing schedule for this week from the backlog.' },
    { id: 'sched-risks', labelZh: '检查阻塞交付项', labelEn: 'Check blocked items', promptZh: '请排查本月已排内容中尚未就绪或存在资产阻塞的风险项。', promptEn: 'Check scheduled items this month for unready assets or delivery blockers.' },
  ],
}

const DEFAULT_QUICK_CHIPS: readonly QuickPromptChip[] = [
  { id: 'default-progress', labelZh: '汇总当前制作进度', labelEn: 'Production status', promptZh: '请汇总当前工作区的剧本、视觉、分镜与排期整体进度。', promptEn: 'Summarize current script, visual, storyboard, and schedule progress.' },
  { id: 'default-diagnose', labelZh: '检查阻塞与缺口', labelEn: 'Check blockers', promptZh: '请检查当前项目中的资产阻塞、审片待改项与未同步状态。', promptEn: 'Check project asset blockers, pending revisions, and sync health.' },
]

export interface DshFloatingAgentProps {
  t: MuweaveTranslator
  rpc?: MuweaveRpcClient
  workspaceId?: string
  usePanelInfo?: <R>(selector: (info: { activePanelId: string | null }) => R) => R
  activePanelIdFallback?: string | null
  onJumpToNativeSession?: (sessionId?: string, composedText?: string) => void
  resolveCurrentSessionId?: () => string | undefined
  onBindBotSession?: (botId: string) => Promise<string | undefined> | string | undefined
}

interface FloatBotRow {
  botId: string
  role?: string
  state?: string
  sessionRef?: string
}

const GO_SESSION_LIMIT = 8

function includeGoSession(sessions: GoAssistantSessionSummary[], session: GoAssistantSessionSummary) {
  return [session, ...sessions.filter((item) => item.id !== session.id)].slice(0, GO_SESSION_LIMIT)
}

const TRACE_REF_APPS: Readonly<Record<string, StudioRouteId>> = {
  shot: 'storyboard', bible: 'canvas', char: 'canvas', prop: 'canvas',
  sc: 'script', scene: 'script', beat: 'analysis', clip: 'analysis',
}

/**
 * Three-state Floating Agent mounted in DSH `shell.overlay`:
 * - Only renders when `activePanelId` belongs to one of our MuWeave global panels.
 * - Constrained strictly inside `.mw-dsh-root` published rectangle (`pageBounds`) so at 390px/768px
 *   it NEVER overlaps DSH's 56px left rail or `[data-slot="settings.launcher"] button`.
 * - Every mode (`pill`, `bar`, `panel`) carries `data-ready="true"` so accessibility trees never drop it.
 */
export function FloatingAgentOverlay({
  t,
  rpc,
  workspaceId,
  usePanelInfo,
  activePanelIdFallback: panelFb,
  onJumpToNativeSession: jumpSess,
  resolveCurrentSessionId: getSid,
  onBindBotSession: bindCb,
}: DshFloatingAgentProps) {
  const snap = useSyncExternalStore(subscribeFloatingAgent, getFloatingAgentSnapshot, getFloatingAgentSnapshot)
  const isEn = t('langCode') === 'en'
  const sessionUnavailable = isEn ? 'Session unavailable' : '会话不可用'
  const activeRoomId = useSyncExternalStore(subscribeTheater, getActiveTheaterRoomId, getActiveTheaterRoomId)
  const closureEv = useSyncExternalStore(subscribeGoClosureEvents, getGoClosureEventsSnapshot, getGoClosureEventsSnapshot)
  const [, setTick] = useState(0)
  const ar = useMemo(() => rpc ?? getSharedMuweaveRpcClient(), [rpc])
  const [bs, setBs] = useState<{ roster: FloatBotRow[]; workers: number; sess: { botId: string; ok: boolean; ref?: string } | null; bind?: boolean; mem: Array<Record<string, unknown>> }>({ roster: [], workers: 0, sess: null, mem: [] })
  const [goUi, setGoUi] = useState<{
    sessions: GoAssistantSessionSummary[]
    eventsAtSessionLoad?: ReturnType<typeof getGoClosureEventsSnapshot>
    requestedSessionId?: string
    sessionId?: string
    sessionTitle?: string
    busy?: boolean
    loadingSessions?: boolean
    reply?: string
    err?: string
    history: GoAssistantTurn[]
    trace: GoInternalTraceStep[]
    actions: GoPendingAction[]
    traceOpen?: boolean
    tasteCount: number
    studioBaseUrl?: string
  }>({ sessions: [], history: [], trace: [], actions: [], tasteCount: 0 })

  useEffect(() => {
    const onResize = () => setTick((n) => n + 1)
    if (typeof window !== 'undefined') {
      const initial = getFloatingAgentSnapshot()
      if (window.innerWidth <= 900 && initial.mode === 'bar' && !initial.staged.length && !initial.draftText) {
        setFloatingAgentMode('pill')
      }
      window.addEventListener('resize', onResize)
      return () => window.removeEventListener('resize', onResize)
    }
    return undefined
  }, [])

  const hostPanel = usePanelInfo ? usePanelInfo((info) => info.activePanelId) : (panelFb ?? null)
  const visible = Boolean(hostPanel && snap.activeMuweavePanelIds.has(hostPanel))

  const loadRoster = useCallback(async () => {
    if (!visible) return
    const sc = workspaceId ? { workspaceId } : {}
    const [r, tR] = await Promise.all((['bot.roster', 'task.list'] as const).map((m) => ar.call<Record<string, unknown>>(m as never, sc).catch(() => null)))
    setBs((s) => ({
      ...s,
      ...(r?.ok && Array.isArray(r.data?.bots) ? { roster: (r.data.bots as FloatBotRow[]).filter((b) => b.state !== 'retired') } : {}),
      ...(tR?.ok && Array.isArray(tR.data?.tasks) ? { workers: (tR.data.tasks as Array<{ status?: string; assignedTo?: { botId?: string } }>).filter((tk) => tk.assignedTo?.botId && tk.assignedTo.botId !== 'muweave-manager' && /^(?:running|assigned|waiting_)/.test(tk.status ?? '')).length } : {}),
    }))
    if (snap.mode === 'panel') {
      const cs = await ar.call<{ available?: boolean; activeTasteRules?: GoTasteRule[]; studioBaseUrl?: string }>('closure.status' as never, {}).catch(() => null)
      if (cs?.ok && cs.data) {
        setGoUi((g) => ({
          ...g,
          tasteCount: Array.isArray(cs.data.activeTasteRules) ? cs.data.activeTasteRules.length : 0,
          ...(typeof cs.data.studioBaseUrl === 'string' ? { studioBaseUrl: cs.data.studioBaseUrl } : {}),
        }))
      }
    }
  }, [ar, snap.mode, visible, workspaceId])

  useEffect(() => {
    if (!visible) return undefined
    void loadRoster()
    return subscribeMuweaveDataChanged(() => void loadRoster())
  }, [visible, loadRoster])

  const syncBot = useCallback(
    async (botId: string, bindRef?: string): Promise<{ ok: boolean; ref?: string }> => {
      if (botId === 'muweave-manager' || botId === 'go-producer') { setBs((s) => ({ ...s, sess: null })); return { ok: true, ref: botId === 'go-producer' ? 'go-producer' : getSid?.() } }
      const res = await ar.call((bindRef ? 'bot.session.bind' : 'bot.session.get') as never, bindRef ? { botId, workspaceId: workspaceId || 'default', sessionRef: bindRef } : { botId, ...(workspaceId ? { workspaceId } : {}) })
      const ref = res.ok ? (sessionRefFrom(res.data) ?? bindRef) : undefined
      if (!res.ok || !ref) { setBs((s) => ({ ...s, sess: { botId, ok: false } })); return { ok: false } }
      setBs((s) => ({ ...s, sess: { botId, ok: true, ref } }))
      if (bindRef) publishMuweaveDataChanged({ source: 'bot-task' })
      return { ok: true, ref }
    },
    [ar, getSid, workspaceId],
  )

  useEffect(() => { if (visible) void syncBot(snap.targetBotId) }, [visible, snap.targetBotId, syncBot])

  const goPanelOpen = visible && snap.targetBotId === 'go-producer' && snap.mode === 'panel'
  const goSessionPending = Boolean(goUi.requestedSessionId || (goPanelOpen && goUi.loadingSessions))
  useEffect(() => {
    if (!goPanelOpen) return
    const ac = new AbortController()
    setGoUi((g) => ({ ...g, loadingSessions: true }))
    void ar.call<{ sessions?: GoAssistantSessionSummary[] }>('closure.assistant.sessions.list', {}, ac.signal).catch(() => null).then((res) => {
      if (ac.signal.aborted) return
      if (!res?.ok) {
        setGoUi((g) => ({ ...g, loadingSessions: false, err: sanitizeGoString(res?.error.message || sessionUnavailable) }))
        return
      }
      const summaries = Array.isArray(res.data.sessions) ? res.data.sessions : []
      const sessions = [...summaries].sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || '')).slice(0, GO_SESSION_LIMIT)
      setGoUi((g) => {
        const active = g.sessions.find((s) => s.id === g.sessionId)
        return {
          ...g, loadingSessions: false,
          sessions: active && !sessions.some((s) => s.id === active.id) ? includeGoSession(sessions, active) : sessions,
          requestedSessionId: g.sessionId || g.busy ? g.requestedSessionId : sessions[0]?.id,
        }
      })
    })
    return () => ac.abort()
  }, [ar, goPanelOpen, sessionUnavailable])

  useEffect(() => {
    const sessionId = goUi.requestedSessionId
    if (!sessionId) return
    const ac = new AbortController()
    void ar.call<{ session?: GoAssistantSession }>('closure.assistant.sessions.get', { sessionId }, ac.signal).catch(() => null).then((res) => {
      if (ac.signal.aborted) return
      const session = res?.ok ? res.data.session : undefined
      if (!session || session.id !== sessionId) {
        const err = res && !res.ok ? sanitizeGoString(res.error.message || res.error.code) : sessionUnavailable
        setGoUi((g) => ({ ...g, requestedSessionId: undefined, err }))
        return
      }
      const history = Array.isArray(session.turns) ? session.turns.slice(-6) : []
      const last = [...history].reverse().find((turn) => turn.role === 'assistant')
      const eventsAtSessionLoad = getGoClosureEventsSnapshot()
      setGoUi((g) => ({
        ...g, requestedSessionId: undefined, sessionId: session.id, sessionTitle: session.title, history, eventsAtSessionLoad,
        reply: last?.content, trace: last?.trace ?? [], actions: last?.pending_actions ?? [], traceOpen: false, err: undefined,
      }))
    })
    return () => ac.abort()
  }, [ar, goUi.requestedSessionId, sessionUnavailable])

  const mSrc = useMemo(() => createMuweaveMemoryAtSource({ rpc: { call: (a, p, s) => ar.call(a as never, p, s) }, workspaceId }), [ar, workspaceId])
  const memM = useMemo(() => /(?:^|\s)@mem:([^\s]*)$/.exec(snap.draftText), [snap.draftText])

  useEffect(() => {
    if (!visible || snap.mode === 'pill' || !memM) { setBs((s) => (s.mem.length ? { ...s, mem: [] } : s)); return undefined }
    const ac = new AbortController()
    void Promise.resolve(mSrc.candidates({ sessionId: 'floating-agent' }, { query: `mem:${memM[1] ?? ''}`, signal: ac.signal }))
      .then((mem) => { if (!ac.signal.aborted) setBs((s) => ({ ...s, mem })) })
      .catch(() => { if (!ac.signal.aborted) setBs((s) => ({ ...s, mem: [] })) })
    return () => ac.abort()
  }, [visible, snap.mode, memM, mSrc])

  const botOpts = useMemo(() => [...new Set(['muweave-manager', 'go-producer', ...bs.roster.map((b) => b.botId), ...(snap.targetBotId ? [snap.targetBotId] : [])])], [bs.roster, snap.targetBotId])

  if (!visible) return null

  const goTitle = isEn ? 'Producer Session' : '制片人会话'
  const goSendDisabled = snap.targetBotId === 'go-producer' && Boolean(goUi.busy || goSessionPending)
  function botLabel(id: string) {
    if (id === 'muweave-manager') return isEn ? 'Manager Agent (DSH)' : '总控 Agent (DSH)'
    if (id === 'go-producer') return isEn ? 'Local Producer (Go)' : '本地制片人 (Go 闭环)'
    return id
  }

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
  const safeL = vw <= 900 ? 68 : 80
  const rawL = snap.pageBounds ? Math.max(snap.pageBounds.left + 8, safeL) : safeL
  const availW = snap.pageBounds ? Math.max(220, Math.min(snap.pageBounds.width - 16, vw - rawL - 12)) : Math.max(220, vw - rawL - 16)
  const tw = snap.mode === 'pill' ? Math.min(200, availW) : Math.min(680, availW)
  const left = snap.mode === 'pill' ? rawL + availW - tw : rawL + Math.max(0, Math.floor((availW - tw) / 2))

  const send = async () => {
    const text = [...snap.staged.map((s) => s.serializedLine), snap.draftText.trim()].filter(Boolean).join('\n')
    if (snap.targetBotId === 'go-producer') {
      if (!text || goSendDisabled) return
      setFloatingAgentMode('panel')
      setGoUi((g) => ({ ...g, busy: true, err: undefined, eventsAtSessionLoad: closureEv }))
      const res = await ar.call<{ sessionId?: string; studioBaseUrl?: string; turn?: { id?: string; content?: string; trace?: GoInternalTraceStep[]; pending_actions?: GoPendingAction[] } }>(
        'closure.assistant.turn' as never,
        {
          message: text,
          ...(goUi.sessionId ? { sessionId: goUi.sessionId } : {}),
          ...(activeRoomId ? { route: activeRoomId } : {}),
          ...(snap.staged.length > 0 ? { selected_refs: snap.staged.map((s) => s.ref) } : {}),
        },
      )
      if (!res.ok) {
        setGoUi((g) => ({ ...g, busy: false, err: res.error?.message || res.error?.code }))
        return
      }
      setFloatingAgentDraft('')
      const nowIso = new Date().toISOString()
      const userTurn: GoAssistantTurn = { id: `u-${Date.now()}`, role: 'user', content: sanitizeGoString(text), created_at: nowIso }
      const asstTurn: GoAssistantTurn = {
        id: res.data.turn?.id ?? `a-${Date.now()}`,
        role: 'assistant',
        content: res.data.turn?.content ?? '',
        created_at: nowIso,
        trace: res.data.turn?.trace,
        pending_actions: res.data.turn?.pending_actions,
      }
      setGoUi((g) => ({
        ...g,
        busy: false,
        sessionId: res.data.sessionId ?? g.sessionId,
        sessions: res.data.sessionId ? includeGoSession(g.sessions, {
          id: res.data.sessionId, title: g.sessionTitle ?? goTitle, updated_at: nowIso,
        }) : g.sessions,
        studioBaseUrl: res.data.studioBaseUrl ?? g.studioBaseUrl,
        history: [...g.history, userTurn, asstTurn].slice(-6),
        reply: res.data.turn?.content,
        trace: res.data.turn?.trace ?? [],
        actions: res.data.turn?.pending_actions ?? [],
      }))
      publishMuweaveDataChanged({ source: 'go-kernel' })
      return
    }
    if (snap.targetBotId && snap.targetBotId !== 'muweave-manager') {
      const cur = bs.sess?.botId === snap.targetBotId ? bs.sess : await syncBot(snap.targetBotId)
      if (!cur.ok || !cur.ref) return
      jumpSess?.(cur.ref, text)
      return
    }
    jumpSess?.(getSid?.(), text)
  }

  const bindBot = async (botId: string) => {
    setBs((s) => ({ ...s, bind: true }))
    try { await syncBot(botId, (await bindCb?.(botId)) || getSid?.() || `session:${botId}`) } finally { setBs((s) => ({ ...s, bind: false })) }
  }

  const pickMem = (c: Record<string, unknown>) => {
    const v = (c.value ?? {}) as { memKind?: string; ref?: string; title?: string; serializedLine?: string }
    mSrc.onPick({ candidate: c })
    const ref = typeof v.ref === 'string' ? v.ref : `mem:${String(c.name ?? '')}`
    stageItemsToFloatingAgent([{ kind: v.memKind === 'learning' ? 'learning' : 'memory', ref, label: String(v.title ?? c.label ?? c.name ?? 'memory'), serializedLine: String(v.serializedLine ?? `[MuWeaveMemory ref=${ref}]`) }])
    setFloatingAgentDraft(snap.draftText.replace(/(?:^|\s)@mem:[^\s]*$/, '').trimStart())
    setBs((s) => ({ ...s, mem: [] }))
  }

  const position = { left: `${left}px`, width: `${tw}px` }
  const quickChips = (activeRoomId ? ROOM_QUICK_CHIPS[activeRoomId] : undefined) ?? DEFAULT_QUICK_CHIPS
  const workerCount = Math.max(snap.backgroundWorkerCount, bs.workers)

  const focusChip = (item: StagedComposerItem) => {
    if (item.kind !== 'element') return
    const u = parseAgentRefUris(item.ref)[0], elId = u?.elementId ?? elementIdFromRef(item.ref)
    if (!elId || item.ref.startsWith('muweave://group/')) return
    const sub = u?.artifactId ?? u?.assetRef ?? u?.shotRef ?? u?.handle
    const room = roomIdForDomain(snap.knownElements.find((e) => e.elementId === elId)?.domain)
    publishPendingFocusRef({ ...(room ? { roomId: room } : {}), elementId: elId, ...(sub ? { subRef: sub } : {}), rawRef: item.ref })
    if (room) setActiveTheaterRoom(room)
  }

  const stagedChips = snap.staged.map((item) => (
    <span key={item.id} className="mw-chip" data-staged-chip={item.kind} title={item.serializedLine}>
      {item.kind === 'element' && !item.ref.startsWith('muweave://group/')
        ? <button type="button" className="mw-chip-focus" data-focus-staged-chip={item.id} onClick={() => focusChip(item)}>{`@${item.label}`}</button>
        : <span>{`@${item.label}`}</span>}
      <button type="button" className="mw-chip-remove" data-remove-staged-chip={item.id} aria-label={isEn ? `Remove ${item.label}` : `移除 ${item.label}`} onClick={() => removeStagedItemFromFloatingAgent(item.id)}>×</button>
    </span>
  ))

  const quickChipsRow = (
    <div className="mw-float-quick-chips" data-float-quick-chips="true" data-active-room={activeRoomId ?? 'default'}>
      {quickChips.map((chip) => (
        <button
          key={chip.id}
          type="button"
          className="mw-float-quick-chip"
          data-quick-chip={chip.id}
          onClick={() => setFloatingAgentDraft(isEn ? chip.promptEn : chip.promptZh)}
        >
          {isEn ? chip.labelEn : chip.labelZh}
        </button>
      ))}
    </div>
  )

  const botBar = (
    <div className="mw-fa-bot-bar">
      <label className="mw-row" data-gap="xs">
        <span className="mw-dsh-muted">{isEn ? 'Bot' : '目标'}</span>
        <select className="mw-fa-bot-select" data-muweave-float-bot-selector="true" aria-label={isEn ? 'Target Bot' : '对话目标 Bot'} value={snap.targetBotId} onChange={(e) => setFloatingAgentTargetBot(e.target.value)}>
          {botOpts.map((id) => <option key={id} value={id}>{botLabel(id)}</option>)}
        </select>
        {workerCount > 0 ? <span className="mw-chip" data-muweave-worker-badge="true">{workerCount}</span> : null}
      </label>
      <button type="button" className="mw-float-quick-chip" data-muweave-insert-mem-trigger="true" onClick={() => setFloatingAgentDraft(snap.draftText.trimEnd() ? `${snap.draftText.trimEnd()} @mem:` : '@mem:')}>@mem:</button>
    </div>
  )

  const botErr = bs.sess?.botId === snap.targetBotId && !bs.sess.ok ? (
    <div className="mw-row" data-gap="xs" data-muweave-bot-session-error="BOT_SESSION_UNAVAILABLE">
      <span className="mw-status" data-tone="warn" role="status"><span className="mw-dot" />{`BOT_SESSION_UNAVAILABLE · ${snap.targetBotId}`}</span>
      <button type="button" className="mw-dsh-btn" data-size="sm" data-variant="quiet" disabled={bs.bind} data-muweave-bind-bot-session={snap.targetBotId} onClick={() => void bindBot(snap.targetBotId)}>{isEn ? 'Bind Session' : '绑定会话'}</button>
    </div>
  ) : null

  const memMenu = memM && bs.mem.length > 0 ? (
    <ul className="mw-stack" data-gap="xs" data-muweave-float-mem-menu="true" role="listbox" aria-label="@mem">
      {bs.mem.slice(0, 6).map((c, i) => (
        <li key={String(c.name ?? i)}>
          <button type="button" className="mw-ac-filter-btn" data-muweave-mem-candidate={String(c.name ?? i)} onClick={() => pickMem(c)}>
            <span>{String(c.label ?? c.name ?? '')}</span>{c.description ? <span className="mw-dsh-muted">{String(c.description)}</span> : null}
          </button>
        </li>
      ))}
    </ul>
  ) : null

  if (snap.mode === 'pill') {
    return (
      <aside className="mw-dsh-float-root mw-fa-bottom" data-muweave-floating-agent="pill" data-ready="true" role="region" aria-label={t('agentPillLabel')} style={position}>
        <button type="button" className="mw-dsh-btn mw-fa-pill" onClick={() => setFloatingAgentMode('bar')}>
          <span className="mw-fa-spark"><Icon name="spark" /></span>
          {t('agentPillLabel')}
          {snap.staged.length > 0 ? <span className="mw-chip">{snap.staged.length}</span> : null}
          {workerCount > 0 ? <span className="mw-chip" data-muweave-worker-badge="true">{workerCount}</span> : null}
        </button>
      </aside>
    )
  }

  const compact = tw < 400

  return (
    <section
      className="mw-dsh-float-root mw-fa-bottom"
      data-muweave-floating-agent={snap.mode}
      data-ready="true"
      role="dialog"
      aria-modal="false"
      aria-label={t('agentPillLabel')}
      style={position}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !snap.draftText.trim() && snap.staged.length === 0) {
          e.preventDefault()
          setFloatingAgentMode('pill')
        }
      }}
    >
      {snap.mode === 'panel' ? (
        <div className="mw-fa-panel">
          <div className="mw-spread">
            <span className="mw-row" data-gap="xs">
              <span className="mw-fa-spark">
                <Icon name="spark" />
              </span>
              <strong>{t('agentPillLabel')}</strong>
            </span>
            <span className="mw-row" data-gap="xs">
              <IconButton icon="external" size="sm" label={t('agentOpenNativeSession')} disabled={goSendDisabled} onClick={() => void send()} />
              <IconButton icon="collapse" size="sm" label={t('agentCollapseBar')} onClick={() => setFloatingAgentMode('bar')} />
            </span>
          </div>

          {snap.staged.length > 0 ? (
            <div className="mw-stack" data-gap="xs">
              <div className="mw-spread">
                <span className="mw-dsh-muted">{t('agentQueuedRefsTitle')}</span>
                <button
                  type="button"
                  className="mw-dsh-btn"
                  data-variant="ghost"
                  data-size="sm"
                  onClick={() => clearFloatingAgentStaged()}
                >
                  {t('agentClearQueue')}
                </button>
              </div>
              <div className="mw-row" data-gap="xs">
                {stagedChips}
              </div>
            </div>
          ) : (
            // The input row already carries the placeholder; repeating it here wastes the panel body.
            <p className="mw-fa-hint">{t('agentPanelHint')}</p>
          )}
          {snap.targetBotId === 'go-producer' ? (
            <div className="mw-row" data-gap="xs" data-muweave-float-go-session="true">
              {goUi.sessions.length > 0 ? (
                <select className="mw-fa-bot-select" data-fa-go-session-select="true" aria-label={goTitle}
                  value={goUi.requestedSessionId ?? goUi.sessionId ?? ''} disabled={goUi.busy}
                  onChange={(e) => {
                    const requestedSessionId = e.currentTarget.value
                    setGoUi((g) => ({ ...g, requestedSessionId, err: undefined }))
                  }}
                >
                  {!goUi.sessionId ? <option value="" disabled>{isEn ? 'Choose a session' : '选择会话'}</option> : null}
                  {goUi.sessions.map((s) => <option key={s.id} value={s.id}>{sanitizeGoString(s.id === goUi.sessionId ? goUi.sessionTitle ?? s.title : s.title)}</option>)}
                </select>
              ) : <span className="mw-chip">{goUi.sessionTitle ?? goTitle}</span>}
              <span className="mw-chip" role="status">{closureEv.connected ? (isEn ? 'SSE live' : 'SSE 实时')
                : closureEv.fallbackPolling ? (isEn ? 'Polling' : '轮询同步') : (isEn ? 'Ready' : '就绪')}</span>
              <button
                type="button"
                className="mw-float-quick-chip"
                disabled={Boolean(goUi.busy || goSessionPending)}
                data-fa-new-go-session="true"
                onClick={() => {
                  setGoUi((g) => ({ ...g, busy: true, err: undefined }))
                  void ar.call<{ session?: GoAssistantSession }>('closure.assistant.sessions.create', {
                    title: isEn ? 'DSH Session' : 'DSH 协作会话',
                    ...(activeRoomId ? { route: activeRoomId } : {}),
                  }).then((res) => {
                    if (!res.ok) {
                      setGoUi((g) => ({ ...g, busy: false, err: res.error?.message || res.error?.code }))
                      return
                    }
                    const session = res.data?.session
                    if (!session) {
                      setGoUi((g) => ({ ...g, busy: false, err: sessionUnavailable }))
                      return
                    }
                    const eventsAtSessionLoad = getGoClosureEventsSnapshot()
                    setGoUi((g) => ({
                      ...g,
                      busy: false,
                      sessions: includeGoSession(g.sessions, { id: session.id, title: session.title, updated_at: session.updated_at }),
                      sessionId: session.id,
                      sessionTitle: session.title,
                      eventsAtSessionLoad,
                      history: [],
                      traceOpen: false,
                      reply: undefined,
                      trace: [],
                      actions: [],
                      err: undefined,
                    }))
                  })
                }}
              >
                {isEn ? 'New Session' : '新建会话'}
              </button>
              <button
                type="button"
                className="mw-float-quick-chip"
                data-fa-open-studio-agent="true"
                onClick={() => {
                  const url = buildStudioDeepLink({ baseUrl: goUi.studioBaseUrl, app: 'agent' })
                  if (url && typeof window !== 'undefined' && validateStudioBaseUrl(new URL(url).origin)) window.open(url, '_blank', 'noopener,noreferrer')
                }}
              >
                {isEn ? 'Studio Chat' : 'Studio 会话'}
              </button>
            </div>
          ) : null}
          {goUi.tasteCount > 0 ? (
            <div className="mw-row" data-gap="xs" data-muweave-float-taste-badge="true">
              <span className="mw-chip">{isEn ? `${goUi.tasteCount} cross-ep taste rules active` : `跨集品味规则生效中 · ${goUi.tasteCount} 条`}</span>
              <button
                type="button"
                className="mw-float-quick-chip"
                onClick={() => {
                  const url = buildStudioDeepLink({ baseUrl: goUi.studioBaseUrl, app: 'storyboard' })
                  if (url && typeof window !== 'undefined' && validateStudioBaseUrl(new URL(url).origin)) window.open(url, '_blank', 'noopener,noreferrer')
                }}
              >
                {isEn ? 'Studio' : '去 Studio'}
              </button>
            </div>
          ) : null}
          {(() => {
            // The relay retains its last turn across sessions. Only use updates received after loading this history.
            const previous = goUi.eventsAtSessionLoad
            const steps = closureEv.liveSteps !== previous?.liveSteps && closureEv.liveSteps.length ? closureEv.liveSteps : goUi.trace
            const actions = goUi.actions.length || closureEv.lastPendingActions === previous?.lastPendingActions ? goUi.actions : closureEv.lastPendingActions
            const reply = goUi.reply ?? (closureEv.lastTurnReply !== previous?.lastTurnReply ? closureEv.lastTurnReply : undefined)
            const historyRows = goUi.history.filter((turn, idx) =>
              !(idx === goUi.history.length - 1 && turn.role === 'assistant' && reply && turn.content === reply),
            )
            if (!goUi.busy && !goUi.err && !reply && historyRows.length === 0 && steps.length === 0 && actions.length === 0) return null
            const activeStep = steps.find((s) => s.status === 'running' || s.status === 'retrying') ?? steps[steps.length - 1]
            return (
              <div className="mw-fa-trace-box" data-muweave-float-trace="true">
                {goUi.err ? <div className="mw-dsh-muted" role="alert">{goUi.err}</div> : null}
                {historyRows.length > 0 ? (
                  <ul className="mw-stack" data-gap="xs" data-fa-go-history="true">
                    {historyRows.map((turn) => (
                      <li key={turn.id} className="mw-dsh-muted">
                        {`${turn.role === 'user' ? (isEn ? 'You' : '你') : (isEn ? 'Producer' : '制片人')}: ${turn.content}`}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {reply ? <div className="mw-dsh-muted">{reply}</div> : null}
                {(goUi.busy || steps.length > 0) ? (
                  <div className="mw-row" data-gap="xs">
                    <span className="mw-chip" data-mono="true">{goUi.busy ? (isEn ? 'Running' : '执行中') : `${steps.length} 步`}</span>
                    {activeStep ? <span className="mw-dsh-muted">{`${activeStep.sub_role} · ${activeStep.label}`}</span> : null}
                    {steps.length > 0 ? (
                      <button type="button" className="mw-float-quick-chip" aria-expanded={Boolean(goUi.traceOpen)} onClick={() => setGoUi((g) => ({ ...g, traceOpen: !g.traceOpen }))}>
                        {goUi.traceOpen ? (isEn ? 'Hide trace' : '收起轨迹') : (isEn ? 'Trace' : '查看轨迹')}
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {goUi.traceOpen && steps.length > 0 ? (
                  <ul className="mw-stack" data-gap="xs">
                    {steps.map((s) => (
                      <li key={s.id} className="mw-dsh-muted" data-fa-trace-step={s.id}>
                        {`[${s.sub_role}] ${s.label}${s.tool ? ` (${s.tool})` : ''}${s.gate_code ? ` · ${s.gate_code}` : ''}`}
                        {s.safe_refs?.length ? (
                          <div className="mw-row" data-gap="xs">
                            {[...new Set(s.safe_refs)].map((ref) => {
                              const focus = normalizeGoSafeRef(ref, 'home')
                              if (!focus) return null
                              const app = TRACE_REF_APPS[focus.split(':')[0]] ?? 'storyboard'
                              const url = buildStudioDeepLink({ baseUrl: goUi.studioBaseUrl, app, focus: [focus] })
                              return <button key={ref} type="button" className="mw-float-quick-chip" disabled={!url} onClick={() => url && window.open(url, '_blank', 'noopener,noreferrer')}>{ref}</button>
                            })}
                          </div>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {actions.length > 0 ? (
                  <div className="mw-row" data-gap="xs">
                    {actions.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        className="mw-float-quick-chip"
                        data-fa-pending-action={a.id}
                        onClick={() => {
                          if (a.studioUrl && typeof window !== 'undefined' && validateStudioBaseUrl(new URL(a.studioUrl).origin)) {
                            window.open(a.studioUrl, '_blank', 'noopener,noreferrer')
                          }
                        }}
                      >
                        {a.label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            )
          })()}
          {quickChipsRow}
        </div>
      ) : (
        <>
          {snap.staged.length > 0 ? (
            <div className="mw-row" data-gap="xs">
              {stagedChips}
              {snap.staged.length > 1 ? (
                <button type="button" className="mw-float-quick-chip" aria-label={t('agentClearQueue')} onClick={clearFloatingAgentStaged}>
                  {isEn ? 'Clear' : '清空'}
                </button>
              ) : null}
            </div>
          ) : null}
          {quickChipsRow}
        </>
      )}

      {botBar}
      {botErr}
      {memMenu}

      <div className="mw-fa-input-row">
        <span className="mw-fa-spark" aria-hidden="true">
          <Icon name="spark" />
        </span>
        <input
          type="text"
          className="mw-fa-input"
          aria-label={t('agentPillLabel')}
          placeholder={t('agentBarPlaceholder')}
          value={snap.draftText}
          onChange={(e) => setFloatingAgentDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && (snap.draftText.trim() || snap.staged.length > 0)) {
              e.preventDefault()
              void send()
            }
          }}
        />
        {snap.mode === 'bar' && !compact ? <IconButton icon="expand" label={t('agentExpandPanel')} onClick={() => setFloatingAgentMode('panel')} /> : null}
        <IconButton icon="minimize" label={t('agentMinimizePill')} onClick={() => setFloatingAgentMode('pill')} />
        <IconButton icon="send" variant="primary" label={t('agentSend')} disabled={goSendDisabled} onClick={() => void send()} />
      </div>
    </section>
  )
}

/** Focus the composer input, optionally seeding the first keystroke (e.g. the "/" that opened it). */
export function focusFloatingComposer(seed?: string): void {
  setFloatingAgentMode('panel')
  requestAnimationFrame(() => {
    const host =
      document.querySelector('[data-muweave-floating-agent]') ??
      document.querySelector('.mw-dsh-float-root')
    const input = host?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')
    if (!input) return
    if (seed && seed.length === 1) {
      const current = input.value ?? ''
      if (!current.startsWith(seed)) setFloatingAgentDraft(seed + current)
    }
    input.focus()
    const end = input.value.length
    input.setSelectionRange?.(end, end)
  })
}

export interface ComposerWorkspaceHandlers {
  syncBundle: (signal?: AbortSignal) => Promise<unknown>
  openKeymap?: () => void
}

/**
 * Mounts the composer's host-level wiring for one workspace root: shortcut plumbing that does not
 * belong to any single room. Returns a disposer, mirroring the other mount* helpers.
 */
export function mountComposerWorkspace(
  root: HTMLElement,
  handlers: ComposerWorkspaceHandlers,
): () => void {
  let disposed = false
  const onKeyDown = (event: KeyboardEvent) => {
    if (disposed) return
    const mod = event.metaKey || event.ctrlKey
    if (event.key === '?' && !mod && !event.altKey) {
      const target = event.target
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return
      }
      handlers.openKeymap?.()
    }
  }
  root.addEventListener('keydown', onKeyDown)
  return () => {
    disposed = true
    root.removeEventListener('keydown', onKeyDown)
  }
}
