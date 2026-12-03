import type { MuweaveAgentRefV1, MuweaveElementSummaryV1, MuweaveElementV1 } from '@yeisme/muweave-bundle/consumer'
import type { ProductionAnchorV1 } from '../../capability-protocol'
import type { DataGap } from '../measured'
import type { ProductionIndex } from '../production-index'
import type {
  C3CellState,
  C3ColumnKey,
  C3ReadinessData,
  C3ReadinessRow,
  C3SceneAggregateRow,
  ChartAnomaly,
  ChartDatumRef,
  ChartModel,
  ChartOptions,
} from './types'

const C3_COLUMNS: readonly C3ColumnKey[] = ['keyframe', 'video', 'voice', 'review', 'qc']

function findStoryboardElementId(
  elements: readonly (MuweaveElementV1 | MuweaveElementSummaryV1)[],
  shotRef: string,
): string | undefined {
  for (const el of elements) {
    if (el.kind === 'drama.storyboard_table' && el.shotRefs?.includes(shotRef)) return el.elementId
  }
  return undefined
}

export function deriveC3Readiness(index: ProductionIndex, opts?: ChartOptions): ChartModel<C3ReadinessData> {
  const elements = opts?.bundle?.elements ?? opts?.bundle?.index?.elements ?? []
  const episodeRef = opts?.episodeRef
  const shots = episodeRef ? index.shotsInOrder.filter((s) => s.episodeRef === episodeRef) : index.shotsInOrder

  const reviewByShot = new Map<string, string>()
  for (const r of opts?.reviews ?? []) reviewByShot.set(r.shotRef, r.status)

  const candidatesByShot = new Map<string, typeof index.candidates[number][]>()
  for (const cand of index.candidates) {
    if (!cand.shotRef) continue
    const list = candidatesByShot.get(cand.shotRef) ?? []
    list.push(cand)
    candidatesByShot.set(cand.shotRef, list)
  }

  const qcByShot = new Map<string, { blocker: number; warning: number }>()
  for (const finding of index.qc?.findings ?? []) {
    if (!finding.shotRef) continue
    const cur = qcByShot.get(finding.shotRef) ?? { blocker: 0, warning: 0 }
    if (finding.severity === 'blocker') cur.blocker += 1
    else if (finding.severity === 'warning') cur.warning += 1
    qcByShot.set(finding.shotRef, cur)
  }

  const gaps: DataGap[] = []
  const anomalies: ChartAnomaly[] = []
  const rows: C3ReadinessRow[] = []

  let readyShots = 0
  let missingMediaShots = 0
  let pendingReviewShots = 0
  let qcIssueShots = 0
  let unknownReviewOrQc = 0

  for (const shot of shots) {
    const hasKeyframe = shot.media.some((m) => m.role === 'keyframe')
    const hasVideo = shot.media.some((m) => m.role === 'video')
    const hasVoice = shot.media.some((m) => m.role === 'voice')

    const shotCandidates = candidatesByShot.get(shot.shotRef) ?? []
    const hasPendingCandidate = shotCandidates.some((c) => ['unreviewed', 'pending', 'in_review'].includes(c.review))
    const reviewStatus = reviewByShot.get(shot.shotRef) ?? (shot.review.kind === 'value' ? shot.review.value : undefined)

    let reviewCell: { state: C3CellState; label: string }
    if (reviewStatus === 'approved' || reviewStatus === 'locked') {
      reviewCell = { state: 'ready', label: reviewStatus === 'locked' ? '已锁' : '通过' }
    } else if (reviewStatus === 'needs_revision') {
      reviewCell = { state: 'warning', label: '需修改' }
    } else if (reviewStatus === 'draft' || reviewStatus === 'in_review' || hasPendingCandidate) {
      reviewCell = { state: 'pending', label: '待审' }
    } else {
      reviewCell = { state: 'unknown', label: '未上报' }
      unknownReviewOrQc += 1
    }

    const qcFinding = qcByShot.get(shot.shotRef)
    let qcCell: { state: C3CellState; label: string }
    if (qcFinding && qcFinding.blocker > 0) {
      qcCell = { state: 'blocked', label: '红灯' }
    } else if (qcFinding && qcFinding.warning > 0) {
      qcCell = { state: 'warning', label: '黄灯' }
    } else if (shot.qc.kind === 'value') {
      qcCell = shot.qc.value === 'red'
        ? { state: 'blocked', label: '红灯' }
        : shot.qc.value === 'yellow'
          ? { state: 'warning', label: '黄灯' }
          : { state: 'ready', label: '绿灯' }
    } else if (index.qc) {
      qcCell = { state: 'ready', label: '绿灯' }
    } else {
      qcCell = { state: 'unknown', label: '未质检' }
      unknownReviewOrQc += 1
    }

    const cells: Record<C3ColumnKey, { state: C3CellState; label: string }> = {
      keyframe: hasKeyframe ? { state: 'ready', label: '就绪' } : { state: 'missing', label: '缺关键帧' },
      video: hasVideo ? { state: 'ready', label: '就绪' } : { state: 'missing', label: '缺视频' },
      voice: hasVoice ? { state: 'ready', label: '就绪' } : { state: 'missing', label: '缺配音' },
      review: reviewCell,
      qc: qcCell,
    }

    const anchor: ProductionAnchorV1 = {
      shotRef: shot.shotRef,
      ...(shot.sceneRef ? { sceneRef: shot.sceneRef } : {}),
      ...(shot.episodeRef ? { episodeRef: shot.episodeRef } : {}),
    }
    const sbId = findStoryboardElementId(elements, shot.shotRef)
    const agentRef: MuweaveAgentRefV1 = {
      elementId: sbId ?? shot.shotRef,
      owner: 'scaena',
      sourceRef: shot.shotRef,
      title: shot.shotRef,
      domain: 'drama',
      kind: 'drama.storyboard_table',
      shotRef: shot.shotRef,
      ...(shot.sceneRef ? { sceneRef: shot.sceneRef } : {}),
    }
    const ref: ChartDatumRef = {
      kind: 'shot',
      id: shot.shotRef,
      label: shot.shotRef,
      agentRef,
      anchor,
    }

    rows.push({
      shotRef: shot.shotRef,
      ...(shot.sceneRef ? { sceneRef: shot.sceneRef } : {}),
      ...(shot.episodeRef ? { episodeRef: shot.episodeRef } : {}),
      order: shot.index,
      cells,
      anchor,
      ref,
    })

    const missingRoles: string[] = []
    if (!hasKeyframe) missingRoles.push('关键帧')
    if (!hasVideo) missingRoles.push('视频')
    if (!hasVoice) missingRoles.push('配音')
    if (missingRoles.length > 0) {
      missingMediaShots += 1
      anomalies.push({
        id: `c3:missing:${shot.shotRef}`,
        rule: 'missing_media',
        severity: 'warning',
        message: `${shot.shotRef} 缺少媒体：${missingRoles.join('、')}`,
        refs: [ref],
      })
    }

    if (reviewCell.state === 'pending' || reviewCell.state === 'warning') {
      pendingReviewShots += 1
      anomalies.push({
        id: `c3:review:${shot.shotRef}`,
        rule: 'pending_review',
        severity: reviewCell.state === 'warning' ? 'warning' : 'info',
        message: `${shot.shotRef} 处于${reviewCell.label}状态`,
        refs: [ref],
      })
    }

    if (qcCell.state === 'blocked' || qcCell.state === 'warning') {
      qcIssueShots += 1
      anomalies.push({
        id: `c3:qc:${shot.shotRef}`,
        rule: qcCell.state === 'blocked' ? 'qc_blocker' : 'qc_warning',
        severity: qcCell.state === 'blocked' ? 'blocking' : 'warning',
        message: `${shot.shotRef} 质检${qcCell.label}`,
        refs: [ref],
      })
    }

    if (
      missingRoles.length === 0 &&
      reviewCell.state === 'ready' &&
      qcCell.state === 'ready'
    ) {
      readyShots += 1
    }
  }

  // Scene-level aggregates for >400 shots virtualization
  const sceneMap = new Map<string, C3ReadinessRow[]>()
  for (const row of rows) {
    const key = row.sceneRef ?? 'scene_unassigned'
    const list = sceneMap.get(key) ?? []
    list.push(row)
    sceneMap.set(key, list)
  }
  const sceneAggregates: C3SceneAggregateRow[] = [...sceneMap.entries()].map(([sceneRef, sRows]) => {
    const readyCounts: Record<C3ColumnKey, number> = { keyframe: 0, video: 0, voice: 0, review: 0, qc: 0 }
    let issueCount = 0
    for (const r of sRows) {
      let hasIssue = false
      for (const col of C3_COLUMNS) {
        if (r.cells[col].state === 'ready') readyCounts[col] += 1
        else if (r.cells[col].state !== 'unknown') hasIssue = true
      }
      if (hasIssue) issueCount += 1
    }
    return {
      sceneRef,
      ...(sRows[0]?.episodeRef ? { episodeRef: sRows[0].episodeRef } : {}),
      shotCount: sRows.length,
      readyCounts,
      issueCount,
      ref: { kind: 'scene', id: sceneRef, label: sceneRef, anchor: { sceneRef } },
    }
  })

  if (!index.qc && rows.length > 0) {
    gaps.push({ reason: 'not_reported', scope: 'project', ref: 'drama:qc', count: 1 })
  }
  if (unknownReviewOrQc > 0) {
    gaps.push({ reason: 'not_reported', scope: 'shot', count: unknownReviewOrQc })
  }

  const status: ChartModel<C3ReadinessData>['status'] =
    rows.length === 0 ? 'empty' : !index.qc || unknownReviewOrQc > 0 ? 'partial' : 'ready'

  return {
    id: 'c3_readiness',
    v: 1,
    revision: index.revision,
    status,
    data: {
      ...(episodeRef ? { episodeRef } : {}),
      columns: C3_COLUMNS,
      rows,
      sceneAggregates,
      totalShots: rows.length,
      recommendSceneAggregation: rows.length > 400,
      summary: {
        readyShots,
        missingMediaShots,
        pendingReviewShots,
        qcIssueShots,
      },
    },
    anomalies,
    ...(status === 'empty'
      ? {
          empty: {
            reason: 'no_storyboard',
            guidance: '尚无分镜，请先前往「剧本与分镜」创建分镜表',
            cta: { kind: 'open_view', target: { roomId: 'muweave-drama', segment: 'storyboard' } },
          },
        }
      : {}),
    gaps,
  }
}
