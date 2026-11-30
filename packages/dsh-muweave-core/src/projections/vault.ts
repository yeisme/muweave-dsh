import type { ProductionIndex, VaultOverlayV1, AssetNode, CandidateNode } from './production-index'

export type AxisState = 'ready' | 'blocked' | 'pending' | 'unknown'
export interface SubjectPocket { pocketId: string; kind: 'character' | 'scene' | 'prop' | 'style_pack' | 'episode' | 'custom'; label: string; count: number; peek: readonly string[]; lockedMasterId?: string; axes: { ready: number; total: number; worst: AxisState } }
export interface CandidatePile { pileId: string; groupId: string; candidateIds: readonly string[]; cover?: string; count: number }
export interface TriageCountsV1 { all: { items: number; piles: number }; pendingReview: number; unfrozenHighRisk: number; unreferenced: number; shotsMissingMedia: number; archived: number; slices: { lockedMasters: number; highScore85: number; specAnomaly: number; crossEpisode2: number } }
export type SmartSliceId = 'lockedMasters' | 'highScore85' | 'specAnomaly' | 'crossEpisode2'

function kindOf(asset: AssetNode): SubjectPocket['kind'] { return asset.kind === 'character' || asset.kind === 'scene' || asset.kind === 'prop' ? asset.kind : 'custom' }
function worst(assets: readonly AssetNode[]): AxisState {
  const values = assets.flatMap((asset) => Object.values(asset.fourAxes))
  if (values.some((value) => value === 'blocked')) return 'blocked'
  if (values.some((value) => value === 'pending')) return 'pending'
  if (values.some((value) => value !== 'ready')) return 'unknown'
  return 'ready'
}
function scoreOf(candidate: CandidateNode): number | undefined { return candidate.score.kind === 'value' ? candidate.score.value : undefined }

export function deriveSubjectPockets(index: ProductionIndex, overlay?: VaultOverlayV1 | null): SubjectPocket[] {
  const groups = new Map<string, AssetNode[]>()
  const assetsById = new Map(index.assets.map((asset) => [asset.assetRef, asset]))
  const assigned = new Set<string>()
  for (const pocket of overlay?.pockets ?? []) {
    const pocketAssets = pocket.itemIds.map((itemId) => assetsById.get(itemId)).filter((asset): asset is AssetNode => asset !== undefined && !(overlay?.archived ?? []).includes(asset.assetRef))
    for (const asset of pocketAssets) assigned.add(asset.assetRef)
    if (pocketAssets.length > 0) groups.set(`overlay:${pocket.pocketId}`, pocketAssets)
    else if (pocket.itemIds.length > 0) groups.set(`overlay:${pocket.pocketId}`, [])
  }
  for (const asset of index.assets) {
    if (assigned.has(asset.assetRef) || overlay?.archived.includes(asset.assetRef)) continue
    const key = `${kindOf(asset)}:${asset.assetRef.split(':').slice(0, 3).join(':')}`
    ;(groups.get(key) ?? (groups.set(key, []), groups.get(key)!)).push(asset)
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([pocketId, assets]) => {
    const overlayPocket = overlay?.pockets.find((pocket) => `overlay:${pocket.pocketId}` === pocketId)
    const locked = assets.find((a) => a.locked)
    const peek = [...assets].sort((a, b) => Number(b.locked) - Number(a.locked) || a.assetRef.localeCompare(b.assetRef)).slice(0, 3).map((a) => a.assetRef)
    const kind = assets[0] ? kindOf(assets[0]) : 'custom'
    return { pocketId: overlayPocket?.pocketId ?? pocketId, kind: overlayPocket ? 'custom' : kind, label: overlayPocket?.label ?? assets[0]?.assetRef.split(':').slice(-1)[0] ?? pocketId, count: assets.length || overlayPocket?.itemIds.length || 0, peek, ...(locked ? { lockedMasterId: locked.assetRef } : {}), axes: { ready: assets.filter((asset) => Object.values(asset.fourAxes).every((value) => value === 'ready')).length, total: assets.length || (overlayPocket?.itemIds.length ?? 0), worst: assets.length ? worst(assets) : 'unknown' } }
  })
}

export function deriveCandidatePiles(index: ProductionIndex): CandidatePile[] {
  const groups = new Map<string, CandidateNode[]>()
  for (const candidate of index.candidates) { const key = candidate.groupId ?? `${candidate.shotRef ?? 'unknown'}:${candidate.capabilityId ?? 'unknown'}:${candidate.round ?? 0}`; (groups.get(key) ?? (groups.set(key, []), groups.get(key)!)).push(candidate) }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([groupId, candidates]) => { const cover = [...candidates].sort((a, b) => Number(b.accepted) - Number(a.accepted) || (scoreOf(b) ?? -Infinity) - (scoreOf(a) ?? -Infinity) || String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))[0]; return { pileId: groupId, groupId, candidateIds: candidates.map((c) => c.artifactId), ...(cover ? { cover: cover.artifactId } : {}), count: candidates.length } })
}

export function deriveTriageCounts(index: ProductionIndex, overlay?: VaultOverlayV1 | null): TriageCountsV1 {
  const active = index.assets.filter((a) => !overlay?.archived.includes(a.assetRef)); const piles = deriveCandidatePiles(index); const pendingReview = index.candidates.filter((c) => c.review === 'unreviewed' || c.review === 'pending' || c.review === 'in_review').length; const highRisk = active.filter((a) => !a.locked && a.episodeRefs.length >= 2).length; const unreferenced = active.filter((a) => a.shotRefs.length === 0).length; const shotsMissingMedia = index.shotsInOrder.filter((s) => !s.media.some((m) => m.role === 'keyframe' || m.role === 'video')).length; return { all: { items: active.length, piles: piles.length }, pendingReview, unfrozenHighRisk: highRisk, unreferenced, shotsMissingMedia, archived: index.assets.length - active.length, slices: { lockedMasters: active.filter((a) => a.locked).length, highScore85: index.candidates.filter((c) => (scoreOf(c) ?? -Infinity) >= 85).length, specAnomaly: index.candidates.filter((c) => c.spec.state === 'anomaly').length, crossEpisode2: active.filter((a) => a.episodeRefs.length >= 2).length } }
}
