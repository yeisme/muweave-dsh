import type { CanvasNode, SpatialFrameTopology, SpatialTopologyV2, SpatialLayoutEngine } from '../model'
import type { SpatialBounds, SpatialRect } from '../types'

const CARD_WIDTH = 220
const CARD_GAP = 24
const LANE_HEIGHT = 340
const FRAME_PADDING = 24

function boundsOf(rects: readonly SpatialRect[]): SpatialBounds {
  if (!rects.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const rect of rects) { minX = Math.min(minX, rect.x); minY = Math.min(minY, rect.y); maxX = Math.max(maxX, rect.x + rect.width); maxY = Math.max(maxY, rect.y + rect.height) }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY }
}

export function createLanesTopology<T = unknown>(nodes: readonly CanvasNode<T>[], opts?: { cardWidth?: number }): SpatialTopologyV2 {
  const rectFns: Array<(gap: number) => SpatialRect> = []
  const frames: SpatialFrameTopology[] = []
  const sceneGroups = new Map<string, number[]>()
  const masters: number[] = []
  const orphans: number[] = []
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i]!
    if (node.kind === 'master' || node.laneId === 'masters') masters.push(i)
    else if (node.sceneRef) (sceneGroups.get(node.sceneRef) ?? (sceneGroups.set(node.sceneRef, []), sceneGroups.get(node.sceneRef)!)).push(i)
    else orphans.push(i)
  }
  const gap = (value: number) => Number.isFinite(value) && value > 0 ? value : 0
  const cardWidth = Number.isFinite(opts?.cardWidth) && (opts?.cardWidth ?? 0) > 0 ? opts!.cardWidth! : CARD_WIDTH
  let rowY = 0
  const rowGap = 24
  const assignRow = (indices: readonly number[]) => {
    let rowHeight = 0
    for (const index of indices) { const aspect = nodes[index]!.aspectRatio > 0 ? nodes[index]!.aspectRatio : 0.75; rowHeight = Math.max(rowHeight, Math.max(40, Math.round(cardWidth / aspect))) }
    const currentRowY = rowY
    for (let col = 0; col < indices.length; col += 1) {
      const index = indices[col]!
      const node = nodes[index]!
      const width = cardWidth
      const height = Math.max(40, Math.round(width / (node.aspectRatio > 0 ? node.aspectRatio : 0.75)))
      rectFns[index] = (gapPx) => ({ x: col * (cardWidth + gap(gapPx)), y: currentRowY, width, height })
    }
    rowY += rowHeight + rowGap
  }
  assignRow(masters)
  for (const [sceneRef, indices] of sceneGroups) {
    assignRow(indices)
    const sceneIndices = [...indices]
    frames.push({
      id: `frame:${sceneRef}`, label: sceneRef, sceneRef,
      rectAt: (gapPx) => {
        const rects = sceneIndices.map((index) => rectFns[index]!(gapPx))
        const b = boundsOf(rects)
        return { x: b.minX - FRAME_PADDING, y: b.minY - FRAME_PADDING, width: b.width + FRAME_PADDING * 2, height: b.height + FRAME_PADDING * 2 }
      },
    })
  }
  assignRow(orphans)
  return {
    count: nodes.length, nodes, frames,
    rectAt: (index, gapPx) => rectFns[index]?.(gapPx),
    boundsAt: (gapPx) => boundsOf(nodes.map((_, index) => rectFns[index]?.(gapPx)).filter((rect): rect is SpatialRect => Boolean(rect))),
  }
}

export const lanesLayoutEngine: SpatialLayoutEngine = { id: 'lanes', build: createLanesTopology }
