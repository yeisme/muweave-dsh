import type { MuweaveAgentRefV1 } from '@yeisme/muweave-bundle/consumer'
import type { DataGap } from '../measured'
import type { ProductionIndex } from '../production-index'
import type {
  C4AssetHealthData,
  C4AssetItem,
  C4AxisKey,
  C4FunnelStage,
  ChartAnomaly,
  ChartDatumRef,
  ChartModel,
  ChartOptions,
} from './types'

const AXIS_META: readonly { axis: C4AxisKey; label: string }[] = [
  { axis: 'scaenaAdmission', label: 'Scaena 准入' },
  { axis: 'subjectFreeze', label: '主体冻结' },
  { axis: 'productionAcceptance', label: '生产验收' },
  { axis: 'currentUsability', label: '当前可用' },
]

function bucketAxisState(value: string): 'ready' | 'pending' | 'blocked' | 'unknown' {
  if (value === 'ready' || value === 'admitted' || value === 'frozen' || value === 'accepted') return 'ready'
  if (value === 'pending' || value === 'in_review' || value === 'draft') return 'pending'
  if (value === 'blocked' || value === 'unfrozen' || value === 'rejected') return 'blocked'
  return 'unknown'
}

export function deriveC4AssetHealth(index: ProductionIndex, opts?: ChartOptions): ChartModel<C4AssetHealthData> {
  const crossEpisodeThreshold = opts?.thresholds?.c4CrossEpisodeThreshold ?? 2
  const archivedSet = new Set(index.overlay?.archived ?? [])
  const gaps: DataGap[] = []
  const anomalies: ChartAnomaly[] = []

  const funnel: C4FunnelStage[] = AXIS_META.map(({ axis, label }) => ({
    axis,
    label,
    ready: 0,
    pending: 0,
    blocked: 0,
    unknown: 0,
    total: 0,
  }))

  const items: C4AssetItem[] = []
  let lockedCount = 0
  let highRiskReuseCount = 0
  let unreferencedCount = 0
  let archivedCount = 0
  let unknownAxisCount = 0

  for (const asset of index.assets) {
    const archived = Boolean(asset.archived || archivedSet.has(asset.assetRef))
    if (archived) archivedCount += 1

    const subjectReady = asset.locked || bucketAxisState(asset.fourAxes.subjectFreeze) === 'ready'
    if (subjectReady) lockedCount += 1

    const highRiskReuse = !subjectReady && asset.episodeRefs.length >= crossEpisodeThreshold
    const unreferenced = asset.shotRefs.length === 0 && !archived
    if (highRiskReuse) highRiskReuseCount += 1
    if (unreferenced) unreferencedCount += 1

    for (let i = 0; i < AXIS_META.length; i += 1) {
      const axisKey = AXIS_META[i]!.axis
      const bucket = bucketAxisState(asset.fourAxes[axisKey])
      funnel[i]![bucket] += 1
      funnel[i]!.total += 1
      if (bucket === 'unknown') unknownAxisCount += 1
    }

    const agentRef: MuweaveAgentRefV1 = {
      elementId: asset.elementId ?? 'drama-assets-readiness',
      owner: asset.locked ? 'eikona' : 'scaena',
      sourceRef: asset.assetRef,
      title: asset.assetRef,
      domain: asset.locked ? 'eikona' : 'drama',
      assetRef: asset.assetRef,
      ...(asset.artifactId ? { artifactId: asset.artifactId } : {}),
    }
    const ref: ChartDatumRef = {
      kind: 'asset',
      id: asset.assetRef,
      label: asset.assetRef,
      agentRef,
    }

    items.push({
      assetRef: asset.assetRef,
      kind: asset.kind,
      locked: subjectReady,
      archived,
      fourAxes: { ...asset.fourAxes },
      episodeCount: asset.episodeRefs.length,
      shotCount: asset.shotRefs.length,
      episodeRefs: asset.episodeRefs,
      shotRefs: asset.shotRefs,
      highRiskReuse,
      unreferenced,
      ref,
    })

    if (highRiskReuse) {
      anomalies.push({
        id: `c4:high_risk:${asset.assetRef}`,
        rule: 'unfrozen_cross_episode',
        severity: 'blocking',
        message: `${asset.assetRef} 主体未冻结（subjectFreeze=${asset.fourAxes.subjectFreeze}），却被 ${asset.episodeRefs.length} 集引用（高危复用）`,
        refs: [ref],
      })
    } else if (unreferenced) {
      anomalies.push({
        id: `c4:unreferenced:${asset.assetRef}`,
        rule: 'unreferenced_asset',
        severity: 'warning',
        message: `${asset.assetRef} 0 次分镜引用且未归档`,
        refs: [ref],
      })
    }
  }

  if (unknownAxisCount > 0) {
    gaps.push({ reason: 'not_reported', scope: 'asset', count: unknownAxisCount })
  }

  const status: ChartModel<C4AssetHealthData>['status'] =
    items.length === 0 ? 'empty' : unknownAxisCount > 0 ? 'partial' : 'ready'

  return {
    id: 'c4_asset_health',
    v: 1,
    revision: index.revision,
    status,
    data: {
      funnel,
      assets: items,
      totalAssets: items.length,
      lockedCount,
      highRiskReuseCount,
      unreferencedCount,
      archivedCount,
    },
    anomalies,
    ...(status === 'empty'
      ? {
          empty: {
            reason: 'owner_missing',
            guidance: '尚无资产记录，请先在工作区开剧或导入资产台账',
            cta: { kind: 'open_view', target: { roomId: 'muweave-assets', segment: 'masters' } },
          },
        }
      : {}),
    gaps,
  }
}
