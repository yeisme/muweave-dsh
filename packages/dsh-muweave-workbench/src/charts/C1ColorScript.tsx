import type { CSSProperties } from 'react'
import { formatOklchColor } from '@yeisme/dsh-muweave-core/client/spatial'
import type { ChartAnomaly, ChartDataMap, ChartDatumRef, ChartModel, GuidedCta } from '@yeisme/dsh-muweave-core/projections'
import { ChartFrame } from './ChartFrame'
import { formatShortLabel, safeNum, SvgCanvas, SvgDatum } from './svg'

export interface C1ColorScriptProps {
  model: ChartModel<ChartDataMap['c1_color_script']>
  lang?: string
  selectedId?: string
  onSelectDatum?: (ref: ChartDatumRef) => void
  onLocate?: (target: ChartDatumRef | ChartAnomaly) => void
  onStage?: (target: ChartDatumRef | ChartAnomaly) => void
  onEmptyCta?: (cta: GuidedCta) => void
}

const MAX_RENDERED_CELLS = 360

export function C1ColorScript({
  model,
  lang = 'zh',
  selectedId,
  onSelectDatum,
  onLocate,
  onStage,
  onEmptyCta,
}: C1ColorScriptProps) {
  const isEn = lang === 'en'
  const data = model.data
  const cells = data.cells ?? []
  const stride = cells.length > MAX_RENDERED_CELLS ? Math.ceil(cells.length / MAX_RENDERED_CELLS) : 1
  const visibleCells = stride > 1 ? cells.filter((_, idx) => idx % stride === 0) : cells
  const w = 640
  const h = 180
  const padX = 24
  const stripY = 36
  const stripH = 68
  const usableW = w - padX * 2
  const count = Math.max(1, visibleCells.length)
  const cellW = usableW / count

  const notice =
    data.unmeasuredCount > 0 ? (
      <div className="mw-ch-notice" data-tone="warn" data-measured="unknown" data-c1-unmeasured="true">
        <span>
          {isEn
            ? `${data.unmeasuredCount} shots unmeasured (digest placeholders excluded)`
            : `${data.unmeasuredCount} 镜未测色（已排除摘要占位色）`}
        </span>
        <span>
          {isEn
            ? `Measured ${data.measuredCount}/${data.totalShots}`
            : `已测 ${data.measuredCount}/${data.totalShots}`}
        </span>
      </div>
    ) : null

  return (
    <ChartFrame
      model={model}
      title={isEn ? 'C1 · Color Script Spectrum' : 'C1 · 色彩光影光谱带'}
      subtitle={isEn ? 'Keyframe OKLCH tones across storyboard order' : '分镜序关键帧 OKLCH 色调与场均色偏检测'}
      lang={lang}
      notice={notice}
      onLocateAnomaly={(a) => onLocate?.(a)}
      onStageAnomaly={(a) => onStage?.(a)}
      onEmptyCta={onEmptyCta}
    >
      <SvgCanvas
        width={w}
        height={h}
        ariaLabel={isEn ? 'Color Script Spectrum' : '色彩光影光谱带'}
        testId="chart-svg-c1"
      >
        {({ hatchPatternId }) => (
          <>
            {data.biblePalette.length > 0 ? (
              <g aria-label={isEn ? 'Bible Palette' : '圣经调色板'}>
                <text x={padX} y={18} fontSize={10} className="mw-ch-muted">
                  {isEn ? 'Bible palette:' : '圣经色板：'}
                </text>
                {data.biblePalette.slice(0, 8).map((swatch, idx) => {
                  const sx = padX + 68 + idx * 54
                  const oklch = formatOklchColor({ l: 0.72, c: 0.12, h: safeNum(swatch.hue, 220) })
                  return (
                    <g key={`${swatch.name}-${idx}`}>
                      <rect
                        x={sx}
                        y={8}
                        width={12}
                        height={12}
                        rx={2}
                        className="mw-ch-fill-tone"
                        style={{ '--mw-ch-tone': oklch } as CSSProperties}
                      />
                      <text x={sx + 16} y={18} fontSize={9} className="mw-ch-tick">
                        {formatShortLabel(swatch.name, 6)}
                      </text>
                    </g>
                  )
                })}
              </g>
            ) : null}

            <rect x={padX} y={stripY} width={usableW} height={stripH} rx={4} className="mw-ch-fill-soft" />

            {visibleCells.map((cell, idx) => {
              const x = padX + idx * cellW
              const cw = Math.max(1.5, cellW - (count > 80 ? 0 : 1))
              const measured = cell.tone !== null
              const isSelected = selectedId === cell.ref.id || selectedId === cell.shotRef
              return (
                <SvgDatum
                  key={cell.shotRef}
                  datumId={cell.shotRef}
                  ariaLabel={`${cell.ref.label} · ${measured ? cell.toneStatus : isEn ? 'unmeasured' : '未测色'}`}
                  selected={isSelected}
                  measured={measured ? 'value' : 'unknown'}
                  onSelect={() => onSelectDatum?.(cell.ref)}
                  onLocate={() => onLocate?.(cell.ref)}
                  onStage={() => onStage?.(cell.ref)}
                >
                  {cell.tone ? (
                    <rect
                      x={x}
                      y={stripY}
                      width={cw}
                      height={stripH}
                      className="mw-ch-fill-tone"
                      style={{ '--mw-ch-tone': formatOklchColor(cell.tone) } as CSSProperties}
                    />
                  ) : (
                    <rect
                      x={x}
                      y={stripY}
                      width={cw}
                      height={stripH}
                      fill={`url(#${hatchPatternId})`}
                      className="mw-ch-stroke-na"
                      strokeWidth={0.5}
                    />
                  )}
                  {cell.isJump ? (
                    <circle
                      cx={x + cw / 2}
                      cy={stripY - 6}
                      r={3}
                      className="mw-ch-fill-bad"
                    />
                  ) : null}
                </SvgDatum>
              )
            })}

            {data.scenes.slice(0, 60).map((scene, idx) => {
              const sw = usableW / Math.max(1, Math.min(data.scenes.length, 60))
              const sx = padX + idx * sw
              return (
                <g key={scene.sceneRef}>
                  <line
                    x1={sx}
                    y1={stripY + stripH + 8}
                    x2={sx + Math.max(4, sw - 2)}
                    y2={stripY + stripH + 8}
                    strokeWidth={3}
                    className={scene.isDrift ? 'mw-ch-stroke-warn' : 'mw-ch-axis'}
                  />
                  {data.scenes.length <= 16 ? (
                    <text x={sx} y={stripY + stripH + 24} fontSize={9} className="mw-ch-tick">
                      {formatShortLabel(scene.sceneRef, 10)}
                    </text>
                  ) : null}
                </g>
              )
            })}
          </>
        )}
      </SvgCanvas>
    </ChartFrame>
  )
}
