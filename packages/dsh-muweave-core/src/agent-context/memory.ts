import { randomUUID } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { containsHostPath, findPlaintextCredential } from '@yeisme/muweave-bundle'
import {
  MEMORY_MAX_ENTRIES,
  MEMORY_MAX_ENTRY_BYTES,
  MEMORY_TIERS,
  type MemoryDeleteInputV1,
  type MemoryDeleteResultV1,
  type MemoryEntryV1,
  type MemoryListInputV1,
  type MemoryListResultV1,
  type MemoryTier,
  type MemoryUpsertInputV1,
  type MemoryUpsertResultV1,
} from './types'

export const MEMORY_SCHEMA = 'muweave.memory.v1' as const

const EXTRA_CREDENTIAL_RE = /(?:^|[^A-Za-z0-9_])(?:sk-|ghp_|AKIA|xox[baprs]-|sk_live_|sk_test_|anatomia-sk-|aig_live_)[A-Za-z0-9_-]{4,}/i
const EXTRA_BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/-]{4,}/i
const EXTRA_PATH_RE = /(?<![A-Za-z0-9._-])\/(?:home|Users|root|var|tmp|etc|opt|private|mnt|srv|proc|Volumes)\/[^\s"'<>]+/
const EXTRA_WIN_PATH_RE = /\b[A-Za-z]:[\\/][^\s"'<>]+/
const EXTRA_TILDE_PATH_RE = /(?:^|\s)~\/[^\s"'<>]+/
const RAW_PROMPT_KEYS = new Set([
  'rawprompt',
  'raw_prompt',
  'prompt',
  'promptexcerpt',
  'prompt_excerpt',
  'fullprompt',
  'full_prompt',
  'systemprompt',
  'system_prompt',
  'negativeprompt',
  'negative_prompt',
])
const RAW_PROMPT_RE = /(?:promptExcerpt|prompt_excerpt|raw_prompt|rawPrompt|<\|im_start\|>|<<SYS>>|\[INST\]|\bSystem\s+Prompt\s*:|\bPositive\s+Prompt\s*:|\bNegative\s+Prompt\s*:|--(?:ar|cfg|steps|seed|sampler|stylize|chaos)\s+[A-Za-z0-9:._-]+)/i

export class AgentContextInputError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message)
  }
}

export function detectSensitiveContent(
  value: unknown,
  options: { rejectRawPrompts?: boolean } = {},
  depth = 0,
): 'credential' | 'host_path' | 'raw_prompt' | 'max_depth' | undefined {
  if (depth > 8) return 'max_depth'
  if (findPlaintextCredential(value)) return 'credential'
  if (containsHostPath(value)) return 'host_path'

  if (typeof value === 'string') {
    if (EXTRA_CREDENTIAL_RE.test(value) || EXTRA_BEARER_RE.test(value)) return 'credential'
    if (EXTRA_PATH_RE.test(value) || EXTRA_WIN_PATH_RE.test(value) || EXTRA_TILDE_PATH_RE.test(value)) return 'host_path'
    if (options.rejectRawPrompts && RAW_PROMPT_RE.test(value)) return 'raw_prompt'
    return undefined
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = detectSensitiveContent(item, options, depth + 1)
      if (hit) return hit
    }
    return undefined
  }
  if (typeof value === 'object' && value !== null) {
    for (const [k, v] of Object.entries(value)) {
      if (options.rejectRawPrompts && RAW_PROMPT_KEYS.has(k.toLowerCase())) return 'raw_prompt'
      const hit = detectSensitiveContent(v, options, depth + 1)
      if (hit) return hit
    }
  }
  return undefined
}

export function atomicWriteJson0600(filePath: string, data: unknown): void {
  mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 })
  const temp = `${filePath}.tmp.${randomUUID().slice(0, 8)}`
  writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 })
  chmodSync(temp, 0o600)
  renameSync(temp, filePath)
  chmodSync(filePath, 0o600)
}

function isMemoryTier(value: unknown): value is MemoryTier {
  return typeof value === 'string' && (MEMORY_TIERS as readonly string[]).includes(value)
}

