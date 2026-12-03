import type { ChartAnomaly, ChartDataMap, ChartDatumRef, ChartModel, GuidedCta } from '@yeisme/dsh-muweave-core/projections'
import { ChartFrame } from './ChartFrame'
import { formatDurationMicros, formatShortLabel, safeNum, scaleLinear, SvgCanvas, SvgDatum, SvgHorizontalGrid } from './svg'

export interface C2PacingCurveProps {
  model: ChartModel<ChartDataMap['c2_pacing']>
  lang?: string
  selectedId?: string
  onSelectDatum?: (ref: ChartDatumRef) => void
  onLocate?: (target: ChartDatumRef | ChartAnomaly) => void
  onStage?: (target: ChartDatumRef | ChartAnomaly) => void
  onEmptyCta?: (cta: GuidedCta) => void
}

const MAX_POINTS = 400

export function C2PacingCurve({
  model,
  lang = 'zh',
  selectedId,
  onSelectDatum,
  onLocate,
  onStage,
  onEmptyCta,
}: C2PacingCurveProps) {
  const isEn = lang === 'en'
  const data = model.data
  const rawPoints = data.points ?? []
  const stride = rawPoints.length > MAX_POINTS ? Math.ceil(rawPoints.length / MAX_POINTS) : 1
  const points = stride > 1 ? rawPoints.filter((_, idx) => idx % stride === 0) : rawPoints

  const w = 640
  const h = 220
  const padL = 48
  const padR = 20
  const padT = 24
  const padB = 34
  const plotW = w - padL - padR
  const plotH = h - padT - padB

  const maxX = Math.max(1, safeNum(data.totalDurationMicros, 1))
  const thresholdVal = data.dullThresholdMicros.kind === 'value' ? safeNum(data.dullThresholdMicros.value, 0) : 0
  const maxPointDur = points.reduce((m, p) => Math.max(m, safeNum(p.durationMicros, 0)), 0)
  const maxY = Math.max(1_000_000, maxPointDur * 1.15, thresholdVal * 1.15)

  const xOf = (micros: number) => scaleLinear(micros, 0, maxX, padL, padL + plotW)
  const yOf = (micros: number) => scaleLinear(micros, 0, maxY, padT + plotH, padT)

  const polyPoints = points
    .map((pt) => {
      const mid = safeNum(pt.startMicros, 0) + safeNum(pt.durationMicros, 0) / 2
      return `${xOf(mid).toFixed(1)},${yOf(pt.durationMicros).toFixed(1)}`
    })
    .join(' ')

  const ticks = [0, 0.5, 1].map((ratio) => {
    const val = maxY * ratio
    return { y: yOf(val), label: formatDurationMicros(val) }
  })

  const notice =
    data.missingDurationCount > 0 ? (
      <div className="mw-ch-notice" data-tone="warn" data-measured="unknown">
        <span>
          {isEn
            ? `${data.missingDurationCount} shots missing plannedDurationMicros (omitted from curve)`
            : `${data.missingDurationCount} 镜缺失规划时长（未绘制，已计入缺口）`}
        </span>
        <span>
          {data.p90DurationMicros.kind === 'value'
            ? `P90 ${formatDurationMicros(data.p90DurationMicros.value)}`
            : isEn
              ? 'P90 unknown'
              : 'P90 未知'}
        </span>
      </div>
    ) : null

  return (
    <ChartFrame
      model={model}
      title={isEn ? 'C2 · Pacing & Duration Curve' : 'C2 · 节奏与时长曲线'}
      subtitle={
        isEn
          ? `Cumulative ${formatDurationMicros(data.totalDurationMicros)} · ${data.hasOpeningHook ? 'Opening hook present' : 'Missing opening hook'}`
          : `累计 ${formatDurationMicros(data.totalDurationMicros)} · ${data.hasOpeningHook ? '开场钩子已就位' : '前 3s 缺钩子节拍'}`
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
        ariaLabel={isEn ? 'Pacing and Duration Curve' : '节奏与时长曲线'}
        testId="chart-svg-c2"
      >
        {() => (
          <>
            <SvgHorizontalGrid x1={padL} x2={padL + plotW} ticks={ticks} />
            <line x1={padL} y1={padT + plotH} x2={padL + plotW} y2={padT + plotH} className="mw-ch-axis" />
            <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} className="mw-ch-axis" />

            {data.dullThresholdMicros.kind === 'value' ? (
              <g>
                <line
                  x1={padL}
                  y1={yOf(data.dullThresholdMicros.value)}
                  x2={padL + plotW}
                  y2={yOf(data.dullThresholdMicros.value)}
                  className="mw-ch-stroke-warn"
                  strokeDasharray="4 3"
                  strokeWidth={1.2}
                />
                <text
                  x={padL + plotW}
                  y={yOf(data.dullThresholdMicros.value) - 4}
                  textAnchor="end"
                  fontSize={9}
                  className="mw-ch-muted"
                >
                  {isEn ? 'Dull limit' : '闷镜阈值'} {formatDurationMicros(data.dullThresholdMicros.value)}
                </text>
              </g>
            ) : null}

            {data.markers.slice(0, 60).map((marker, idx) => {
              const mx = xOf(marker.atMicros)
              return (
                <SvgDatum
                  key={`${marker.sceneRef}-${idx}`}
                  datumId={marker.ref.id}
                  ariaLabel={`${marker.sceneRef} · ${marker.beatsCount} beats`}
                  selected={selectedId === marker.ref.id}
                  onSelect={() => onSelectDatum?.(marker.ref)}
                  onLocate={() => onLocate?.(marker.ref)}
                  onStage={() => onStage?.(marker.ref)}
                >
                  <line
                    x1={mx}
                    y1={padT}
                    x2={mx}
                    y2={padT + plotH}
                    className={marker.hasHook ? 'mw-ch-stroke-ok' : 'mw-ch-axis'}
                    strokeDasharray="2 2"
                  />
                  <circle
                    cx={mx}
                    cy={padT + 4}
                    r={3.5}
                    className={marker.hasHook ? 'mw-ch-fill-ok' : 'mw-ch-fill-na'}
                  />
                </SvgDatum>
              )
            })}

            {points.length > 1 ? <polyline points={polyPoints} className="mw-ch-curve" /> : null}

            {points.map((pt) => {
              const cx = xOf(safeNum(pt.startMicros, 0) + safeNum(pt.durationMicros, 0) / 2)
              const cy = yOf(pt.durationMicros)
              const isSelected = selectedId === pt.ref.id || selectedId === pt.shotRef
              const fillClass = pt.isDull ? 'mw-ch-fill-bad' : pt.hasHook ? 'mw-ch-fill-ok' : 'mw-ch-fill-ink'
              return (
                <SvgDatum
                  key={pt.shotRef}
                  datumId={pt.shotRef}
                  ariaLabel={`${pt.ref.label} · ${formatDurationMicros(pt.durationMicros)}${pt.isDull ? (isEn ? ' (dull)' : '（闷镜）') : ''}`}
                  selected={isSelected}
                  measured="value"
                  onSelect={() => onSelectDatum?.(pt.ref)}
                  onLocate={() => onLocate?.(pt.ref)}
                  onStage={() => onStage?.(pt.ref)}
                >
                  <circle cx={cx} cy={cy} r={pt.isDull ? 5 : 3.5} className={fillClass} />
                </SvgDatum>
              )
            })}

            <text x={padL} y={h - 8} fontSize={10} className="mw-ch-tick">
              0s
            </text>
            <text x={padL + plotW} y={h - 8} textAnchor="end" fontSize={10} className="mw-ch-tick">
              {formatShortLabel(formatDurationMicros(data.totalDurationMicros), 16)}
            </text>
          </>
        )}
      </SvgCanvas>
    </ChartFrame>
  )
}
