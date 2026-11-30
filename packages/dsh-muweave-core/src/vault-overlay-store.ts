import { existsSync, readFileSync, mkdirSync, writeFileSync, renameSync, chmodSync } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { containsHostPath, findPlaintextCredential } from '@yeisme/muweave-bundle/consumer'
import type { VaultOverlayV1 } from './projections'

export const VAULT_OVERLAY_SCHEMA = 'muweave.vault-overlay.v1' as const

export class VaultOverlayStoreError extends Error {
  constructor(readonly code: string, message: string, readonly details?: Record<string, unknown>) { super(message) }
}

type Persisted = { schema: typeof VAULT_OVERLAY_SCHEMA; projects: Record<string, VaultOverlayV1> }

function empty(): VaultOverlayV1 { return { v: 1, revision: '0', pockets: [], archived: [] } }
function clone(value: VaultOverlayV1): VaultOverlayV1 {
  return { v: 1, revision: value.revision, pockets: value.pockets.map((p) => ({ pocketId: p.pocketId, label: p.label, itemIds: [...p.itemIds] })), archived: [...value.archived] }
}
function safeProjectId(id: string): string {
  const value = id.trim()
  if (!value || value.length > 200 || findPlaintextCredential(value) || containsHostPath(value)) throw new VaultOverlayStoreError('muweave/invalid_payload', 'projectId is invalid')
  return value
}

export class VaultOverlayStore {
  private readonly file: string
  private projects = new Map<string, VaultOverlayV1>()

  constructor(pluginDataDir: string) {
    this.file = path.join(pluginDataDir, 'vault-overlay.v1.json')
    this.load()
  }

  get(projectId: string): VaultOverlayV1 {
    const id = safeProjectId(projectId)
    return clone(this.projects.get(id) ?? empty())
  }

  /** Reload immediately before checking the revision so independent host instances cannot overwrite each other. */
  update(projectId: string, expectedRevision: string, mutate: (current: VaultOverlayV1) => VaultOverlayV1): VaultOverlayV1 {
    const id = safeProjectId(projectId)
    this.load()
    const current = this.projects.get(id) ?? empty()
    if (String(expectedRevision) !== current.revision) {
      throw new VaultOverlayStoreError('muweave/revision_conflict', 'Vault overlay revision conflict', { currentRevision: current.revision })
    }
    const next = mutate(clone(current))
    const revision = String(Number(current.revision) + 1)
    const normalized: VaultOverlayV1 = { ...clone(next), v: 1, revision }
    if (findPlaintextCredential(normalized) || containsHostPath(normalized)) throw new VaultOverlayStoreError('muweave/invalid_payload', 'Vault overlay contains unsafe data')
    this.projects.set(id, normalized)
    this.persist()
    return clone(normalized)
  }

  private load(): void {
    if (!existsSync(this.file)) return
    try {
      const parsed = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<Persisted>
      if (parsed.schema !== VAULT_OVERLAY_SCHEMA || !parsed.projects || typeof parsed.projects !== 'object') return
      const next = new Map<string, VaultOverlayV1>()
      for (const [id, raw] of Object.entries(parsed.projects)) {
        if (!raw || typeof raw !== 'object' || typeof raw.revision !== 'string') continue
        const pockets = Array.isArray(raw.pockets) ? raw.pockets.filter((p: any) => p && typeof p.pocketId === 'string' && typeof p.label === 'string' && Array.isArray(p.itemIds)).map((p: any) => ({ pocketId: p.pocketId, label: p.label.slice(0, 200), itemIds: p.itemIds.filter((x: unknown): x is string => typeof x === 'string').slice(0, 200) })) : []
        const archived = Array.isArray(raw.archived) ? raw.archived.filter((x): x is string => typeof x === 'string').slice(0, 2000) : []
        next.set(id, { v: 1, revision: raw.revision, pockets, archived })
      }
      this.projects = next
    } catch { /* fail closed to in-memory defaults */ }
  }

  private persist(): void {
    mkdirSync(path.dirname(this.file), { recursive: true })
    const temp = `${this.file}.tmp.${randomUUID().slice(0, 8)}`
    writeFileSync(temp, `${JSON.stringify({ schema: VAULT_OVERLAY_SCHEMA, projects: Object.fromEntries(this.projects) }, null, 2)}\n`, { mode: 0o600 })
    chmodSync(temp, 0o600)
    renameSync(temp, this.file)
    chmodSync(this.file, 0o600)
  }
}
