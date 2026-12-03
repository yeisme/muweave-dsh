import type { MuweaveAgentRefV1, MuweaveElementSummaryV1, MuweaveElementV1 } from '@yeisme/muweave-bundle/consumer'
import type { JobRecordV1 } from '../../capability-protocol'
import { measuredUnknown, measuredValue, type DataGap, type Measured } from '../measured'
import type { ProductionIndex } from '../production-index'
import type {
  C7CandidatePoint,
  C7ReworkHotspot,
  C7ScoreBucket,
  C7TakeQualityData,
  ChartAnomaly,
  ChartDatumRef,
  ChartModel,
  ChartOptions,
} from './types'

const REPEATED_JOB_LABEL = '同镜同能力重复作业' as const

function collectAllJobs(index: ProductionIndex, opts?: ChartOptions): JobRecordV1[] {
  const map = new Map<string, JobRecordV1>()
  for (const job of opts?.jobs ?? []) map.set(job.jobId, job)
  for (const list of index.jobsByAnchor.values()) {
    for (const job of list) {
      if (!map.has(job.jobId)) map.set(job.jobId, job)
    }
  }
  return [...map.values()]
}

function normalizeOverallScore(raw: number): number {
  const scaled = raw >= 0 && raw <= 1 ? raw * 100 : raw
  return Number(Math.max(0, Math.min(100, scaled)).toFixed(2))
}

function normalizeDeclaredAssessmentScore(entry: Record<string, unknown>): { score: Measured<number>; rawScore?: number; scaled: boolean } {
  const rawScore = typeof entry.overallScore === 'number' && Number.isFinite(entry.overallScore)
    ? entry.overallScore
    : typeof entry.score === 'number' && Number.isFinite(entry.score)
      ? entry.score
      : typeof entry.value === 'number' && Number.isFinite(entry.value)
        ? entry.value
        : undefined
  if (rawScore === undefined) {
    return { score: measuredUnknown('field_absent'), scaled: false }
  }
  const scale = typeof entry.scale === 'string' ? entry.scale.trim() : undefined
  const maxScore = typeof entry.maxScore === 'number' && Number.isFinite(entry.maxScore) && entry.maxScore > 0
    ? entry.maxScore
    : typeof entry.max === 'number' && Number.isFinite(entry.max) && entry.max > 0
      ? entry.max
      : undefined
  const dimension = typeof entry.dimension === 'string' && entry.dimension.trim() ? entry.dimension.trim() : undefined

  if (scale === '0-1' || maxScore === 1) {
    return { score: measuredValue(Number(Math.max(0, Math.min(100, rawScore * 100)).toFixed(2))), rawScore, scaled: true }
  }
  if (scale === '0-100' || maxScore === 100) {
    return { score: measuredValue(Number(Math.max(0, Math.min(100, rawScore)).toFixed(2))), rawScore, scaled: true }
  }
  if (maxScore !== undefined) {
    return { score: measuredValue(Number(Math.max(0, Math.min(100, (rawScore / maxScore) * 100)).toFixed(2))), rawScore, scaled: true }
  }
  if (dimension && scale === 'percent') {
    return { score: measuredValue(Number(Math.max(0, Math.min(100, rawScore)).toFixed(2))), rawScore, scaled: true }
  }
  // Unnormalized assessment_card raw array without declared dimension/scale MUST NOT be guessed.
  return { score: measuredUnknown('unit_mismatch'), rawScore, scaled: false }
}

function buildLineageChains(jobs: readonly JobRecordV1[]): string[][] {
  const byId = new Map(jobs.map((j) => [j.jobId, j]))
  const childrenByParent = new Map<string, string[]>()
  const roots: string[] = []
  for (const job of jobs) {
    const parentId = job.requester?.parentJobId
    if (parentId && byId.has(parentId)) {
      const list = childrenByParent.get(parentId) ?? []
      list.push(job.jobId)
      childrenByParent.set(parentId, list)
    } else if (parentId || jobs.some((other) => other.requester?.parentJobId === job.jobId)) {
      roots.push(job.jobId)
    }
  }
  const chains: string[][] = []
  const dfs = (id: string, path: string[]) => {
    const next = [...path, id]
    const children = childrenByParent.get(id) ?? []
    if (children.length === 0) {
      if (next.length > 1 || byId.get(id)?.requester?.parentJobId) chains.push(next)
      return
    }
    for (const child of children) dfs(child, next)
  }
  for (const r of roots) {
    const parent = byId.get(r)?.requester?.parentJobId
    dfs(r, parent ? [parent] : [])
  }
  return chains
}

