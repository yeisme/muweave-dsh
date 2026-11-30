export interface SharedMediaEntry {
  url: string
  expiresAt: number
}

export interface SharedMediaCache {
  v: 1
  entries: Map<string, SharedMediaEntry>
}

type PendingMediaMap = Map<string, Promise<string | undefined>>

const CACHE_KEY = '__YEISME_MUWEAVE_MEDIA__'
const PENDING_KEY = '__YEISME_MUWEAVE_MEDIA_PENDING__'

function globalRecord(): Record<string, unknown> {
  return globalThis as unknown as Record<string, unknown>
}

export function sharedMediaCache(): SharedMediaCache {
  const record = globalRecord()
  const current = record[CACHE_KEY] as Partial<SharedMediaCache> | undefined
  if (current?.v === 1 && current.entries instanceof Map) return current as SharedMediaCache
  const created: SharedMediaCache = { v: 1, entries: new Map() }
  record[CACHE_KEY] = created
  return created
}

function pendingMedia(): PendingMediaMap {
  const record = globalRecord()
  const current = record[PENDING_KEY]
  if (current instanceof Map) return current as PendingMediaMap
  const created: PendingMediaMap = new Map()
  record[PENDING_KEY] = created
  return created
}

export function getSharedMediaUrl(digest: string, now = Date.now(), refreshMarginMs = 15_000): string | undefined {
  const entry = sharedMediaCache().entries.get(digest)
  return entry && entry.expiresAt > now + refreshMarginMs ? entry.url : undefined
}

export function setSharedMediaUrl(digest: string, entry: SharedMediaEntry): void {
  sharedMediaCache().entries.set(digest, entry)
}

export function getSharedMediaPending(digest: string): Promise<string | undefined> | undefined {
  return pendingMedia().get(digest)
}

export function setSharedMediaPending(digest: string, promise: Promise<string | undefined>): void {
  pendingMedia().set(digest, promise)
}

export function clearSharedMediaPending(digest: string, promise: Promise<string | undefined>): void {
  const pending = pendingMedia()
  if (pending.get(digest) === promise) pending.delete(digest)
}

export function clearSharedMediaCache(): void {
  sharedMediaCache().entries.clear()
  pendingMedia().clear()
}
