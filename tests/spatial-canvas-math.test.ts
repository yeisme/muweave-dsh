import { describe, expect, it } from 'vitest'
import {
  SPATIAL_BASE_RADIUS_PX,
  SPATIAL_CARD_BASE_WIDTH,
  SPATIAL_GAP_DEFAULT,
  SPATIAL_OVERVIEW_EXIT_THRESHOLD,
  SPATIAL_OVERVIEW_THRESHOLD,
  SPATIAL_ZOOM_MAX,
  SPATIAL_ZOOM_MIN,
  SpatialIndex,
  adjustCameraForGapChange,
  applyRubberBandPan,
  buildRadialTopology,
  clampPanToBounds,
  clampZoom,
  computeContentBounds,
  computeDensityMetrics,
  computeModZeroTarget,
  computeSelectionBounds,
  deriveFallbackTone,
  evalCardRect,
  needsCameraRebound,
  pxToRem,
  resolveLodLevel,
  resolveSafeOklchTone,
  rubberBandOvershoot,
  screenToWorld,
  stepCriticallyDamped,
  viewportToWorldBounds,
  worldToScreen,
  zoomAtFocalPoint,
} from '@yeisme/dsh-muweave-core/client/spatial'

function makeMixedItems(count: number) {
  const ratios = [0.5625, 0.75, 1.0, 1.3333, 1.7778, 0.45, 2.2]
  return Array.from({ length: count }, (_, i) => ({
    id: `card_${i}`,
    aspectRatio: ratios[i % ratios.length]!,
  }))
}

