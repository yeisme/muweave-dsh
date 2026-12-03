import { isDigestPlaceholderTone, type MuweaveAgentRefV1, type MuweaveOklchToneV1 } from '@yeisme/muweave-bundle/consumer'
import type { ProductionIndex } from '../../projections/production-index'
import { deriveImpactPreview } from '../../projections/impact'
import type { SpatialCanvasItem, SpatialBounds, SpatialCardTopology, SpatialRect } from './types'

export type CanvasMode = 'reference_wall' | 'story_flow'
export type CanvasNodeKind = 'media' | 'master' | 'shot' | 'scene_frame' | 'note'

type CanvasNodeBase<T> = Omit<SpatialCanvasItem<T>, 'agentRef'> & {
  laneId?: string
  sceneRef?: string
  shotIndex?: number
  frameId?: string
  noteText?: string
  pinned?: SpatialRect
}

export type CanvasNode<T = unknown> =
  | (CanvasNodeBase<T> & { kind: Exclude<CanvasNodeKind, 'note'>; agentRef: MuweaveAgentRefV1 })
  | (CanvasNodeBase<T> & { kind: 'note'; agentRef?: MuweaveAgentRefV1 })

export type CanvasEdgeKind = 'inherits_master' | 'first_last_frame' | 'impact' | 'relation'
export interface CanvasEdge {
  id: string
  from: string
  to: string
  kind: CanvasEdgeKind
  source: 'derived' | 'board'
  label?: string
}

export interface CanvasDocumentV1<T = unknown> {
  v: 1
  mode: CanvasMode
  nodes: readonly CanvasNode<T>[]
  edges: readonly CanvasEdge[]
  revision?: string
}

export type ClusterBy = 'none' | 'hue' | 'score' | 'character'

export interface SpatialFrameTopology {
  id: string
  label: string
  sceneRef?: string
  rectAt: (gapPx: number) => SpatialRect
}

export interface SpatialTopologyV2 {
  readonly count: number
  readonly nodes?: readonly { id: string }[]
  readonly frames?: readonly SpatialFrameTopology[]
  readonly rectAt: (index: number, gapPx: number) => SpatialRect | undefined
  readonly boundsAt: (gapPx: number) => SpatialBounds
  readonly cardTopologies?: readonly SpatialCardTopology[]
}

export interface SpatialLayoutEngine {
  readonly id: 'radial' | 'lanes' | 'pinned'
  build: <T = unknown>(nodes: readonly CanvasNode<T>[], opts?: { cardWidth?: number }) => SpatialTopologyV2
}

export function normalizeCanvasNode<T>(node: CanvasNode<T> | SpatialCanvasItem<T>): CanvasNode<T> {
  const candidate = node as CanvasNode<T>
  const kind = candidate.kind ?? 'media'
  const aspectRatio = Number.isFinite(node.aspectRatio) && node.aspectRatio > 0 ? node.aspectRatio : 0.75
  const normalized = {
    ...node,
    kind,
    aspectRatio,
    ...(candidate.agentRef ? { agentRef: candidate.agentRef } : {}),
  } as CanvasNode<T>
  return normalized
}

function edgeKey(edge: CanvasEdge): string {
  return `${edge.from}\u0000${edge.to}\u0000${edge.kind}`
}

export function deriveCanvasEdges(
  index: ProductionIndex,
  boardEdges: readonly CanvasEdge[],
  opts?: { selectedMasterRefs?: ReadonlySet<string> },
): readonly CanvasEdge[] {
  const nodeIds = new Set<string>()
  for (const shot of index.shotsInOrder) nodeIds.add(`shot:${shot.shotRef}`)
  for (const asset of index.assets) nodeIds.add(`master:${asset.assetRef}`)
  const result: CanvasEdge[] = []
  const seen = new Set<string>()
  const add = (edge: CanvasEdge, requireNodes = true) => {
    if (requireNodes && (!nodeIds.has(edge.from) || !nodeIds.has(edge.to))) return
    const key = edgeKey(edge)
    if (seen.has(key)) return
    seen.add(key)
    result.push(edge)
  }
  const assetsByRef = new Map(index.assets.map((asset) => [asset.assetRef, asset]))
  for (const shot of index.shotsInOrder) {
    for (const assetRef of shot.masterRefs) {
      if (assetsByRef.has(assetRef)) add({ id: `inherits:${shot.shotRef}:${assetRef}`, from: `shot:${shot.shotRef}`, to: `master:${assetRef}`, kind: 'inherits_master', source: 'derived' })
    }
  }
  for (const asset of index.assets) {
    for (const shotRef of asset.shotRefs) {
      if (nodeIds.has(`shot:${shotRef}`)) add({ id: `inherits:${shotRef}:${asset.assetRef}`, from: `shot:${shotRef}`, to: `master:${asset.assetRef}`, kind: 'inherits_master', source: 'derived' })
    }
  }
  const byScene = new Map<string, typeof index.shotsInOrder[number][]>();
  for (const shot of index.shotsInOrder) if (shot.sceneRef) (byScene.get(shot.sceneRef) ?? (byScene.set(shot.sceneRef, []), byScene.get(shot.sceneRef)!)).push(shot)
  for (const shots of byScene.values()) {
    shots.sort((a, b) => a.index - b.index || a.shotRef.localeCompare(b.shotRef))
    for (let i = 1; i < shots.length; i += 1) add({ id: `adjacent:${shots[i - 1]!.shotRef}:${shots[i]!.shotRef}`, from: `shot:${shots[i - 1]!.shotRef}`, to: `shot:${shots[i]!.shotRef}`, kind: 'first_last_frame', source: 'derived' })
  }
  if (opts?.selectedMasterRefs?.size) {
    for (const assetRef of opts.selectedMasterRefs) {
      const preview = deriveImpactPreview(index, { kind: 'master_asset', assetRef })
      for (const affected of preview.affected.shots) add({ id: `impact:${assetRef}:${affected.shotRef}`, from: `master:${assetRef}`, to: `shot:${affected.shotRef}`, kind: 'impact', source: 'derived' })
    }
  }
  for (const edge of boardEdges) add({ ...edge, kind: 'relation', source: 'board' }, false)
  return result
}

export type { MuweaveOklchToneV1 }
export { isDigestPlaceholderTone }
