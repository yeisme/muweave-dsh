import type { ChartAnomaly, ChartDataMap, ChartDatumRef, ChartModel, GuidedCta, Measured } from '@yeisme/dsh-muweave-core/projections'
import { ChartFrame } from './ChartFrame'
import { formatShortLabel, safeNum, scaleLinear, SvgCanvas, SvgDatum } from './svg'

export interface C8CostLedgerProps {
  model: ChartModel<ChartDataMap['c8_cost_ledger']>
  lang?: string
  selectedId?: string
  onSelectDatum?: (ref: ChartDatumRef) => void
  onLocate?: (target: ChartDatumRef | ChartAnomaly) => void
  onStage?: (target: ChartDatumRef | ChartAnomaly) => void
  onEmptyCta?: (cta: GuidedCta) => void
}

const MAX_JOBS = 20

function formatAmount(unit: string, value: Measured<number>, isEn: boolean): string {
  if (value.kind !== 'value') return isEn ? 'Unknown' : '未知'
  const n = safeNum(value.value, 0)
  if (unit === 'usd') return `$${n.toFixed(2)}`
  if (unit === 'credits') return `${n.toFixed(0)} credits`
  return `${n}`
}

export function C8CostLedger({
  model,
  lang = 'zh',
  selectedId,
  onSelectDatum,
  onLocate,
  onStage,
  onEmptyCta,
}: C8CostLedgerProps) {
  const isEn = lang === 'en'
  const data = model.data
  const byUnit = data.byUnit ?? []
  const jobs = (data.jobs ?? []).slice(0, MAX_JOBS)

  const w = 640
  const rowH = 18
  const startY = 22
  const h = startY + Math.max(1, jobs.length) * rowH + 16
  const barX = 210
  const barW = w - barX - 118
  const maxElapsed = Math.max(
    1,
    ...jobs.map((j) => (j.elapsedMs.kind === 'value' ? safeNum(j.elapsedMs.value, 0) : 0)),
  )

  const windowNoticeText = data.windowNotice || '统计窗口：最近 200 个作业'
  const headerExtra = (
    <span className="mw-ch-badge" data-chart-window={String(data.windowLimit || 200)}>
      {windowNoticeText}
    </span>
  )

  const notice =
    data.unknownCostCount > 0 ? (
      <div className="mw-ch-notice" data-tone="warn" data-chart-unknown-cost="true" data-measured="unknown">
        <span>
          {data.unknownCostNotice ||
            (isEn
              ? `${data.unknownCostCount} jobs have unknown cost (not summed into totals)`
              : `含 ${data.unknownCostCount} 个未知费用作业（不按 0 计入汇总）`)}
        </span>
        <span>{isEn ? `Unknown jobs: ${data.unknownCostCount}` : `未知费用：${data.unknownCostCount} 项`}</span>
      </div>
    ) : null

  return (
    <ChartFrame
      model={model}
      title={isEn ? 'C8 · Episode Cost & Elapsed Ledger' : 'C8 · 单集成本与耗时账本'}
      subtitle={
        isEn
          ? `${data.totalJobsInWindow} jobs in window · Separate by unit (never mixed)`
          : `窗口内 ${data.totalJobsInWindow} 个作业 · 按币种分栏统计（绝不跨 unit 相加）`
      }
      lang={lang}
      headerExtra={headerExtra}
      notice={notice}
      onLocateAnomaly={(a) => onLocate?.(a)}
      onStageAnomaly={(a) => onStage?.(a)}
      onEmptyCta={onEmptyCta}
    >
      <div className="mw-stack" data-gap="sm">
        {byUnit.length > 0 ? (
          byUnit.map((row) => (
            <div key={row.unit} className="mw-ch-ledger-cols" data-c8-unit={row.unit}>
              <div className="mw-ch-ledger-col">
                <span className="mw-ch-ledger-label">
                  {isEn ? `Confirmed (${row.unit})` : `已确认实付（${row.unit}）`}
                </span>
                <span
                  className="mw-ch-ledger-val"
                  data-c8-col="confirmed"
                  data-measured={row.confirmed.kind === 'value' ? 'value' : 'unknown'}
                >
                  {formatAmount(row.unit, row.confirmed, isEn)}
                </span>
              </div>
              <div className="mw-ch-ledger-col">
                <span className="mw-ch-ledger-label">
                  {isEn ? `Estimated (${row.unit})` : `待批预估（${row.unit}）`}
                </span>
                <span
                  className="mw-ch-ledger-val"
                  data-c8-col="estimated"
                  data-measured={row.estimated.kind === 'value' ? 'value' : 'unknown'}
                >
                  {formatAmount(row.unit, row.estimated, isEn)}
                </span>
              </div>
              <div className="mw-ch-ledger-col">
                <span className="mw-ch-ledger-label">
                  {isEn ? 'Unknown Cost' : '未知费用'}
                </span>
                <span className="mw-ch-ledger-val" data-c8-col="unknown" data-measured="unknown">
                  {data.unknownCostAmount.kind === 'value'
                    ? String(data.unknownCostAmount.value)
                    : isEn
                      ? `Unknown (${data.unknownCostCount} jobs)`
                      : `未知（${data.unknownCostCount} 个作业）`}
                </span>
              </div>
            </div>
          ))
        ) : data.unknownCostCount > 0 ? (
          <div className="mw-ch-ledger-cols" data-c8-unit="unknown">
            <div className="mw-ch-ledger-col">
              <span className="mw-ch-ledger-label">{isEn ? 'Confirmed' : '已确认实付'}</span>
              <span className="mw-ch-ledger-val" data-c8-col="confirmed" data-measured="unknown">
                {isEn ? 'Unknown' : '未知'}
              </span>
            </div>
            <div className="mw-ch-ledger-col">
              <span className="mw-ch-ledger-label">{isEn ? 'Estimated' : '待批预估'}</span>
              <span className="mw-ch-ledger-val" data-c8-col="estimated" data-measured="unknown">
                {isEn ? 'Unknown' : '未知'}
              </span>
            </div>
            <div className="mw-ch-ledger-col">
              <span className="mw-ch-ledger-label">{isEn ? 'Unknown Cost' : '未知费用'}</span>
              <span className="mw-ch-ledger-val" data-c8-col="unknown" data-measured="unknown">
                {isEn ? `Unknown (${data.unknownCostCount} jobs)` : `未知（${data.unknownCostCount} 个作业）`}
              </span>
            </div>
          </div>
        ) : null}

        <SvgCanvas
          width={w}
          height={h}
          ariaLabel={isEn ? 'Job Cost and Elapsed Time Ledger' : '作业成本与耗时账本'}
          testId="chart-svg-c8"
        >
          {({ hatchPatternId }) => (
            <>
              <text x={8} y={13} fontSize={9} className="mw-ch-muted">
                {isEn ? 'Job · Capability' : '作业 · 能力'}
              </text>
              <text x={barX} y={13} fontSize={9} className="mw-ch-muted">
                {isEn ? 'Elapsed Time (ms / s)' : '耗时（timing / 近似批准→结束）'}
              </text>
              {jobs.map((job, idx) => {
                const y = startY + idx * rowH
                const hasElapsed = job.elapsedMs.kind === 'value'
                const bw =
                  job.elapsedMs.kind === 'value'
                    ? Math.max(6, scaleLinear(safeNum(job.elapsedMs.value, 0), 0, maxElapsed, 0, barW))
                    : barW * 0.25
                const fillClass =
                  job.cost.state === 'confirmed'
                    ? 'mw-ch-fill-ok'
                    : job.cost.state === 'estimated'
                      ? 'mw-ch-fill-warn'
                      : 'mw-ch-fill-na'
                const isSelected = selectedId === job.ref.id || selectedId === job.jobId
                const elapsedLabel =
                  job.elapsedMs.kind === 'value'
                    ? `${(safeNum(job.elapsedMs.value, 0) / 1000).toFixed(1)}s${job.elapsedSource === 'approved_to_updated' ? (isEn ? ' (approx)' : '（近似）') : ''}`
                    : isEn
                      ? 'Unknown'
                      : '未知'
                return (
                  <SvgDatum
                    key={job.jobId}
                    datumId={job.jobId}
                    ariaLabel={`${job.jobId} · ${job.capabilityId} · ${elapsedLabel}`}
                    selected={isSelected}
                    measured={hasElapsed ? 'value' : 'unknown'}
                    onSelect={() => onSelectDatum?.(job.ref)}
                    onLocate={() => onLocate?.(job.ref)}
                    onStage={() => onStage?.(job.ref)}
                  >
                    <text x={8} y={y + 12} fontSize={10} className="mw-ch-label">
                      {formatShortLabel(`${job.jobId} · ${job.capabilityId}`, 26)}
                    </text>
                    <rect x={barX} y={y + 3} width={barW} height={11} rx={2} className="mw-ch-fill-soft" />
                    {hasElapsed ? (
                      <rect x={barX} y={y + 3} width={bw} height={11} rx={2} className={fillClass} />
                    ) : (
                      <rect
                        x={barX}
                        y={y + 3}
                        width={bw}
                        height={11}
                        rx={2}
                        fill={`url(#${hatchPatternId})`}
                        className="mw-ch-stroke-na"
                      />
                    )}
                    <text x={barX + barW + 8} y={y + 12} fontSize={9} className="mw-ch-tick">
                      {elapsedLabel}
                    </text>
                  </SvgDatum>
                )
              })}
            </>
          )}
        </SvgCanvas>
      </div>
    </ChartFrame>
  )
}
