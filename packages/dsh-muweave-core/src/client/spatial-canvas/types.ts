import type { ReactNode } from 'react'
import type { MuweaveAgentRefV1, MuweaveOklchToneV1 } from '@yeisme/muweave-bundle/consumer'
import type { MuweaveTone, MuweaveTranslator } from '../i18n'
import type { MuweaveRpcClient } from '../rpc-client'
import type { CanvasEdge, CanvasNode, SpatialTopologyV2 } from './model'

export type SpatialLayoutMode = 'waterfall' | 'infinite'
export type SpatialLodLevel = 'detail' | 'overview'

export interface SpatialRect {
  x: number
  y: number
  width: number
  height: number
}

export interface SpatialBounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
  width: number
  height: number
}

/** Gap-independent radial masonry topology entry; supports O(1) coordinate eval for any gap. */
export interface SpatialCardTopology {
  id: string
  index: number
  /** Symmetric integer column index: 0, +1, -1, +2, -2, ... */
  col: number
  /** Signed slot index inside the column: 0 (anchor), +1/+2 (down), -1/-2 (up). */
  slotIndex: number
  /** Center Y anchor for slotIndex === 0 in this column. */
  baseCenterY: number
  /** Half height of the slotIndex === 0 card in this column. */
  halfH0: number
  /** Cumulative height of cards strictly between slot 0 edge and this card's inner edge (excl. gaps). */
  signedHeightSum: number
  width: number
  height: number
  aspectRatio: number
}

export interface DensityGeometry {
  gapPx: number
  effectiveGapPx: number
  roundnessFactor: number
  cardRadiusPx: number
  ringRadiusPx: number
  ringOffsetPx: number
  stackEdgeOffsetPx: number
  heroStartRadiusPx: number
  isMosaic: boolean
}

export interface CameraState {
  panX: number
  panY: number
  zoom: number
}

export interface SpatialCanvasItem<T = unknown> {
  id: string
  title: string
  subtitle?: string
  /** Natural width / height ratio (defaults to 0.75 vertical drama aspect). */
  aspectRatio: number
  sha256?: string
  mimeType?: string
  dominantTone?: MuweaveOklchToneV1
  /** >1 shows stacked card edge when gap >= 8px and collapses smoothly to 0 in mosaic mode. */
  stackCount?: number
  /** Optional status tone dot shown in both Detail and <55% Overview LOD (e.g. Drama readiness). */
  badgeTone?: MuweaveTone
  badgeLabel?: string
  /** First-class sanitized Agent Reference used by Copy Agent Link & @ staging. */
  agentRef: MuweaveAgentRefV1
  data: T
}

export interface SpatialBindDropTarget {
  id: string
  group: 'character' | 'scene' | 'shot' | 'compare' | 'agent'
  label: string
  subtitle?: string
  acceptRoles?: readonly ('character' | 'scene' | 'keyframe' | 'reference')[]
  maxItems?: number
}

export interface SpatialHeroDetailContext {
  close: () => void
  onNext?: () => void
  onPrev?: () => void
  mediaUrl?: string
  copyAgentLink: (mode?: 'structured' | 'uri_only') => Promise<void>
  stageToAgent: () => void
}

export interface SpatialCanvasProps<T = unknown> {
  items: readonly (SpatialCanvasItem<T> | CanvasNode<T>)[]
  rpc: MuweaveRpcClient
  t: MuweaveTranslator
  /** LocalStorage key for viewport preference persistence (never stores media tokens or secrets). */
  storageKey: string
  mode: SpatialLayoutMode
  onModeChange: (mode: SpatialLayoutMode) => void
  selectedIds: ReadonlySet<string>
  onSelectionChange: (next: ReadonlySet<string>) => void
  /** Focus item id (e.g., from @ chip reverse jump) triggering selection + mod+0 fly-to. */
  focusItemId?: string
  projectId?: string
  revision?: number
  /** Optional waterfall column count override (e.g. 2-up / 4-up compare grids). */
  waterfallColumns?: number
  initialGap?: number
  initialZoom?: number
  dropTargets?: readonly SpatialBindDropTarget[]
  onDropBind?: (items: readonly SpatialCanvasItem<T>[], target: SpatialBindDropTarget, role?: string) => Promise<void> | void
  onCopyAgentLinks?: (items: readonly SpatialCanvasItem<T>[]) => Promise<void> | void
  onStageToAgent?: (items: readonly SpatialCanvasItem<T>[]) => void
  onOpenCompare?: (items: readonly SpatialCanvasItem<T>[]) => void
  onOpenHero?: (item: SpatialCanvasItem<T>) => void
  renderCardOverlay?: (item: SpatialCanvasItem<T>, ctx: { selected: boolean; density: DensityGeometry }) => ReactNode
  renderHeroDetail?: (item: SpatialCanvasItem<T>, ctx: SpatialHeroDetailContext) => ReactNode
  extraToolbarActions?: ReactNode
  emptyLabel?: string
  engine?: import('./model').SpatialLayoutEngine
  topologyV2?: SpatialTopologyV2
  edges?: readonly CanvasEdge[]
  onBatchEstimate?: (ids: readonly string[]) => void | Promise<void>
  renderFrameHeader?: (frame: import('./model').SpatialFrameTopology) => ReactNode
  onNodeDragEnd?: (nodeId: string, nextRect: SpatialRect) => void
}
