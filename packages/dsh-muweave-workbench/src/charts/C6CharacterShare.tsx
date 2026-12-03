import type { ChartAnomaly, ChartDataMap, ChartDatumRef, ChartModel, GuidedCta } from '@yeisme/dsh-muweave-core/projections'
import { ChartFrame } from './ChartFrame'
import { formatDurationMicros, formatShortLabel, safeNum, SvgCanvas, SvgDatum } from './svg'

export interface C6CharacterShareProps {
  model: ChartModel<ChartDataMap['c6_character_share']>
  lang?: string
  selectedId?: string
  onSelectDatum?: (ref: ChartDatumRef) => void
  onLocate?: (target: ChartDatumRef | ChartAnomaly) => void
  onStage?: (target: ChartDatumRef | ChartAnomaly) => void
  onEmptyCta?: (cta: GuidedCta) => void
}

const MAX_CHARS = 24
const MAX_CO = 16

export function C6CharacterShare({
  model,
  lang = 'zh',
  selectedId,
  onSelectDatum,
  onLocate,
  onStage,
  onEmptyCta,
}: C6CharacterShareProps) {
  const isEn = lang === 'en'
  const data = model.data
  const characters = (data.characters ?? []).slice(0, MAX_CHARS)
  const cooccurrences = (data.cooccurrences ?? []).slice(0, MAX_CO)

  const w = 640
  const rowH = 22
  const startY = 20
  const coStartY = startY + Math.max(1, characters.length) * rowH + 22
  const coH = cooccurrences.length > 0 ? Math.min(6, Math.ceil(cooccurrences.length / 2)) * 18 + 16 : 0
  const h = coStartY + coH + 14
  const barX = 148
  const barW = w - barX - 96

  const notice =
    data.unknownDurationShots > 0 ? (
      <div className="mw-ch-notice" data-tone="warn" data-measured="unknown">
        <span>
          {isEn
            ? `${data.unknownDurationShots} shots missing duration (counted in gaps)`
            : `${data.unknownDurationShots} 镜时长未知（计入缺口，不按 0 参与戏份占比）`}
        </span>
      </div>
    ) : null

  return (
    <ChartFrame
      model={model}
      title={isEn ? 'C6 · Character Screen Share & Co-occurrence' : 'C6 · 角色戏份与对手戏共现'}
      subtitle={
        isEn
          ? `Measured duration ${formatDurationMicros(data.totalMeasuredDurationMicros)} · ${cooccurrences.length} pairs`
          : `已计入时长 ${formatDurationMicros(data.totalMeasuredDurationMicros)} · 对手戏共现 ${cooccurrences.length} 组`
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
        ariaLabel={isEn ? 'Character Screen Time Share' : '角色戏份占比'}
        testId="chart-svg-c6"
      >
        {({ hatchPatternId }) => (
          <>
            {characters.map((ch, idx) => {
              const y = startY + idx * rowH
              const knownShare = ch.shareRatio.kind === 'value'
              const ratio = ch.shareRatio.kind === 'value' ? Math.max(0, Math.min(1, safeNum(ch.shareRatio.value, 0))) : 0
              const lowLead = ch.role === 'protagonist' && knownShare && ratio < 0.15
              const fillClass = lowLead
                ? 'mw-ch-fill-bad'
                : ch.role === 'protagonist'
                  ? 'mw-ch-fill-ok'
                  : ch.role === 'supporting'
                    ? 'mw-ch-fill-ink'
                    : 'mw-ch-fill-na'
              const isSelected = selectedId === ch.ref.id || selectedId === ch.characterRef
              const pctText = knownShare ? `${(ratio * 100).toFixed(1)}%` : isEn ? 'Unknown' : '未知'
              return (
                <SvgDatum
                  key={ch.characterRef}
                  datumId={ch.characterRef}
                  ariaLabel={`${ch.label} (${ch.role}) · ${pctText}`}
                  selected={isSelected}
                  measured={knownShare ? 'value' : 'unknown'}
                  onSelect={() => onSelectDatum?.(ch.ref)}
                  onLocate={() => onLocate?.(ch.ref)}
                  onStage={() => onStage?.(ch.ref)}
                >
                  <text x={8} y={y + 14} fontSize={10} className="mw-ch-label">
                    {formatShortLabel(ch.label, 16)}
                  </text>
                  <rect x={barX} y={y + 4} width={barW} height={13} rx={3} className="mw-ch-fill-soft" />
                  {knownShare ? (
                    <rect
                      x={barX}
                      y={y + 4}
                      width={Math.max(4, ratio * barW)}
                      height={13}
                      rx={3}
                      className={fillClass}
                    />
                  ) : (
                    <rect
                      x={barX}
                      y={y + 4}
                      width={barW * 0.25}
                      height={13}
                      rx={3}
                      fill={`url(#${hatchPatternId})`}
                      className="mw-ch-stroke-na"
                    />
                  )}
                  <text x={barX + barW + 8} y={y + 14} fontSize={10} className="mw-ch-tick">
                    {pctText} · {ch.shotCount}s
                  </text>
                </SvgDatum>
              )
            })}

            {cooccurrences.length > 0 ? (
              <g>
                <line x1={8} y1={coStartY - 12} x2={w - 8} y2={coStartY - 12} className="mw-ch-axis" />
                <text x={8} y={coStartY} fontSize={9} className="mw-ch-muted">
                  {isEn ? 'Scene Co-occurrence:' : '同镜共现：'}
                </text>
                {cooccurrences.slice(0, 12).map((pair, idx) => {
                  const col = idx % 2
                  const row = Math.floor(idx / 2)
                  const px = 12 + col * 310
                  const py = coStartY + 16 + row * 18
                  return (
                    <text key={`${pair.from}-${pair.to}-${idx}`} x={px} y={py} fontSize={10} className="mw-ch-tick">
                      {formatShortLabel(pair.from, 10)} ↔ {formatShortLabel(pair.to, 10)} ({pair.sharedShotCount}
                      {pair.relation ? ` · ${formatShortLabel(pair.relation, 8)}` : ''})
                    </text>
                  )
                })}
              </g>
            ) : null}
          </>
        )}
      </SvgCanvas>
    </ChartFrame>
  )
}
