import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  C3ColumnKey,
  ChartAnomaly,
  ChartDataMap,
  ChartDatumRef,
  ChartModel,
  GuidedCta,
} from '@yeisme/dsh-muweave-core/projections'
import { ChartFrame } from './ChartFrame'
import { formatShortLabel, safeNum, SvgCanvas, SvgDatum } from './svg'

export interface C3ReadinessMatrixProps {
  model: ChartModel<ChartDataMap['c3_readiness']>
  lang?: string
  selectedId?: string
  onSelectDatum?: (ref: ChartDatumRef) => void
  onLocate?: (target: ChartDatumRef | ChartAnomaly) => void
  onStage?: (target: ChartDatumRef | ChartAnomaly | readonly ChartDatumRef[]) => void
  onBatchEstimate?: (refs: readonly ChartDatumRef[]) => void
  onEmptyCta?: (cta: GuidedCta) => void
}

const ROW_PAGE_SIZE = 40
const ROW_H = 18
const HEADER_H = 26

function colLabel(col: C3ColumnKey, isEn: boolean): string {
  if (col === 'keyframe') return isEn ? 'Key' : '关键帧'
  if (col === 'video') return isEn ? 'Video' : '视频'
  if (col === 'voice') return isEn ? 'Voice' : '配音'
  if (col === 'review') return isEn ? 'Review' : '审阅'
  return 'QC'
}

function stateFillClass(state: 'ready' | 'warning' | 'missing' | 'pending' | 'blocked' | 'unknown'): string {
  if (state === 'ready') return 'mw-ch-fill-ok'
  if (state === 'warning' || state === 'pending') return 'mw-ch-fill-warn'
  if (state === 'missing' || state === 'blocked') return 'mw-ch-fill-bad'
  return 'mw-ch-fill-na'
}

