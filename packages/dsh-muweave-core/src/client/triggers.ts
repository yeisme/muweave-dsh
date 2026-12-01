import { createElement } from 'react'
import { BUILTIN_CREATOR_TEMPLATES } from '../host-safe-catalog'
import { getFloatingAgentSnapshot } from './floating-agent'
import { statusLabel } from './i18n'
import { getSharedMuweaveRpcClient } from './rpc-client'

export type TriggerPickOutcome =
  | { text: string; continue?: boolean }
  | { error: { code: string; message: string }; text?: string; continue?: boolean }
  | { insert: { source: string; ref: string; label: string; clipboardText: string } }
  | 'handled'
  | undefined

export interface DshInputTriggerSourceLike {
  trigger: '@' | '/'
  name: string
  order?: number
  showGroupTitle?: boolean
  candidates(
    session: { sessionId: string },
    req: { query: string; signal: AbortSignal },
  ): Promise<Array<Record<string, unknown>>> | Array<Record<string, unknown>>
  onPick(args: { candidate: Record<string, unknown>; position?: string; span?: { start: number; end: number } }): TriggerPickOutcome | Promise<TriggerPickOutcome>
  openReference?(session: { sessionId: string }, refObj: { ref: string }): boolean
  codec?: {
    clipboardText(ref: string): string
    serialize(ref: string, signal?: AbortSignal): Promise<string>
  }
}

export interface ChineseSkillSearchEntry {
  skillName: string
  zhLabel: string
  zhKeywords: string
  description: string
}

export const CREATOR_CHINESE_SKILLS: readonly ChineseSkillSearchEntry[] = [
  {
    skillName: 'muweave-drama-router',
    zhLabel: '漫剧创作路由总控',
    zhKeywords: '漫剧 做剧 短剧 路由 立项 导演',
    description: '选择最窄做剧阶段技能与上下文包，连接 Eikona / Auctra / Scaena 契约',
  },
  {
    skillName: 'muweave-eikona-visual',
    zhLabel: '角色定妆与视觉母版生图',
    zhKeywords: '生图 角色 三视图 定妆 eikona 母版 画面',
    description: '遵循 Sunburst 像素规格生成或检视 Eikona 角色/场景候选并回写 .muweave/',
  },
  {
    skillName: 'muweave-script-scene',
    zhLabel: '剧本场次精修与钩子诊断',
    zhKeywords: '剧本 场次 对白 钩子 冲突 反转 auctra',
    description: '围绕目标、阻碍、代价与反转生成 Auctra 候选场次卡，不直接覆盖正式稿',
  },
  {
    skillName: 'muweave-storyboard-breakdown',
    zhLabel: '竖屏分镜拆解与资产核对',
    zhKeywords: '分镜 拆镜 镜头 景别 资产 四轴 scaena',
    description: '核对剧本场次与 Scaena 分镜摘要表、四轴资产就绪度及时间线时长',
  },
  {
    skillName: 'muweave-schedule-plan',
    zhLabel: '发布排期与档期规划',
    zhKeywords: '排期 档期 发布 日历 上线 节奏 schedule',
    description: '按场次与成稿状态排发布档期，检查空档与过密，回写排期板',
  },
]

export const FLOATING_TRIGGER_MAX_SERIALIZE_BYTES = 32 * 1024

