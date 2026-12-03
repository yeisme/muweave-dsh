import { containsHostPath, findPlaintextCredential } from '@yeisme/muweave-bundle/consumer'
import { buildStudioDeepLinkFromPendingAction } from '../studio-link'

export type GoKernelAvailability = 'ready' | 'unavailable' | 'offline'
export type GoClosureGateCode = 'waiting_bible_lock' | 'waiting_spend_approval'
export type GoWorkspaceProjectMatch = 'matched' | 'mismatch' | 'unbound'

export const GO_CLOSURE_EVENT_TYPES = [
  'project.updated',
  'project.switched',
  'bible.locked',
  'shot.reviewed',
  'qa.progress',
  'cost.updated',
  'taste_rule.updated',
  'export.completed',
  'assistant.step',
  'assistant.turn_done',
] as const

export type GoClosureEventType = (typeof GO_CLOSURE_EVENT_TYPES)[number]

export interface GoProjectState {
  project_id: string
  title: string
  stage: string
  revision: number
  episode_number?: number
  updated_at?: string
}

export interface GoProjectSummary {
  project_id: string
  title: string
  active: boolean
  stage?: string
  episode_number?: number
  revision?: number
  updated_at?: string
  shot_count?: number
  bible_count?: number
  confirmed_minor?: number
  budget_limit_minor?: number
  currency?: string
}

export interface GoProjectsListResult {
  status: GoKernelAvailability
  available: boolean
  studioBaseUrl: string
  active_project_id: string | null
  projects: GoProjectSummary[]
  workspaceProjectId?: string
  projectMatch?: GoWorkspaceProjectMatch
  reason?: string
}

export interface GoBibleEntry {
  id: string
  kind: 'character' | 'scene' | 'prop' | string
  name: string
  locked: boolean
  revision: number
  ref_image?: string
  visual_anchors?: string[]
  negative_anchors?: string[]
}

export interface GoSpendApproval {
  approval_id: string
  idempotency_key: string
  episode_number?: number
  estimated_minor: number
  shot_ids: string[]
  status: 'pending' | 'approved' | 'rejected' | 'expired' | string
  approved_at?: string
  created_at?: string
}

export interface GoSpendLedger {
  currency: string
  budget_limit_minor: number
  estimated_minor: number
  confirmed_minor: number
  remaining_minor: number
}

export interface GoTasteRule {
  id: string
  kind: 'avoid' | 'prefer' | string
  domain: string
  summary: string
  status: 'candidate' | 'active' | 'dismissed' | string
  source_tag?: string
  created_at?: string
}

export interface GoAssistantCapabilities {
  available: boolean
  mode?: string
  provider?: string
  model?: string
  internal_agent?: boolean
  supports_sse?: boolean
  project_mounted?: boolean
  sub_roles?: string[]
  dual_gate_enforced?: boolean
  reason?: string
  capabilities?: string[]
}

export interface GoInternalTraceStep {
  id: string
  sub_role: string
  label: string
  tool?: string
  status: 'running' | 'done' | 'failed' | 'retrying' | 'blocked'
  duration_ms?: number
  safe_refs?: string[]
  retry_count?: number
  gate_code?: string
  summary?: string
  started_at?: string
}

export interface GoPendingAction {
  id: string
  label: string
  kind?: string
  route?: string
  target_route?: string
  safe_ref?: string
  summary?: string
  studioUrl?: string
}

export interface GoAssistantTurn {
  id: string
  role: 'user' | 'assistant'
  content: string
  created_at: string
  status?: 'running' | 'done' | 'failed'
  trace?: GoInternalTraceStep[]
  pending_actions?: GoPendingAction[]
  safe_refs?: string[]
}

export interface GoAssistantSessionSummary {
  id: string
  title: string
  route?: string
  project_id?: string
  updated_at: string
  turn_count?: number
}

export interface GoAssistantSession extends GoAssistantSessionSummary {
  turns: GoAssistantTurn[]
}

export interface GoRelayEvent {
  seq: number
  type: GoClosureEventType
  receivedAt: string
  data: Record<string, unknown>
}

