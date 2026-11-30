import type { CapabilityKind } from '../capability-protocol'
import type { CostMetaV1 } from './cost-meta'
import { costMetaOf } from './cost-meta'
import type { Measured, DataGap } from './measured'
import { measuredValue, measuredUnknown } from './measured'
import type { ProductionIndex } from './production-index'

export type ImpactTarget = { kind: 'master_asset'; assetRef: string } | { kind: 'scene_line'; sceneRef: string; lineId?: string }
export interface ImpactPreviewV1 { v: 1; target: ImpactTarget; revision: string; affected: { episodes: readonly string[]; shots: readonly { shotRef: string; reason: 'inherits_master' | 'first_last_frame' | 'voice_line' }[]; voiceLines: Measured<number> }; untouched: { shots: number; frozenAssets: number }; rerun: readonly { capabilityKind: CapabilityKind; count: number; unitEstimate: CostMetaV1 }[]; gaps: readonly DataGap[] }
function aggregateCosts(jobs: readonly import('../capability-protocol').JobRecordV1[]): CostMetaV1 {
  const metas = jobs.map(costMetaOf)
  const first = metas[0]
  if (!first) return { state: 'unknown', unit: 'none', source: 'none', jobIds: [] }
  const jobIds = metas.flatMap((meta) => meta.jobIds)
  if (metas.some((meta) => meta.state === 'unknown')) return { state: 'unknown', unit: first.unit, source: first.source, jobIds }
  const sameUnit = metas.every((meta) => meta.unit === first.unit)
  if (!sameUnit) return { state: 'unknown', unit: 'none', source: 'none', jobIds }
  const amounts = metas.filter((meta) => meta.amount !== undefined)
  if (amounts.length !== metas.length) return { state: 'unknown', unit: first.unit, source: first.source, jobIds }
  return { state: metas.some((meta) => meta.state === 'confirmed') ? 'confirmed' : metas.every((meta) => meta.state === 'free') ? 'free' : 'estimated', unit: first.unit, ...(first.unit === 'none' ? {} : { amount: amounts.reduce((sum, meta) => sum + (meta.amount ?? 0), 0) }), source: metas.some((meta) => meta.source === 'actualCost') ? 'actualCost' : first.source, jobIds }
}
export function deriveImpactPreview(index: ProductionIndex, target: ImpactTarget): ImpactPreviewV1 {
  const asset = target.kind === 'master_asset' ? index.assets.find((a) => a.assetRef === target.assetRef) : undefined
  const shots = target.kind === 'master_asset' ? index.shotsInOrder.filter((s) => asset?.shotRefs.includes(s.shotRef) || s.masterRefs.includes(target.assetRef)).map((s) => ({ shotRef: s.shotRef, reason: 'inherits_master' as const })) : index.shotsInOrder.filter((s) => s.sceneRef === target.sceneRef).map((s) => ({ shotRef: s.shotRef, reason: s.media.some((m) => m.role === 'voice') ? 'voice_line' as const : 'first_last_frame' as const }))
  const affectedRefs = new Set(shots.map((s) => s.shotRef)); const episodes = [...new Set(index.shotsInOrder.filter((s) => affectedRefs.has(s.shotRef)).map((s) => s.episodeRef).filter((v): v is string => Boolean(v)))]
  const jobs = shots.flatMap((s) => index.jobsByAnchor.get(s.shotRef) ?? []); const groups = new Map<CapabilityKind, typeof jobs>(); for (const job of jobs) (groups.get(job.kind) ?? (groups.set(job.kind, []), groups.get(job.kind)!)).push(job)
  const rerun = [...groups.entries()].map(([capabilityKind, entries]) => ({ capabilityKind, count: entries.length, unitEstimate: aggregateCosts(entries) }))
  return { v: 1, target, revision: index.revision, affected: { episodes, shots, voiceLines: target.kind === 'scene_line' ? measuredValue(shots.filter((s) => s.reason === 'voice_line').length) : measuredUnknown('field_absent') }, untouched: { shots: Math.max(0, index.shotsInOrder.length - shots.length), frozenAssets: index.assets.filter((a) => a.locked && !(asset?.assetRef === a.assetRef)).length }, rerun, gaps: index.gaps }
}
