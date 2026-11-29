import type { MuweaveRpcClient } from '../rpc-client'

export const MEDIA_QUEUE_MAX_BATCH = 64
export const MEDIA_QUEUE_MAX_CONCURRENT_DECODES = 12
export const MEDIA_QUEUE_MAX_BITMAP_CACHE = 512
export const MEDIA_QUEUE_THUMB_MAX_DIM = 160
export const MEDIA_QUEUE_DEFAULT_URL_TTL_MS = 45_000

export interface SpatialMediaQueueOptions {
  maxConcurrentDecodes?: number
  maxBitmapCache?: number
  bitmapMaxDim?: number
  /** Memory-only URL TTL before forcing a fresh grant lookup (default 45s). */
  urlTtlMs?: number
}

interface PendingDecodeJob {
  digest: string
  mimeType: string
}

interface CachedMediaUrlEntry {
  url: string
  expiresAt: number
}

/**
 * Memory-only microtask-batched media token & thumbnail `ImageBitmap` LRU pipeline.
 * - Microtask-batches visible digests into `rpc.resolveMediaUrlBatch` (64-item cap), falling back
 *   to `rpc.resolveMediaUrl` if the host/mock does not expose batching.
 * - Caps concurrent image decodes to 12 and maintains a 512-entry `ImageBitmap` LRU cache (`<=160px`).
 * - NEVER writes short-TTL tokens to `localStorage`.
 */
export class SpatialMediaQueue {
  private readonly rpc: MuweaveRpcClient
  private readonly maxConcurrentDecodes: number
  private readonly maxBitmapCache: number
  private readonly bitmapMaxDim: number
  private readonly urlTtlMs: number

  private readonly urlMap = new Map<string, CachedMediaUrlEntry>()
  private readonly bitmapLru = new Map<string, ImageBitmap>()
  private readonly failedDecodes = new Set<string>()
  private readonly pendingUrlBatch = new Map<string, string>()
  private readonly urlWaiters = new Map<string, Array<(url: string | undefined) => void>>()
  private readonly decodeQueue = new Map<string, PendingDecodeJob>()
  private readonly decodingInFlight = new Set<string>()
  private visibleDigests = new Set<string>()
  private listeners = new Set<() => void>()
  private batchScheduled = false
  private activeDecodes = 0
  private version = 0
  private disposed = false