describe('spatial-canvas math: Dual-Frontier Radial Masonry & O(1) gap contract', () => {
  it('lays out 350 mixed-aspect cards radially around (0,0) with zero overlap, equal width, and preserved ratios', () => {
    const items = makeMixedItems(350)
    const topos = buildRadialTopology(items)
    expect(topos).toHaveLength(350)

    // First item anchors at col 0, slot 0 centered on origin
    expect(topos[0]?.col).toBe(0)
    expect(topos[0]?.slotIndex).toBe(0)
    expect(topos[0]?.baseCenterY).toBe(0)

    // Balanced expansion in all 4 directions around (0, 0)
    const bounds = computeContentBounds(topos, 8)
    expect(bounds.minX).toBeLessThan(-500)
    expect(bounds.maxX).toBeGreaterThan(500)
    expect(bounds.minY).toBeLessThan(-500)
    expect(bounds.maxY).toBeGreaterThan(500)
    const aspectSpan = bounds.width / bounds.height
    expect(aspectSpan).toBeGreaterThan(1.0)
    expect(aspectSpan).toBeLessThan(1.8)

    // Equal width and preserved aspect ratios
    for (const topo of topos) {
      expect(topo.width).toBe(SPATIAL_CARD_BASE_WIDTH)
      expect(Math.abs(topo.width / topo.height - topo.aspectRatio)).toBeLessThan(0.03)
    }

    // Zero pairwise overlap at gap=8 and gap=0
    for (const gap of [8, 0, 48]) {
      const idx = new SpatialIndex(topos, gap)
      for (let i = 0; i < topos.length; i += 1) {
        const r = evalCardRect(topos[i]!, gap)
        const neighbors = idx.queryRect({
          x: r.x + 0.5,
          y: r.y + 0.5,
          width: Math.max(0, r.width - 1),
          height: Math.max(0, r.height - 1),
        })
        expect(neighbors).toEqual([i])
      }
    }
  })

  it('maintains zero column jump across gap 48 -> 8 -> 0 and produces seamless zero-seam mosaic at gap=0', () => {
    const items = makeMixedItems(120)
    const topos = buildRadialTopology(items)

    // Columns & slot indices are strictly gap-independent
    const rect48 = topos.map((t) => evalCardRect(t, 48))
    const rect8 = topos.map((t) => evalCardRect(t, 8))
    const rect0 = topos.map((t) => evalCardRect(t, 0))

    // Group cards by column and verify exact seam-free contact at gap=0
    const byCol = new Map<number, Array<{ slot: number; idx: number }>>()
    for (let i = 0; i < topos.length; i += 1) {
      const t = topos[i]!
      const list = byCol.get(t.col) ?? []
      list.push({ slot: t.slotIndex, idx: i })
      byCol.set(t.col, list)
      // Horizontal monotonicity when gap shrinks toward 0
      if (t.col > 0) {
        expect(rect48[i]!.x).toBeGreaterThan(rect8[i]!.x)
        expect(rect8[i]!.x).toBeGreaterThan(rect0[i]!.x)
      } else if (t.col < 0) {
        expect(rect48[i]!.x).toBeLessThan(rect8[i]!.x)
        expect(rect8[i]!.x).toBeLessThan(rect0[i]!.x)
      }
    }

    const sortedCols = Array.from(byCol.keys()).sort((a, b) => a - b)
    for (let c = 0; c < sortedCols.length; c += 1) {
      const col = sortedCols[c]!
      const cards = byCol.get(col)!.sort((a, b) => a.slot - b.slot)
      // Vertical flush tiling at gap=0
      for (let j = 0; j < cards.length - 1; j += 1) {
        const upper = rect0[cards[j]!.idx]!
        const lower = rect0[cards[j + 1]!.idx]!
        expect(Math.abs(upper.y + upper.height - lower.y)).toBeLessThan(1e-6)
      }
      // Horizontal flush tiling with adjacent column at gap=0
      if (c < sortedCols.length - 1 && sortedCols[c + 1] === col + 1) {
        const leftColX = rect0[cards[0]!.idx]!.x
        const rightColX = rect0[byCol.get(col + 1)![0]!.idx]!.x
        expect(Math.abs(leftColX + SPATIAL_CARD_BASE_WIDTH - rightColX)).toBeLessThan(1e-6)
      }
    }
  })

  it('scales to 10,000 items cleanly and satisfies the <50ms budget for 1,000 items + 100 viewport queries', () => {
    const items1k = makeMixedItems(1000)
    const t0 = performance.now()
    const topos1k = buildRadialTopology(items1k)
    const index1k = new SpatialIndex(topos1k, 8)
    let totalHits = 0
    for (let q = 0; q < 100; q += 1) {
      const ox = (q % 10 - 5) * 400
      const oy = (Math.floor(q / 10) - 5) * 300
      const hits = index1k.queryViewport({ minX: ox, minY: oy, maxX: ox + 1440, maxY: oy + 900 }, 330)
      totalHits += hits.length
    }
    const elapsedMs = performance.now() - t0
    expect(totalHits).toBeGreaterThan(0)
    expect(elapsedMs).toBeLessThan(50)

    // Verify 10,000 items construct cleanly without NaN or degenerate dimensions
    const items10k = makeMixedItems(10_000)
    const topos10k = buildRadialTopology(items10k)
    expect(topos10k).toHaveLength(10_000)
    const b10k = computeContentBounds(topos10k, 8)
    expect(Number.isFinite(b10k.width)).toBe(true)
    expect(Number.isFinite(b10k.height)).toBe(true)
    expect(b10k.width).toBeGreaterThan(5000)
  })
})