export interface GoClosureSnapshot {
  status: GoKernelAvailability
  available: boolean
  studioBaseUrl: string
  reason?: string
  project?: GoProjectState
  bibleLocked: number
  bibleTotal: number
  unlockedBibleRefs: string[]
  pendingApprovals: GoSpendApproval[]
  spendLedger?: GoSpendLedger
  activeTasteRules: GoTasteRule[]
  candidateTasteRules: GoTasteRule[]
  activeGates: GoClosureGateCode[]
  assistantCapabilities?: GoAssistantCapabilities
  workspaceProjectId?: string
  projectMatch?: GoWorkspaceProjectMatch
}

const HOST_PATH_RE = /(?<![A-Za-z0-9._-])\/(?:Users|home|root|var|tmp|etc|opt|private|mnt|srv|proc)\/[^\s"'<>]+|[A-Za-z]:\\[^\s"'<>]+/g
const TOKEN_PARAM_RE = /([?&]token=)[^&\s]*/gi

/** Redacts host paths, tokens, and plaintext credentials from strings received across the boundary. */
export function sanitizeGoString(raw: string): string {
  const cleaned = raw
    .replace(HOST_PATH_RE, '[path-redacted]')
    .replace(TOKEN_PARAM_RE, '$1[redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]{8,}=*/gi, '[credential-redacted]')
    .replace(/\b(?:anatomia-sk-|sk[-_]|ghp_|aig_live_)[A-Za-z0-9_-]{8,}/g, '[credential-redacted]')
  if (findPlaintextCredential(cleaned) || containsHostPath(cleaned)) {
    return '[redacted]'
  }
  return cleaned
}

export function sanitizeGoValue<T>(value: T, depth = 0): T {
  if (depth > 24 || value === null || value === undefined) return value
  if (typeof value === 'string') return sanitizeGoString(value) as T
  if (Array.isArray(value)) return value.map((item) => sanitizeGoValue(item, depth + 1)) as T
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (/(?:password|secret|apiKey|api_key|authorization|cookie|privateKey)/i.test(k)) continue
      out[k] = sanitizeGoValue(v, depth + 1)
    }
    return out as T
  }
  return value
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v))
}

function asStr(v: unknown): string {
  return typeof v === 'string' ? sanitizeGoString(v) : ''
}

function asNum(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}

function asStrArr(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined
  const out = v.map((x) => (typeof x === 'string' ? sanitizeGoString(x).trim() : '')).filter(Boolean)
  return out.length > 0 ? out : undefined
}

export function isGoClosureEventType(name: string): name is GoClosureEventType {
  return (GO_CLOSURE_EVENT_TYPES as readonly string[]).includes(name)
}

export function isSafeGoIdentifier(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const id = value.trim()
  return Boolean(id) && !/^(?:[/\\]|[a-z]:[/\\])/i.test(id) && !containsHostPath(id) && sanitizeGoString(id) === id
}

export function parseGoProjectSummary(raw: unknown, activeProjectId?: string | null): GoProjectSummary | null {
  if (!isRecord(raw) || !isSafeGoIdentifier(raw.project_id)) return null
  const id = raw.project_id.trim()
  // Copy only public summary fields. Directory, media root and provider metadata stay on the host.
  const summary: GoProjectSummary = {
    project_id: id,
    title: asStr(raw.title).trim() || id,
    active: activeProjectId ? id === activeProjectId : raw.active === true,
  }
  for (const key of ['stage', 'updated_at', 'currency'] as const) {
    const value = asStr(raw[key])
    if (value) summary[key] = value
  }
  for (const key of ['revision', 'episode_number', 'shot_count', 'bible_count', 'confirmed_minor', 'budget_limit_minor'] as const) {
    const value = asNum(raw[key])
    if (value !== undefined) summary[key] = value
  }
  return summary
}

