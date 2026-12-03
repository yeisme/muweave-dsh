import { containsHostPath, findPlaintextCredential, stripHostPaths } from '@yeisme/muweave-bundle'
import type { BotTaskLogger } from '../bot-task/protocol'

export const DEFAULT_FLEET_BASE_URL = 'http://127.0.0.1:3081'
export const DEFAULT_FLEET_TIMEOUT_MS = 1_500

export type FleetBotStatus = 'working' | 'blocked' | 'done' | 'idle'

export interface FleetBridgeOptions {
  baseUrl?: string
  timeoutMs?: number
  fetchImpl?: typeof globalThis.fetch
  logger?: BotTaskLogger
}

export interface FleetRegisterPayload {
  id: string
  name?: string
  kind?: string
  workspaceLabel?: string
  status?: FleetBotStatus
  summary?: string
  capabilities?: readonly string[]
  ttlMs?: number
}

export interface FleetHeartbeatPayload {
  id: string
  status?: FleetBotStatus
  summary?: string
  screenText?: string
  title?: string
}

export interface FleetFramePayload {
  kind: 'text' | 'work' | 'final' | 'reasoning' | 'session'
  role?: 'user' | 'assistant' | 'system'
  text?: string
  summary?: string
  rows?: Array<{ verb: string; object: string; outcome?: string; ms?: number }>
  tokens?: number | null
  reason?: string
  ms?: number
}

export interface FleetEventPayload {
  id: string
  frame: FleetFramePayload
}

export interface FleetCallResult {
  ok: boolean
  degraded: boolean
  status?: number
  reason?: string
  errorCode?: string
  data?: unknown
}

export interface FleetProbeResult {
  available: boolean
  degraded: boolean
  botsCount?: number
  reason?: string
}

export interface FleetCallbackRequest {
  verb: 'prompt' | 'answer' | 'interrupt'
  pane?: string
  botId: string
  text?: string
  enter?: boolean
  expectRevision?: number
}

export interface FleetBotLiveState {
  botId: string
  status: FleetBotStatus
  revision: number
}

export interface FleetCallbackValidationResult {
  ok: boolean
  httpStatus: 200 | 400 | 404 | 409
  error?: 'invalid-payload' | 'bot-not-found' | 'not-blocked' | 'bot-blocked' | 'screen-changed' | 'sensitive-content'
  currentRevision?: number
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

export function isLoopbackFleetUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    return LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())
  } catch {
    return false
  }
}

function redactText(value: string): string {
  return stripHostPaths(value)
    .replace(/(?<![A-Za-z0-9._-])\/(?:home|Users|root|var|tmp|etc|opt|private|mnt|srv|proc)\/[^\s"'<>]+/g, '[path-redacted]')
    .replace(/\b[A-Za-z]:\\[^\s"'<>]+/g, '[path-redacted]')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[credential-redacted]')
    .replace(/\b(?:anatomia-sk-|sk[-_]|ghp_|aig_live_)[A-Za-z0-9_-]{8,}/g, '[credential-redacted]')
    .replace(/\bAKIA[0-9A-Z]{12,}/g, '[credential-redacted]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*/g, '[credential-redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]{8,}=*/gi, '[credential-redacted]')
}

function sanitizePayload<T>(value: T): { clean: T; hasCredential: boolean } {
  if (typeof value === 'string') {
    const hasCredential = Boolean(findPlaintextCredential(value))
    return { clean: redactText(value) as unknown as T, hasCredential }
  }
  if (Array.isArray(value)) {
    let hasCredential = false
    const items = value.map((item) => {
      const res = sanitizePayload(item)
      if (res.hasCredential) hasCredential = true
      return res.clean
    })
    return { clean: items as unknown as T, hasCredential }
  }
  if (value && typeof value === 'object') {
    let hasCredential = false
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      // Never forward host working directories or callback URLs from MuWeave to external payload fields.
      if (key === 'cwd' || key === 'callbackUrl') continue
      if (entry === undefined) continue
      const res = sanitizePayload(entry)
      if (res.hasCredential) hasCredential = true
      out[key] = res.clean
    }
    return { clean: out as T, hasCredential }
  }
  return { clean: value, hasCredential: false }
}

export function validateFleetCallback(
  raw: unknown,
  getState: (botId: string) => FleetBotLiveState | undefined,
): FleetCallbackValidationResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, httpStatus: 400, error: 'invalid-payload' }
  }
  const req = raw as Partial<FleetCallbackRequest>
  if (
    (req.verb !== 'prompt' && req.verb !== 'answer' && req.verb !== 'interrupt') ||
    typeof req.botId !== 'string' ||
    !req.botId.trim() ||
    containsHostPath(req.botId) ||
    findPlaintextCredential(req.botId)
  ) {
    return { ok: false, httpStatus: 400, error: 'invalid-payload' }
  }
  if (req.text !== undefined && typeof req.text !== 'string') {
    return { ok: false, httpStatus: 400, error: 'invalid-payload' }
  }
  if (req.text !== undefined && findPlaintextCredential(req.text)) {
    return { ok: false, httpStatus: 400, error: 'sensitive-content' }
  }

  const state = getState(req.botId.trim())
  if (!state) {
    return { ok: false, httpStatus: 404, error: 'bot-not-found' }
  }

  if (req.verb === 'answer') {
    if (state.status !== 'blocked') {
      return { ok: false, httpStatus: 409, error: 'not-blocked', currentRevision: state.revision }
    }
    if (typeof req.expectRevision !== 'number' || !Number.isInteger(req.expectRevision) || req.expectRevision !== state.revision) {
      return { ok: false, httpStatus: 409, error: 'screen-changed', currentRevision: state.revision }
    }
    return { ok: true, httpStatus: 200, currentRevision: state.revision }
  }

  if (req.verb === 'prompt') {
    if (state.status === 'blocked') {
      return { ok: false, httpStatus: 409, error: 'bot-blocked', currentRevision: state.revision }
    }
    return { ok: true, httpStatus: 200, currentRevision: state.revision }
  }

  // interrupt
  return { ok: true, httpStatus: 200, currentRevision: state.revision }
}

