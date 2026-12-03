import { existsSync, readFileSync, mkdirSync, writeFileSync, renameSync, chmodSync } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { containsHostPath, findPlaintextCredential } from '@yeisme/muweave-bundle/consumer'
import type { VaultBatchV1 } from './projections'

export const VAULT_LEDGER_SCHEMA = 'muweave.vault-ledger.v1' as const
export class VaultLedgerStoreError extends Error { constructor(readonly code: string, message: string) { super(message) } }

export class VaultLedgerStore {
  private readonly file: string
  private batches: VaultBatchV1[] = []
  constructor(pluginDataDir: string) { this.file = path.join(pluginDataDir, 'vault-ledger.v1.json'); this.load() }
  list(): readonly VaultBatchV1[] { return this.batches.map((b) => structuredClone(b)) }
  find(batchId: string): VaultBatchV1 | undefined { const b = this.batches.find((x) => x.batchId === batchId); return b ? structuredClone(b) : undefined }
  append(batch: VaultBatchV1): void {
    if (findPlaintextCredential(batch) || containsHostPath(batch)) throw new VaultLedgerStoreError('muweave/invalid_payload', 'Vault ledger contains unsafe data')
    this.load()
    this.batches = [batch, ...this.batches.filter((b) => b.batchId !== batch.batchId)].slice(0, 50)
    this.persist()
  }
  replace(batch: VaultBatchV1): void { this.append(batch) }
  private load(): void {
    if (!existsSync(this.file)) return
    try {
      const parsed = JSON.parse(readFileSync(this.file, 'utf8')) as { schema?: unknown; batches?: unknown }
      if (parsed.schema !== VAULT_LEDGER_SCHEMA || !Array.isArray(parsed.batches)) return
      this.batches = parsed.batches.filter((b): b is VaultBatchV1 => Boolean(b && typeof b === 'object' && typeof (b as VaultBatchV1).batchId === 'string')).slice(0, 50)
    } catch { /* fail closed */ }
  }
  private persist(): void {
    mkdirSync(path.dirname(this.file), { recursive: true })
    const temp = `${this.file}.tmp.${randomUUID().slice(0, 8)}`
    writeFileSync(temp, `${JSON.stringify({ schema: VAULT_LEDGER_SCHEMA, batches: this.batches }, null, 2)}\n`, { mode: 0o600 })
    chmodSync(temp, 0o600)
    renameSync(temp, this.file)
    chmodSync(this.file, 0o600)
  }
}