export function C3ReadinessMatrix({
  model,
  lang = 'zh',
  selectedId,
  onSelectDatum,
  onLocate,
  onStage,
  onBatchEstimate,
  onEmptyCta,
}: C3ReadinessMatrixProps) {
  const isEn = lang === 'en'
  const data = model.data
  const columns = data.columns ?? ['keyframe', 'video', 'voice', 'review', 'qc']
  const rows = data.rows ?? []
  const sceneAggregates = data.sceneAggregates ?? []
  const [viewMode, setViewMode] = useState<'shot' | 'scene'>(() =>
    data.recommendSceneAggregation || rows.length > 400 ? 'scene' : 'shot',
  )
  const [page, setPage] = useState(0)
  const [marqueeDraft, setMarqueeDraft] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const [marqueeIds, setMarqueeIds] = useState<Set<string>>(() => new Set())
  const svgWrapRef = useRef<HTMLDivElement | null>(null)
  const svgRef = useRef<SVGSVGElement | null>(null)

  useEffect(() => {
    if (rows.length > 400) {
      setViewMode('scene')
    }
    setPage(0)
  }, [rows.length])

  const activeItems = useMemo(() => {
    if (viewMode === 'scene' && sceneAggregates.length > 0) {
      const start = page * ROW_PAGE_SIZE
      return {
        kind: 'scene' as const,
        total: sceneAggregates.length,
        slice: sceneAggregates.slice(start, start + ROW_PAGE_SIZE),
      }
    }
    const start = page * ROW_PAGE_SIZE
    return {
      kind: 'shot' as const,
      total: rows.length,
      slice: rows.slice(start, start + ROW_PAGE_SIZE),
    }
  }, [page, rows, sceneAggregates, viewMode])

  const totalPages = Math.max(1, Math.ceil(activeItems.total / ROW_PAGE_SIZE))
  const w = 640
  const labelW = 148
  const padR = 16
  const colW = (w - labelW - padR) / Math.max(1, columns.length)
  const visibleCount = Math.max(1, activeItems.slice.length)
  const h = HEADER_H + visibleCount * ROW_H + 14

  const toViewBoxPointFromCoords = (clientX: number, clientY: number, svgEl: SVGSVGElement | null) => {
    const rect = svgEl?.getBoundingClientRect()
    if (rect && rect.width > 0 && rect.height > 0) {
      return {
        x: ((clientX - rect.left) / rect.width) * w,
        y: ((clientY - rect.top) / rect.height) * h,
      }
    }
    return { x: safeNum(clientX, 0), y: safeNum(clientY, 0) }
  }

  const finishMarquee = (x0: number, y0: number, x1: number, y1: number) => {
    const minX = Math.min(x0, x1)
    const maxX = Math.max(x0, x1)
    const minY = Math.min(y0, y1)
    const maxY = Math.max(y0, y1)
    setMarqueeDraft(null)
    if (maxX - minX < 2 && maxY - minY < 2) return
    const hit = new Set<string>()
    activeItems.slice.forEach((item, idx) => {
      const rowY = HEADER_H + idx * ROW_H
      const rowBottom = rowY + ROW_H
      if (rowBottom >= minY && rowY <= maxY && maxX >= 0 && minX <= w) {
        hit.add(item.ref.id)
      }
    })
    if (hit.size > 0) setMarqueeIds(hit)
  }

  useEffect(() => {
    if (!marqueeDraft) return undefined
    const onMove = (ev: PointerEvent) => {
      const pt = toViewBoxPointFromCoords(ev.clientX, ev.clientY, svgRef.current)
      setMarqueeDraft((prev) => (prev ? { ...prev, x1: pt.x, y1: pt.y } : null))
    }
    const onUp = (ev: PointerEvent) => {
      const pt = toViewBoxPointFromCoords(ev.clientX, ev.clientY, svgRef.current)
      finishMarquee(marqueeDraft.x0, marqueeDraft.y0, pt.x, pt.y)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  })

  const marqueeRect = marqueeDraft
    ? {
        x: Math.min(marqueeDraft.x0, marqueeDraft.x1),
        y: Math.min(marqueeDraft.y0, marqueeDraft.y1),
        width: Math.abs(marqueeDraft.x1 - marqueeDraft.x0),
        height: Math.abs(marqueeDraft.y1 - marqueeDraft.y0),
      }
    : null

  const handlePointerDown = (ev: React.PointerEvent<SVGSVGElement>) => {
    if (!ev.shiftKey) return
    ev.preventDefault()
    svgRef.current = ev.currentTarget
    const pt = toViewBoxPointFromCoords(ev.clientX, ev.clientY, ev.currentTarget)
    setMarqueeDraft({ x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y })
  }

  const handlePointerMove = (ev: React.PointerEvent<SVGSVGElement>) => {
    if (!marqueeDraft) return
    const pt = toViewBoxPointFromCoords(ev.clientX, ev.clientY, ev.currentTarget)
    setMarqueeDraft((prev) => (prev ? { ...prev, x1: pt.x, y1: pt.y } : null))
  }

  const handlePointerUp = (ev: React.PointerEvent<SVGSVGElement>) => {
    if (!marqueeDraft) return
    const pt = toViewBoxPointFromCoords(ev.clientX, ev.clientY, ev.currentTarget)
    finishMarquee(marqueeDraft.x0, marqueeDraft.y0, pt.x, pt.y)
  }

  const selectedRefs = useMemo(() => {
    const out: ChartDatumRef[] = []
    for (const item of activeItems.slice) {
      if (marqueeIds.has(item.ref.id)) out.push(item.ref)
    }
    if (out.length === 0 && marqueeIds.size > 0) {
      for (const r of rows) if (marqueeIds.has(r.ref.id)) out.push(r.ref)
      for (const s of sceneAggregates) if (marqueeIds.has(s.ref.id)) out.push(s.ref)
    }
    return out
  }, [activeItems.slice, marqueeIds, rows, sceneAggregates])

  const headerExtra = (
    <div className="mw-row" data-gap="xs">
      {sceneAggregates.length > 0 ? (
        <button
          type="button"
          className="mw-dsh-btn"
          data-variant="ghost"
          data-size="sm"
          data-c3-toggle-agg="true"
          aria-pressed={viewMode === 'scene'}
          onClick={() => {
            setViewMode((v) => (v === 'scene' ? 'shot' : 'scene'))
            setPage(0)
          }}
        >
          {viewMode === 'scene'
            ? isEn
              ? `By Scene (${sceneAggregates.length})`
              : `按场聚合（${sceneAggregates.length} 场）`
            : isEn
              ? `By Shot (${data.totalShots})`
              : `逐镜（${data.totalShots} 镜）`}
        </button>
      ) : null}
      {totalPages > 1 ? (
        <div className="mw-row" data-gap="xs" data-c3-pager="true">
          <button
            type="button"
            className="mw-dsh-btn"
            data-variant="ghost"
            data-size="sm"
            disabled={page <= 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
          >
            ‹
          </button>
          <span className="mw-ch-badge">
            {page + 1}/{totalPages}
          </span>
          <button
            type="button"
            className="mw-dsh-btn"
            data-variant="ghost"
            data-size="sm"
            disabled={page >= totalPages - 1}
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
          >
            ›
          </button>
        </div>
      ) : null}
    </div>
  )

  const floatingBar =
    selectedRefs.length > 0 ? (
      <div className="mw-ch-float-bar" data-chart-float-bar="c3_readiness" role="region" aria-label={isEn ? 'Selection actions' : '框选操作'}>
        <span className="mw-ch-badge">
          {isEn ? `${selectedRefs.length} selected` : `已框选 ${selectedRefs.length} 项`}
        </span>
        <div className="mw-row" data-gap="xs">
          <button
            type="button"
            className="mw-dsh-btn"
            data-variant="primary"
            data-size="sm"
            data-chart-batch-estimate="true"
            onClick={() => onBatchEstimate?.(selectedRefs)}
          >
            {isEn ? 'Batch Estimate' : '批量估价'}
          </button>
          <button
            type="button"
            className="mw-dsh-btn"
            data-variant="quiet"
            data-size="sm"
            data-chart-batch-stage="true"
            onClick={() => onStage?.(selectedRefs)}
          >
            {isEn ? '@ Send to Assistant' : '@ 发给助手'}
          </button>
          <button
            type="button"
            className="mw-dsh-btn"
            data-variant="ghost"
            data-size="sm"
            data-chart-batch-clear="true"
            onClick={() => setMarqueeIds(new Set())}
          >
            {isEn ? 'Clear' : '清除'}
          </button>
        </div>
      </div>
    ) : null

  return (
    <ChartFrame
      model={model}
      title={isEn ? 'C3 · Shot × Media Readiness Matrix' : 'C3 · 镜头×媒体完备度矩阵'}
      subtitle={
        isEn
          ? `Shift+drag to marquee select · ${data.summary.readyShots}/${data.totalShots} ready`
          : `按住 ⇧+拖 框选批量估价 / @ 派发 · 就绪 ${data.summary.readyShots}/${data.totalShots} 镜`
      }
      lang={lang}
      headerExtra={headerExtra}
      floatingBar={floatingBar}
      onLocateAnomaly={(a) => onLocate?.(a)}
      onStageAnomaly={(a) => onStage?.(a)}
      onEmptyCta={onEmptyCta}
    >
      <div ref={svgWrapRef} data-c3-view-mode={viewMode}>
        <SvgCanvas
          width={w}
          height={h}
          ariaLabel={isEn ? 'Shot Media Readiness Matrix' : '镜头媒体完备度矩阵'}
          testId="chart-svg-c3"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
        >
          {() => (
            <>
              {columns.map((col, ci) => (
                <text
                  key={col}
                  x={labelW + ci * colW + colW / 2}
                  y={16}
                  textAnchor="middle"
                  fontSize={10}
                  className="mw-ch-tick"
                >
                  {colLabel(col, isEn)}
                </text>
              ))}

              {activeItems.kind === 'shot'
                ? activeItems.slice.map((row, rIdx) => {
                    const y = HEADER_H + rIdx * ROW_H
                    const isSelected = selectedId === row.ref.id || marqueeIds.has(row.ref.id)
                    return (
                      <SvgDatum
                        key={row.shotRef}
                        datumId={row.shotRef}
                        ariaLabel={`${row.ref.label} · ${columns.map((c) => `${colLabel(c, isEn)}:${row.cells[c].label}`).join(' ')}`}
                        selected={isSelected}
                        onSelect={(ev) => {
                          if ('shiftKey' in ev && ev.shiftKey) {
                            setMarqueeIds((prev) => {
                              const next = new Set(prev)
                              if (next.has(row.ref.id)) next.delete(row.ref.id)
                              else next.add(row.ref.id)
                              return next
                            })
                            return
                          }
                          onSelectDatum?.(row.ref)
                        }}
                        onLocate={() => onLocate?.(row.ref)}
                        onStage={() => onStage?.(row.ref)}
                      >
                        <rect
                          x={2}
                          y={y}
                          width={w - 4}
                          height={ROW_H - 2}
                          rx={2}
                          className="mw-ch-fill-soft"
                        />
                        <text x={8} y={y + 12} fontSize={10} className="mw-ch-label">
                          {formatShortLabel(row.ref.label, 18)}
                        </text>
                        {columns.map((col, ci) => {
                          const cell = row.cells[col]
                          const cx = labelW + ci * colW + 4
                          return (
                            <rect
                              key={col}
                              x={cx}
                              y={y + 2}
                              width={Math.max(8, colW - 8)}
                              height={ROW_H - 6}
                              rx={2}
                              className={stateFillClass(cell.state)}
                              data-measured={cell.state === 'unknown' ? 'unknown' : 'value'}
                            />
                          )
                        })}
                      </SvgDatum>
                    )
                  })
                : activeItems.slice.map((scene, sIdx) => {
                    const y = HEADER_H + sIdx * ROW_H
                    const isSelected = selectedId === scene.ref.id || marqueeIds.has(scene.ref.id)
                    return (
                      <SvgDatum
                        key={scene.sceneRef}
                        datumId={scene.sceneRef}
                        ariaLabel={`${scene.ref.label} · ${scene.shotCount} shots · ${scene.issueCount} issues`}
                        selected={isSelected}
                        onSelect={(ev) => {
                          if ('shiftKey' in ev && ev.shiftKey) {
                            setMarqueeIds((prev) => {
                              const next = new Set(prev)
                              if (next.has(scene.ref.id)) next.delete(scene.ref.id)
                              else next.add(scene.ref.id)
                              return next
                            })
                            return
                          }
                          onSelectDatum?.(scene.ref)
                        }}
                        onLocate={() => onLocate?.(scene.ref)}
                        onStage={() => onStage?.(scene.ref)}
                      >
                        <rect x={2} y={y} width={w - 4} height={ROW_H - 2} rx={2} className="mw-ch-fill-soft" />
                        <text x={8} y={y + 12} fontSize={10} className="mw-ch-label">
                          {formatShortLabel(`${scene.sceneRef} (${scene.shotCount})`, 18)}
                        </text>
                        {columns.map((col, ci) => {
                          const readyN = safeNum(scene.readyCounts?.[col], 0)
                          const ratio = scene.shotCount > 0 ? readyN / scene.shotCount : 0
                          const fill = ratio >= 1 ? 'mw-ch-fill-ok' : ratio > 0 ? 'mw-ch-fill-warn' : 'mw-ch-fill-bad'
                          const cx = labelW + ci * colW + 4
                          return (
                            <rect
                              key={col}
                              x={cx}
                              y={y + 2}
                              width={Math.max(8, colW - 8)}
                              height={ROW_H - 6}
                              rx={2}
                              className={fill}
                            />
                          )
                        })}
                      </SvgDatum>
                    )
                  })}

              {marqueeRect ? (
                <rect
                  x={marqueeRect.x}
                  y={marqueeRect.y}
                  width={Math.max(1, marqueeRect.width)}
                  height={Math.max(1, marqueeRect.height)}
                  className="mw-ch-marquee"
                  data-chart-marquee="true"
                />
              ) : null}
            </>
          )}
        </SvgCanvas>
      </div>
    </ChartFrame>
  )
}
