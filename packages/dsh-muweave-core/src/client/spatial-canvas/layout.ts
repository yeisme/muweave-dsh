import type { SpatialBounds, SpatialCardTopology, SpatialRect } from './types'

export const SPATIAL_CARD_BASE_WIDTH = 220
export const SPATIAL_MIN_ASPECT = 0.35
export const SPATIAL_MAX_ASPECT = 3.0
export const SPATIAL_DEFAULT_ASPECT = 0.75
export const SPATIAL_LAYOUT_REF_GAP = 8
export const SPATIAL_ALPHA_X = 1.35
export const SPATIAL_ALPHA_Y = 1.0

export function clampAspectRatio(aspectRatio: number | undefined): number {
  if (typeof aspectRatio !== 'number' || !Number.isFinite(aspectRatio) || aspectRatio <= 0) {
    return SPATIAL_DEFAULT_ASPECT
  }
  return Math.max(SPATIAL_MIN_ASPECT, Math.min(SPATIAL_MAX_ASPECT, aspectRatio))
}

interface ColumnFrontier {
  col: number
  baseCenterY: number
  halfH0: number
  downCount: number
  downHeightSum: number
  upCount: number
  upHeightSum: number
}

function columnStaggerY(col: number, cardHeight: number): number {
  if (col === 0) return 0
  if (Math.abs(col) % 2 === 1) {
    const sign = col > 0 ? 1 : -1
    return sign * Math.round(cardHeight * 0.25)
  }
  return 0
}

function radialScore(col: number, yMid: number, baseWidth: number): number {
  const x = col * (baseWidth + SPATIAL_LAYOUT_REF_GAP)
  const nx = x / SPATIAL_ALPHA_X
  const ny = yMid / SPATIAL_ALPHA_Y
  return nx * nx + ny * ny
}

/**
 * Dual-Frontier Radial-Balanced Column Masonry.
 *
 * - Equal card width (`baseWidth`), preserving natural aspect ratios clamped to `[0.35, 3.0]`.
 * - Grows evenly outward from `(0, 0)` with widescreen aspect weight (`alphaX = 1.35, alphaY = 1.0`).
 * - Stores gap-independent `SpatialCardTopology` so `evalCardRect(topo, gap)` evaluates any
 *   `gap in [0, 48]` in O(1) with zero column jump and flush zero-seam tiling at `gap = 0`.
 */