function resolveScopeId(tier: MemoryTier, input: { scopeId?: string; workspaceId?: string; episodeRef?: string }): string {
  const explicit = typeof input.scopeId === 'string' ? input.scopeId.trim() : ''
  if (explicit) return explicit
  if (tier === 'studio_prefs') return 'studio'
  if (tier === 'project_memory') {
    return typeof input.workspaceId === 'string' && input.workspaceId.trim() ? input.workspaceId.trim() : 'default'
  }
  if (typeof input.episodeRef === 'string' && input.episodeRef.trim()) return input.episodeRef.trim()
  if (typeof input.workspaceId === 'string' && input.workspaceId.trim()) return input.workspaceId.trim()
  return 'default'
}

function normalizeTags(raw: unknown): string[] {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) {
    throw new AgentContextInputError('muweave/invalid_payload', 'tags must be an array of strings')
  }
  if (raw.length > 8) {
    throw new AgentContextInputError('MEMORY_SIZE_EXCEEDED', 'tags supports at most 8 entries')
  }
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') {
      throw new AgentContextInputError('muweave/invalid_payload', 'each tag must be a string')
    }
    const trimmed = item.trim()
    if (!trimmed) continue
    if (Buffer.byteLength(trimmed, 'utf8') > 48) {
      throw new AgentContextInputError('MEMORY_SIZE_EXCEEDED', 'each tag must be at most 48 bytes')
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed)
      out.push(trimmed)
    }
  }
  return out
}

function cloneEntry(entry: MemoryEntryV1): MemoryEntryV1 {
  return { ...entry, tags: [...entry.tags] }
}

interface PersistedMemoryFile {
  schema: typeof MEMORY_SCHEMA
  revision: number
  entries: MemoryEntryV1[]
}

export class MemoryStore {
  private readonly file: string
  private revision = 0
  private entries: MemoryEntryV1[] = []

  constructor(pluginDataDir: string) {
    this.file = path.join(pluginDataDir, 'memory.v1.json')
    this.load()
  }

  private load(): void {
    if (!existsSync(this.file)) {
      this.revision = 0
      this.entries = []
      return
    }
    try {
      const parsed = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<PersistedMemoryFile>
      if (parsed.schema !== MEMORY_SCHEMA || !Array.isArray(parsed.entries)) return
      const next: MemoryEntryV1[] = []
      for (const raw of parsed.entries) {
        if (!raw || typeof raw !== 'object') continue
        const r = raw as Partial<MemoryEntryV1>
        if (
          typeof r.memoryId !== 'string' ||
          !isMemoryTier(r.tier) ||
          typeof r.scopeId !== 'string' ||
          typeof r.key !== 'string' ||
          typeof r.content !== 'string' ||
          typeof r.revision !== 'number' ||
          !Number.isInteger(r.revision) ||
          r.revision < 1 ||
          typeof r.createdAt !== 'string' ||
          typeof r.updatedAt !== 'string'
        ) {
          continue
        }
        if (detectSensitiveContent(r)) continue
        if (Buffer.byteLength(r.content, 'utf8') > MEMORY_MAX_ENTRY_BYTES) continue
        next.push({
          memoryId: r.memoryId,
          tier: r.tier,
          scopeId: r.scopeId,
          ...(typeof r.workspaceId === 'string' && r.workspaceId ? { workspaceId: r.workspaceId } : {}),
          ...(typeof r.episodeRef === 'string' && r.episodeRef ? { episodeRef: r.episodeRef } : {}),
          key: r.key,
          content: r.content,
          tags: Array.isArray(r.tags) ? r.tags.filter((t): t is string => typeof t === 'string').slice(0, 8) : [],
          revision: r.revision,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
        })
        if (next.length >= MEMORY_MAX_ENTRIES) break
      }
      this.revision = typeof parsed.revision === 'number' && Number.isInteger(parsed.revision) && parsed.revision >= 0
        ? parsed.revision
        : next.length
      this.entries = next
    } catch {
      // Fail closed on corrupt store without crashing host startup.
    }
  }

  private persist(): void {
    const body: PersistedMemoryFile = {
      schema: MEMORY_SCHEMA,
      revision: this.revision,
      entries: this.entries.map(cloneEntry),
    }
    atomicWriteJson0600(this.file, body)
  }

