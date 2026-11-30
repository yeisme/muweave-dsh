// @ts-nocheck
import type { MuweaveOklchToneV1 } from '@yeisme/muweave-bundle'
import { MUWEAVE_ERROR_CODES, rpcFail, rpcOk } from '../../protocol'
import {
  CHART_IDS,
  buildProductionIndex,
  deriveChart,
  isChartId,
  type ChartId,
  type ChartModel,
  type ProductionIndex,
} from '../../projections'
import * as common from '../handler-common'

const MAX_CHARTS_BATCH = 8

function parseMeasuredTones(raw: unknown): Map<string, MuweaveOklchToneV1> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const map = new Map<string, MuweaveOklchToneV1>()
  for (const [sha, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!sha || !value || typeof value !== 'object' || Array.isArray(value)) continue
    const t = value as Record<string, unknown>
    if (
      typeof t.l === 'number' && Number.isFinite(t.l) && t.l >= 0 && t.l <= 1 &&
      typeof t.c === 'number' && Number.isFinite(t.c) && t.c >= 0 && t.c <= 0.4 &&
      typeof t.h === 'number' && Number.isFinite(t.h) && t.h >= 0 && t.h < 360
    ) {
      map.set(sha, { l: t.l, c: t.c, h: t.h })
    }
  }
  return map.size > 0 ? map : undefined
}

async function readBoundBundleForCharts(wsDir: string) {
  try {
    const manifest = await common.readBundleManifestFromDisk(wsDir)
    const bundleIndex = await common.readBundleIndexFromDisk(wsDir)
    const elements = []
    for (const summary of bundleIndex.elements) {
      elements.push(await common.readElementFromDisk(wsDir, summary.elementId))
    }
    return { bound: true, index: bundleIndex, elements, manifest }
  } catch {
    return null
  }
}

export async function handleChartsAction(ctx: any, action: string, payload: Record<string, unknown>) {
  if (action !== 'charts.projection') return undefined

  let charts: ChartId[]
  if (payload.charts === undefined) {
    charts = [...CHART_IDS]
  } else {
    if (!Array.isArray(payload.charts)) {
      return rpcFail(ctx.generation, 'muweave/invalid_payload', 'charts must be an array', { retryable: false })
    }
    if (payload.charts.length > MAX_CHARTS_BATCH) {
      return rpcFail(
        ctx.generation,
        MUWEAVE_ERROR_CODES.batchLimitExceeded,
        `At most ${MAX_CHARTS_BATCH} charts may be requested at once`,
        { retryable: false },
      )
    }
    for (const entry of payload.charts) {
      if (!isChartId(entry)) {
        return rpcFail(ctx.generation, 'muweave/invalid_payload', `Unknown chartId: ${String(entry)}`, { retryable: false })
      }
    }
    charts = [...new Set(payload.charts)]
  }

  const ws = ctx.resolveWorkspace(payload.workspaceId)
  const episodeRef = typeof payload.episodeRef === 'string' && payload.episodeRef.trim() ? payload.episodeRef.trim() : undefined
  const measuredTones = parseMeasuredTones(payload.measuredTones)

  const bundle = await readBoundBundleForCharts(ws.dir)
  const jobs = ctx.capabilities.engine.list(ws.id)
  const reviews = ctx.dramaReviews.list({ workspaceId: ws.id }).reviews
  const bible = ctx.continuityBibles.get(ws.id)
  const overlay = bundle?.index?.projectId ? ctx.vaultOverlay.get(bundle.index.projectId) : ctx.vaultOverlay.get(ws.id)

  let qc: ProductionIndex['qc'] = null
  if (bundle && (charts.includes('c3_readiness') || charts.includes('c1_color_script'))) {
    const qcRes = await ctx.handleRpcAction('drama.qc.report', {
      workspaceId: ws.id,
      ...(episodeRef ? { episodeRef } : {}),
    })
    if (qcRes.ok) qc = qcRes.data as ProductionIndex['qc']
  }

  let timingSpans
  if (charts.includes('c8_cost_ledger')) {
    const timingRes = await ctx.handleRpcAction('timing.projection', {})
    if (timingRes.ok) timingSpans = (timingRes.data as { spans?: unknown[] }).spans
  }

  const index = buildProductionIndex({
    bundle,
    jobs,
    qc,
    bible,
    overlay,
    ...(measuredTones ? { measuredTones } : {}),
  })

  const jobStamp = jobs.map((j: any) => `${j.jobId}:${j.status}:${j.updatedAt}`).join(',')
  const reviewStamp = reviews.map((r: any) => `${r.shotRef}:${r.revision}`).join(',')
  const toneStamp = measuredTones ? [...measuredTones.keys()].sort().join(',') : ''
  const revision = [index.revision, jobStamp, reviewStamp, toneStamp].filter(Boolean).join('|')

  const sinceRevision = typeof payload.sinceRevision === 'string' ? payload.sinceRevision : undefined
  if (sinceRevision && sinceRevision === revision) {
    return rpcOk(ctx.generation, { unchanged: true, revision })
  }

  const models: Partial<Record<ChartId, ChartModel>> = {}
  const opts = {
    ...(episodeRef ? { episodeRef } : {}),
    bundle,
    jobs,
    reviews,
    ...(timingSpans ? { timingSpans } : {}),
    ...(measuredTones ? { measuredTones } : {}),
  }

  for (const chartId of charts) {
    const model = deriveChart(chartId, index, opts)
    models[chartId] = { ...model, revision }
  }

  return rpcOk(ctx.generation, { revision, models })
}