export function buildRadialTopology(
  items: readonly { id: string; aspectRatio?: number }[],
  baseWidth = SPATIAL_CARD_BASE_WIDTH,
): SpatialCardTopology[] {
  const n = items.length
  if (n === 0) return []

  const width = Number.isFinite(baseWidth) && baseWidth > 0 ? baseWidth : SPATIAL_CARD_BASE_WIDTH
  const result = new Array<SpatialCardTopology>(n)
  // Direct array indexing: posCols[col] for col >= 0, negCols[-col - 1] for col < 0.
  const posCols: ColumnFrontier[] = []
  const negCols: ColumnFrontier[] = []

  const getCol = (c: number): ColumnFrontier | undefined => (c >= 0 ? posCols[c] : negCols[-c - 1])
  const setCol = (c: number, frontier: ColumnFrontier): void => {
    if (c >= 0) posCols[c] = frontier
    else negCols[-c - 1] = frontier
  }

  let minCol = 0
  let maxCol = -1

  for (let i = 0; i < n; i += 1) {
    const item = items[i]!
    const aspectRatio = clampAspectRatio(item.aspectRatio)
    const height = Math.max(40, Math.round(width / aspectRatio))

    if (maxCol < minCol) {
      // First card anchors column 0 at the origin.
      const halfH0 = height / 2
      setCol(0, {
        col: 0,
        baseCenterY: 0,
        halfH0,
        downCount: 0,
        downHeightSum: 0,
        upCount: 0,
        upHeightSum: 0,
      })
      minCol = 0
      maxCol = 0
      result[i] = {
        id: item.id,
        index: i,
        col: 0,
        slotIndex: 0,
        baseCenterY: 0,
        halfH0,
        signedHeightSum: 0,
        width,
        height,
        aspectRatio,
      }
      continue
    }

    const best: { col: number; dir: 'init' | 'down' | 'up'; score: number } = {
      col: 0,
      dir: 'down',
      score: Number.POSITIVE_INFINITY,
    }

    const consider = (col: number, dir: 'init' | 'down' | 'up', yMid: number) => {
      const score = radialScore(col, yMid, width)
      if (
        score < best.score - 1e-6 ||
        (Math.abs(score - best.score) <= 1e-6 &&
          (Math.abs(col) < Math.abs(best.col) ||
            (Math.abs(col) === Math.abs(best.col) && col > best.col)))
      ) {
        best.score = score
        best.col = col
        best.dir = dir
      }
    }

    // Evaluate existing active columns (both down and up frontiers)
    for (let c = minCol; c <= maxCol; c += 1) {
      const colState = getCol(c)!
      const downSlot = colState.downCount + 1
      const downYMid =
        colState.baseCenterY +
        colState.halfH0 +
        colState.downHeightSum +
        downSlot * SPATIAL_LAYOUT_REF_GAP +
        height / 2
      consider(c, 'down', downYMid)

      const upSlot = colState.upCount + 1
      const upYMid =
        colState.baseCenterY -
        colState.halfH0 -
        colState.upHeightSum -
        upSlot * SPATIAL_LAYOUT_REF_GAP -
        height / 2
      consider(c, 'up', upYMid)
    }

    // Evaluate expanding one new column on the right and on the left
    const rightCol = maxCol + 1
    consider(rightCol, 'init', columnStaggerY(rightCol, height))
    const leftCol = minCol - 1
    consider(leftCol, 'init', columnStaggerY(leftCol, height))

    if (best.dir === 'init') {
      const baseCenterY = columnStaggerY(best.col, height)
      const halfH0 = height / 2
      setCol(best.col, {
        col: best.col,
        baseCenterY,
        halfH0,
        downCount: 0,
        downHeightSum: 0,
        upCount: 0,
        upHeightSum: 0,
      })
      if (best.col < minCol) minCol = best.col
      if (best.col > maxCol) maxCol = best.col
      result[i] = {
        id: item.id,
        index: i,
        col: best.col,
        slotIndex: 0,
        baseCenterY,
        halfH0,
        signedHeightSum: 0,
        width,
        height,
        aspectRatio,
      }
    } else if (best.dir === 'down') {
      const colState = getCol(best.col)!
      const signedHeightSum = colState.downHeightSum
      colState.downCount += 1
      colState.downHeightSum += height
      result[i] = {
        id: item.id,
        index: i,
        col: best.col,
        slotIndex: colState.downCount,
        baseCenterY: colState.baseCenterY,
        halfH0: colState.halfH0,
        signedHeightSum,
        width,
        height,
        aspectRatio,
      }
    } else {
      const colState = getCol(best.col)!
      const signedHeightSum = colState.upHeightSum
      colState.upCount += 1
      colState.upHeightSum += height
      result[i] = {
        id: item.id,
        index: i,
        col: best.col,
        slotIndex: -colState.upCount,
        baseCenterY: colState.baseCenterY,
        halfH0: colState.halfH0,
        signedHeightSum,
        width,
        height,
        aspectRatio,
      }
    }
  }

  return result
}

/** O(1) continuous world-coordinate rectangle evaluation for any `gapPx >= 0`. */
export function evalCardRect(topo: SpatialCardTopology, gapPx: number): SpatialRect {
  const gap = Number.isFinite(gapPx) && gapPx > 0 ? gapPx : 0
  const x = topo.col * (topo.width + gap) - topo.width / 2
  let y: number
  if (topo.slotIndex === 0) {
    y = topo.baseCenterY - topo.halfH0
  } else if (topo.slotIndex > 0) {
    y = topo.baseCenterY + topo.halfH0 + topo.signedHeightSum + topo.slotIndex * gap
  } else {
    y = topo.baseCenterY - topo.halfH0 - topo.signedHeightSum - topo.height + topo.slotIndex * gap
  }
  return { x, y, width: topo.width, height: topo.height }
}

export function computeContentBounds(
  topos: readonly SpatialCardTopology[],
  gapPx: number,
): SpatialBounds {
  if (topos.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 }
  }
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (let i = 0; i < topos.length; i += 1) {
    const r = evalCardRect(topos[i]!, gapPx)
    if (r.x < minX) minX = r.x
    if (r.y < minY) minY = r.y
    if (r.x + r.width > maxX) maxX = r.x + r.width
    if (r.y + r.height > maxY) maxY = r.y + r.height
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY }
}

export function computeSelectionBounds(
  topos: readonly SpatialCardTopology[],
  selectedIds: ReadonlySet<string>,
  gapPx: number,
): SpatialBounds | undefined {
  if (selectedIds.size === 0 || topos.length === 0) return undefined
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  let matched = 0
  for (let i = 0; i < topos.length; i += 1) {
    const topo = topos[i]!
    if (!selectedIds.has(topo.id)) continue
    matched += 1
    const r = evalCardRect(topo, gapPx)
    if (r.x < minX) minX = r.x
    if (r.y < minY) minY = r.y
    if (r.x + r.width > maxX) maxX = r.x + r.width
    if (r.y + r.height > maxY) maxY = r.y + r.height
  }
  if (matched === 0) return undefined
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY }
}
