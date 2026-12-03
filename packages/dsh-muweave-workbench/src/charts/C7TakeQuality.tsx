import type { ChartAnomaly, ChartDataMap, ChartDatumRef, ChartModel, GuidedCta } from '@yeisme/dsh-muweave-core/projections'
import { ChartFrame } from './ChartFrame'
import { formatShortLabel, safeNum, scaleLinear, SvgCanvas, SvgDatum } from './svg'

export interface C7TakeQualityProps {
  model: ChartModel<ChartDataMap['c7_take_quality']>
  lang?: string
  selectedId?: string
  onSelectDatum?: (ref: ChartDatumRef) => void
  onLocate?: (target: ChartDatumRef | ChartAnomaly) => void
  onStage?: (target: ChartDatumRef | ChartAnomaly) => void
  onEmptyCta?: (cta: GuidedCta) => void
}

const MAX_HOTSPOTS = 12

export function C7TakeQuality({
  model,
  lang = 'zh',
  selectedId,
  onSelectDatum,
  onLocate,
  onStage,
  onEmptyCta,
}: C7TakeQualityProps) {
  const isEn = lang === 'en'
  const data = model.data
  const buckets = data.buckets ?? []
  const hotspots = (data.reworkHotspots ?? []).slice(0, MAX_HOTSPOTS)

  const w = 640
  const histH = 110
  const hotspotStartY = histH + 42
  const hotspotRowH = 20
  const h = hotspotStartY + Math.max(1, hotspots.length) * hotspotRowH + 16
  const padL = 36
  const padR = 20
  const plotW = w - padL - padR
  const maxBucketCount = Math.max(1, ...buckets.map((b) => safeNum(b.count, 0)))
  const barStep = buckets.length > 0 ? plotW / buckets.length : plotW
  const maxRepeat = Math.max(1, ...hotspots.map((item) => safeNum(item.repeatedJobCount, 0)))

  const lowRatioText =
    data.lowScoreRatio.kind === 'value'
      ? `${(safeNum(data.lowScoreRatio.value, 0) * 100).toFixed(0)}%`
      : isEn
        ? 'Unknown'
        : '未知'

  const notice =
    data.unscaledAssessmentCount > 0 ? (
      <div className="mw-ch-notice" data-tone="warn" data-measured="unknown">
        <span>
          {isEn
            ? `${data.unscaledAssessmentCount} assessment cards lack declared scale (excluded from normalized histogram)`
            : `${data.unscaledAssessmentCount} 份评估卡未声明量纲（未强行归一，已单独记入缺口）`}
        </span>
      </div>
    ) : null

  return (
    <ChartFrame
      model={model}
      title={isEn ? 'C7 · Take Quality & Repeated Jobs' : 'C7 · 抽卡质量分布与返工热点'}
      subtitle={
        isEn
          ? `${data.scoredCount} scored · <70 ratio: ${lowRatioText} · basis: repeated jobs for same shot & capability`
          : `已评分 ${data.scoredCount} · <70 分占比 ${lowRatioText} · 口径：同镜同能力重复作业`
      }
      lang={lang}
      notice={notice}
      onLocateAnomaly={(a) => onLocate?.(a)}
      onStageAnomaly={(a) => onStage?.(a)}
      onEmptyCta={onEmptyCta}
    >
      <SvgCanvas
        width={w}
        height={h}
        ariaLabel={isEn ? 'Take Quality Distribution and Repeated Job Hotspots' : '抽卡质量分布与同镜同能力重复作业热点'}
        testId="chart-svg-c7"
      >
        {() => (
          <>
            <line x1={padL} y1={histH} x2={padL + plotW} y2={histH} className="mw-ch-axis" />
            {buckets.map((bucket, idx) => {
              const bw = Math.max(12, barStep - 10)
              const bx = padL + idx * barStep + (barStep - bw) / 2
              const bh = bucket.count > 0 ? Math.max(4, scaleLinear(bucket.count, 0, maxBucketCount, 0, histH - 28)) : 2
              const by = histH - bh
              const fillClass = bucket.max <= 70 ? 'mw-ch-fill-bad' : bucket.min >= 80 ? 'mw-ch-fill-ok' : 'mw-ch-fill-warn'
              return (
                <g key={bucket.label}>
                  <rect x={bx} y={by} width={bw} height={bh} rx={3} className={bucket.count > 0 ? fillClass : 'mw-ch-fill-soft'} />
                  <text x={bx + bw / 2} y={by - 4} textAnchor="middle" fontSize={9} className="mw-ch-tick">
                    {bucket.count}
                  </text>
                  <text x={bx + bw / 2} y={histH + 14} textAnchor="middle" fontSize={9} className="mw-ch-tick">
                    {bucket.label}
                  </text>
                </g>
              )
            })}

            <line x1={8} y1={hotspotStartY - 14} x2={w - 8} y2={hotspotStartY - 14} className="mw-ch-axis" />
            <text x={8} y={hotspotStartY - 3} fontSize={9} className="mw-ch-muted">
              {isEn ? 'Hotspots (basis: repeated jobs per shot & capability + parentJobId lineage)' : '返工热点（同镜同能力重复作业 · 含 parentJobId 血缘链）'}
            </text>

            {hotspots.length === 0 ? (
              <text x={8} y={hotspotStartY + 18} fontSize={10} className="mw-ch-muted">
                {isEn ? 'No repeated-job hotspots.' : '暂无同镜同能力重复作业热点。'}
              </text>
            ) : (
              hotspots.map((spot, idx) => {
                const y = hotspotStartY + 6 + idx * hotspotRowH
                const barX = 220
                const barMaxW = w - barX - 110
                const bw = Math.max(8, (safeNum(spot.repeatedJobCount, 0) / maxRepeat) * barMaxW)
                const isSelected = selectedId === spot.ref.id || selectedId === spot.shotRef
                const fillClass = spot.repeatedJobCount >= 3 ? 'mw-ch-fill-bad' : 'mw-ch-fill-warn'
                return (
                  <SvgDatum
                    key={`${spot.shotRef}-${spot.capabilityId}`}
                    datumId={`${spot.shotRef}:${spot.capabilityId}`}
                    ariaLabel={`${spot.shotRef} · ${spot.capabilityId} · ${spot.basisLabel} +${spot.repeatedJobCount}`}
                    selected={isSelected}
                    onSelect={() => onSelectDatum?.(spot.ref)}
                    onLocate={() => onLocate?.(spot.ref)}
                    onStage={() => onStage?.(spot.ref)}
                  >
                    <text x={8} y={y + 13} fontSize={10} className="mw-ch-label">
                      {formatShortLabel(`${spot.shotRef} · ${spot.capabilityId}`, 28)}
                    </text>
                    <rect x={barX} y={y + 3} width={barMaxW} height={12} rx={2} className="mw-ch-fill-soft" />
                    <rect x={barX} y={y + 3} width={bw} height={12} rx={2} className={fillClass} />
                    <text x={barX + barMaxW + 8} y={y + 13} fontSize={9} className="mw-ch-tick">
                      +{spot.repeatedJobCount} ({spot.basisLabel})
                      {spot.lineageChains.length > 0 ? ` · ${spot.lineageChains.length}链` : ''}
                    </text>
                  </SvgDatum>
                )
              })
            )}
          </>
        )}
      </SvgCanvas>
    </ChartFrame>
  )
}
