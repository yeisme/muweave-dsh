import { useMemo } from 'react'
import type { CanvasEdge } from './model'
import type { SpatialIndex } from './spatial-index'

export function filterVisibleEdges(edges: readonly CanvasEdge[], idToIndex: ReadonlyMap<string, number>, index: Pick<SpatialIndex, 'getRect'>, visibleSet: ReadonlySet<number>): readonly CanvasEdge[] {
  return edges.filter((edge) => {
    const sourceIndex = idToIndex.get(edge.from)
    const targetIndex = idToIndex.get(edge.to)
    if (sourceIndex === undefined || targetIndex === undefined) return false
    if (!index.getRect(sourceIndex) || !index.getRect(targetIndex)) return false
    return visibleSet.has(sourceIndex) || visibleSet.has(targetIndex)
  })
}

export interface EdgesLayerProps {
  edges: readonly CanvasEdge[]
  idToIndex: ReadonlyMap<string, number>
  index: Pick<SpatialIndex, 'getRect'>
  visibleSet: ReadonlySet<number>
  className?: string
}

export function EdgesLayer({ edges, idToIndex, index, visibleSet, className }: EdgesLayerProps) {
  const visibleEdges = useMemo(() => filterVisibleEdges(edges, idToIndex, index, visibleSet), [edges, idToIndex, index, visibleSet])
  return (
    <svg className={className ? `mw-sc-edges ${className}` : 'mw-sc-edges'} data-spatial-edges="true" aria-hidden="true">
      {visibleEdges.map((edge) => {
        const source = index.getRect(idToIndex.get(edge.from) ?? -1)
        const target = index.getRect(idToIndex.get(edge.to) ?? -1)
        if (!source || !target) return null
        const x1 = source.x + source.width / 2
        const y1 = source.y + source.height / 2
        const x2 = target.x + target.width / 2
        const y2 = target.y + target.height / 2
        return <line key={edge.id} className="mw-sc-edge" data-edge-kind={edge.kind} data-edge-source={edge.source} x1={x1} y1={y1} x2={x2} y2={y2} />
      })}
    </svg>
  )
}
