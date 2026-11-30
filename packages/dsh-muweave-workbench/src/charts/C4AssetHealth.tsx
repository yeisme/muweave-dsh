import type { ChartAnomaly, ChartDataMap, ChartDatumRef, ChartModel, GuidedCta } from '@yeisme/dsh-muweave-core/projections'
import { ChartFrame } from './ChartFrame'
import { formatShortLabel, safeNum, SvgCanvas, SvgDatum } from './svg'

export interface C4AssetHealthProps {
  model: ChartModel<ChartDataMap['c4_asset_health']>
  lang?: string
  selectedId?: string
  onSelectDatum?: (ref: ChartDatumRef) => void
  onLocate?: (target: ChartDatumRef | ChartAnomaly) => void
  onStage?: (target: ChartDatumRef | ChartAnomaly) => void
  onEmptyCta?: (cta: GuidedCta) => void
}

const MAX_ASSETS = 24

export function C4AssetHealth({
  model,
  lang = 'zh',
  selectedId,
  onSelectDatum,
  onLocate,
  onStage,
  onEmptyCta,
}: C4AssetHealthProps) {
  const isEn = lang === 'en'
  const data = model.data
  const funnel = data.funnel ?? []
  const assets = (data.assets ?? []).slice(0, MAX_ASSETS)

  const w = 640
  const funnelY = 18
  const funnelRowH = 22
  const assetsStartY = funnelY + Math.max(4, funnel.length) * funnelRowH + 22
  const assetRowH = 18
  const h = assetsStartY + Math.max(1, assets.length) * assetRowH + 16
  const barX = 148
  const barW = w - barX - 64

  return (
    <ChartFrame
      model={model}
      title={isEn ? 'C4 · Asset 4-Axis Health & Cross-Episode Reuse' : 'C4 · 资产四轴健康漏斗与跨集复用'}
      subtitle={
        isEn
          ? `${data.lockedCount}/${data.totalAssets} locked · ${data.highRiskReuseCount} high-risk reuse · ${data.unreferencedCount} unreferenced`
          : `已锁母版 ${data.lockedCount}/${data.totalAssets} · 高危复用 ${data.highRiskReuseCount} · 废图 ${data.unreferencedCount}`
      }
      lang={lang}
      onLocateAnomaly={(a) => onLocate?.(a)}
      onStageAnomaly={(a) => onStage?.(a)}
      onEmptyCta={onEmptyCta}
    >
      <SvgCanvas
        width={w}
        height={h}
        ariaLabel={isEn ? 'Asset Four-Axis Health Funnel' : '资产四轴健康漏斗'}
        testId="chart-svg-c4"
      >
        {() => (
          <>
            {funnel.map((step, idx) => {
              const y = funnelY + idx * funnelRowH
              const total = Math.max(1, safeNum(step.total, 1))
              const wOk = (safeNum(step.ready, 0) / total) * barW
              const wWarn = (safeNum(step.pending, 0) / total) * barW
              const wBad = (safeNum(step.blocked, 0) / total) * barW
              const wNa = Math.max(0, barW - wOk - wWarn - wBad)
              return (
                <g key={step.axis}>
                  <text x={8} y={y + 13} fontSize={10} className="mw-ch-label">
                    {formatShortLabel(step.label, 18)}
                  </text>
                  <rect x={barX} y={y + 2} width={wOk} height={14} className="mw-ch-fill-ok" />
                  <rect x={barX + wOk} y={y + 2} width={wWarn} height={14} className="mw-ch-fill-warn" />
                  <rect x={barX + wOk + wWarn} y={y + 2} width={wBad} height={14} className="mw-ch-fill-bad" />
                  <rect
                    x={barX + wOk + wWarn + wBad}
                    y={y + 2}
                    width={wNa}
                    height={14}
                    className="mw-ch-fill-na"
                    data-measured={step.unknown > 0 ? 'unknown' : undefined}
                  />
                  <text x={barX + barW + 8} y={y + 13} fontSize={10} className="mw-ch-tick">
                    {step.ready}/{step.total}
                  </text>
                </g>
              )
            })}

            <line x1={8} y1={assetsStartY - 12} x2={w - 8} y2={assetsStartY - 12} className="mw-ch-axis" />
            <text x={8} y={assetsStartY - 2} fontSize={9} className="mw-ch-muted">
              {isEn ? 'Asset Reuse (episodes / shots)' : '资产跨集复用（集数 / 镜数）'}
            </text>

            {assets.map((asset, idx) => {
              const y = assetsStartY + 6 + idx * assetRowH
              const maxEp = Math.max(1, ...assets.map((a) => safeNum(a.episodeCount, 0)))
              const fillW = asset.episodeCount > 0 ? Math.max(6, (safeNum(asset.episodeCount, 0) / maxEp) * barW) : 4
              const fillClass = asset.highRiskReuse
                ? 'mw-ch-fill-bad'
                : asset.unreferenced
                  ? 'mw-ch-fill-warn'
                  : asset.locked
                    ? 'mw-ch-fill-ok'
                    : 'mw-ch-fill-na'
              const isSelected = selectedId === asset.ref.id || selectedId === asset.assetRef
              return (
                <SvgDatum
                  key={asset.assetRef}
                  datumId={asset.assetRef}
                  ariaLabel={`${asset.ref.label} · ${asset.episodeCount} ep · ${asset.shotCount} shots`}
                  selected={isSelected}
                  onSelect={() => onSelectDatum?.(asset.ref)}
                  onLocate={() => onLocate?.(asset.ref)}
                  onStage={() => onStage?.(asset.ref)}
                >
                  <text x={8} y={y + 12} fontSize={10} className="mw-ch-label">
                    {formatShortLabel(asset.ref.label, 18)}
                  </text>
                  <rect x={barX} y={y + 3} width={barW} height={11} rx={2} className="mw-ch-fill-soft" />
                  <rect x={barX} y={y + 3} width={fillW} height={11} rx={2} className={fillClass} />
                  <text x={barX + barW + 8} y={y + 12} fontSize={9} className="mw-ch-tick">
                    {asset.episodeCount}ep · {asset.shotCount}s
                  </text>
                </SvgDatum>
              )
            })}
          </>
        )}
      </SvgCanvas>
    </ChartFrame>
  )
}
