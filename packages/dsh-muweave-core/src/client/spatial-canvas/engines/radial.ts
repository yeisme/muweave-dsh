import { buildRadialTopology, computeContentBounds, evalCardRect } from '../layout'
import type { CanvasNode, SpatialTopologyV2 } from '../model'
import type { SpatialLayoutEngine } from '../model'
import type { SpatialCardTopology } from '../types'

export function createRadialTopology<T = unknown>(nodes: readonly CanvasNode<T>[], opts?: { cardWidth?: number }): SpatialTopologyV2
export function createRadialTopology(topologies: readonly SpatialCardTopology[]): SpatialTopologyV2
export function createRadialTopology<T = unknown>(nodesOrTopologies: readonly CanvasNode<T>[] | readonly SpatialCardTopology[], opts?: { cardWidth?: number }): SpatialTopologyV2 {
  const isTopology = nodesOrTopologies.length > 0 && 'col' in nodesOrTopologies[0]!
  const cardTopologies = isTopology ? nodesOrTopologies as readonly SpatialCardTopology[] : buildRadialTopology(nodesOrTopologies as readonly CanvasNode<T>[], opts?.cardWidth)
  const nodes = isTopology ? cardTopologies.map((topology) => ({ id: topology.id })) : nodesOrTopologies as readonly CanvasNode<T>[]
  const frames: SpatialTopologyV2['frames'] = []
  return {
    count: nodes.length, nodes,
    frames,
    cardTopologies,
    rectAt: (index, gapPx) => {
      const topo = cardTopologies[index]
      return topo ? evalCardRect(topo, gapPx) : undefined
    },
    boundsAt: (gapPx) => computeContentBounds(cardTopologies, gapPx),
  }
}

export function createRadialTopologyV2<T = unknown>(nodes: readonly CanvasNode<T>[], opts?: { cardWidth?: number }): SpatialTopologyV2
export function createRadialTopologyV2(topologies: readonly SpatialCardTopology[]): SpatialTopologyV2
export function createRadialTopologyV2<T = unknown>(nodesOrTopologies: readonly CanvasNode<T>[] | readonly SpatialCardTopology[], opts?: { cardWidth?: number }): SpatialTopologyV2 {
  return createRadialTopology(nodesOrTopologies as readonly CanvasNode<T>[], opts)
}

export const radialLayoutEngine: SpatialLayoutEngine = {
  id: 'radial',
  build: createRadialTopologyV2,
}

export { buildRadialTopology, evalCardRect, computeContentBounds }
