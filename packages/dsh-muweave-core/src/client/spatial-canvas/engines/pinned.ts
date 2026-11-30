import type { CanvasNode, SpatialTopologyV2 } from '../model'
import type { SpatialLayoutEngine } from '../model'
import type { SpatialBounds, SpatialRect } from '../types'
import { lanesLayoutEngine } from './lanes'

function unionBounds(rects: readonly SpatialRect[]): SpatialBounds {
  if (!rects.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const rect of rects) { minX = Math.min(minX, rect.x); minY = Math.min(minY, rect.y); maxX = Math.max(maxX, rect.x + rect.width); maxY = Math.max(maxY, rect.y + rect.height) }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY }
}

export function createPinnedLayoutEngine(baseEngine: SpatialLayoutEngine): SpatialLayoutEngine {
  return {
    id: 'pinned',
    build: <T = unknown>(nodes: readonly CanvasNode<T>[], opts?: { cardWidth?: number }) => {
      const base = baseEngine.build(nodes, opts)
      const rectAt = (index: number, gapPx: number) => nodes[index]?.pinned ?? base.rectAt(index, gapPx)
      return {
        count: nodes.length, nodes, frames: base.frames,
        rectAt,
        boundsAt: (gapPx) => unionBounds(nodes.map((_, index) => rectAt(index, gapPx)).filter((rect): rect is SpatialRect => Boolean(rect))),
      }
    },
  }
}

export const pinnedLayoutEngine = createPinnedLayoutEngine(lanesLayoutEngine)
