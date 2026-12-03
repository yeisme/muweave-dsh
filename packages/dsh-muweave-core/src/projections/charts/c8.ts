import type { CostUnit, JobRecordV1 } from '../../capability-protocol'
import { costMetaOf, sumCostMeta, type CostMetaV1 } from '../cost-meta'
import { measuredUnknown, measuredValue, type DataGap, type Measured } from '../measured'
import type { ProductionIndex } from '../production-index'
import type {
  C8CostLedgerData,
  C8CurrencySummary,
  C8JobRow,
  ChartAnomaly,
  ChartDatumRef,
  ChartModel,
  ChartOptions,
} from './types'

const JOB_WINDOW_LIMIT = 200
const JOB_WINDOW_NOTICE = '统计窗口：最近 200 个作业' as const
const APPROX_ELAPSED_NOTE = '近似（批准→结束）' as const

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

export function deriveC8CostLedger(index: ProductionIndex, opts?: ChartOptions): ChartModel<C8CostLedgerData> {
  const episodeRef = opts?.episodeRef
  const episodeShotSet = episodeRef
    ? new Set(index.shotsInOrder.filter((s) => s.episodeRef === episodeRef).map((s) => s.shotRef))
    : undefined

  const filteredJobs = collectAllJobs(index, opts).filter((job) => {
    if (!episodeRef) return true
    if (job.anchor?.episodeRef) return job.anchor.episodeRef === episodeRef
    if (job.anchor?.shotRef && episodeShotSet) return episodeShotSet.has(job.anchor.shotRef)
    return false
  })

  const windowJobs = [...filteredJobs]
    .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0) || b.jobId.localeCompare(a.jobId))
    .slice(0, JOB_WINDOW_LIMIT)

  const spanByJob = new Map<string, number>()
  for (const span of opts?.timingSpans ?? []) {
    if (span.jobRef && typeof span.elapsedMs === 'number' && Number.isFinite(span.elapsedMs)) {
      spanByJob.set(span.jobRef, span.elapsedMs)
    }
  }

  const gaps: DataGap[] = []
  const anomalies: ChartAnomaly[] = []
  const costMetas: CostMetaV1[] = []
  const unknownJobRefs: ChartDatumRef[] = []
  const unitCounts: Record<CostUnit, { confirmed: number; estimated: number }> = {
    usd: { confirmed: 0, estimated: 0 },
    credits: { confirmed: 0, estimated: 0 },
    none: { confirmed: 0, estimated: 0 },
  }

  const jobRows: C8JobRow[] = windowJobs.map((job) => {
    const cost = costMetaOf(job)
    costMetas.push(cost)
    if (cost.state === 'confirmed') unitCounts[cost.unit].confirmed += 1
    else if (cost.state === 'estimated') unitCounts[cost.unit].estimated += 1

    const ref: ChartDatumRef = {
      kind: job.anchor?.shotRef ? 'shot' : 'job',
      id: job.anchor?.shotRef ?? job.jobId,
      label: job.title || job.jobId,
      ...(job.anchor ? { anchor: job.anchor } : {}),
    }

    if (cost.state === 'unknown') unknownJobRefs.push(ref)

    let elapsedMs: Measured<number> = measuredUnknown('field_absent')
    let elapsedSource: C8JobRow['elapsedSource'] = 'unknown'
    let elapsedNote: string | undefined

    const spanElapsed = spanByJob.get(job.jobId)
    if (spanElapsed !== undefined) {
      elapsedMs = measuredValue(spanElapsed)
      elapsedSource = 'timing_projection'
    } else if (job.approvedAt && job.updatedAt) {
      const start = Date.parse(job.approvedAt)
      const end = Date.parse(job.updatedAt)
      if (!Number.isNaN(start) && !Number.isNaN(end) && end >= start) {
        elapsedMs = measuredValue(end - start)
        elapsedSource = 'approved_to_updated'
        elapsedNote = APPROX_ELAPSED_NOTE
      }
    }

    return {
      jobId: job.jobId,
      capabilityId: job.capabilityId,
      status: job.status,
      ...(job.anchor?.shotRef ? { shotRef: job.anchor.shotRef } : {}),
      cost,
      elapsedMs,
      elapsedSource,
      ...(elapsedNote ? { elapsedNote } : {}),
      createdAt: job.createdAt,
      ref,
    }
  })

  const summed = sumCostMeta(costMetas)
  const byUnit: C8CurrencySummary[] = (['usd', 'credits'] as const)
    .filter((unit) => unitCounts[unit].confirmed > 0 || unitCounts[unit].estimated > 0)
    .map((unit) => {
      const bucket = summed.byUnit[unit]
      return {
        unit,
        confirmed: bucket.confirmed !== undefined ? measuredValue(bucket.confirmed) : measuredValue(0),
        estimated: bucket.estimated !== undefined ? measuredValue(bucket.estimated) : measuredValue(0),
        confirmedJobCount: unitCounts[unit].confirmed,
        estimatedJobCount: unitCounts[unit].estimated,
      }
    })

  const unknownCostCount = summed.unknownCount
  const unknownCostAmount = measuredUnknown<number>('not_reported')
  let unknownCostNotice: string | undefined

  if (unknownCostCount > 0) {
    unknownCostNotice = `存在 ${unknownCostCount} 个未知费用作业，未计入金额汇总`
    gaps.push({ reason: 'not_reported', scope: 'job', count: unknownCostCount })
    anomalies.push({
      id: 'c8:unknown_cost',
      rule: 'unknown_cost_jobs',
      severity: 'info',
      message: unknownCostNotice,
      refs: unknownJobRefs,
    })
  }

  const status: ChartModel<C8CostLedgerData>['status'] =
    jobRows.length === 0 ? 'empty' : unknownCostCount > 0 ? 'partial' : 'ready'

  return {
    id: 'c8_cost_ledger',
    v: 1,
    revision: index.revision,
    status,
    data: {
      ...(episodeRef ? { episodeRef } : {}),
      windowLimit: JOB_WINDOW_LIMIT,
      windowNotice: JOB_WINDOW_NOTICE,
      totalJobsInWindow: jobRows.length,
      byUnit,
      unknownCostCount,
      unknownCostAmount,
      ...(unknownCostNotice ? { unknownCostNotice } : {}),
      jobs: jobRows,
    },
    anomalies,
    ...(status === 'empty'
      ? {
          empty: {
            reason: 'no_jobs',
            guidance: '尚无作业记录',
          },
        }
      : {}),
    gaps,
  }
}