export function deriveC7TakeQuality(index: ProductionIndex, opts?: ChartOptions): ChartModel<C7TakeQualityData> {
  const elements = opts?.bundle?.elements ?? opts?.bundle?.index?.elements ?? []
  const episodeRef = opts?.episodeRef
  const episodeShotSet = episodeRef
    ? new Set(index.shotsInOrder.filter((s) => s.episodeRef === episodeRef).map((s) => s.shotRef))
    : undefined

  const lowScoreThreshold = opts?.thresholds?.c7LowScoreThreshold ?? 70
  const lowScoreRatioThreshold = opts?.thresholds?.c7LowScoreRatioThreshold ?? 0.4
  const reworkThreshold = opts?.thresholds?.c7ReworkThreshold ?? 3

  const gaps: DataGap[] = []
  const anomalies: ChartAnomaly[] = []
  const candidates: C7CandidatePoint[] = []
  const seenArtifacts = new Set<string>()
  let unscaledAssessmentCount = 0

  for (const cand of index.candidates) {
    if (episodeShotSet && cand.shotRef && !episodeShotSet.has(cand.shotRef)) continue
    seenArtifacts.add(cand.artifactId)
    const agentRef: MuweaveAgentRefV1 = {
      elementId: cand.elementId ?? `eikona-candidates-${cand.runId ?? 'group'}`,
      owner: 'eikona',
      sourceRef: cand.artifactId,
      title: cand.artifactId,
      domain: 'eikona',
      kind: 'eikona.candidate_group',
      artifactId: cand.artifactId,
      ...(cand.runId ? { runId: cand.runId } : {}),
      ...(cand.shotRef ? { shotRef: cand.shotRef } : {}),
    }
    const ref: ChartDatumRef = {
      kind: 'candidate',
      id: cand.artifactId,
      label: cand.artifactId,
      agentRef,
      ...(cand.shotRef ? { anchor: { shotRef: cand.shotRef, ...(episodeRef ? { episodeRef } : {}) } } : {}),
    }
    const score = cand.score.kind === 'value'
      ? measuredValue(normalizeOverallScore(cand.score.value))
      : measuredUnknown(cand.score.reason)
    candidates.push({
      artifactId: cand.artifactId,
      ...(cand.shotRef ? { shotRef: cand.shotRef } : {}),
      ...(cand.capabilityId ? { capabilityId: cand.capabilityId } : {}),
      round: cand.round ?? 0,
      score,
      ...(cand.score.kind === 'value' ? { rawScore: cand.score.value } : {}),
      scoreSource: cand.score.kind === 'value' ? 'overallScore' : 'absent',
      review: cand.review,
      accepted: Boolean(cand.accepted),
      ref,
    })
  }

  for (const el of elements) {
    if (el.kind !== 'eikona.assessment_card') continue
    const payload = 'payload' in el && el.payload && typeof el.payload === 'object' ? (el.payload as Record<string, unknown>) : {}
    const scores = Array.isArray(payload.scores) ? payload.scores : []
    scores.forEach((raw, idx) => {
      if (!raw || typeof raw !== 'object') return
      const entry = raw as Record<string, unknown>
      const artifactId = typeof entry.artifactId === 'string' ? entry.artifactId : typeof entry.artifact_id === 'string' ? entry.artifact_id : `${el.elementId}:${idx}`
      if (seenArtifacts.has(artifactId)) return
      const shotRef = typeof entry.shotRef === 'string' ? entry.shotRef : typeof entry.shot_ref === 'string' ? entry.shot_ref : undefined
      if (episodeShotSet && shotRef && !episodeShotSet.has(shotRef)) return
      const norm = normalizeDeclaredAssessmentScore(entry)
      if (!norm.scaled) {
        unscaledAssessmentCount += 1
        gaps.push({ reason: norm.score.kind === 'unknown' ? norm.score.reason : 'unit_mismatch', scope: 'asset', ref: artifactId, count: 1 })
      }
      const ref: ChartDatumRef = {
        kind: 'candidate',
        id: artifactId,
        label: artifactId,
        agentRef: {
          elementId: el.elementId,
          owner: 'eikona',
          sourceRef: artifactId,
          title: artifactId,
          domain: 'eikona',
          kind: 'eikona.assessment_card',
          artifactId,
        },
      }
      candidates.push({
        artifactId,
        ...(shotRef ? { shotRef } : {}),
        round: idx,
        score: norm.score,
        ...(norm.rawScore !== undefined ? { rawScore: norm.rawScore } : {}),
        scoreSource: norm.scaled ? 'assessment_card_normalized' : 'assessment_card_unscaled',
        review: 'assessed',
        accepted: false,
        ref,
      })
    })
  }

  const buckets: C7ScoreBucket[] = [
    { label: '0-49', min: 0, max: 49.9999, count: 0 },
    { label: '50-69', min: 50, max: 69.9999, count: 0 },
    { label: '70-84', min: 70, max: 84.9999, count: 0 },
    { label: '85-100', min: 85, max: 100, count: 0 },
  ]
  let scoredCount = 0
  let lowScoreCount = 0
  const lowScoreRefs: ChartDatumRef[] = []

  for (const c of candidates) {
    if (c.score.kind !== 'value') continue
    scoredCount += 1
    const v = c.score.value
    if (v < lowScoreThreshold) {
      lowScoreCount += 1
      lowScoreRefs.push(c.ref)
    }
    const bucket = buckets.find((b) => v >= b.min && v <= b.max) ?? buckets[buckets.length - 1]!
    bucket.count += 1
  }

  const lowScoreRatio: Measured<number> = scoredCount > 0
    ? measuredValue(Number((lowScoreCount / scoredCount).toFixed(4)))
    : measuredUnknown('field_absent')

  if (scoredCount > 0 && lowScoreCount / scoredCount > lowScoreRatioThreshold) {
    anomalies.push({
      id: 'c7:low_score_ratio',
      rule: 'low_score_ratio',
      severity: 'warning',
      message: `评分 < ${lowScoreThreshold} 的候选占比 ${((lowScoreCount / scoredCount) * 100).toFixed(0)}% (> ${(lowScoreRatioThreshold * 100).toFixed(0)}%)`,
      refs: lowScoreRefs,
    })
  }

  // Rework hotspots from jobs grouped by (anchor.shotRef, capabilityId)
  const allJobs = collectAllJobs(index, opts).filter((job) => {
    if (!episodeRef) return true
    if (job.anchor?.episodeRef) return job.anchor.episodeRef === episodeRef
    if (job.anchor?.shotRef && episodeShotSet) return episodeShotSet.has(job.anchor.shotRef)
    return false
  })
  const jobGroups = new Map<string, JobRecordV1[]>()
  for (const job of allJobs) {
    const shotRef = job.anchor?.shotRef
    if (!shotRef) continue
    const key = `${shotRef}\u0000${job.capabilityId}`
    const list = jobGroups.get(key) ?? []
    list.push(job)
    jobGroups.set(key, list)
  }

  const reworkHotspots: C7ReworkHotspot[] = [...jobGroups.entries()]
    .map(([key, jobs]) => {
      const [shotRef, capabilityId] = key.split('\u0000') as [string, string]
      const repeatedJobCount = Math.max(0, jobs.length - 1)
      const lineageChains = buildLineageChains(jobs)
      const ref: ChartDatumRef = {
        kind: 'shot',
        id: shotRef,
        label: `${shotRef} · ${capabilityId}`,
        anchor: { shotRef, ...(episodeRef ? { episodeRef } : {}) },
      }
      return {
        shotRef,
        capabilityId,
        jobCount: jobs.length,
        repeatedJobCount,
        basisLabel: REPEATED_JOB_LABEL,
        jobIds: jobs.map((j) => j.jobId),
        lineageChains,
        ref,
      }
    })
    .filter((item) => item.repeatedJobCount > 0)
    .sort((a, b) => b.repeatedJobCount - a.repeatedJobCount || a.shotRef.localeCompare(b.shotRef))

  for (const hotspot of reworkHotspots) {
    if (hotspot.repeatedJobCount >= reworkThreshold) {
      anomalies.push({
        id: `c7:rework:${hotspot.shotRef}:${hotspot.capabilityId}`,
        rule: 'high_rework',
        severity: 'warning',
        message: `${hotspot.shotRef}（${hotspot.capabilityId}）${REPEATED_JOB_LABEL} ${hotspot.repeatedJobCount} 次（共 ${hotspot.jobCount} 次作业）`,
        refs: [hotspot.ref],
      })
    }
  }

  const isEmpty = candidates.length === 0 && reworkHotspots.length === 0
  const status: ChartModel<C7TakeQualityData>['status'] =
    isEmpty ? 'empty' : unscaledAssessmentCount > 0 || scoredCount < candidates.length ? 'partial' : 'ready'

  return {
    id: 'c7_take_quality',
    v: 1,
    revision: index.revision,
    status,
    data: {
      ...(episodeRef ? { episodeRef } : {}),
      candidates,
      buckets,
      reworkHotspots,
      scoredCount,
      lowScoreCount,
      lowScoreRatio,
      unscaledAssessmentCount,
    },
    anomalies,
    ...(status === 'empty'
      ? {
          empty: {
            reason: 'no_assessment',
            guidance: '尚无候选评分或重复作业记录，请先评估候选或发起生成作业',
            cta: { kind: 'open_view', target: { roomId: 'muweave-assets', segment: 'candidates' } },
          },
        }
      : {}),
    gaps,
  }
}
