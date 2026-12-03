// @ts-nocheck
import { rpcFail, rpcOk } from '../../protocol'
import type { VaultOp } from '../../projections'

const MAX_OPS = 200
const clone = (value: unknown) => structuredClone(value)
function projectIdFor(payload: Record<string, unknown>, ws: any): string { return typeof payload.projectId === 'string' && payload.projectId.trim() ? payload.projectId.trim() : ws.id }

function applyOverlay(overlay: any, op: VaultOp): { overlay: any; inverse?: VaultOp } {
  const next = clone(overlay)
  if (op.op === 'pocket.assign' || op.op === 'pocket.unassign') {
    const pocket = next.pockets.find((p: any) => p.pocketId === op.pocketId) ?? { pocketId: op.pocketId, label: op.pocketId, itemIds: [] }
    if (!next.pockets.includes(pocket)) next.pockets.push(pocket)
    const before = [...pocket.itemIds]
    pocket.itemIds = op.op === 'pocket.assign' ? [...new Set([...pocket.itemIds, ...op.itemIds])] : pocket.itemIds.filter((x: string) => !op.itemIds.includes(x))
    const changed = op.op === 'pocket.assign'
      ? op.itemIds.filter((itemId) => !before.includes(itemId))
      : before.filter((itemId) => op.itemIds.includes(itemId))
    return changed.length > 0
      ? { overlay: next, inverse: { op: op.op === 'pocket.assign' ? 'pocket.unassign' : 'pocket.assign', itemIds: changed, pocketId: op.pocketId } as any }
      : { overlay: next }
  }
  if (op.op === 'archive.set') {
    const before = new Set(next.archived)
    next.archived = op.archived ? [...new Set([...next.archived, ...op.itemIds])] : next.archived.filter((x: string) => !op.itemIds.includes(x))
    const changed = op.itemIds.filter((itemId) => before.has(itemId) !== op.archived)
    return changed.length > 0 ? { overlay: next, inverse: { op: 'archive.set', itemIds: changed, archived: !op.archived } as any } : { overlay: next }
  }
  return { overlay: next }
}

function inverseOwnerOp(op: VaultOp): VaultOp | undefined {
  if (op.op === 'shot.media.link') return { op: 'shot.media.unlink', link: op.link }
  if (op.op === 'shot.media.unlink') return { op: 'shot.media.link', link: op.link }
  return undefined
}

async function executeOwnerOp(ctx: any, ws: any, op: VaultOp, batchId: string, applied: number): Promise<{ ok: boolean; inverse?: VaultOp; undoable: boolean }> {
  if (op.op === 'shot.media.link') {
    const res = await ctx.handleRpcAction('shot.media.link', { workspaceId: ws.id, ...op.link })
    return { ok: res.ok, inverse: inverseOwnerOp(op), undoable: true }
  }
  if (op.op === 'shot.media.unlink') {
    const res = await ctx.handleRpcAction('shot.media.unlink', { workspaceId: ws.id, ...op.link })
    return { ok: res.ok, inverse: inverseOwnerOp(op), undoable: true }
  }
  if (op.op === 'candidate.review') {
    const index = await ctx.getProductionIndex(ws.id)
    const candidate = index.candidates.find((item: any) => item.artifactId === op.artifactId)
    const runId = candidate?.runId ?? (op as any).runId
    if (!runId) return { ok: false, undoable: false }
    const res = await ctx.handleRpcAction('eikona.feedback.decide', { workspaceId: ws.id, runId, artifactId: op.artifactId, decision: op.decision, reason: 'vault_review', idempotencyKey: `${batchId}:${applied}` })
    return { ok: res.ok, undoable: false }
  }
  if (op.op === 'master.bind') {
    const res = await ctx.handleRpcAction('eikona.asset.bind', { workspaceId: ws.id, handle: op.assetRef, role: 'character', idempotencyKey: `${batchId}:${applied}` })
    return { ok: res.ok, undoable: false }
  }
  return { ok: true, undoable: true }
}

