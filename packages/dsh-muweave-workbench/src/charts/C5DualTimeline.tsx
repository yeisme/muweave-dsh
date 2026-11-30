import type { ChartAnomaly, ChartDataMap, ChartDatumRef, ChartModel, GuidedCta } from '@yeisme/dsh-muweave-core/projections'
import { ChartFrame } from './ChartFrame'
import { formatShortLabel, safeNum, scaleLinear, SvgCanvas, SvgDatum } from './svg'

export interface C5DualTimelineProps {
  model: ChartModel<ChartDataMap['c5_dual_timeline']>
  lang?: string
  selectedId?: string
  onSelectDatum?: (ref: ChartDatumRef) => void
  onLocate?: (target: ChartDatumRef | ChartAnomaly) => void
  onStage?: (target: ChartDatumRef | ChartAnomaly) => void
  onEmptyCta?: (cta: GuidedCta) => void
}

const MAX_SCENES = 80
const MAX_ARCS = 40

export function C5DualTimeline({
  model,
  lang = 'zh',
  selectedId,
  onSelectDatum,
  onLocate,
  onStage,
  onEmptyCta,
}: C5DualTimelineProps) {
  const isEn = lang === 'en'
  const data = model.data
  const scenes = (data.scenes ?? []).slice(0, MAX_SCENES)
  const arcs = (data.arcs ?? []).slice(0, MAX_ARCS)

  const w = 640
  const h = 220
  const padL = 72
  const padR = 24
  const topY = 66
  const botY = 148
  const maxNar = Math.max(1, scenes.length - 1)
  const storyOrders = scenes.map((s) => s.storyOrder).filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  const minStory = storyOrders.length > 0 ? Math.min(...storyOrders) : 0
  const maxStory = storyOrders.length > 0 ? Math.max(...storyOrders, minStory + 1) : 1

  const narX = new Map<string, number>()
  const storyX = new Map<string, number>()
  scenes.forEach((sc, idx) => {
    const nx = scaleLinear(safeNum(sc.narrativeIndex, idx), 0, maxNar, padL, w - padR)
    narX.set(sc.sceneRef, nx)
    const sx =
      sc.storyOrder !== null && Number.isFinite(sc.storyOrder)
        ? scaleLinear(sc.storyOrder, minStory, maxStory, padL, w - padR)
        : nx
    storyX.set(sc.sceneRef, sx)
  })

  return (
    <ChartFrame
      model={model}
      title={isEn ? 'C5 · Dual Timeline & Setup-Payoff Arcs' : 'C5 · 双时间轴与伏笔闭合'}
      subtitle={
        isEn
          ? `${data.closedArcCount} closed · ${data.openArcCount} unclosed setups${data.hasChronologyShift ? ' · Non-linear chronology' : ''}`
          : `已闭合 ${data.closedArcCount} · 未回收伏笔 ${data.openArcCount}${data.hasChronologyShift ? ' · 存在插叙/倒叙' : ''}`
      }
      lang={lang}
      onLocateAnomaly={(a) => onLocate?.(a)}
      onStageAnomaly={(a) => onStage?.(a)}
      onEmptyCta={onEmptyCta}
    >
      <SvgCanvas
        width={w}
        height={h}
        ariaLabel={isEn ? 'Dual Timeline and Setup-Payoff Arcs' : '双时间轴与伏笔闭合'}
        testId="chart-svg-c5"
      >
        {() => (
          <>
            <text x={8} y={topY + 4} fontSize={10} className="mw-ch-muted">
              {isEn ? 'Narrative' : '叙事序'}
            </text>
            <line x1={padL} y1={topY} x2={w - padR} y2={topY} className="mw-ch-axis" />

            <text x={8} y={botY + 4} fontSize={10} className="mw-ch-muted">
              {isEn ? 'Story Time' : '故事时间'}
            </text>
            <line x1={padL} y1={botY} x2={w - padR} y2={botY} className="mw-ch-axis" />

            {scenes.map((sc) => {
              const x1 = narX.get(sc.sceneRef) ?? padL
              const x2 = storyX.get(sc.sceneRef) ?? x1
              return (
                <line
                  key={`link-${sc.sceneRef}`}
                  x1={x1}
                  y1={topY + 6}
                  x2={x2}
                  y2={botY - 6}
                  className={sc.storyOrder === null ? 'mw-ch-stroke-na' : 'mw-ch-axis'}
                  strokeDasharray={sc.storyOrder === null ? '3 3' : undefined}
                />
              )
            })}

            {arcs.map((arc, idx) => {
              const x1 = narX.get(arc.setupSceneRef) ?? padL
              const x2 = arc.payoffSceneRef ? (narX.get(arc.payoffSceneRef) ?? w - padR) : w - padR
              const ctrlX = (x1 + x2) / 2
              const lift = 18 + (idx % 4) * 10
              const d = `M ${x1.toFixed(1)} ${topY - 6} Q ${ctrlX.toFixed(1)} ${(topY - 6 - lift).toFixed(1)} ${x2.toFixed(1)} ${topY - 6}`
              const strokeClass =
                arc.status === 'closed'
                  ? 'mw-ch-stroke-ok'
                  : arc.status === 'open'
                    ? 'mw-ch-stroke-bad'
                    : 'mw-ch-stroke-na'
              const primaryRef = arc.refs[0]
              return primaryRef ? (
                <SvgDatum
                  key={arc.arcId}
                  datumId={arc.arcId}
                  ariaLabel={`${arc.label} · ${arc.status}`}
                  selected={selectedId === primaryRef.id}
                  onSelect={() => onSelectDatum?.(primaryRef)}
                  onLocate={() => onLocate?.(primaryRef)}
                  onStage={() => onStage?.(primaryRef)}
                >
                  <path d={d} className={`mw-ch-arc ${strokeClass}`} strokeDasharray={arc.status === 'open' ? '4 2' : undefined} />
                </SvgDatum>
              ) : (
                <path key={arc.arcId} d={d} className={`mw-ch-arc ${strokeClass}`} />
              )
            })}

            {scenes.map((sc) => {
              const nx = narX.get(sc.sceneRef) ?? padL
              const sx = storyX.get(sc.sceneRef) ?? nx
              const isSelected = selectedId === sc.ref.id || selectedId === sc.sceneRef
              const unknownStory = sc.storyOrder === null
              return (
                <SvgDatum
                  key={sc.sceneRef}
                  datumId={sc.sceneRef}
                  ariaLabel={`${sc.title} · #${sc.narrativeIndex + 1}`}
                  selected={isSelected}
                  measured={unknownStory ? 'unknown' : 'value'}
                  onSelect={() => onSelectDatum?.(sc.ref)}
                  onLocate={() => onLocate?.(sc.ref)}
                  onStage={() => onStage?.(sc.ref)}
                >
                  <circle cx={nx} cy={topY} r={5} className="mw-ch-fill-ink" />
                  <circle cx={sx} cy={botY} r={5} className={unknownStory ? 'mw-ch-fill-na' : 'mw-ch-fill-ok'} />
                  {scenes.length <= 14 ? (
                    <text x={nx} y={botY + 20} textAnchor="middle" fontSize={9} className="mw-ch-tick">
                      {formatShortLabel(sc.title, 8)}
                    </text>
                  ) : null}
                </SvgDatum>
              )
            })}
          </>
        )}
      </SvgCanvas>
    </ChartFrame>
  )
}
