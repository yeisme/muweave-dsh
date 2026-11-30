import type { CostUnit, JobRecordV1 } from '../capability-protocol'

export interface CostMetaV1 {
  state: 'confirmed' | 'estimated' | 'unknown' | 'free'
  unit: CostUnit
  amount?: number
  source: 'actualCost' | 'approvedCeiling' | 'estimate' | 'none'
  jobIds: readonly string[]
}

type CostBearing = { unit?: unknown; amount?: unknown }

function amountOf(value: CostBearing | undefined): number | undefined {
  return typeof value?.amount === 'number' && Number.isFinite(value.amount) ? value.amount : undefined
}
function present(value: CostBearing | undefined): boolean { return value !== undefined && value !== null }

function unitOf(value: CostBearing | undefined): CostUnit {
  return value?.unit === 'usd' || value?.unit === 'credits' || value?.unit === 'none' ? value.unit : 'none'
}

export function costMetaOf(job: JobRecordV1): CostMetaV1 {
  const dynamic = job as JobRecordV1 & { costClass?: string }
  const actualAmount = amountOf(job.actualCost)
  const ceilingAmount = amountOf(job.approvedCeiling)
  const estimateAmount = amountOf(job.estimate)
  const source = present(job.actualCost) ? 'actualCost' : present(job.approvedCeiling) ? 'approvedCeiling' : present(job.estimate) ? 'estimate' : 'none'
  const selected = source === 'actualCost' ? job.actualCost : source === 'approvedCeiling' ? job.approvedCeiling : job.estimate
  const unit = unitOf(selected)
  if (dynamic.costClass === 'free') return { state: 'free', unit: 'none', source: 'none', jobIds: [job.jobId] }
  if (dynamic.costClass === 'unknown' || amountOf(selected) === undefined) {
    return { state: 'unknown', unit, source, jobIds: [job.jobId] }
  }
  if (unit === 'none') return { state: 'unknown', unit, source, jobIds: [job.jobId] }
  return {
    state: source === 'actualCost' ? 'confirmed' : 'estimated',
    unit,
    amount: amountOf(selected),
    source,
    jobIds: [job.jobId],
  }
}

export function sumCostMeta(items: readonly CostMetaV1[]): { byUnit: Record<CostUnit, { confirmed?: number; estimated?: number }>; unknownCount: number } {
  const byUnit: Record<CostUnit, { confirmed?: number; estimated?: number }> = { usd: {}, credits: {}, none: {} }
  let unknownCount = 0
  for (const item of items) {
    if (item.state === 'unknown') { unknownCount += 1; continue }
    if (item.state === 'free' || item.amount === undefined || item.unit === 'none') continue
    const bucket = byUnit[item.unit]
    bucket[item.state] = (bucket[item.state] ?? 0) + item.amount
  }
  return { byUnit, unknownCount }
}