  constructor(rpc: MuweaveRpcClient, options: SpatialMediaQueueOptions = {}) {
    this.rpc = rpc
    this.maxConcurrentDecodes = options.maxConcurrentDecodes ?? MEDIA_QUEUE_MAX_CONCURRENT_DECODES
    this.maxBitmapCache = options.maxBitmapCache ?? MEDIA_QUEUE_MAX_BITMAP_CACHE
    this.bitmapMaxDim = options.bitmapMaxDim ?? MEDIA_QUEUE_THUMB_MAX_DIM
    this.urlTtlMs =
      typeof options.urlTtlMs === 'number' && Number.isFinite(options.urlTtlMs) && options.urlTtlMs > 0
        ? options.urlTtlMs
        : MEDIA_QUEUE_DEFAULT_URL_TTL_MS
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getVersion(): number {
    return this.version
  }

  private emit(): void {
    if (this.disposed) return
    this.version += 1
    for (const fn of this.listeners) fn()
  }

  getUrlSync(digest: string | undefined): string | undefined {
    if (!digest) return undefined
    const entry = this.urlMap.get(digest)
    if (!entry) return undefined
    if (entry.expiresAt <= Date.now()) {
      this.urlMap.delete(digest)
      return undefined
    }
    return entry.url
  }

  getBitmapSync(digest: string | undefined): ImageBitmap | undefined {
    if (!digest) return undefined
    const bmp = this.bitmapLru.get(digest)
    if (!bmp) return undefined
    // Refresh LRU recency
    this.bitmapLru.delete(digest)
    this.bitmapLru.set(digest, bmp)
    return bmp
  }

  /** Updates the currently visible digest set; drops queued off-screen decode jobs immediately. */
  setVisibleDigests(digests: ReadonlySet<string>): void {
    this.visibleDigests = new Set(digests)
    for (const digest of Array.from(this.decodeQueue.keys())) {
      if (!this.visibleDigests.has(digest)) {
        this.decodeQueue.delete(digest)
      }
    }
  }

  requestUrl(digest: string | undefined, mimeType = 'image/png'): Promise<string | undefined> {
    if (!digest || this.disposed) return Promise.resolve(undefined)
    const cached = this.getUrlSync(digest)
    if (cached) return Promise.resolve(cached)

    return new Promise((resolve) => {
      const list = this.urlWaiters.get(digest)
      if (list) {
        list.push(resolve)
      } else {
        this.urlWaiters.set(digest, [resolve])
      }
      if (!this.pendingUrlBatch.has(digest)) {
        this.pendingUrlBatch.set(digest, mimeType)
      }
      this.scheduleBatchFlush()
    })
  }

  /** Requests both a short-TTL media URL and an `<=160px` cached `ImageBitmap` for OverviewCanvas. */
  requestThumbnail(digest: string | undefined, mimeType = 'image/png'): void {
    if (!digest || this.disposed) return
    if (this.bitmapLru.has(digest) || this.failedDecodes.has(digest) || this.decodingInFlight.has(digest)) {
      return
    }
    if (!this.decodeQueue.has(digest)) {
      this.decodeQueue.set(digest, { digest, mimeType })
    }
    void this.requestUrl(digest, mimeType).then((url) => {
      if (this.disposed) return
      if (!url) {
        this.decodeQueue.delete(digest)
        return
      }
      this.pumpDecodeQueue()
    })
  }

  private scheduleBatchFlush(): void {
    if (this.batchScheduled || this.disposed) return
    this.batchScheduled = true
    const run = () => {
      this.batchScheduled = false
      void this.flushUrlBatch()
    }
    if (typeof queueMicrotask === 'function') {
      queueMicrotask(run)
    } else {
      void Promise.resolve().then(run)
    }
  }

  private async flushUrlBatch(): Promise<void> {
    if (this.disposed || this.pendingUrlBatch.size === 0) return
    const entries = Array.from(this.pendingUrlBatch.entries())
    this.pendingUrlBatch.clear()

    let updated = false
    for (let offset = 0; offset < entries.length; offset += MEDIA_QUEUE_MAX_BATCH) {
      const chunk = entries.slice(offset, offset + MEDIA_QUEUE_MAX_BATCH)
      let resolved: Record<string, string> = {}
      try {
        if (typeof this.rpc.resolveMediaUrlBatch === 'function') {
          resolved = await this.rpc.resolveMediaUrlBatch(
            chunk.map(([blobDigest, mimeType]) => ({ blobDigest, mimeType })),
          )
        } else {
          for (const [blobDigest, mimeType] of chunk) {
            const url = await this.rpc.resolveMediaUrl(blobDigest, mimeType)
            if (url) resolved[blobDigest] = url
          }
        }
      } catch {
        resolved = {}
      }

      if (this.disposed) return
      const expiresAt = Date.now() + this.urlTtlMs
      for (const [digest] of chunk) {
        const url = resolved[digest]
        if (url) {
          this.urlMap.set(digest, { url, expiresAt })
          updated = true
        }
        const waiters = this.urlWaiters.get(digest)
        this.urlWaiters.delete(digest)
        if (waiters) {
          for (const resolve of waiters) resolve(url)
        }
      }
    }

    if (updated) this.emit()
    this.pumpDecodeQueue()
  }

  private pumpDecodeQueue(): void {
    if (this.disposed) return
    if (typeof globalThis.createImageBitmap !== 'function' || typeof globalThis.fetch !== 'function') {
      this.decodeQueue.clear()
      return
    }
    while (this.activeDecodes < this.maxConcurrentDecodes && this.decodeQueue.size > 0) {
      const nextEntry = this.decodeQueue.entries().next().value as [string, PendingDecodeJob] | undefined
      if (!nextEntry) break
      const [digest, job] = nextEntry
      this.decodeQueue.delete(digest)

      if (this.visibleDigests.size > 0 && !this.visibleDigests.has(digest)) continue
      if (this.bitmapLru.has(digest) || this.decodingInFlight.has(digest)) continue
      const url = this.getUrlSync(digest)
      if (!url) continue

      this.activeDecodes += 1
      this.decodingInFlight.add(digest)
      void this.decodeOne(job.digest, url).finally(() => {
        this.activeDecodes -= 1
        this.decodingInFlight.delete(digest)
        this.pumpDecodeQueue()
      })
    }
  }

  private async decodeOne(digest: string, url: string): Promise<void> {
    try {
      const resp = await globalThis.fetch(url, { credentials: 'same-origin' })
      if (!resp.ok) {
        this.failedDecodes.add(digest)
        return
      }
      const blob = await resp.blob()
      if (this.disposed) return
      const bitmap = await globalThis.createImageBitmap(blob, {
        resizeWidth: this.bitmapMaxDim,
        resizeQuality: 'medium',
      })
      if (this.disposed) {
        bitmap.close?.()
        return
      }
      this.putBitmap(digest, bitmap)
      this.emit()
    } catch {
      this.failedDecodes.add(digest)
    }
  }

  private putBitmap(digest: string, bitmap: ImageBitmap): void {
    const existing = this.bitmapLru.get(digest)
    if (existing && existing !== bitmap) {
      existing.close?.()
      this.bitmapLru.delete(digest)
    }
    this.bitmapLru.set(digest, bitmap)
    while (this.bitmapLru.size > this.maxBitmapCache) {
      const oldestKey = this.bitmapLru.keys().next().value as string | undefined
      if (!oldestKey) break
      const evicted = this.bitmapLru.get(oldestKey)
      this.bitmapLru.delete(oldestKey)
      evicted?.close?.()
    }
  }

  dispose(): void {
    this.disposed = true
    for (const bmp of this.bitmapLru.values()) {
      bmp.close?.()
    }
    this.bitmapLru.clear()
    this.decodeQueue.clear()
    this.pendingUrlBatch.clear()
    for (const waiters of this.urlWaiters.values()) {
      for (const resolve of waiters) resolve(undefined)
    }
    this.urlWaiters.clear()
    this.listeners.clear()
  }
}

const sharedQueues = new WeakMap<MuweaveRpcClient, SpatialMediaQueue>()

/** Returns a per-RPC-client media queue so switching views/LODs reuses decoded bitmaps & URLs. */
export function getSharedSpatialMediaQueue(rpc: MuweaveRpcClient): SpatialMediaQueue {
  let queue = sharedQueues.get(rpc)
  if (!queue) {
    queue = new SpatialMediaQueue(rpc)
    sharedQueues.set(rpc, queue)
  }
  return queue
}
