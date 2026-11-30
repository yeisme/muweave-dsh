// @ts-nocheck
import { rpcFail, rpcOk } from '../../protocol'
import { deriveImpactPreview } from '../../projections'

export async function handleImpactAction(ctx: any, action: string, payload: Record<string, unknown>) {
  if (action !== 'impact.preview') return undefined
  const target = payload.target
  if (!target || typeof target !== 'object' || Array.isArray(target)) return rpcFail(ctx.generation, 'muweave/ref_not_found', 'Impact target was not found', { retryable: false })
  const ws = ctx.resolveWorkspace(payload.workspaceId)
  const index = await ctx.getProductionIndex(ws.id)
  const typed = target as any
  if (typed.kind === 'master_asset' && !index.assets.some((a: any) => a.assetRef === typed.assetRef)) return rpcFail(ctx.generation, 'muweave/ref_not_found', 'Impact target was not found', { retryable: false })
  if (typed.kind === 'scene_line' && !index.shotsInOrder.some((s: any) => s.sceneRef === typed.sceneRef)) return rpcFail(ctx.generation, 'muweave/ref_not_found', 'Impact target was not found', { retryable: false })
  return rpcOk(ctx.generation, deriveImpactPreview(index, typed))
}