  list(input: MemoryListInputV1 = {}): MemoryListResultV1 {
    this.load()
    if (input.tier !== undefined && !isMemoryTier(input.tier)) {
      throw new AgentContextInputError('muweave/invalid_payload', 'tier must be studio_prefs, project_memory, or episode_notes')
    }
    const query = typeof input.query === 'string' ? input.query.trim().toLowerCase() : ''
    const scopeFilter = typeof input.scopeId === 'string' && input.scopeId.trim() ? input.scopeId.trim() : undefined
    const wsFilter = typeof input.workspaceId === 'string' && input.workspaceId.trim() ? input.workspaceId.trim() : undefined
    const epFilter = typeof input.episodeRef === 'string' && input.episodeRef.trim() ? input.episodeRef.trim() : undefined
    const limit = typeof input.limit === 'number' && Number.isInteger(input.limit) && input.limit > 0
      ? Math.min(MEMORY_MAX_ENTRIES, input.limit)
      : MEMORY_MAX_ENTRIES

    const filtered = this.entries
      .filter((entry) => !input.tier || entry.tier === input.tier)
      .filter((entry) => !scopeFilter || entry.scopeId === scopeFilter)
      .filter((entry) => !wsFilter || entry.tier === 'studio_prefs' || entry.workspaceId === wsFilter || entry.scopeId === wsFilter)
      .filter((entry) => !epFilter || entry.episodeRef === epFilter || entry.scopeId === epFilter)
      .filter((entry) => {
        if (!query) return true
        return (
          entry.key.toLowerCase().includes(query) ||
          entry.content.toLowerCase().includes(query) ||
          entry.tags.some((t) => t.toLowerCase().includes(query))
        )
      })
      .slice(0, limit)
      .map(cloneEntry)

    return {
      schema: MEMORY_SCHEMA,
      revision: this.revision,
      entries: filtered,
      count: filtered.length,
      maxEntries: MEMORY_MAX_ENTRIES,
    }
  }

  upsert(input: MemoryUpsertInputV1): MemoryUpsertResultV1 {
    const sensitive = detectSensitiveContent(input)
    if (sensitive) {
      throw new AgentContextInputError(
        'MEMORY_SENSITIVE_CONTENT_REJECTED',
        `Memory entry rejected: ${sensitive} detected`,
      )
    }
    if (!isMemoryTier(input.tier)) {
      throw new AgentContextInputError('muweave/invalid_payload', 'tier must be studio_prefs, project_memory, or episode_notes')
    }
    const key = typeof input.key === 'string' ? input.key.trim() : ''
    if (!key) {
      throw new AgentContextInputError('muweave/invalid_payload', 'key is required')
    }
    if (Buffer.byteLength(key, 'utf8') > 128) {
      throw new AgentContextInputError('MEMORY_SIZE_EXCEEDED', 'key must be at most 128 bytes')
    }
    if (typeof input.content !== 'string' || !input.content.trim()) {
      throw new AgentContextInputError('muweave/invalid_payload', 'content must be a non-empty string')
    }
    const content = input.content.trim()
    if (Buffer.byteLength(content, 'utf8') > MEMORY_MAX_ENTRY_BYTES) {
      throw new AgentContextInputError(
        'MEMORY_SIZE_EXCEEDED',
        `Memory entry content exceeds ${MEMORY_MAX_ENTRY_BYTES} bytes`,
      )
    }
    const tags = normalizeTags(input.tags)
    const scopeId = resolveScopeId(input.tier, input)
    if (Buffer.byteLength(scopeId, 'utf8') > 128) {
      throw new AgentContextInputError('MEMORY_SIZE_EXCEEDED', 'scopeId must be at most 128 bytes')
    }

    if (input.expectedRevision !== undefined) {
      if (typeof input.expectedRevision !== 'number' || !Number.isInteger(input.expectedRevision) || input.expectedRevision < 0) {
        throw new AgentContextInputError('muweave/invalid_payload', 'expectedRevision must be a non-negative integer')
      }
    }

    this.load()
    const memoryIdInput = typeof input.memoryId === 'string' && input.memoryId.trim() ? input.memoryId.trim() : undefined
    const existingIdx = memoryIdInput
      ? this.entries.findIndex((e) => e.memoryId === memoryIdInput)
      : this.entries.findIndex((e) => e.tier === input.tier && e.scopeId === scopeId && e.key === key)

    const existing = existingIdx >= 0 ? this.entries[existingIdx]! : undefined
    const currentRevision = existing ? existing.revision : 0

    if (input.expectedRevision !== undefined && input.expectedRevision !== currentRevision) {
      throw new AgentContextInputError(
        'muweave/revision_conflict',
        `Memory entry revision conflict: expected ${input.expectedRevision}, actual ${currentRevision}`,
        { currentRevision },
      )
    }

    if (!existing && this.entries.length >= MEMORY_MAX_ENTRIES) {
      throw new AgentContextInputError(
        'MEMORY_CAPACITY_EXCEEDED',
        `Memory store capacity exceeded (max ${MEMORY_MAX_ENTRIES} entries)`,
      )
    }

    const now = new Date().toISOString()
    const workspaceId = typeof input.workspaceId === 'string' && input.workspaceId.trim() ? input.workspaceId.trim() : undefined
    const episodeRef = typeof input.episodeRef === 'string' && input.episodeRef.trim() ? input.episodeRef.trim() : undefined

    const entry: MemoryEntryV1 = existing
      ? {
          ...existing,
          tier: input.tier,
          scopeId,
          ...(workspaceId ? { workspaceId } : existing.workspaceId ? { workspaceId: existing.workspaceId } : {}),
          ...(episodeRef ? { episodeRef } : existing.episodeRef ? { episodeRef: existing.episodeRef } : {}),
          key,
          content,
          tags,
          revision: existing.revision + 1,
          updatedAt: now,
        }
      : {
          memoryId: memoryIdInput ?? `mem_${randomUUID().slice(0, 12)}`,
          tier: input.tier,
          scopeId,
          ...(workspaceId ? { workspaceId } : {}),
          ...(episodeRef ? { episodeRef } : {}),
          key,
          content,
          tags,
          revision: 1,
          createdAt: now,
          updatedAt: now,
        }

    if (existingIdx >= 0) {
      this.entries[existingIdx] = entry
    } else {
      this.entries.push(entry)
    }
    this.revision += 1
    this.persist()

    return {
      entry: cloneEntry(entry),
      revision: this.revision,
      created: !existing,
    }
  }