export async function handleVaultAction(ctx: any, action: string, payload: Record<string, unknown>) {
  const ws = ctx.resolveWorkspace(payload.workspaceId)
  const projectId = projectIdFor(payload, ws)
  if (action === 'vault.overlay.get') return rpcOk(ctx.generation, ctx.vaultOverlay.get(projectId))
  if (action === 'vault.batch.apply') {
    const ops = Array.isArray(payload.ops) ? payload.ops as VaultOp[] : []
    if (ops.length > MAX_OPS) return rpcFail(ctx.generation, 'muweave/batch_limit_exceeded', `At most ${MAX_OPS} vault operations are allowed`, { retryable: false })
    const batchId = String(payload.batchId ?? '').trim()
    if (!batchId) return rpcFail(ctx.generation, 'muweave/invalid_payload', 'batchId is required', { retryable: false })
    const prior = ctx.vaultLedger.find(batchId)
    if (prior) return rpcOk(ctx.generation, { batch: prior, revision: ctx.vaultOverlay.get(projectId).revision })
    const current = ctx.vaultOverlay.get(projectId)
    const expected = String(payload.expectedRevision ?? current.revision)
    if (expected !== current.revision) return rpcFail(ctx.generation, 'muweave/revision_conflict', 'Vault overlay revision conflict', { retryable: false, details: { currentRevision: current.revision } })
    let overlay = current
    const inverse: VaultOp[] = []
    const appliedOps: VaultOp[] = []
    let undoable = true
    let failed = false
    for (const op of ops) {
      const local = applyOverlay(overlay, op)
      const owner = await executeOwnerOp(ctx, ws, op, batchId, appliedOps.length)
      if (!owner.ok) { failed = true; break }
      overlay = local.overlay
      if (local.inverse) inverse.unshift(local.inverse)
      if (owner.inverse) inverse.unshift(owner.inverse)
      appliedOps.push(op)
      undoable = undoable && owner.undoable
    }
    if (failed) {
      for (const inverseOp of inverse) {
        if (inverseOp.op === 'shot.media.link' || inverseOp.op === 'shot.media.unlink') await executeOwnerOp(ctx, ws, inverseOp, `${batchId}:compensate`, inverse.length)
        else overlay = applyOverlay(overlay, inverseOp).overlay
      }
      inverse.length = 0
      undoable = false
    }
    let saved = current
    if (appliedOps.length > 0) saved = ctx.vaultOverlay.update(projectId, expected, () => overlay)
    const batch = { batchId, label: typeof payload.label === 'string' ? payload.label.slice(0, 200) : 'Vault batch', ops: clone(appliedOps), inverse, undoable: !failed && undoable, baseRevision: current.revision, createdAt: new Date().toISOString(), state: failed ? 'partial' : 'applied' }
    ctx.vaultLedger.append(batch)
    ctx.bumpGeneration()
    return rpcOk(ctx.generation, { batch, revision: saved.revision })
  }
  if (action === 'vault.batch.undo') {
    const batchId = String(payload.batchId ?? '').trim()
    const batch = ctx.vaultLedger.find(batchId)
    if (!batch) return rpcFail(ctx.generation, 'muweave/ref_not_found', 'Vault batch was not found', { retryable: false })
    if (!batch.undoable) return rpcFail(ctx.generation, 'muweave/not_undoable', 'Vault batch contains an irreversible owner write', { retryable: false })
    const current = ctx.vaultOverlay.get(projectId)
    if (String(payload.expectedRevision ?? '') !== current.revision) return rpcFail(ctx.generation, 'muweave/undo_conflict', 'Vault overlay changed after the batch was applied', { retryable: false, details: { currentRevision: current.revision } })
    let overlay = current
    for (const op of batch.inverse) {
      if (op.op === 'shot.media.link' || op.op === 'shot.media.unlink') {
        const result = await executeOwnerOp(ctx, ws, op, `${batchId}:undo`, 0)
        if (!result.ok) return rpcFail(ctx.generation, 'muweave/undo_conflict', 'Owner compensation failed during vault undo', { retryable: false })
      } else overlay = applyOverlay(overlay, op).overlay
    }
    const saved = ctx.vaultOverlay.update(projectId, current.revision, () => overlay)
    const undone = { ...batch, state: 'undone' as const }
    ctx.vaultLedger.replace(undone)
    ctx.bumpGeneration()
    return rpcOk(ctx.generation, { batch: undone, revision: saved.revision })
  }
  return undefined
}
