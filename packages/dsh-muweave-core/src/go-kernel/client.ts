import { containsHostPath, findPlaintextCredential } from '@yeisme/muweave-bundle/consumer'
import { DEFAULT_STUDIO_BASE_URL, validateStudioBaseUrl } from '../studio-link'
import {
  parseGoCapabilities,
  parseGoProjectsResponse,
  parseGoSession,
  parseGoSessionSummary,
  parseGoTurn,
  sanitizeGoString,
  sanitizeGoValue,
  type GoAssistantCapabilities,
  type GoAssistantSession,
  type GoAssistantSessionSummary,
  type GoAssistantTurn,
  type GoBibleEntry,
  type GoClosureGateCode,
  type GoClosureSnapshot,
  type GoKernelAvailability,
  type GoProjectState,
  type GoProjectsListResult,
  type GoSpendApproval,
  type GoSpendLedger,
  type GoTasteRule,
} from './types'

export const DEFAULT_GO_KERNEL_URL = 'http://127.0.0.1:4196'

export class GoKernelConfigError extends Error {
  readonly code = 'muweave/go_kernel_config_error'
  constructor(message: string) {
    super(message)
    this.name = 'GoKernelConfigError'
  }
}

export class GoKernelHttpError extends Error {
  readonly status: number
  readonly code: string
  readonly gateCode?: GoClosureGateCode
  constructor(status: number, code: string, message: string, gateCode?: GoClosureGateCode) {
    super(message)
    this.name = 'GoKernelHttpError'
    this.status = status
    this.code = code
    this.gateCode = gateCode
  }
}

export function resolveGoKernelBaseUrl(raw?: string): string {
  const input = (raw ?? process.env.MUWEAVE_KERNEL_URL ?? DEFAULT_GO_KERNEL_URL).trim()
  if (!input) return DEFAULT_GO_KERNEL_URL
  let parsed: URL
  try {
    parsed = new URL(input)
  } catch {
    throw new GoKernelConfigError('Invalid Go kernel base URL')
  }
  if (parsed.protocol !== 'http:') {
    throw new GoKernelConfigError('Go kernel URL must use http: on loopback')
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash || (parsed.pathname !== '/' && parsed.pathname !== '')) {
    throw new GoKernelConfigError('Go kernel URL must be a bare loopback origin')
  }
  const host = parsed.hostname.toLowerCase()
  if (host !== '127.0.0.1' && host !== 'localhost' && host !== '[::1]' && host !== '::1') {
    throw new GoKernelConfigError('Go kernel URL is restricted to loopback addresses')
  }
  return parsed.origin
}

export function resolveStudioPublicBaseUrl(raw?: string, fallbackKernelUrl = DEFAULT_STUDIO_BASE_URL): string {
  const candidate = (raw ?? process.env.MUWEAVE_STUDIO_URL ?? fallbackKernelUrl).trim()
  return validateStudioBaseUrl(candidate) ?? DEFAULT_STUDIO_BASE_URL
}

export interface GoKernelClientOptions {
  baseUrl?: string
  studioBaseUrl?: string
  fetchImpl?: typeof globalThis.fetch
  timeoutMs?: number
}

export interface GoProbeResult {
  available: boolean
  status: GoKernelAvailability
  httpStatus?: number
  project?: GoProjectState
  reason?: string
}

export interface GoMediaThumbResult {
  status: number
  etag?: string
  contentType?: string
  body?: Uint8Array
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v))
}

function extractErrorMeta(payload: unknown, status: number): { code: string; message: string; gateCode?: GoClosureGateCode } {
  if (!isRecord(payload)) {
    return { code: `http_${status}`, message: `Go kernel returned HTTP ${status}` }
  }
  const rawCode = typeof payload.code === 'string'
    ? payload.code
    : typeof payload.gate_code === 'string'
      ? payload.gate_code
      : typeof payload.error === 'string'
        ? payload.error
        : `http_${status}`
  const gateCode: GoClosureGateCode | undefined =
    rawCode === 'waiting_bible_lock' || rawCode === 'waiting_spend_approval' ? rawCode : undefined
  const rawMessage =
    typeof payload.message === 'string'
      ? payload.message
      : typeof payload.error === 'string'
        ? payload.error
        : `Go kernel returned HTTP ${status}`
  return {
    code: sanitizeGoString(rawCode),
    message: sanitizeGoString(rawMessage),
    ...(gateCode ? { gateCode } : {}),
  }
}

