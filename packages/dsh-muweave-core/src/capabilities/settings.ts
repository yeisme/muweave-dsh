import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { BudgetLineV1, BudgetStatusV1, CostUnit, JobRecordV1 } from '../capability-protocol'

export interface HostSettingsV1 {
  paidEnabled?: boolean
  dailyCap?: { usd?: number; credits?: number }
}

export interface SubtreeBudgetLineV1 {
  unit: 'usd' | 'credits'
  committed: number
  spent: number
  pending: number
  total: number
}

export interface SubtreeBudgetV1 {
  taskIds: string[]
  lines: SubtreeBudgetLineV1[]
  unknownCostJobs: number
}

/** Read settings.v1.json on every call (tiny file); env MUWEAVE_DSH_PAID=1 also enables paid jobs. */
export function readSettings(pluginDataDir: string, env: NodeJS.ProcessEnv = process.env): HostSettingsV1 & { paidEnabled: boolean } {
  let file: HostSettingsV1 = {}
  try {
    const parsed = JSON.parse(readFileSync(path.join(pluginDataDir, 'settings.v1.json'), 'utf8')) as HostSettingsV1
    if (typeof parsed === 'object' && parsed !== null) file = parsed
  } catch {
    /* absent or unreadable settings mean defaults */
  }
  const cap = file.dailyCap
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined)
  const dailyCap = cap ? { ...(num(cap.usd) === undefined ? {} : { usd: num(cap.usd)! }), ...(num(cap.credits) === undefined ? {} : { credits: num(cap.credits)! }) } : undefined
  return { paidEnabled: file.paidEnabled === true || env.MUWEAVE_DSH_PAID === '1', ...(dailyCap ? { dailyCap } : {}) }
}

export function localDay(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function aggregateWindow(
  jobs: readonly JobRecordV1[],
  settings: ReturnType<typeof readSettings>,
  includeCap: boolean,
  predicate: (approvedDate: Date) => boolean,
): { lines: BudgetLineV1[]; unknownCostJobs: number } {
  const totals = new Map<CostUnit, { committed: number; spent: number }>([
    ['usd', { committed: 0, spent: 0 }],
    ['credits', { committed: 0, spent: 0 }],
  ])
  let unknownCostJobs = 0
  for (const job of jobs) {
    if (!job.approvedAt) continue
    const approvedDate = new Date(job.approvedAt)
    if (Number.isNaN(approvedDate.getTime()) || !predicate(approvedDate)) continue
    // A definite submit rejection never got an owner run id, so nothing could have been billed.
    if (job.status === 'failed' && job.errorCode === 'OWNER_SUBMIT_FAILED' && !job.ownerJobRef) continue
    const unit = job.actualCost?.unit ?? job.approvedCeiling?.unit
    const line = unit ? totals.get(unit) : undefined
    if (!line) continue
    if (job.actualCost?.amount !== undefined) line.spent += job.actualCost.amount
    else {
      // Reached the owner and no owner-reported cost yet: the ceiling stays committed whatever the status
      // (a failed/cancelled/abandoned job may still have been billed). It is also an unknown-cost job.
      unknownCostJobs += 1
      if (job.approvedCeiling?.amount !== undefined) line.committed += job.approvedCeiling.amount
    }
  }
  const lines: BudgetLineV1[] = []
  for (const [unit, t] of totals) {
    const cap = includeCap ? (unit === 'usd' ? settings.dailyCap?.usd : settings.dailyCap?.credits) : undefined
    if (unit === 'usd' || t.committed || t.spent || cap !== undefined) {
      lines.push({ unit, ...t, ...(cap === undefined ? {} : { dailyCap: cap }) })
    }
  }
  return { lines, unknownCostJobs }
}

/** committed = approved ceilings of every job that reached the owner without a reported cost; spent = reported actual cost, both for today. */
export function computeBudget(jobs: readonly JobRecordV1[], settings: ReturnType<typeof readSettings>, now: Date = new Date()): BudgetStatusV1 {
  const day = localDay(now)
  const last7DaysSet = new Set<string>()
  for (let offset = 0; offset < 7; offset += 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset)
    last7DaysSet.add(localDay(d))
  }
  const today = aggregateWindow(jobs, settings, true, (d) => localDay(d) === day)
  const last7 = aggregateWindow(jobs, settings, false, (d) => last7DaysSet.has(localDay(d)))
  const allTime = aggregateWindow(jobs, settings, false, () => true)
  return {
    paidEnabled: settings.paidEnabled,
    day,
    lines: today.lines,
    unknownCostJobs: today.unknownCostJobs,
    windowSummaries: {
      last7Days: last7.lines,
      allTime: allTime.lines,
    },
  }
}

/**
 * Cross-day aggregation across all jobs belonging to a task subtree.
 * Separates `usd` and `credits` strictly — never sums across units.
 */
export function computeSubtreeBudget(
  jobs: readonly JobRecordV1[],
  taskIds: ReadonlySet<string> | readonly string[],
): SubtreeBudgetV1 {
  const idSet = taskIds instanceof Set ? taskIds : new Set(taskIds)
  const totals = new Map<'usd' | 'credits', { committed: number; spent: number; pending: number }>([
    ['usd', { committed: 0, spent: 0, pending: 0 }],
    ['credits', { committed: 0, spent: 0, pending: 0 }],
  ])
  let unknownCostJobs = 0

  for (const job of jobs) {
    const taskId = job.requester?.taskId
    if (!taskId || !idSet.has(taskId)) continue
    if (job.status === 'cancelled' && !job.approvedAt) continue
    if (job.status === 'failed' && !job.approvedAt) continue
    if (job.status === 'failed' && job.errorCode === 'OWNER_SUBMIT_FAILED' && !job.ownerJobRef) continue

    if (job.actualCost?.amount !== undefined && (job.actualCost.unit === 'usd' || job.actualCost.unit === 'credits')) {
      totals.get(job.actualCost.unit)!.spent += job.actualCost.amount
      continue
    }

    if (job.approvedAt) {
      const unit = job.approvedCeiling?.unit ?? job.estimate.unit
      if (unit === 'usd' || unit === 'credits') {
        unknownCostJobs += 1
        totals.get(unit)!.committed += job.approvedCeiling?.amount ?? job.estimate.amount ?? 0
      }
      continue
    }

    if (job.status === 'waiting_approval') {
      const unit = job.estimate.unit
      if (unit === 'usd' || unit === 'credits') {
        totals.get(unit)!.pending += job.estimate.amount ?? 0
      }
    }
  }

  const lines: SubtreeBudgetLineV1[] = []
  for (const [unit, t] of totals) {
    const total = t.committed + t.spent + t.pending
    if (unit === 'usd' || total > 0) {
      lines.push({ unit, committed: t.committed, spent: t.spent, pending: t.pending, total })
    }
  }

  return {
    taskIds: [...idSet],
    lines,
    unknownCostJobs,
  }
}