export function parseGoProjectsResponse(raw: unknown): Pick<GoProjectsListResult, 'active_project_id' | 'projects'> | null {
  const record = isRecord(raw) ? raw : undefined
  const rows = record && 'projects' in record ? record.projects ?? [] : record?.items ?? raw
  if (!Array.isArray(rows)) return null
  let activeId = isSafeGoIdentifier(record?.active_project_id) ? record.active_project_id.trim() : null
  const projects = rows.map((row) => parseGoProjectSummary(row, activeId)).filter((row) => row !== null)
  if (rows.length && !projects.length) return null
  if (!activeId) {
    const flagged = projects.filter((row) => row.active)
    if (flagged.length === 1 && record?.active_project_id == null) activeId = flagged[0].project_id
    else for (const row of flagged) row.active = false
  }
  return { active_project_id: activeId, projects }
}

export function parseGoCapabilities(raw: unknown): GoAssistantCapabilities | null {
  if (!isRecord(raw)) return null
  const available = typeof raw.enabled === 'boolean' ? raw.enabled : raw.available !== false
  const subRoles = asStrArr(raw.sub_roles)
  const internalAgent = typeof raw.internal_agent === 'boolean' ? raw.internal_agent : Boolean(subRoles?.length)
  return {
    available,
    ...(asStr(raw.mode) ? { mode: asStr(raw.mode) } : {}),
    ...(asStr(raw.provider) ? { provider: asStr(raw.provider) } : {}),
    ...(asStr(raw.model) ? { model: asStr(raw.model) } : {}),
    internal_agent: internalAgent,
    ...(typeof raw.supports_sse === 'boolean' ? { supports_sse: raw.supports_sse } : {}),
    ...(typeof raw.project_mounted === 'boolean' ? { project_mounted: raw.project_mounted } : {}),
    ...(subRoles ? { sub_roles: subRoles } : {}),
    ...(typeof raw.dual_gate_enforced === 'boolean' ? { dual_gate_enforced: raw.dual_gate_enforced } : {}),
    ...(asStr(raw.reason) ? { reason: asStr(raw.reason) } : {}),
    ...(asStrArr(raw.capabilities) ? { capabilities: asStrArr(raw.capabilities) } : {}),
  }
}

export function parseGoTraceStep(raw: unknown, index = 0): GoInternalTraceStep | null {
  if (!isRecord(raw)) return null
  const label = asStr(raw.label) || asStr(raw.title) || asStr(raw.tool)
  if (!label) return null
  const st = asStr(raw.status) || 'done'
  const status: GoInternalTraceStep['status'] =
    st === 'running' || st === 'done' || st === 'failed' || st === 'retrying' || st === 'blocked' ? st : 'done'
  return {
    id: asStr(raw.id) || asStr(raw.step_id) || `step-${index + 1}`,
    sub_role: asStr(raw.sub_role) || asStr(raw.role) || 'agent',
    label,
    ...(asStr(raw.tool) ? { tool: asStr(raw.tool) } : {}),
    status,
    ...(asNum(raw.duration_ms) !== undefined ? { duration_ms: asNum(raw.duration_ms) } : {}),
    ...(asStrArr(raw.safe_refs) ? { safe_refs: asStrArr(raw.safe_refs) } : {}),
    ...(asNum(raw.retry_count) !== undefined ? { retry_count: asNum(raw.retry_count) } : {}),
    ...(asStr(raw.gate_code) ? { gate_code: asStr(raw.gate_code) } : {}),
    ...(asStr(raw.summary) ? { summary: asStr(raw.summary) } : {}),
    ...(asStr(raw.started_at) ? { started_at: asStr(raw.started_at) } : {}),
  }
}

export function parseGoPendingAction(raw: unknown, index = 0, studioBaseUrl?: string): GoPendingAction | null {
  if (!isRecord(raw)) return null
  const label = asStr(raw.label) || asStr(raw.title)
  if (!label) return null
  const route = asStr(raw.route) || asStr(raw.target_route)
  const safeRef = asStr(raw.safe_ref)
  const studioUrl = buildStudioDeepLinkFromPendingAction(
    { target_route: route || undefined, safe_ref: safeRef || undefined, href: asStr(raw.href) || undefined },
    studioBaseUrl,
  )
  return {
    id: asStr(raw.id) || `action-${index + 1}`,
    label,
    ...(asStr(raw.kind) ? { kind: asStr(raw.kind) } : {}),
    ...(route ? { route, target_route: route } : {}),
    ...(safeRef ? { safe_ref: safeRef } : {}),
    ...(asStr(raw.summary) ? { summary: asStr(raw.summary) } : {}),
    ...(studioUrl ? { studioUrl } : {}),
  }
}

