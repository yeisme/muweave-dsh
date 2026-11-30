import { useEffect, useMemo, useRef, type MouseEvent } from 'react'
import type { MuweaveTone } from '../i18n'
import { screenToWorld, viewportToWorldBounds } from './camera'
import { formatOklchColor, resolveSafeOklchTone } from './density'
import { computeViewportOverscanPx } from './lod'
import type { SpatialMediaQueue } from './media-queue'
import type { SpatialIndex } from './spatial-index'
import type {
  CameraState,
  DensityGeometry,
  SpatialCanvasItem,
  SpatialCardTopology,
  SpatialRect,
} from './types'
import type { CanvasEdge, SpatialTopologyV2 } from './model'

export interface OverviewCanvasProps<T = unknown> {
  items: readonly SpatialCanvasItem<T>[]
  topology: readonly SpatialCardTopology[]
  topologyV2?: SpatialTopologyV2
  edges?: readonly CanvasEdge[]
  idToIndex?: ReadonlyMap<string, number>
  index: SpatialIndex
  camera: CameraState
  density: DensityGeometry
  viewportWidth: number
  viewportHeight: number
  selectedIds: ReadonlySet<string>
  marqueeScreenRect?: SpatialRect | null
  mediaQueue: SpatialMediaQueue
  mediaVersion: number
  label: string
  onHitClick?: (itemIndex: number, event: MouseEvent<HTMLCanvasElement>) => void
  onHitDoubleClick?: (itemIndex: number, event: MouseEvent<HTMLCanvasElement>) => void
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  if (radius <= 0.5) {
    ctx.rect(x, y, w, h)
    return
  }
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, radius)
    return
  }
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + w - radius, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius)
  ctx.lineTo(x + w, y + h - radius)
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h)
  ctx.lineTo(x + radius, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius)
  ctx.lineTo(x, y + radius)
  ctx.quadraticCurveTo(x, y, x + radius, y)
  ctx.closePath()
}

function resolveBadgeStyle(style: CSSStyleDeclaration | null, tone: MuweaveTone): string {
  const varName =
    tone === 'ok'
      ? '--mw-ok'
      : tone === 'warn'
        ? '--mw-warn'
        : tone === 'bad'
          ? '--mw-bad'
          : tone === 'info'
            ? '--mw-info'
            : '--mw-label-2'
  const val = style?.getPropertyValue(varName).trim()
  if (val) return val
  if (tone === 'ok') return 'oklch(0.6 0.12 155)'
  if (tone === 'warn') return 'oklch(0.72 0.14 92)'
  if (tone === 'bad') return 'oklch(0.58 0.17 25)'
  if (tone === 'info') return 'oklch(0.58 0.09 245)'
  return 'oklch(0.55 0.01 240)'
}

/**
 * Single-layer zero-dependency Canvas2D overview renderer for `<55%` zoom LOD.
 * Paints deterministic OKLCH `dominantTone` tiles, overlays cached `<=160px` ImageBitmaps,
 * neutral selection frames, optional readiness badge dots, and active marquee overlays.
 * Gracefully degrades in jsdom when 2D canvas context is unavailable while preserving
 * `SpatialIndex` click / double-click hit-testing.
 */