  delete(input: MemoryDeleteInputV1): MemoryDeleteResultV1 {
    const sensitive = detectSensitiveContent(input)
    if (sensitive) {
      throw new AgentContextInputError(
        'MEMORY_SENSITIVE_CONTENT_REJECTED',
        `Memory delete rejected: ${sensitive} detected`,
      )
    }
    if (input.expectedRevision !== undefined) {
      if (typeof input.expectedRevision !== 'number' || !Number.isInteger(input.expectedRevision) || input.expectedRevision < 0) {
        throw new AgentContextInputError('muweave/invalid_payload', 'expectedRevision must be a non-negative integer')
      }
    }

    this.load()
    const memoryId = typeof input.memoryId === 'string' && input.memoryId.trim() ? input.memoryId.trim() : undefined
    let idx = -1
    if (memoryId) {
      idx = this.entries.findIndex((e) => e.memoryId === memoryId)
    } else if (isMemoryTier(input.tier) && typeof input.key === 'string' && input.key.trim()) {
      const scopeId = resolveScopeId(input.tier, input)
      const key = input.key.trim()
      idx = this.entries.findIndex((e) => e.tier === input.tier && e.scopeId === scopeId && e.key === key)
    } else {
      throw new AgentContextInputError('muweave/invalid_payload', 'memoryId or (tier + key) is required')
    }

    const existing = idx >= 0 ? this.entries[idx]! : undefined
    const currentRevision = existing ? existing.revision : 0
    if (input.expectedRevision !== undefined && input.expectedRevision !== currentRevision) {
      throw new AgentContextInputError(
        'muweave/revision_conflict',
        `Memory delete revision conflict: expected ${input.expectedRevision}, actual ${currentRevision}`,
        { currentRevision },
      )
    }

    if (!existing) {
      return { deleted: false, ...(memoryId ? { memoryId } : {}), revision: this.revision }
    }

    this.entries.splice(idx, 1)
    this.revision += 1
    this.persist()
    return {
      deleted: true,
      memoryId: existing.memoryId,
      revision: this.revision,
    }
  }
}
