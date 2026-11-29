import {
  ClientGenerationGuard,
  type CapabilityRpcAction,
  MUWEAVE_MEDIA_PATH,
  MUWEAVE_RPC_PATH,
  type MuweaveRpcAction,
  type RpcEnvelope,
} from '../protocol'

export type BrowserFetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>

export interface MediaBatchRequestItem {
  blobDigest: string
  mimeType?: string
}

export interface MuweaveRpcClient {
  call<T = unknown>(action: MuweaveRpcAction | CapabilityRpcAction, payload?: Record<string, unknown>, signal?: AbortSignal): Promise<RpcEnvelope<T>>
  resolveMediaUrl(blobDigest: string, mimeType?: string): Promise<string | undefined>
  resolveMediaUrlBatch?(items: readonly MediaBatchRequestItem[]): Promise<Record<string, string>>
  generation(): number
}

const MEDIA_TOKEN_REFRESH_MARGIN_MS = 15_000
const MEDIA_TOKEN_BATCH_LIMIT = 64
const MEDIA_FALLBACK_CONCURRENCY = 6

function localEnvelope<T>(generation: number, code: string, message: string, retryable: boolean): RpcEnvelope<T> {
  return { ok: false, generation, error: { code, message, retryable } }
}

function isAbortError(err: unknown): boolean {
  if (err instanceof DOMException) return err.name === 'AbortError'
  return err instanceof Error && err.name === 'AbortError'
}

function isRpcEnvelope<T>(value: unknown): value is RpcEnvelope<T> {
  if (typeof value !== 'object' || value === null || !('ok' in value) || !('generation' in value)) return false
  const candidate = value as { ok: unknown; generation: unknown; hostInstanceId?: unknown; data?: unknown; error?: unknown }
  if (typeof candidate.ok !== 'boolean' || typeof candidate.generation !== 'number' || !Number.isSafeInteger(candidate.generation) || candidate.generation < 0) return false
  if (candidate.hostInstanceId !== undefined && typeof candidate.hostInstanceId !== 'string') return false
  if (candidate.ok) return 'data' in candidate
  if (typeof candidate.error !== 'object' || candidate.error === null) return false
  const error = candidate.error as { code?: unknown; message?: unknown; retryable?: unknown; operationRef?: unknown }
  return typeof error.code === 'string' && typeof error.message === 'string' &&
    (error.retryable === undefined || typeof error.retryable === 'boolean') &&
    (error.operationRef === undefined || typeof error.operationRef === 'string')
}

function safeMediaUrl(rawUrl: string, base: string): string | undefined {
  let parsed: URL
  let baseUrl: URL
  try {
    parsed = new URL(rawUrl, base)
    baseUrl = new URL(base)
  } catch {
    return undefined
  }
  if (parsed.origin !== baseUrl.origin || parsed.pathname !== MUWEAVE_MEDIA_PATH || !parsed.searchParams.get('token')) return undefined
  return parsed.toString()
}