export class GoKernelHttpClient {
  readonly baseUrl: string
  readonly studioBaseUrl: string
  private readonly fetchImpl: typeof globalThis.fetch
  private readonly timeoutMs: number

  constructor(options: GoKernelClientOptions = {}) {
    this.baseUrl = resolveGoKernelBaseUrl(options.baseUrl)
    this.studioBaseUrl = resolveStudioPublicBaseUrl(options.studioBaseUrl, this.baseUrl)
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis)
    this.timeoutMs = options.timeoutMs ?? 2500
  }

  private async requestJson<T>(
    endpointPath: string,
    init: { method?: 'GET' | 'POST'; body?: unknown; timeoutMs?: number; headers?: Record<string, string>; redirect?: RequestRedirect } = {},
    parse: (raw: unknown) => T = (raw) => sanitizeGoValue(raw) as T,
  ): Promise<{ ok: true; status: number; data: T } | { ok: false; offline: boolean; status?: number; code: string; message: string; gateCode?: GoClosureGateCode }> {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), init.timeoutMs ?? this.timeoutMs)
    try {
      const headers: Record<string, string> = {
        accept: 'application/json',
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...init.headers,
      }
      const res = await this.fetchImpl(`${this.baseUrl}${endpointPath}`, {
        method: init.method ?? 'GET',
        headers,
        ...(init.redirect ? { redirect: init.redirect } : {}),
        ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
        signal: controller.signal,
      })
      const text = await res.text()
      let parsed: unknown = null
      try {
        parsed = text ? JSON.parse(text) : null
      } catch {
        parsed = null
      }
      if (!res.ok) {
        const meta = extractErrorMeta(parsed, res.status)
        return { ok: false, offline: false, status: res.status, ...meta }
      }
      return { ok: true, status: res.status, data: parse(parsed) }
    } catch (err) {
      const msg = err instanceof Error && err.name === 'AbortError'
        ? `Go kernel request timed out (${this.baseUrl})`
        : `Go kernel unreachable (${this.baseUrl})`
      return { ok: false, offline: true, code: 'go_kernel_offline', message: sanitizeGoString(msg) }
    } finally {
      clearTimeout(timeout)
    }
  }

  async probe(): Promise<GoProbeResult> {
    const res = await this.requestJson<unknown>('/api/v1/project', { timeoutMs: Math.min(this.timeoutMs, 1500) })
    if (!res.ok) {
      return {
        available: false,
        status: res.offline ? 'offline' : 'unavailable',
        ...(res.status !== undefined ? { httpStatus: res.status } : {}),
        reason: res.message,
      }
    }
    const raw = isRecord(res.data) && isRecord(res.data.project) ? res.data.project : res.data
    if (!isRecord(raw) || typeof raw.project_id !== 'string' || !raw.project_id) {
      return { available: false, status: 'unavailable', httpStatus: res.status, reason: 'Go kernel /api/v1/project returned incomplete payload' }
    }
    return {
      available: true,
      status: 'ready',
      httpStatus: res.status,
      project: raw as unknown as GoProjectState,
    }
  }

  async listProjects(): Promise<GoProjectsListResult> {
    const res = await this.requestJson('/api/v1/projects', { method: 'GET', redirect: 'manual' }, parseGoProjectsResponse)
    const studioBaseUrl = this.studioBaseUrl
    if (res.ok && res.data) return { status: 'ready', available: true, studioBaseUrl, ...res.data }
    return {
      status: !res.ok && res.offline ? 'offline' : 'unavailable',
      available: false, studioBaseUrl, active_project_id: null, projects: [],
      reason: res.ok ? 'Invalid Go project list' : res.message,
    }
  }

  async getClosureSnapshot(): Promise<GoClosureSnapshot> {
    const probe = await this.probe()
    if (!probe.available || !probe.project) {
      return {
        status: probe.status,
        available: false,
        studioBaseUrl: this.studioBaseUrl,
        ...(probe.reason ? { reason: probe.reason } : {}),
        bibleLocked: 0,
        bibleTotal: 0,
        unlockedBibleRefs: [],
        pendingApprovals: [],
        activeTasteRules: [],
        candidateTasteRules: [],
        activeGates: [],
      }
    }

    const [bibleRes, costRes, tasteRes, capRes] = await Promise.all([
      this.requestJson<unknown>('/api/v1/bible'),
      this.requestJson<unknown>('/api/v1/cost'),
      this.requestJson<unknown>('/api/v1/taste-rules'),
      this.requestJson<unknown>('/api/v1/assistant/capabilities'),
    ])

    const bibleEntries: GoBibleEntry[] = bibleRes.ok
      ? Array.isArray(bibleRes.data)
        ? (bibleRes.data as GoBibleEntry[])
        : isRecord(bibleRes.data) && Array.isArray(bibleRes.data.entries)
          ? (bibleRes.data.entries as GoBibleEntry[])
          : []
      : []
    const unlockedBibleRefs = bibleEntries.filter((e) => !e.locked && typeof e.id === 'string').map((e) => e.id)
    const bibleLocked = bibleEntries.filter((e) => e.locked).length
    const bibleTotal = bibleEntries.length

    let spendLedger: GoSpendLedger | undefined
    let approvals: GoSpendApproval[] = []
    if (costRes.ok && isRecord(costRes.data)) {
      const ledgerCandidate = isRecord(costRes.data.ledger)
        ? costRes.data.ledger
        : isRecord(costRes.data.cost)
          ? costRes.data.cost
          : costRes.data
      if (typeof ledgerCandidate.currency === 'string') {
        spendLedger = {
          currency: ledgerCandidate.currency,
          budget_limit_minor: Number(ledgerCandidate.budget_limit_minor ?? 0),
          estimated_minor: Number(ledgerCandidate.estimated_minor ?? 0),
          confirmed_minor: Number(ledgerCandidate.confirmed_minor ?? 0),
          remaining_minor: Number(ledgerCandidate.remaining_minor ?? 0),
        }
      }
      if (Array.isArray(costRes.data.approvals)) {
        approvals = costRes.data.approvals as GoSpendApproval[]
      }
    }
    const pendingApprovals = approvals.filter((a) => a && a.status === 'pending')

    const tasteRules: GoTasteRule[] = tasteRes.ok
      ? Array.isArray(tasteRes.data)
        ? (tasteRes.data as GoTasteRule[])
        : isRecord(tasteRes.data) && Array.isArray(tasteRes.data.rules)
          ? (tasteRes.data.rules as GoTasteRule[])
          : []
      : []
    const activeTasteRules = tasteRules.filter((r) => r.status === 'active')
    const candidateTasteRules = tasteRules.filter((r) => r.status === 'candidate')

    const activeGates: GoClosureGateCode[] = []
    if ((bibleTotal > 0 && bibleLocked < bibleTotal) || probe.project.stage === 'waiting_bible_lock') {
      activeGates.push('waiting_bible_lock')
    }
    if (pendingApprovals.length > 0 || probe.project.stage === 'waiting_spend_approval') {
      activeGates.push('waiting_spend_approval')
    }

    const assistantCapabilities = capRes.ok ? parseGoCapabilities(capRes.data) ?? undefined : undefined

    return {
      status: 'ready',
      available: true,
      studioBaseUrl: this.studioBaseUrl,
      project: probe.project,
      bibleLocked,
      bibleTotal,
      unlockedBibleRefs,
      pendingApprovals,
      ...(spendLedger ? { spendLedger } : {}),
      activeTasteRules,
      candidateTasteRules,
      activeGates,
      ...(assistantCapabilities ? { assistantCapabilities } : {}),
    }
  }

  async getAssistantCapabilities(): Promise<{ ok: true; data: GoAssistantCapabilities } | { ok: false; status: GoKernelAvailability; message: string }> {
    const res = await this.requestJson<unknown>('/api/v1/assistant/capabilities')
    if (!res.ok) {
      return { ok: false, status: res.offline ? 'offline' : 'unavailable', message: res.message }
    }
    const caps = parseGoCapabilities(res.data)
    if (!caps) return { ok: false, status: 'unavailable', message: 'Invalid assistant capabilities payload' }
    return { ok: true, data: caps }
  }

  async listAssistantSessions(): Promise<{ ok: true; sessions: GoAssistantSessionSummary[] } | { ok: false; status: GoKernelAvailability; message: string }> {
    const res = await this.requestJson<unknown>('/api/v1/assistant/sessions')
    if (!res.ok) return { ok: false, status: res.offline ? 'offline' : 'unavailable', message: res.message }
    const rawList = Array.isArray(res.data) ? res.data : isRecord(res.data) && Array.isArray(res.data.sessions) ? res.data.sessions : []
    const sessions = rawList.map(parseGoSessionSummary).filter((x): x is GoAssistantSessionSummary => x !== null)
    return { ok: true, sessions }
  }

  async createAssistantSession(input: { title?: string; route?: string; project_id?: string } = {}): Promise<{ ok: true; session: GoAssistantSession } | { ok: false; status: GoKernelAvailability; message: string }> {
    const res = await this.requestJson<unknown>('/api/v1/assistant/sessions', { method: 'POST', body: input })
    if (!res.ok) return { ok: false, status: res.offline ? 'offline' : 'unavailable', message: res.message }
    const raw = isRecord(res.data) && isRecord(res.data.session) ? res.data.session : res.data
    const session = parseGoSession(raw, this.studioBaseUrl)
    if (!session) return { ok: false, status: 'unavailable', message: 'Invalid session payload' }
    return { ok: true, session }
  }

  async getAssistantSession(sessionId: string): Promise<{ ok: true; session: GoAssistantSession } | { ok: false; status: GoKernelAvailability; message: string }> {
    const res = await this.requestJson<unknown>(`/api/v1/assistant/sessions/${encodeURIComponent(sessionId)}`)
    if (!res.ok) return { ok: false, status: res.offline ? 'offline' : 'unavailable', message: res.message }
    const raw = isRecord(res.data) && isRecord(res.data.session) ? res.data.session : res.data
    const session = parseGoSession(raw, this.studioBaseUrl)
    if (!session) return { ok: false, status: 'unavailable', message: 'Invalid session payload' }
    return { ok: true, session }
  }

  async sendAssistantTurn(
    sessionId: string,
    input: { message: string; route?: string; project_id?: string; selected_refs?: string[]; idempotency_key?: string },
  ): Promise<{ ok: true; turn: GoAssistantTurn } | { ok: false; status: GoKernelAvailability; httpStatus?: number; code: string; message: string; gateCode?: GoClosureGateCode }> {
    const res = await this.requestJson<unknown>(`/api/v1/assistant/sessions/${encodeURIComponent(sessionId)}/turns`, {
      method: 'POST',
      timeoutMs: Math.max(this.timeoutMs, 15_000),
      body: {
        message: input.message,
        ...(input.route ? { route: input.route } : {}),
        ...(input.project_id ? { project_id: input.project_id } : {}),
        ...(input.selected_refs?.length ? { selected_refs: input.selected_refs } : {}),
        ...(input.idempotency_key ? { idempotency_key: input.idempotency_key } : {}),
      },
      ...(input.idempotency_key ? { headers: { 'Idempotency-Key': input.idempotency_key } } : {}),
    })
    if (!res.ok) {
      return { ok: false, status: res.offline ? 'offline' : 'unavailable', httpStatus: res.status, code: res.code, message: res.message, gateCode: res.gateCode }
    }
    const raw = isRecord(res.data) && isRecord(res.data.turn) ? res.data.turn : res.data
    const turn = parseGoTurn(raw, 0, this.studioBaseUrl)
    if (!turn) return { ok: false, status: 'unavailable', httpStatus: res.status, code: 'invalid_turn', message: 'Invalid assistant turn payload' }
    return { ok: true, turn }
  }

  async toggleTasteRule(id: string, status: 'active' | 'dismissed'): Promise<{ ok: true; rule: GoTasteRule } | { ok: false; httpStatus?: number; code: string; message: string }> {
    const res = await this.requestJson<unknown>(`/api/v1/taste-rules/${encodeURIComponent(id)}/toggle`, {
      method: 'POST',
      body: { status },
    })
    if (!res.ok) return { ok: false, httpStatus: res.status, code: res.code, message: res.message }
    const raw = isRecord(res.data) && isRecord(res.data.rule) ? res.data.rule : res.data
    if (!isRecord(raw) || typeof raw.id !== 'string') {
      return { ok: false, httpStatus: res.status, code: 'invalid_taste_rule', message: 'Invalid taste rule payload' }
    }
    return { ok: true, rule: raw as unknown as GoTasteRule }
  }

  async approveSpend(approvalId: string): Promise<{ ok: true; approval: GoSpendApproval } | { ok: false; httpStatus?: number; code: string; message: string; gateCode?: GoClosureGateCode }> {
    const res = await this.requestJson<unknown>(`/api/v1/approvals/spend/${encodeURIComponent(approvalId)}/approve`, {
      method: 'POST',
      headers: { 'Sec-Fetch-Site': 'same-origin' },
      body: {},
    })
    if (!res.ok) {
      return { ok: false, httpStatus: res.status, code: res.code, message: res.message, gateCode: res.gateCode }
    }
    const raw = isRecord(res.data) && isRecord(res.data.approval) ? res.data.approval : res.data
    if (!isRecord(raw) || typeof raw.approval_id !== 'string') {
      return { ok: false, httpStatus: res.status, code: 'invalid_approval', message: 'Invalid approval payload' }
    }
    return { ok: true, approval: raw as unknown as GoSpendApproval }
  }

  async fetchMediaThumb(
    rel: string,
    opts: { w?: number; fmt?: 'webp' | 'jpeg' | 'png'; ifNoneMatch?: string } = {},
  ): Promise<GoMediaThumbResult> {
    const cleanRel = rel.replace(/^\/+/, '')
    if (
      !cleanRel ||
      cleanRel.includes('..') ||
      containsHostPath(`/${cleanRel}`) ||
      findPlaintextCredential(cleanRel) ||
      !/^[A-Za-z0-9._/-]+$/.test(cleanRel)
    ) {
      return { status: 400 }
    }
    const width = Number.isFinite(opts.w) ? Math.min(1920, Math.max(64, Math.floor(opts.w!))) : 360
    const fmt = opts.fmt === 'jpeg' || opts.fmt === 'png' ? opts.fmt : 'webp'
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), Math.max(this.timeoutMs, 5000))
    try {
      const headers: Record<string, string> = {}
      if (opts.ifNoneMatch) headers['if-none-match'] = opts.ifNoneMatch
      const res = await this.fetchImpl(`${this.baseUrl}/media/${cleanRel}?w=${width}&fmt=${fmt}`, {
        method: 'GET',
        headers,
        signal: controller.signal,
      })
      const etag = res.headers.get('etag') ?? undefined
      if (res.status === 304) {
        return { status: 304, etag }
      }
      if (!res.ok) {
        return { status: res.status }
      }
      const buf = new Uint8Array(await res.arrayBuffer())
      return {
        status: 200,
        etag,
        contentType: res.headers.get('content-type') ?? (fmt === 'webp' ? 'image/webp' : fmt === 'png' ? 'image/png' : 'image/jpeg'),
        body: buf,
      }
    } catch {
      return { status: 502 }
    } finally {
      clearTimeout(timeout)
    }
  }
}