function redactTriggerText(value: string): string {
  return value
    .replace(/(?<![A-Za-z0-9._-])\/(?:home|Users|root|var|tmp|etc|opt|private|mnt|srv|proc)\/[^\s"'<>]+/g, '[path-redacted]')
    .replace(/\b(?:sk[-_]|(?:ghp|aig_live)_)[A-Za-z0-9_-]{8,}/g, '[credential-redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]{8,}=*/gi, '[credential-redacted]')
}

/** Recently picked entries, newest first. Survives reloads; capped so the list never grows. */
const RECENT_KEY = 'muweave.triggers.recent.v1'
const RECENT_LIMIT = 6

interface RecentEntry {
  source: 'at' | 'bot' | 'mem' | 'slash'
  key: string
  label: string
  at: number
}

function readRecent(): RecentEntry[] {
  try {
    const raw = globalThis.localStorage?.getItem(RECENT_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((e): e is RecentEntry => {
      if (typeof e !== 'object' || e === null) return false
      const row = e as Record<string, unknown>
      return typeof row.key === 'string' && typeof row.label === 'string' &&
        (row.source === 'at' || row.source === 'bot' || row.source === 'mem' || row.source === 'slash')
    })
  } catch {
    return []
  }
}

function pushRecent(source: RecentEntry['source'], key: string, label: string): void {
  try {
    const rows = readRecent().filter((e) => !(e.source === source && e.key === key))
    rows.unshift({ source, key, label, at: Date.now() })
    globalThis.localStorage?.setItem(RECENT_KEY, JSON.stringify(rows.slice(0, RECENT_LIMIT)))
  } catch {
    // A blocked storage host must never break picking.
  }
}

/** Test seam: read-only view of the recent list. */
export function readRecentTriggers(): readonly RecentEntry[] {
  return readRecent()
}

/** Test seam: clear recents between cases. */
export function clearRecentTriggers(): void {
  try {
    globalThis.localStorage?.removeItem(RECENT_KEY)
  } catch {
    // ignore
  }
}

const DOMAIN_SECTION: Record<string, string> = {
  eikona: '视觉元件',
  script: '剧本元件',
  drama: '做剧元件',
  muweave: '幕织元件',
}

function domainSection(domain: string): string {
  return `.muweave · ${DOMAIN_SECTION[domain] ?? domain}`
}

function sortTriggerRows<T extends { rank?: number; recentRank?: number; roleRank?: number; score: number }>(
  rows: T[],
  keyOf: (row: T) => string,
): Array<Omit<T, 'rank' | 'recentRank' | 'roleRank' | 'score'>> {
  return rows
    .sort((a, b) => {
      const ar = a.rank ?? a.recentRank ?? -1
      const br = b.rank ?? b.recentRank ?? -1
      if (ar !== br) return ar < 0 ? 1 : br < 0 ? -1 : ar - br
      if ((a.roleRank ?? 0) !== (b.roleRank ?? 0)) return (a.roleRank ?? 0) - (b.roleRank ?? 0)
      if (b.score !== a.score) return b.score - a.score
      return keyOf(a).localeCompare(keyOf(b))
    })
    .slice(0, 24)
    .map(({ score: _s, rank: _r, recentRank: _rr, roleRank: _rl, ...rest }) => rest)
}

/**
 * Relevance score for a trigger row: exact label > label prefix > label contains > other fields.
 * Bigger is better; 0 means "does not match the query".
 */
export function scoreTriggerMatch(query: string, label: string, extra: readonly string[]): number {
  const q = query.trim().toLowerCase()
  if (!q) return 1
  const text = label.toLowerCase()
  if (text === q) return 100
  if (text.startsWith(q)) return 80
  if (text.includes(q)) return 60
  const hay = [label, ...extra].join(' ').toLowerCase()
  if (hay.includes(q)) return 30
  // Latin subsequence keeps `@linwu` reaching `el_linwu_front`; CJK has no cheap equivalent here,
  // so Chinese queries rely on the substring tiers above (no fake pinyin table).
  if (/^[\x20-\x7e]+$/.test(q)) {
    let i = 0
    for (const ch of q) {
      i = hay.indexOf(ch, i)
      if (i < 0) return 0
      i += 1
    }
    return 10
  }
  return 0
}

/**
 * `@` query grammar: `eikona:`, `kind:eikona.candidate_group`, `owner:scaena`, `scene:ep01:s01`
 * narrow the pool; the remaining text is the keyword. Unknown prefixes fall back to a keyword.
 */
export interface ParsedAtQuery {
  domain?: string
  bot?: string
  mem?: string
  kind?: string
  owner?: string
  scene?: string
  episode?: string
  text: string
}

const AT_FILTER_KEYS = new Set(['domain', 'bot', 'mem', 'kind', 'owner', 'scene', 'episode'])
/** Bare words that act as a domain filter: `@eikona` is shorter than `@domain:eikona`. */
const AT_BARE_DOMAINS = new Set(['eikona', 'script', 'drama', 'muweave'])

export function parseAtQuery(raw: string): ParsedAtQuery {
  const out: ParsedAtQuery = { text: '' }
  const words: string[] = []
  for (const token of raw.trim().split(/\s+/).filter(Boolean)) {
    const idx = token.indexOf(':')
    if (idx <= 0) {
      const bare = token.toLowerCase()
      if (!out.domain && AT_BARE_DOMAINS.has(bare)) out.domain = bare
      else words.push(token)
      continue
    }
    const head = token.slice(0, idx).toLowerCase()
    const value = token.slice(idx + 1)
    // `scene:ep01:s01` keeps everything after the first colon.
    const key = AT_FILTER_KEYS.has(head) ? head : head === 'owner' || head === 'src' ? 'owner' : undefined
    if (!key || (!value && key !== 'bot' && key !== 'mem')) {
      words.push(token)
      continue
    }
    if (key === 'domain') out.domain = value.toLowerCase()
    else if (key === 'bot') out.bot = value.toLowerCase()
    else if (key === 'mem') out.mem = value.toLowerCase()
    else if (key === 'kind') out.kind = value.toLowerCase()
    else if (key === 'owner') out.owner = value.toLowerCase()
    else if (key === 'scene') out.scene = value.toLowerCase()
    else out.episode = value.toLowerCase()
  }
  out.text = words.join(' ')
  return out
}

function ElementChipIcon({ size = 14 }: { size?: number }) {
  return createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.4,
      'aria-hidden': 'true',
    },
    createElement('rect', { x: 2.5, y: 2.5, width: 11, height: 11, rx: 2.5 }),
    createElement('circle', { cx: 6, cy: 6.5, r: 1.2 }),
    createElement('path', { d: 'M3.5 12l3.2-3 2.4 2 3.4-3.5' }),
  )
}

/**
 * `@` source exposing materialized `.muweave/` elements as native DSH composer chips.
 * Byte-bounded per send signal with WeakMap<AbortSignal, number>.
 */
export interface MuweaveElementAtHooks {
  /** Open the theater at the element's room (`ref` is `elementId|owner|sourceRef|digest`). */
  onOpenElement?: (ref: string) => void
  /** A candidate was inserted into `sessionId`'s composer. */
  onPicked?: (sessionId: string | undefined, pick: { ref: string; label: string }) => void
  rpc?: MuweaveBotAtHooks['rpc']
  openSession?: (sessionRef: string) => void
  onError?: MuweaveBotAtHooks['onError']
  workspaceId?: string
}

export function createMuweaveElementAtSource(hooks?: MuweaveElementAtHooks | (() => void)): DshInputTriggerSourceLike {
  const sendBytes = new WeakMap<AbortSignal, number>()
  const MAX_SERIALIZE_BYTES = FLOATING_TRIGGER_MAX_SERIALIZE_BYTES
  const elementHooks: MuweaveElementAtHooks =
    typeof hooks === 'function' ? { onOpenElement: () => hooks() } : (hooks ?? {})
  const { onOpenElement, onPicked } = elementHooks
  const rpcAdapter = elementHooks.rpc ?? {
    call: (action: string, payload?: Record<string, unknown>, signal?: AbortSignal) =>
      getSharedMuweaveRpcClient().call(action as never, payload, signal),
  }
  const botSource = createMuweaveBotAtSource({
    rpc: rpcAdapter,
    openSession: elementHooks.openSession,
    onError: elementHooks.onError,
    workspaceId: elementHooks.workspaceId,
  })
  const memSource = createMuweaveMemoryAtSource({
    rpc: rpcAdapter,
    workspaceId: elementHooks.workspaceId,
    sharedSendBytes: sendBytes,
    onPicked: (pick) => onPicked?.(lastSessionId, pick),
  })
  // onPick carries no session; the composer that asked for candidates is the one picking.
  let lastSessionId: string | undefined

  return {
    trigger: '@',
    name: 'muweave-elements',
    order: 24,
    showGroupTitle: true,
    candidates(session, { query, signal }) {
      lastSessionId = session?.sessionId
      if (signal.aborted) return []
      const parsed = parseAtQuery(query)
      if (parsed.bot !== undefined) return botSource.candidates(session, { query, signal })
      if (parsed.mem !== undefined) return memSource.candidates(session, { query, signal })
      const recent = readRecent().filter((e) => e.source === 'at')
      const items = getFloatingAgentSnapshot().knownElements
      const lang = typeof navigator !== 'undefined' && navigator.language?.startsWith('en') ? 'en' : 'zh'

      const scored = sortTriggerRows(
        items
          .map((el) => {
            if (el.domain === 'harness') return undefined
            if (parsed.domain && el.domain !== parsed.domain) return undefined
            if (parsed.kind && el.kind !== parsed.kind) return undefined
            if (parsed.owner && el.sourceOwner !== parsed.owner) return undefined
            if (parsed.scene && !`${el.sourceRef}`.toLowerCase().includes(parsed.scene)) return undefined
            if (parsed.episode && !`${el.sourceRef} ${el.title}`.toLowerCase().includes(parsed.episode)) return undefined
            const score = scoreTriggerMatch(parsed.text, el.title, [el.elementId, el.kind, el.sourceRef, el.sourceOwner])
            if (score === 0) return undefined
            return { el, score, recentRank: recent.findIndex((r) => r.key === el.elementId) }
          })
          .filter((row): row is { el: (typeof items)[number]; score: number; recentRank: number } => row !== undefined),
        (r) => r.el.elementId,
      )

      return scored.map((row) => ({
        name: row.el.elementId,
        label: row.el.title,
        description: `${row.el.sourceOwner} · ${statusLabel(row.el.status, lang)}`,
        section: recent.some((r) => r.key === row.el.elementId) ? '最近使用' : domainSection(row.el.domain),
        icon: ElementChipIcon,
        value: `${row.el.elementId}|${row.el.sourceOwner}|${row.el.sourceRef}|${row.el.digest.slice(0, 19)}`,
      }))
    },
    onPick({ candidate }) {
      if (typeof candidate.value === 'object' && candidate.value !== null && 'botId' in candidate.value) {
        return botSource.onPick({ candidate })
      }
      if (typeof candidate.value === 'object' && candidate.value !== null && 'memKind' in candidate.value) {
        return memSource.onPick({ candidate })
      }
      const refStr = String(candidate.value ?? candidate.name ?? '')
      const label = String(candidate.label ?? candidate.name ?? 'element')
      const elementId = refStr.split('|')[0] ?? refStr
      pushRecent('at', elementId, label)
      try {
        onPicked?.(lastSessionId, { ref: refStr, label })
      } catch {
        // Logging must never block the insert.
      }
      return {
        insert: {
          source: 'muweave-elements',
          ref: refStr,
          label,
          clipboardText: `@[${label}](${refStr})`,
        },
      }
    },
    openReference(_session, refObj) {
      onOpenElement?.(refObj?.ref ?? '')
      return true
    },
    codec: {
      clipboardText: (ref) => (ref.startsWith('mem:') ? memSource.codec!.clipboardText(ref) : `@muweave(${ref})`),
      async serialize(ref, signal) {
        if (ref.startsWith('mem:')) return memSource.codec!.serialize(ref, signal)
        const [elementId, owner, sourceRef, shortDigest] = ref.split('|')
        const line = `[MuWeaveElement id=${elementId ?? ref} owner=${owner ?? 'muweave'} ref=${sourceRef ?? ref} digest=${shortDigest ?? 'verified'}]`
        return serBudget(sendBytes, signal, line, 'element')
      },
    },
  }
}

export interface MuweaveBotAtHooks {
  /** The host RPC client. It must implement bot.roster and bot.session.get. */
  rpc: {
    call<T = unknown>(action: string, payload?: Record<string, unknown>, signal?: AbortSignal): Promise<{
      ok: boolean
      data?: T
      error?: { code?: string; message?: string }
    }>
  }
  /** Opens an existing native DSH session. This callback is never called without a sessionRef. */
  openSession?: (sessionRef: string) => void
  /** Receives explicit selection failures for hosts that render their own status surface. */
  onError?: (error: { code: string; message: string }) => void
  workspaceId?: string
}

interface BotRosterRow {
  botId: string
  role?: string
  state?: string
  sessionRef?: string
}

function botRows(data: unknown): BotRosterRow[] {
  if (typeof data !== 'object' || data === null || !Array.isArray((data as { bots?: unknown }).bots)) return []
  return (data as { bots: unknown[] }).bots.filter((row): row is BotRosterRow => {
    if (typeof row !== 'object' || row === null) return false
    const value = row as Record<string, unknown>
    return typeof value.botId === 'string' && (value.role === undefined || typeof value.role === 'string') &&
      (value.state === undefined || typeof value.state === 'string') &&
      (value.sessionRef === undefined || typeof value.sessionRef === 'string')
  })
}

export function sessionRefFrom(data: unknown): string | undefined {
  if (typeof data !== 'object' || data === null) return undefined
  const value = data as Record<string, unknown>
  const bot = typeof value.bot === 'object' && value.bot !== null ? value.bot as Record<string, unknown> : undefined
  const session = typeof value.session === 'object' && value.session !== null ? value.session as Record<string, unknown> : undefined
  for (const candidate of [value.sessionRef, value.sessionId, bot?.sessionRef, session?.sessionRef, session?.sessionId]) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate
  }
  return undefined
}

/** `@bot:` source. Bot rows come from the host roster, and selecting one opens only its existing session. */
export function createMuweaveBotAtSource(hooks: MuweaveBotAtHooks): DshInputTriggerSourceLike {
  const recentSource = 'bot' as const
  return {
    trigger: '@',
    name: 'muweave-bots',
    order: 23,
    showGroupTitle: true,
    async candidates(_session, { query, signal }) {
      if (signal.aborted) return []
      const parsed = parseAtQuery(query)
      if (parsed.bot === undefined) return []
      const roster = await hooks.rpc.call<{ bots?: unknown[] }>('bot.roster', { ...(hooks.workspaceId ? { workspaceId: hooks.workspaceId } : {}) }, signal)
      if (!roster.ok || signal.aborted) return []
      const recent = readRecent().filter((entry) => entry.source === recentSource)
      const wanted = parsed.bot
      return sortTriggerRows(
        botRows(roster.data)
          .filter((bot) => bot.state !== 'retired')
          .map((bot) => {
            const id = bot.botId.toLowerCase()
            const role = (bot.role ?? '').toLowerCase()
            if (wanted && id !== wanted && role !== wanted) return undefined
            const recentRank = recent.findIndex((entry) => entry.key === bot.botId)
            return {
              name: bot.botId,
              label: bot.botId,
              description: `${bot.role ?? 'bot'}${bot.state ? ` · ${bot.state}` : ''}`,
              section: recentRank >= 0 ? '最近使用' : 'Bot',
              value: { botId: bot.botId, role: bot.role, sessionRef: bot.sessionRef },
              score: 1,
              recentRank,
            }
          })
          .filter((row): row is NonNullable<typeof row> => row !== undefined),
        (r) => r.name,
      )
    },
    async onPick({ candidate }) {
      const value = (candidate.value ?? {}) as { botId?: unknown }
      const botId = typeof value.botId === 'string' ? value.botId : String(candidate.name ?? '')
      const label = String(candidate.label ?? botId)
      pushRecent(recentSource, botId, label)
      const unavailable = (message: string): TriggerPickOutcome => {
        const error = { code: 'BOT_SESSION_UNAVAILABLE', message }
        hooks.onError?.(error)
        return { error, text: `${error.code}: ${message}`, continue: true }
      }
      const response = await hooks.rpc.call('bot.session.get', { botId, ...(hooks.workspaceId ? { workspaceId: hooks.workspaceId } : {}) })
      if (!response.ok) return unavailable(response.error?.message ?? `Bot ${botId} has no available session`)
      const sessionRef = sessionRefFrom(response.data)
      if (!sessionRef) return unavailable(`Bot ${botId} has no available session. Create or restore its session before opening it.`)
      hooks.openSession?.(sessionRef)
      return { text: `已打开 ${botId}` }
    },
  }
}

export interface MuweaveMemoryAtHooks {
  rpc: MuweaveBotAtHooks['rpc']
  workspaceId?: string
  sharedSendBytes?: WeakMap<AbortSignal, number>
  onPicked?: (pick: { ref: string; label: string; serializedLine: string }) => void
}

interface MemoryListRow {
  memoryId: string
  tier: string
  key: string
  content: string
  tags?: string[]
}

interface LearningListRow {
  learningId: string
  title: string
  domain: string
  triggerCondition: string
  checklistSteps?: string[]
}

const MEM_TIER_ZH: Record<string, string> = { studio_prefs: '工作室偏好', project_memory: '项目记忆', episode_notes: '分集笔记' }
const utf8Bytes = (s: string) => (typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(s).byteLength : s.length * 2)

function serBudget(sendBytes: WeakMap<AbortSignal, number>, signal: AbortSignal | undefined, line: string, kind: string): string {
  if (signal) {
    const next = (sendBytes.get(signal) ?? 0) + utf8Bytes(line)
    if (next > FLOATING_TRIGGER_MAX_SERIALIZE_BYTES) throw new Error(`MuWeave ${kind} reference byte budget exceeded for this message`)
    sendBytes.set(signal, next)
  }
  return line
}

/** `@mem:` source exposing redacted 3-tier memory & learnings sharing the 32 KiB send budget. */
export function createMuweaveMemoryAtSource(hooks: MuweaveMemoryAtHooks): DshInputTriggerSourceLike {
  const sendBytes = hooks.sharedSendBytes ?? new WeakMap<AbortSignal, number>()
  const byRef = new Map<string, string>()

  return {
    trigger: '@',
    name: 'muweave-memory',
    order: 25,
    showGroupTitle: true,
    async candidates(_session, { query, signal }) {
      if (signal.aborted) return []
      const p = parseAtQuery(query)
      const kw = p.mem !== undefined ? [p.mem, p.text].filter(Boolean).join(' ') : p.text
      const sc = hooks.workspaceId ? { workspaceId: hooks.workspaceId } : {}
      const [mR, lR] = await Promise.all((['memory.list', 'learnings.list'] as const).map((m) => hooks.rpc.call<Record<string, unknown>>(m, sc, signal).catch(() => null)))
      if (signal.aborted) return []

      const rec = readRecent().filter((e) => e.source === 'mem')
      const rows: Array<Record<string, unknown> & { score: number; rank: number }> = []
      const add = (id: string, title: string, desc: string, sec: string, ref: string, line: string, memKind: 'memory' | 'learning', extra: string[]) => {
        const score = scoreTriggerMatch(kw, title, extra)
        if (!score) return
        const rank = rec.findIndex((r) => r.key === id)
        byRef.set(ref, line)
        rows.push({ name: id, label: title, description: desc, section: rank >= 0 ? '最近使用' : sec, value: { memKind, id, title, ref, serializedLine: line }, score, rank })
      }

      if (mR?.ok && Array.isArray(mR.data?.entries)) {
        for (const r of mR.data.entries as Array<Partial<MemoryListRow>>) {
          if (typeof r?.memoryId !== 'string' || typeof r.key !== 'string' || typeof r.content !== 'string') continue
          const tr = typeof r.tier === 'string' ? r.tier : 'project_memory', k = redactTriggerText(r.key), c = redactTriggerText(r.content), tl = MEM_TIER_ZH[tr] ?? tr
          add(r.memoryId, k, `${tl} · ${c.slice(0, 72)}`, `记忆 · ${tl}`, `mem:memory:${tr}:${r.memoryId}`, `[MuWeaveMemory tier=${tr} id=${r.memoryId} key=${k} content=${c.slice(0, 512)}]`, 'memory', [r.memoryId, tr, c, ...(r.tags ?? [])])
        }
      }

      if (lR?.ok && Array.isArray(lR.data?.learnings)) {
        for (const r of lR.data.learnings as Array<Partial<LearningListRow>>) {
          if (typeof r?.learningId !== 'string' || typeof r.title !== 'string') continue
          const dom = typeof r.domain === 'string' ? r.domain : 'general', tl = redactTriggerText(r.title), cond = redactTriggerText(typeof r.triggerCondition === 'string' ? r.triggerCondition : '')
          const st = Array.isArray(r.checklistSteps) ? r.checklistSteps.map((s) => redactTriggerText(String(s))).slice(0, 4) : []
          add(r.learningId, tl, `${dom}${cond ? ` · ${cond.slice(0, 72)}` : ''}`, '经验学习', `mem:learning:${dom}:${r.learningId}`, `[MuWeaveLearning id=${r.learningId} domain=${dom} title=${tl}${cond ? ` when=${cond.slice(0, 160)}` : ''}${st.length ? ` steps=${st.join(';')}` : ''}]`, 'learning', [r.learningId, dom, cond, ...st])
        }
      }

      return sortTriggerRows(rows, (r) => String(r.name))
    },
    onPick({ candidate }) {
      const v = (candidate.value ?? {}) as { id?: string; ref?: string; title?: string; serializedLine?: string }
      const ref = typeof v.ref === 'string' ? v.ref : `mem:${String(candidate.name ?? '')}`
      const id = typeof v.id === 'string' ? v.id : String(candidate.name ?? ref)
      const label = String(v.title ?? candidate.label ?? id)
      const line = redactTriggerText(v.serializedLine ?? byRef.get(ref) ?? `[MuWeaveMemory ref=${ref}]`)
      byRef.set(ref, line)
      pushRecent('mem', id, label)
      try { hooks.onPicked?.({ ref, label, serializedLine: line }) } catch { /* ignore */ }
      return { insert: { source: 'muweave-memory', ref, label, clipboardText: `@mem:${label}` } }
    },
    codec: {
      clipboardText: (ref) => `@mem(${ref})`,
      async serialize(ref, signal) {
        return serBudget(sendBytes, signal, redactTriggerText(byRef.get(ref) ?? `[MuWeaveMemory ref=${ref}]`), 'memory')
      },
    },
  }
}

/**
 * `/` source enabling Chinese keyword lookup for creator skills and preset prompt templates.
 * Returns `{ text: '/<skillName> ' }` (with leading space when inline) so DSH's native skill
 * lexicon highlights and injects `<skill_content>` identically to built-in rows.
 */
export function createMuweaveSlashSource(): DshInputTriggerSourceLike {
  return {
    trigger: '/',
    name: 'muweave-creator-slash',
    order: 28,
    showGroupTitle: false,
    candidates(_session, { query, signal }) {
      if (signal.aborted) return []
      const recent = readRecent().filter((e) => e.source === 'slash')

      const skillRows = CREATOR_CHINESE_SKILLS.map((s) => {
        const score = scoreTriggerMatch(query, s.zhLabel, [s.skillName, s.zhKeywords, s.description])
        const recentRank = recent.findIndex((r) => r.key === s.skillName)
        return score === 0
          ? undefined
          : {
              name: s.skillName,
              label: s.zhLabel,
              description: s.description,
              section: recentRank >= 0 ? '最近使用' : '幕织创作技能',
              value: { kind: 'skill', skillName: s.skillName },
              score,
              recentRank,
              roleRank: 0,
            }
      }).filter((r): r is NonNullable<typeof r> => r !== undefined)

      const tplRows = BUILTIN_CREATOR_TEMPLATES.map((tpl) => {
        const score = scoreTriggerMatch(query, tpl.title, [tpl.category, tpl.summary, tpl.releaseId])
        const recentRank = recent.findIndex((r) => r.key === tpl.releaseId)
        return score === 0
          ? undefined
          : {
              name: tpl.releaseId,
              label: tpl.title,
              description: tpl.summary,
              section: recentRank >= 0 ? '最近使用' : `预设提示词 · ${tpl.category}`,
              value: { kind: 'template', templateRef: tpl.templateRef, title: tpl.title },
              score,
              recentRank,
              roleRank: 1,
            }
      }).filter((r): r is NonNullable<typeof r> => r !== undefined)

      return sortTriggerRows([...skillRows, ...tplRows], (r) => r.label)
    },
    onPick({ candidate, position }) {
      const val = (candidate.value ?? {}) as { kind?: string; skillName?: string; templateRef?: string; title?: string }
      const prefix = position === 'inline' ? ' ' : ''
      if (val.kind === 'skill' && val.skillName) {
        pushRecent('slash', val.skillName, String(candidate.label ?? val.skillName))
        return { text: `${prefix}/${val.skillName} ` }
      }
      if (val.kind === 'template' && val.templateRef) {
        pushRecent('slash', String(candidate.name ?? ''), String(candidate.label ?? ''))
        return { text: `${prefix}[预设提示词 ${val.title ?? ''} · ${val.templateRef}] ` }
      }
      return { text: `${prefix}/${String(candidate.name ?? '')} ` }
    },
  }
}