export function createMuweaveRpcClient(fetchImpl?: BrowserFetchLike): MuweaveRpcClient {
  const guard = new ClientGenerationGuard()
  // Strictly memory-only media grant cache — NEVER persist short-TTL tokens to localStorage.
  const mediaCache = new Map<string, { url: string; expiresAt: number }>()
  let batchSupported = true

  const call = async <T = unknown>(
    action: MuweaveRpcAction | CapabilityRpcAction,
    payload: Record<string, unknown> = {},
    signal?: AbortSignal,
  ): Promise<RpcEnvelope<T>> => {
    const impl = fetchImpl ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined)
    if (!impl) return localEnvelope(guard.currentGeneration(), 'muweave/no_fetch', 'Browser fetch is unavailable', false)
    const stamp = guard.nextIssueStamp()
    const base = typeof document !== 'undefined' && document.baseURI ? document.baseURI : 'http://127.0.0.1/'
    let resp: Response
    try {
      resp = await impl(new URL(MUWEAVE_RPC_PATH.replace(/^\//, ''), base), {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, payload }),
        ...(signal ? { signal } : {}),
      })
    } catch (err) {
      if (isAbortError(err)) return localEnvelope(guard.currentGeneration(), 'muweave/aborted', 'Request aborted', false)
      return localEnvelope(guard.currentGeneration(), 'muweave/network_unreachable', 'Host is unreachable', true)
    }

    if (!resp.ok) return localEnvelope(guard.currentGeneration(), 'muweave/http_error', `Host returned HTTP ${resp.status}`, resp.status >= 500)
    let parsed: unknown
    try {
      parsed = await resp.json()
    } catch {
      parsed = undefined
    }
    if (!isRpcEnvelope<T>(parsed)) {
      return localEnvelope(guard.currentGeneration(), 'muweave/malformed_envelope', 'Host answered non-envelope payload', false)
    }
    guard.observeHost(parsed.hostInstanceId)
    if (!guard.shouldAccept(parsed.generation, stamp)) {
      return localEnvelope(guard.currentGeneration(), 'muweave/stale_generation_dropped', 'Superseded by newer host generation', true)
    }
    return parsed
  }

  const resolveMediaUrl = async (blobDigest: string, mimeType = 'image/png'): Promise<string | undefined> => {
    const cached = mediaCache.get(blobDigest)
    const now = Date.now()
    if (cached && cached.expiresAt > now + MEDIA_TOKEN_REFRESH_MARGIN_MS) return cached.url
    const res = await call<{ token: string; url: string; expiresInMs: number }>('media.token.issue', { blobDigest, mimeType })
    if (!res.ok || typeof res.data.url !== 'string' || !Number.isSafeInteger(res.data.expiresInMs) || res.data.expiresInMs <= 0) return undefined
    const base = typeof document !== 'undefined' && document.baseURI ? document.baseURI : 'http://127.0.0.1/'
    const resolved = safeMediaUrl(res.data.url, base)
    if (!resolved) return undefined
    mediaCache.set(blobDigest, { url: resolved, expiresAt: now + res.data.expiresInMs })
    return resolved
  }

  const resolveFallbackSingle = async (items: readonly MediaBatchRequestItem[], out: Record<string, string>): Promise<void> => {
    let cursor = 0
    const worker = async () => {
      while (cursor < items.length) {
        const idx = cursor
        cursor += 1
        const item = items[idx]
        if (!item) continue
        const url = await resolveMediaUrl(item.blobDigest, item.mimeType ?? 'image/png')
        if (url) out[item.blobDigest] = url
      }
    }
    const count = Math.min(MEDIA_FALLBACK_CONCURRENCY, items.length)
    await Promise.all(Array.from({ length: count }, () => worker()))
  }

  const resolveMediaUrlBatch = async (items: readonly MediaBatchRequestItem[]): Promise<Record<string, string>> => {
    const out: Record<string, string> = {}
    const now = Date.now()
    const missingMap = new Map<string, string>()

    for (const item of items) {
      if (!item.blobDigest) continue
      const cached = mediaCache.get(item.blobDigest)
      if (cached && cached.expiresAt > now + MEDIA_TOKEN_REFRESH_MARGIN_MS) {
        out[item.blobDigest] = cached.url
      } else if (!missingMap.has(item.blobDigest)) {
        missingMap.set(item.blobDigest, item.mimeType ?? 'image/png')
      }
    }

    const toFetch: MediaBatchRequestItem[] = Array.from(missingMap.entries()).map(([blobDigest, mimeType]) => ({
      blobDigest,
      mimeType,
    }))
    if (toFetch.length === 0) return out

    if (!batchSupported) {
      await resolveFallbackSingle(toFetch, out)
      return out
    }

    const base = typeof document !== 'undefined' && document.baseURI ? document.baseURI : 'http://127.0.0.1/'
    for (let offset = 0; offset < toFetch.length; offset += MEDIA_TOKEN_BATCH_LIMIT) {
      const chunk = toFetch.slice(offset, offset + MEDIA_TOKEN_BATCH_LIMIT)
      const res = await call<{
        grants?: Record<string, { token?: string; url?: string; expiresInMs?: number }>
        missing?: string[]
      }>('media.token.issue_batch' as MuweaveRpcAction, { items: chunk })

      if (!res.ok) {
        if (res.error.code === 'muweave/unknown_action') {
          batchSupported = false
          await resolveFallbackSingle(toFetch.slice(offset), out)
          return out
        }
        continue
      }

      const grants = res.data?.grants
      if (!grants || typeof grants !== 'object') {
        // Older or mock host returned a non-batch shape; fall back cleanly to single issue.
        await resolveFallbackSingle(chunk, out)
        continue
      }

      const stampedAt = Date.now()
      for (const [digest, grant] of Object.entries(grants)) {
        if (!grant || typeof grant.url !== 'string' || !Number.isSafeInteger(grant.expiresInMs) || (grant.expiresInMs ?? 0) <= 0) {
          continue
        }
        const resolved = safeMediaUrl(grant.url, base)
        if (!resolved) continue
        mediaCache.set(digest, { url: resolved, expiresAt: stampedAt + (grant.expiresInMs as number) })
        out[digest] = resolved
      }
    }

    return out
  }

  return { call, resolveMediaUrl, resolveMediaUrlBatch, generation: () => guard.currentGeneration() }
}

let sharedClientInstance: MuweaveRpcClient | undefined

export function getSharedMuweaveRpcClient(): MuweaveRpcClient {
  if (!sharedClientInstance) sharedClientInstance = createMuweaveRpcClient()
  return sharedClientInstance
}