export class FleetBridge {
  private readonly baseUrl: string
  private readonly timeoutMs: number
  private readonly fetchImpl: typeof globalThis.fetch
  private readonly logger?: BotTaskLogger

  constructor(options: FleetBridgeOptions = {}) {
    const candidate = (options.baseUrl ?? process.env.DSH_FLEET_URL ?? DEFAULT_FLEET_BASE_URL).replace(/\/+$/, '')
    this.baseUrl = isLoopbackFleetUrl(candidate) ? candidate : DEFAULT_FLEET_BASE_URL
    this.timeoutMs =
      typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
        ? options.timeoutMs
        : DEFAULT_FLEET_TIMEOUT_MS
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch
    this.logger = options.logger
  }

  async probe(): Promise<FleetProbeResult> {
    if (typeof this.fetchImpl !== 'function') {
      return { available: false, degraded: true, reason: 'fetch_unavailable' }
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    timer.unref?.()
    try {
      const response = await this.fetchImpl(`${this.baseUrl}/plugin/fleet/bots/list`, {
        method: 'GET',
        headers: { accept: 'application/json' },
        signal: controller.signal,
      })
      if (!response.ok) {
        return { available: false, degraded: true, reason: `http_${response.status}` }
      }
      const data = (await response.json().catch(() => undefined)) as { bots?: unknown[] } | undefined
      return {
        available: true,
        degraded: false,
        ...(Array.isArray(data?.bots) ? { botsCount: data.bots.length } : {}),
      }
    } catch (err) {
      const reason = err instanceof Error && err.name === 'AbortError' ? 'timeout' : 'unreachable'
      this.logger?.('fleet_bridge.probe_degraded', { reason })
      return { available: false, degraded: true, reason }
    } finally {
      clearTimeout(timer)
    }
  }

  registerBot(payload: FleetRegisterPayload): Promise<FleetCallResult> {
    return this.post('/plugin/fleet/bots/register', {
      id: payload.id,
      name: payload.name ?? payload.id,
      kind: payload.kind ?? 'muweave-bot',
      workspaceLabel: payload.workspaceLabel ?? 'MuWeave',
      status: payload.status ?? 'idle',
      ...(payload.summary !== undefined ? { summary: payload.summary } : {}),
      ...(payload.capabilities !== undefined ? { capabilities: payload.capabilities } : {}),
      ttlMs: payload.ttlMs ?? 60_000,
    })
  }

  heartbeat(payload: FleetHeartbeatPayload): Promise<FleetCallResult> {
    return this.post('/plugin/fleet/bots/heartbeat', payload)
  }

  pushEvent(payload: FleetEventPayload): Promise<FleetCallResult> {
    return this.post('/plugin/fleet/bots/event', payload)
  }

  private async post(endpoint: string, rawBody: unknown): Promise<FleetCallResult> {
    if (typeof this.fetchImpl !== 'function') {
      return { ok: false, degraded: true, reason: 'fetch_unavailable' }
    }
    const { clean, hasCredential } = sanitizePayload(rawBody)
    if (hasCredential) {
      this.logger?.('fleet_bridge.rejected_sensitive', { endpoint, errorCode: 'FLEET_SENSITIVE_CONTENT_REJECTED' })
      return {
        ok: false,
        degraded: false,
        errorCode: 'FLEET_SENSITIVE_CONTENT_REJECTED',
        reason: 'sensitive_content_rejected',
      }
    }
    if (containsHostPath(clean)) {
      this.logger?.('fleet_bridge.rejected_sensitive', { endpoint, errorCode: 'FLEET_SENSITIVE_CONTENT_REJECTED' })
      return {
        ok: false,
        degraded: false,
        errorCode: 'FLEET_SENSITIVE_CONTENT_REJECTED',
        reason: 'host_path_rejected',
      }
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    timer.unref?.()
    try {
      const response = await this.fetchImpl(`${this.baseUrl}${endpoint}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(clean),
        signal: controller.signal,
      })
      if (!response.ok) {
        return { ok: false, degraded: true, status: response.status, reason: `http_${response.status}` }
      }
      const data = await response.json().catch(() => undefined)
      return { ok: true, degraded: false, status: response.status, data }
    } catch (err) {
      const reason = err instanceof Error && err.name === 'AbortError' ? 'timeout' : 'unreachable'
      this.logger?.('fleet_bridge.push_degraded', { endpoint, reason })
      return { ok: false, degraded: true, reason }
    } finally {
      clearTimeout(timer)
    }
  }
}