describe('spatial-canvas math: density <-> radius / zoom coupling & safe OKLCH tones', () => {
  it('maps gap 48 / 8 / 4 / 0 and zoom < 1 smoothly to radius, ring, stack edge, and heroStartRadius', () => {
    const d48 = computeDensityMetrics(48, 1)
    expect(d48.cardRadiusPx).toBe(SPATIAL_BASE_RADIUS_PX)
    expect(d48.ringRadiusPx).toBe(14)
    expect(d48.ringOffsetPx).toBe(2)
    expect(d48.stackEdgeOffsetPx).toBe(4)
    expect(d48.heroStartRadiusPx).toBe(12)
    expect(d48.isMosaic).toBe(false)

    const d8 = computeDensityMetrics(SPATIAL_GAP_DEFAULT, 1)
    expect(d8.cardRadiusPx).toBe(12)
    expect(d8.roundnessFactor).toBe(1)

    const d4 = computeDensityMetrics(4, 1)
    expect(d4.roundnessFactor).toBeCloseTo(0.5, 6)
    expect(d4.cardRadiusPx).toBeCloseTo(6, 6)
    expect(d4.ringOffsetPx).toBeCloseTo(1, 6)
    expect(d4.stackEdgeOffsetPx).toBeCloseTo(2, 6)
    expect(d4.heroStartRadiusPx).toBeCloseTo(6, 6)
    expect(d4.isMosaic).toBe(false)

    const d0 = computeDensityMetrics(0, 1)
    expect(d0.roundnessFactor).toBe(0)
    expect(d0.cardRadiusPx).toBe(0)
    expect(d0.ringRadiusPx).toBe(0)
    expect(d0.ringOffsetPx).toBe(0)
    expect(d0.stackEdgeOffsetPx).toBe(0)
    expect(d0.heroStartRadiusPx).toBe(0)
    expect(d0.isMosaic).toBe(true)

    // Zoom < 1 couples effectiveGap smoothly
    const dZoomHalf = computeDensityMetrics(8, 0.5)
    expect(dZoomHalf.effectiveGapPx).toBeCloseTo(4, 6)
    expect(dZoomHalf.cardRadiusPx).toBeCloseTo(6, 6)

    // pxToRem converts accurately for --mw-* custom properties
    expect(pxToRem(12)).toBe('0.7500rem')
    expect(pxToRem(0)).toBe('0.0000rem')
  })

  it('guarantees fallback and sanitized OKLCH tones never enter the forbidden orange [30..80] hue band', () => {
    for (let i = 0; i < 100; i += 1) {
      const tone = deriveFallbackTone(`candidate_seed_${i}`)
      expect(tone.c).toBeLessThanOrEqual(0.05)
      expect(tone.h < 30 || tone.h > 80).toBe(true)
    }
    const sanitizedOrange = resolveSafeOklchTone({ l: 0.7, c: 0.12, h: 55 }, 'fallback')
    expect(sanitizedOrange.h < 30 || sanitizedOrange.h > 80).toBe(true)
  })
})

