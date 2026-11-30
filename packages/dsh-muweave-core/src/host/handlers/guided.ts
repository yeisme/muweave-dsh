// @ts-nocheck
import { rpcFail, rpcOk } from '../../protocol'
import { deriveGuidedProjection } from '../../projections'
import * as common from '../handler-common'

function workspaceFor(ctx: any, payload: Record<string, unknown>) {
  if (typeof payload.workspaceId === 'string') return ctx.resolveWorkspace(payload.workspaceId)
  if (typeof payload.cwd === 'string') {
    const requested = ctx.canonicalDir(payload.cwd)
    for (const ws of ctx.workspaces.values()) if (ctx.canonicalDir(ws.dir) === requested) return ws
    return undefined
  }
  return ctx.resolveWorkspace(undefined)
}

export async function handleGuidedAction(ctx: any, action: string, payload: Record<string, unknown>) {
  if (action === 'guided.eligibility') {
    const ws = workspaceFor(ctx, payload)
    if (!ws) return rpcFail(ctx.generation, 'muweave/workspace_unknown', 'Workspace is not registered', { retryable: false })
    let initialized = false
    try { await common.readBundleManifestFromDisk(ws.dir); initialized = true } catch { initialized = false }
    if (!initialized) return rpcOk(ctx.generation, { bound: false })
    const manifest = await common.readBundleManifestFromDisk(ws.dir)
    return rpcOk(ctx.generation, { bound: true, ...(manifest.title ? { projectTitle: common.stripHostPaths(String(manifest.title)).slice(0, 200) } : {}), ...(manifest.revision !== undefined ? { bundleRevision: String(manifest.revision) } : {}) })
  }
  const ws = workspaceFor(ctx, payload)
  if (!ws) return rpcFail(ctx.generation, 'muweave/workspace_unknown', 'Workspace is not registered', { retryable: false })
  let index
  try { index = await ctx.getProductionIndex(ws.id) } catch { return rpcFail(ctx.generation, 'muweave/not_bound', 'Workspace has no bound .muweave bundle', { retryable: false }) }
  if (!index.bound) return rpcFail(ctx.generation, 'muweave/not_bound', 'Workspace has no bound .muweave bundle', { retryable: false })
  if (action === 'guided.projection') {
    const since = typeof payload.sinceRevision === 'string' ? payload.sinceRevision : undefined
    if (since && since === index.revision) return rpcOk(ctx.generation, { unchanged: true, revision: index.revision })
    return rpcOk(ctx.generation, deriveGuidedProjection(index))
  }
  if (action === 'guided.checkup') {
    const doctorRes = await ctx.handleRpcAction('cli.run_allowlisted', { workspaceId: ws.id, operationId: 'bundle.doctor' })
    const qcRes = await ctx.handleRpcAction('drama.qc.report', { workspaceId: ws.id, ...(typeof payload.episodeRef === 'string' ? { episodeRef: payload.episodeRef } : {}) })
    const qc = qcRes.ok ? (qcRes.data as any) : { counts: { blocker: 0, warning: 0, pass: 0 } }
    const blockers = deriveGuidedProjection(index).milestones.flatMap((m) => m.blockers).sort((a, b) => b.count - a.count).slice(0, 3)
    const total = qc.counts.pass + qc.counts.warning + qc.counts.blocker
    return rpcOk(ctx.generation, { revision: index.revision, doctor: { ok: doctorRes.ok && (doctorRes.data as any)?.exitCode === 0, findings: doctorRes.ok ? [] : [{ code: doctorRes.error.code, severity: 'error', message: doctorRes.error.message }] }, qc: { passRate: total > 0 ? { kind: 'value', value: qc.counts.pass / total } : { kind: 'unknown', reason: 'field_absent' }, red: qc.counts.blocker, yellow: qc.counts.warning }, top: blockers })
  }
  return undefined
}