export function OverviewCanvas<T = unknown>({
  items,
  topology,
  topologyV2,
  edges = [],
  idToIndex,
  index,
  camera,
  density,
  viewportWidth,
  viewportHeight,
  selectedIds,
  marqueeScreenRect,
  mediaQueue,
  mediaVersion,
  label,
  onHitClick,
  onHitDoubleClick,
}: OverviewCanvasProps<T>) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  const visibleIndices = useMemo(() => {
    const bounds = viewportToWorldBounds(camera, viewportWidth, viewportHeight)
    const baseW = topology[0]?.width ?? 220
    const overscan = computeViewportOverscanPx(baseW, camera.zoom)
    return index.queryViewport(bounds, overscan)
  }, [camera, index, topology, viewportHeight, viewportWidth])

  // Enqueue visible thumbnail decodes & prune off-screen queued decodes
  useEffect(() => {
    const visibleDigests = new Set<string>()
    for (let i = 0; i < visibleIndices.length; i += 1) {
      const item = items[visibleIndices[i]!]
      if (item?.sha256) {
        visibleDigests.add(item.sha256)
        mediaQueue.requestThumbnail(item.sha256, item.mimeType ?? 'image/png')
      }
    }
    mediaQueue.setVisibleDigests(visibleDigests)
  }, [items, mediaQueue, visibleIndices])

  // Paint Canvas2D overview tiles
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    // In jsdom without node-canvas, calling the unimplemented prototype method logs to stderr; degrade gracefully.
    if (
      typeof navigator !== 'undefined' &&
      /jsdom/i.test(navigator.userAgent) &&
      !Object.prototype.hasOwnProperty.call(canvas, 'getContext')
    ) {
      return
    }
    let ctx: CanvasRenderingContext2D | null = null
    try {
      ctx = canvas.getContext('2d')
    } catch {
      ctx = null
    }
    if (!ctx) return

    const vw = Math.max(1, Math.round(viewportWidth))
    const vh = Math.max(1, Math.round(viewportHeight))
    const dpr = typeof window !== 'undefined' && window.devicePixelRatio > 0 ? Math.min(window.devicePixelRatio, 2) : 1
    const targetW = Math.round(vw * dpr)
    const targetH = Math.round(vh * dpr)
    if (canvas.width !== targetW) canvas.width = targetW
    if (canvas.height !== targetH) canvas.height = targetH

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, vw, vh)

    const computed = typeof window !== 'undefined' ? window.getComputedStyle(canvas) : null
    const selectionStroke = computed?.getPropertyValue('--mw-label').trim() || 'oklch(0.22 0 0)'
    const hairlineStroke = computed?.getPropertyValue('--mw-line-strong').trim() || 'oklch(0.5 0 0 / 0.22)'
    const marqueeFill = computed?.getPropertyValue('--mw-fill-2').trim() || 'oklch(0.5 0 0 / 0.12)'

    const zoom = camera.zoom
    const scaledRadius = density.cardRadiusPx * zoom
    const scaledRingOff = density.ringOffsetPx * zoom

    if (edges.length > 0 && idToIndex) {
      ctx.save()
      ctx.strokeStyle = hairlineStroke
      ctx.lineWidth = 1
      const visibleSet = new Set(visibleIndices)
      const drawEdge = (sourceIndex: number, targetIndex: number) => {
        const source = index.getRect(sourceIndex)
        const target = index.getRect(targetIndex)
        if (!source || !target) return
        ctx.beginPath()
        ctx.moveTo(camera.panX + (source.x + source.width / 2) * zoom, camera.panY + (source.y + source.height / 2) * zoom)
        ctx.lineTo(camera.panX + (target.x + target.width / 2) * zoom, camera.panY + (target.y + target.height / 2) * zoom)
        ctx.stroke()
      }
      if (edges.length <= 2000) {
        for (const edge of edges) {
          const source = idToIndex.get(edge.from)
          const target = idToIndex.get(edge.to)
          if (source !== undefined && target !== undefined && (visibleSet.has(source) || visibleSet.has(target))) drawEdge(source, target)
        }
      } else {
        const bundles = new Map<string, { sx: number; sy: number; tx: number; ty: number; count: number }>()
        for (const edge of edges) {
          const source = idToIndex.get(edge.from)
          const target = idToIndex.get(edge.to)
          if (source === undefined || target === undefined || (!visibleSet.has(source) && !visibleSet.has(target))) continue
          const sr = index.getRect(source)
          const tr = index.getRect(target)
          if (!sr || !tr) continue
          const sCell = `${Math.floor(sr.x / 800)}:${Math.floor(sr.y / 800)}`
          const tCell = `${Math.floor(tr.x / 800)}:${Math.floor(tr.y / 800)}`
          const key = `${sCell}->${tCell}`
          const sx = sr.x + sr.width / 2
          const sy = sr.y + sr.height / 2
          const tx = tr.x + tr.width / 2
          const ty = tr.y + tr.height / 2
          const prior = bundles.get(key)
          if (prior) {
            const n = prior.count + 1
            prior.sx = (prior.sx * prior.count + sx) / n
            prior.sy = (prior.sy * prior.count + sy) / n
            prior.tx = (prior.tx * prior.count + tx) / n
            prior.ty = (prior.ty * prior.count + ty) / n
            prior.count = n
          } else {
            bundles.set(key, { sx, sy, tx, ty, count: 1 })
          }
        }
        ctx.beginPath()
        for (const b of bundles.values()) {
          ctx.moveTo(camera.panX + b.sx * zoom, camera.panY + b.sy * zoom)
          ctx.lineTo(camera.panX + b.tx * zoom, camera.panY + b.ty * zoom)
        }
        ctx.stroke()
      }
      ctx.restore()
    }

    if (topologyV2?.frames?.length) {
      ctx.save()
      ctx.strokeStyle = hairlineStroke
      ctx.lineWidth = 1
      for (const frame of topologyV2.frames ?? []) {
        const rect = frame.rectAt(density.gapPx)
        ctx.strokeRect(camera.panX + rect.x * zoom, camera.panY + rect.y * zoom, rect.width * zoom, rect.height * zoom)
      }
      ctx.restore()
    }

    for (let i = 0; i < visibleIndices.length; i += 1) {
      const idx = visibleIndices[i]!
      const item = items[idx]
      const worldRect = index.getRect(idx)
      if (!item || !worldRect) continue

      const sx = camera.panX + worldRect.x * zoom
      const sy = camera.panY + worldRect.y * zoom
      const sw = worldRect.width * zoom
      const sh = worldRect.height * zoom
      if (sw < 1 || sh < 1) continue

      const tone = resolveSafeOklchTone(item.dominantTone, item.id)
      drawRoundedRectPath(ctx, sx, sy, sw, sh, scaledRadius)
      ctx.fillStyle = formatOklchColor(tone)
      ctx.fill()

      const bitmap = item.sha256 ? mediaQueue.getBitmapSync(item.sha256) : undefined
      if (bitmap) {
        ctx.save()
        drawRoundedRectPath(ctx, sx, sy, sw, sh, scaledRadius)
        ctx.clip()
        ctx.drawImage(bitmap, sx, sy, sw, sh)
        ctx.restore()
      }

      if (!density.isMosaic) {
        drawRoundedRectPath(ctx, sx, sy, sw, sh, scaledRadius)
        ctx.strokeStyle = hairlineStroke
        ctx.lineWidth = 1
        ctx.stroke()
      }

      if (item.badgeTone && sw >= 18 && sh >= 18) {
        const dotR = Math.max(2.5, Math.min(4.5, sw * 0.06))
        ctx.beginPath()
        ctx.arc(sx + sw - dotR - 4, sy + dotR + 4, dotR, 0, Math.PI * 2)
        ctx.fillStyle = resolveBadgeStyle(computed, item.badgeTone)
        ctx.fill()
      }

      if (selectedIds.has(item.id)) {
        const inset = density.isMosaic ? 1 : -scaledRingOff
        drawRoundedRectPath(
          ctx,
          sx + inset,
          sy + inset,
          Math.max(1, sw - inset * 2),
          Math.max(1, sh - inset * 2),
          density.isMosaic ? 0 : density.ringRadiusPx * zoom,
        )
        ctx.strokeStyle = selectionStroke
        ctx.lineWidth = 2
        ctx.stroke()
      }
    }

    if (marqueeScreenRect && marqueeScreenRect.width > 1 && marqueeScreenRect.height > 1) {
      ctx.save()
      ctx.fillStyle = marqueeFill
      ctx.fillRect(marqueeScreenRect.x, marqueeScreenRect.y, marqueeScreenRect.width, marqueeScreenRect.height)
      ctx.strokeStyle = selectionStroke
      ctx.lineWidth = 1
      ctx.setLineDash([4, 4])
      ctx.strokeRect(marqueeScreenRect.x, marqueeScreenRect.y, marqueeScreenRect.width, marqueeScreenRect.height)
      ctx.restore()
    }
  }, [
    camera,
    density,
    index,
    items,
    marqueeScreenRect,
    mediaQueue,
    mediaVersion,
    selectedIds,
    viewportHeight,
    viewportWidth,
    visibleIndices,
    edges,
    idToIndex,
    topologyV2,
  ])

  const hitTestEvent = (ev: MouseEvent<HTMLCanvasElement>): number | undefined => {
    const el = canvasRef.current
    if (!el) return undefined
    const rect = el.getBoundingClientRect()
    const lx = ev.clientX - rect.left
    const ly = ev.clientY - rect.top
    const world = screenToWorld(camera, lx, ly)
    return index.queryPoint(world.x, world.y)
  }

  return (
    <canvas
      ref={canvasRef}
      className="mw-sc-overview-canvas"
      data-spatial-lod="overview"
      data-overview-visible={visibleIndices.length}
      aria-label={label}
      onClick={(ev) => {
        const hit = hitTestEvent(ev)
        if (hit !== undefined) onHitClick?.(hit, ev)
      }}
      onDoubleClick={(ev) => {
        const hit = hitTestEvent(ev)
        if (hit !== undefined) onHitDoubleClick?.(hit, ev)
      }}
    />
  )
}