describe('spatial-canvas math: camera bounds, rubber-band spring, mod+0 dual semantics & LOD', () => {
  it('clamps zoom to [0.25, 2.50] and keeps focal world point stationary under focal zoom', () => {
    expect(clampZoom(0.05)).toBe(SPATIAL_ZOOM_MIN)
    expect(clampZoom(9.9)).toBe(SPATIAL_ZOOM_MAX)

    const cam = { panX: 600, panY: 400, zoom: 1.0 }
    const focalX = 320
    const focalY = 210
    const beforeWorld = screenToWorld(cam, focalX, focalY)
    const zoomed = zoomAtFocalPoint(cam, 1.8, focalX, focalY)
    const afterScreen = worldToScreen(zoomed, beforeWorld.x, beforeWorld.y)
    expect(afterScreen.x).toBeCloseTo(focalX, 5)
    expect(afterScreen.y).toBeCloseTo(focalY, 5)

    const bounds = viewportToWorldBounds(cam, 1200, 800)
    expect(bounds.width).toBeCloseTo(1200, 5)
    expect(bounds.height).toBeCloseTo(800, 5)
  })

  it('applies soft rubber-band overscroll resistance and converges with critically damped spring rebound', () => {
    expect(rubberBandOvershoot(240, 240)).toBeCloseTo(120, 6)
    expect(rubberBandOvershoot(-240, 240)).toBeCloseTo(-120, 6)

    const content = { minX: -500, minY: -400, maxX: 500, maxY: 400, width: 1000, height: 800 }
    const rawOverscrolled = { panX: 4000, panY: -3000, zoom: 1 }
    const damped = applyRubberBandPan(rawOverscrolled, content, 1200, 800)
    const clamped = clampPanToBounds(rawOverscrolled, content, 1200, 800)
    expect(damped.panX).toBeGreaterThan(clamped.panX)
    expect(damped.panX).toBeLessThan(rawOverscrolled.panX)
    expect(needsCameraRebound(damped, content, 1200, 800)).toBe(true)

    let val = damped.panX
    let vel = 0
    let settled = false
    for (let step = 0; step < 60; step += 1) {
      const next = stepCriticallyDamped(val, clamped.panX, vel, 1 / 60, 22)
      val = next.value
      vel = next.velocity
      if (next.settled) {
        settled = true
        break
      }
    }
    expect(settled).toBe(true)
    expect(val).toBeCloseTo(clamped.panX, 1)
  })

  it('computes dual-semantic mod+0 reset targets (fly to selection vs center origin) and anchors gap changes', () => {
    const items = makeMixedItems(40)
    const topos = buildRadialTopology(items)

    // No selection -> center origin (0, 0) at zoom 1.0
    const originCam = computeModZeroTarget({ viewportWidth: 1440, viewportHeight: 900, selectedCount: 0 })
    expect(originCam).toEqual({ panX: 720, panY: 450, zoom: 1.0 })

    // Selection -> fly to fit merged bounding box centered in viewport
    const sel = new Set(['card_15', 'card_16'])
    const selBounds = computeSelectionBounds(topos, sel, 8)!
    const selCam = computeModZeroTarget({
      viewportWidth: 1440,
      viewportHeight: 900,
      selectedBounds: selBounds,
      selectedCount: sel.size,
    })
    const cx = (selBounds.minX + selBounds.maxX) / 2
    const cy = (selBounds.minY + selBounds.maxY) / 2
    const screenCenter = worldToScreen(selCam, cx, cy)
    expect(screenCenter.x).toBeCloseTo(720, 4)
    expect(screenCenter.y).toBeCloseTo(450, 4)
    expect(selCam.zoom).toBeGreaterThanOrEqual(0.45)
    expect(selCam.zoom).toBeLessThanOrEqual(1.5)

    // Gap change preserves focal card center screen position
    const topo = topos[10]!
    const beforeR = evalCardRect(topo, 24)
    const afterR = evalCardRect(topo, 0)
    const cam0 = { panX: 720, panY: 450, zoom: 1.2 }
    const beforeScreen = worldToScreen(cam0, beforeR.x + beforeR.width / 2, beforeR.y + beforeR.height / 2)
    const adjusted = adjustCameraForGapChange(cam0, beforeR, afterR)
    const afterScreen = worldToScreen(adjusted, afterR.x + afterR.width / 2, afterR.y + afterR.height / 2)
    expect(afterScreen.x).toBeCloseTo(beforeScreen.x, 5)
    expect(afterScreen.y).toBeCloseTo(beforeScreen.y, 5)
  })

  it('switches LOD deterministically at <55% and applies 2% hysteresis during active gestures', () => {
    expect(resolveLodLevel(SPATIAL_OVERVIEW_THRESHOLD - 0.01)).toBe('overview')
    expect(resolveLodLevel(SPATIAL_OVERVIEW_THRESHOLD)).toBe('detail')

    // Active gesture hysteresis: stays in overview at 0.56 until >= 0.57
    expect(resolveLodLevel(0.56, 'overview', { inGesture: true })).toBe('overview')
    expect(resolveLodLevel(SPATIAL_OVERVIEW_EXIT_THRESHOLD, 'overview', { inGesture: true })).toBe('detail')
    expect(resolveLodLevel(0.54, 'detail', { inGesture: true })).toBe('overview')
  })
})