export function parseGoTurn(raw: unknown, index = 0, studioBaseUrl?: string): GoAssistantTurn | null {
  if (!isRecord(raw)) return null
  const role: 'user' | 'assistant' = asStr(raw.role) === 'user' ? 'user' : 'assistant'
  const content = asStr(raw.content) || asStr(raw.text) || asStr(raw.reply)
  const traceRaw = Array.isArray(raw.internal_trace)
    ? raw.internal_trace
    : Array.isArray(raw.trace)
      ? raw.trace
      : Array.isArray(raw.steps)
        ? raw.steps
        : []
  const trace = traceRaw
    .map((item, i) => parseGoTraceStep(item, i))
    .filter((item): item is GoInternalTraceStep => item !== null)
  const actionsRaw = Array.isArray(raw.pending_actions) ? raw.pending_actions : []
  const pending_actions = actionsRaw
    .map((item, i) => parseGoPendingAction(item, i, studioBaseUrl))
    .filter((item): item is GoPendingAction => item !== null)
  const statusRaw = asStr(raw.status)
  const status = statusRaw === 'running' || statusRaw === 'done' || statusRaw === 'failed' ? statusRaw : undefined
  return {
    id: asStr(raw.id) || asStr(raw.turn_id) || `turn-${index + 1}`,
    role,
    content,
    created_at: asStr(raw.created_at) || new Date().toISOString(),
    ...(status ? { status } : {}),
    ...(trace.length > 0 ? { trace } : {}),
    ...(pending_actions.length > 0 ? { pending_actions } : {}),
    ...(asStrArr(raw.safe_refs) ? { safe_refs: asStrArr(raw.safe_refs) } : {}),
  }
}

export function parseGoSessionSummary(raw: unknown): GoAssistantSessionSummary | null {
  if (!isRecord(raw)) return null
  const id = asStr(raw.id) || asStr(raw.session_id)
  if (!id) return null
  return {
    id,
    title: asStr(raw.title) || '创作会话',
    ...(asStr(raw.route) ? { route: asStr(raw.route) } : {}),
    ...(asStr(raw.project_id) ? { project_id: asStr(raw.project_id) } : {}),
    updated_at: asStr(raw.updated_at) || new Date().toISOString(),
    ...(asNum(raw.turn_count) !== undefined ? { turn_count: asNum(raw.turn_count) } : {}),
  }
}

export function parseGoSession(raw: unknown, studioBaseUrl?: string): GoAssistantSession | null {
  const summary = parseGoSessionSummary(raw)
  if (!summary || !isRecord(raw)) return null
  const turnsRaw = Array.isArray(raw.turns) ? raw.turns : Array.isArray(raw.messages) ? raw.messages : []
  const turns: GoAssistantTurn[] = []
  turnsRaw.forEach((item, i) => {
    if (isRecord(item) && asStr(item.user_message)) {
      const baseId = asStr(item.id) || asStr(item.turn_id) || `turn-${i + 1}`
      turns.push({
        id: `${baseId}-user`,
        role: 'user',
        content: asStr(item.user_message),
        created_at: asStr(item.created_at) || new Date().toISOString(),
      })
      const assistantTurn = parseGoTurn({ ...item, role: 'assistant' }, i, studioBaseUrl)
      if (assistantTurn && (assistantTurn.content || assistantTurn.trace?.length || assistantTurn.pending_actions?.length)) {
        turns.push(assistantTurn)
      }
      return
    }
    const parsed = parseGoTurn(item, i, studioBaseUrl)
    if (parsed) turns.push(parsed)
  })
  return { ...summary, turns }
}
