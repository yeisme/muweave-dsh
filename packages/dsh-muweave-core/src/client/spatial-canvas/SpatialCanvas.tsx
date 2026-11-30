import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { isEditableTarget, keyBinding, matchKey } from '../keymap'
import { usePrefersReducedMotion } from '../motion'
import { useOptionalMuweaveSurface } from '../surface'
import { EmptyState, Icon, IconButton, Segmented } from '../ui'
import { copyAgentLinks, stageAgentRefsToFloatingAgent, type AgentLinkCopyMode } from './agent-export'
import { BindTargetDock, SpatialSelectionBar } from './bind-dock'
import {
  SPATIAL_ZOOM_DEFAULT,
  SPATIAL_ZOOM_MAX,
  SPATIAL_ZOOM_MIN,
  adjustCameraForGapChange,
  applyRubberBandPan,
  clampPanToBounds,
  clampZoom,
  computeModZeroTarget,
  createCenteredCamera,
  needsCameraRebound,
  screenToWorld,
  stepCriticallyDamped,
  viewportToWorldBounds,
  zoomAtFocalPoint,
} from './camera'
import {
  SPATIAL_GAP_DEFAULT,
  SPATIAL_GAP_MAX,
  SPATIAL_GAP_MIN,
  clampGapPx,
  computeDensityMetrics,
  pxToRem,
  resolveSafeOklchTone,
} from './density'
import {
  HeroZoomPortal,
  computeUnclippedHeroRect,
  type HeroOriginProjection,
} from './hero-zoom'
import {
  SPATIAL_CARD_BASE_WIDTH,
  buildRadialTopology,
  clampAspectRatio,
  computeContentBounds,
  computeSelectionBounds,
  evalCardRect,
} from './layout'
import { computeViewportOverscanPx, resolveLodLevel } from './lod'
import { getSharedSpatialMediaQueue } from './media-queue'
import { OverviewCanvas } from './OverviewCanvas'
import { EdgesLayer } from './edges-layer'
import { radialLayoutEngine } from './engines/radial'
import { normalizeCanvasNode, type CanvasNode, type SpatialTopologyV2 } from './model'
import { SpatialIndex } from './spatial-index'
import type {
  CameraState,
  SpatialBindDropTarget,
  SpatialCanvasItem,
  SpatialCanvasProps,
  SpatialLayoutMode,
  SpatialLodLevel,
  SpatialRect,
} from './types'

interface StoredViewportPref {
  gap?: number
  zoom?: number
  panX?: number
  panY?: number
}

function readStoredViewport(storageKey: string): StoredViewportPref {
  try {
    const raw = globalThis.localStorage?.getItem(storageKey)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const out: StoredViewportPref = {}
    if (typeof parsed.gap === 'number' && Number.isFinite(parsed.gap)) out.gap = clampGapPx(parsed.gap)
    if (typeof parsed.zoom === 'number' && Number.isFinite(parsed.zoom)) out.zoom = clampZoom(parsed.zoom)
    if (typeof parsed.panX === 'number' && Number.isFinite(parsed.panX)) out.panX = parsed.panX
    if (typeof parsed.panY === 'number' && Number.isFinite(parsed.panY)) out.panY = parsed.panY
    return out
  } catch {
    return {}
  }
}

function writeStoredViewport(storageKey: string, pref: StoredViewportPref): void {
  try {
    globalThis.localStorage?.setItem(storageKey, JSON.stringify(pref))
  } catch {
    // Storage may be disabled in private mode; ignore gracefully.
  }
}

interface MarqueeDraft {
  startX: number
  startY: number
  curX: number
  curY: number
  baseSelection: ReadonlySet<string>
}

interface DragBindDraft {
  pointerId: number
  startX: number
  startY: number
  curX: number
  curY: number
  active: boolean
  itemIds: string[]
  hoveredTargetId: string | null
}

interface NodeDragDraft {
  pointerId: number
  nodeId: string
  index: number
  startX: number
  startY: number
  moved: boolean
}

interface PanDragDraft {
  pointerId: number
  startX: number
  startY: number
  rawPanX: number
  rawPanY: number
  moved: boolean
}

interface CopyFeedbackState {
  kind: 'copied' | 'fallback' | 'error'
  message: string
  text?: string
}

function escapeAttrValue(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value)
  }
  return value.replace(/["\\]/g, '\\$&')
}

function rectFromPoints(x1: number, y1: number, x2: number, y2: number): SpatialRect {
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  }
}

function findDropTargetAtPoint(
  root: HTMLElement | null,
  clientX: number,
  clientY: number,
): string | null {
  if (typeof document !== 'undefined' && typeof document.elementsFromPoint === 'function') {
    const els = document.elementsFromPoint(clientX, clientY)
    for (const el of els) {
      const slot = el.closest?.<HTMLElement>('[data-bind-target-id]')
      if (slot && !slot.hasAttribute('disabled')) {
        return slot.dataset.bindTargetId ?? null
      }
    }
  }
  if (!root) return null
  for (const slot of root.querySelectorAll<HTMLElement>('[data-bind-target-id]')) {
    if (slot.hasAttribute('disabled')) continue
    const r = slot.getBoundingClientRect()
    if (r.width > 0 && r.height > 0 && clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
      return slot.dataset.bindTargetId ?? null
    }
  }
  return null
}

/**
 * Reusable Refto-style Spatial Reference Canvas supporting both `waterfall` and `infinite`
 * modes, single-slider `gap <-> radius` geometry, `<55%` Canvas2D Overview LOD, soft rubber-band
 * camera rebound, `mod+0` dual-semantic reset, unclipped top-level Portal Hero Zoom, drag-to-bind
 * Dock with keyboard parity, and fail-closed Agent Reference export (`Copy link for agents` & `@`).
 */
export function SpatialCanvas<T = unknown>({
  items: rawItems,
  rpc,
  t,
  storageKey,
  mode,
  onModeChange,
  selectedIds,
  onSelectionChange,
  focusItemId,
  projectId,
  revision,
  waterfallColumns,
  initialGap,
  initialZoom,
  dropTargets = [],
  onDropBind,
  onCopyAgentLinks,
  onStageToAgent,
  onOpenCompare,
  onOpenHero,
  renderCardOverlay,
  renderHeroDetail,
  extraToolbarActions,
  emptyLabel,
  engine,
  topologyV2: providedTopologyV2,
  edges = [],
  onBatchEstimate,
  renderFrameHeader,
  onNodeDragEnd,
}: SpatialCanvasProps<T>) {
  const items = rawItems as readonly SpatialCanvasItem<T>[]
  const isEn = t('langCode') === 'en'
  const surface = useOptionalMuweaveSurface()
  const reducedMotion = usePrefersReducedMotion()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const fallbackTextareaRef = useRef<HTMLTextAreaElement | null>(null)

  const stored = useMemo(() => readStoredViewport(storageKey), [storageKey])
  const [gapPx, setGapPxState] = useState<number>(() =>
    clampGapPx(initialGap ?? stored.gap ?? SPATIAL_GAP_DEFAULT),
  )
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>({
    width: 1280,
    height: 720,
  })
  const [camera, setCamera] = useState<CameraState>(() => ({
    panX: stored.panX ?? 640,
    panY: stored.panY ?? 360,
    zoom: clampZoom(initialZoom ?? stored.zoom ?? SPATIAL_ZOOM_DEFAULT),
  }))
  const [lodLevel, setLodLevel] = useState<SpatialLodLevel>(() =>
    resolveLodLevel(clampZoom(initialZoom ?? stored.zoom ?? SPATIAL_ZOOM_DEFAULT)),
  )
  const [heroItemId, setHeroItemId] = useState<string | null>(null)
  const [heroOrigin, setHeroOrigin] = useState<HeroOriginProjection | null>(null)
  const [heroRestoreEl, setHeroRestoreEl] = useState<HTMLElement | null>(null)
  const [marquee, setMarquee] = useState<MarqueeDraft | null>(null)
  const [dragBind, setDragBind] = useState<DragBindDraft | null>(null)
  const [nodeDrag, setNodeDrag] = useState<NodeDragDraft | null>(null)
  const [copyFeedback, setCopyFeedback] = useState<CopyFeedbackState | null>(null)
  const [isPanning, setIsPanning] = useState(false)
  const [spacePressed, setSpacePressed] = useState(false)

  const cameraRef = useRef(camera)
  cameraRef.current = camera
  const gapRef = useRef(gapPx)
  gapRef.current = gapPx
  const modeRef = useRef(mode)
  modeRef.current = mode
  const selectedIdsRef = useRef(selectedIds)
  selectedIdsRef.current = selectedIds
  const viewportSizeRef = useRef(viewportSize)
  viewportSizeRef.current = viewportSize
  const spaceDownRef = useRef(false)
  const panDragRef = useRef<PanDragDraft | null>(null)
  const wheelReboundTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const animRafRef = useRef<number | undefined>(undefined)
  const animStateRef = useRef<{
    target: CameraState
    vx: number
    vy: number
    vz: number
    lastTs: number
  } | null>(null)
  const didAutoCenterRef = useRef(stored.panX !== undefined && stored.panY !== undefined)

  // Layout topology & spatial index
  const topology = useMemo(() => buildRadialTopology(items, SPATIAL_CARD_BASE_WIDTH), [items])
  const topologyV2 = useMemo<SpatialTopologyV2>(() => {
    if (providedTopologyV2) return providedTopologyV2
    const nodes = items.map((item) => normalizeCanvasNode(item as SpatialCanvasItem<T> & Partial<CanvasNode<T>>))
    return (engine ?? radialLayoutEngine).build(nodes, { cardWidth: SPATIAL_CARD_BASE_WIDTH })
  }, [engine, items, providedTopologyV2])
  const topoById = useMemo(() => {
    const map = new Map<string, number>()
    for (let i = 0; i < topology.length; i += 1) {
      map.set(topology[i]!.id, i)
    }
    return map
  }, [topology])
  const spatialIndex = useMemo(() => new SpatialIndex(topologyV2, gapPx), [gapPx, topologyV2])
  const contentBounds = useMemo(() => topologyV2.boundsAt(gapPx), [gapPx, topologyV2])
  const contentBoundsRef = useRef(contentBounds)
  contentBoundsRef.current = contentBounds
  const hasItems = items.length > 0
  const density = useMemo(
    () => computeDensityMetrics(gapPx, mode === 'infinite' ? camera.zoom : 1),
    [gapPx, mode, camera.zoom],
  )

  // Shared microtask-batched media queue
  const mediaQueue = useMemo(() => getSharedSpatialMediaQueue(rpc), [rpc])
  const [mediaVersion, setMediaVersion] = useState(() => mediaQueue.getVersion())
  useEffect(() => mediaQueue.subscribe(() => setMediaVersion(mediaQueue.getVersion())), [mediaQueue])

  // Persist viewport preference (never tokens or secrets)
  useEffect(() => {
    const timer = setTimeout(() => {
      writeStoredViewport(storageKey, {
        gap: gapPx,
        zoom: Number(camera.zoom.toFixed(4)),
        panX: Math.round(camera.panX),
        panY: Math.round(camera.panY),
      })
    }, 180)
    return () => clearTimeout(timer)
  }, [camera.panX, camera.panY, camera.zoom, gapPx, storageKey])

  // Viewport measurement
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return undefined
    const measure = () => {
      const rect = el.getBoundingClientRect()
      const w = rect.width > 0 ? rect.width : el.clientWidth
      const h = rect.height > 0 ? rect.height : el.clientHeight
      if (w > 0 && h > 0) {
        setViewportSize((prev) => (Math.abs(prev.width - w) < 1 && Math.abs(prev.height - h) < 1 ? prev : { width: w, height: h }))
        if (!didAutoCenterRef.current) {
          didAutoCenterRef.current = true
          const bounds = contentBoundsRef.current
          if (bounds.width > 0 && bounds.height > 0 && bounds.minX >= 0 && bounds.minY >= 0) {
            setCamera((prev) => ({
              panX: 36 - bounds.minX * prev.zoom,
              panY: 36 - bounds.minY * prev.zoom,
              zoom: prev.zoom,
            }))
          } else {
            setCamera((prev) => createCenteredCamera(w, h, prev.zoom))
          }
        }
      }
    }
    measure()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : undefined
    ro?.observe(el)
    window.addEventListener('resize', measure)
    return () => {
      ro?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [mode, hasItems])

  const cancelCameraAnimation = useCallback(() => {
    if (animRafRef.current !== undefined && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(animRafRef.current)
    }
    animRafRef.current = undefined
    animStateRef.current = null
  }, [])

  const animateCameraTo = useCallback(
    (target: CameraState, options?: { immediate?: boolean }) => {
      cancelCameraAnimation()
      const clampedTarget: CameraState = {
        panX: target.panX,
        panY: target.panY,
        zoom: clampZoom(target.zoom),
      }
      if (options?.immediate || reducedMotion || typeof requestAnimationFrame !== 'function') {
        cameraRef.current = clampedTarget
        setCamera(clampedTarget)
        setLodLevel(resolveLodLevel(clampedTarget.zoom))
        return
      }
      // Programmatic transitions (mod+0 / focus) deterministically switch LOD to destination level.
      setLodLevel(resolveLodLevel(clampedTarget.zoom))
      animStateRef.current = {
        target: clampedTarget,
        vx: 0,
        vy: 0,
        vz: 0,
        lastTs: typeof performance !== 'undefined' ? performance.now() : Date.now(),
      }
      const tick = (now: number) => {
        const anim = animStateRef.current
        if (!anim) return
        const dt = (now - anim.lastTs) / 1000
        anim.lastTs = now
        const cur = cameraRef.current
        const sx = stepCriticallyDamped(cur.panX, anim.target.panX, anim.vx, dt, 22)
        const sy = stepCriticallyDamped(cur.panY, anim.target.panY, anim.vy, dt, 22)
        const sz = stepCriticallyDamped(cur.zoom * 1000, anim.target.zoom * 1000, anim.vz, dt, 22)
        anim.vx = sx.velocity
        anim.vy = sy.velocity
        anim.vz = sz.velocity
        const next: CameraState = {
          panX: sx.value,
          panY: sy.value,
          zoom: clampZoom(sz.value / 1000),
        }
        cameraRef.current = next
        setCamera(next)
        setLodLevel(resolveLodLevel(next.zoom))
        if (sx.settled && sy.settled && sz.settled) {
          animStateRef.current = null
          animRafRef.current = undefined
        } else {
          animRafRef.current = requestAnimationFrame(tick)
        }
      }
      animRafRef.current = requestAnimationFrame(tick)
    },
    [cancelCameraAnimation, reducedMotion],
  )

  useEffect(() => {
    return () => {
      cancelCameraAnimation()
      if (wheelReboundTimerRef.current !== undefined) clearTimeout(wheelReboundTimerRef.current)
    }
  }, [cancelCameraAnimation])

  const triggerSpringReboundIfNeeded = useCallback(() => {
    const cur = cameraRef.current
    const { width, height } = viewportSizeRef.current
    if (needsCameraRebound(cur, contentBounds, width, height)) {
      const target = clampPanToBounds(cur, contentBounds, width, height)
      animateCameraTo(target)
    }
  }, [animateCameraTo, contentBounds])

  /** Focal-point invariant gap update so dragging the slider or Shift+pinch never jumps the center card. */
  const setGapWithAnchor = useCallback(
    (nextGapRaw: number) => {
      const nextGap = clampGapPx(nextGapRaw)
      const prevGap = gapRef.current
      if (Math.abs(nextGap - prevGap) < 1e-4) return
      if (modeRef.current === 'infinite' && topology.length > 0) {
        const cur = cameraRef.current
        const { width, height } = viewportSizeRef.current
        const centerWorld = screenToWorld(cur, width / 2, height / 2)
        const hitIdx = spatialIndex.queryPoint(centerWorld.x, centerWorld.y)
        if (hitIdx !== undefined) {
          const beforeRect = topologyV2.rectAt(hitIdx, prevGap) ?? evalCardRect(topology[hitIdx]!, prevGap)
          const afterRect = topologyV2.rectAt(hitIdx, nextGap) ?? evalCardRect(topology[hitIdx]!, nextGap)
          const adjusted = adjustCameraForGapChange(cur, beforeRect, afterRect)
          cameraRef.current = adjusted
          setCamera(adjusted)
        }
      }
      gapRef.current = nextGap
      setGapPxState(nextGap)
    },
    [spatialIndex, topology, topologyV2],
  )

  /** Dual-semantic `mod+0` reset: selected -> fly to selection bbox; none -> fly to origin (0,0) zoom=1. */
  const runModZeroReset = useCallback(
    (overrideSelectedIds?: ReadonlySet<string>) => {
      const activeSel = overrideSelectedIds ?? selectedIdsRef.current
      const { width, height } = viewportSizeRef.current
      let selBounds: ReturnType<typeof computeSelectionBounds>
      const selectedRects = Array.from(activeSel).map((id) => { const idx = topoById.get(id); return idx === undefined ? undefined : spatialIndex.getRect(idx) }).filter((rect): rect is SpatialRect => Boolean(rect))
      if (selectedRects.length) {
        const minX = Math.min(...selectedRects.map((rect) => rect.x)); const minY = Math.min(...selectedRects.map((rect) => rect.y)); const maxX = Math.max(...selectedRects.map((rect) => rect.x + rect.width)); const maxY = Math.max(...selectedRects.map((rect) => rect.y + rect.height)); selBounds = { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY }
      } else selBounds = computeSelectionBounds(topology, activeSel, gapRef.current)
      const target = computeModZeroTarget({
        viewportWidth: width,
        viewportHeight: height,
        selectedBounds: selBounds,
        selectedCount: activeSel.size,
      })
      animateCameraTo(target)
    },
    [animateCameraTo, spatialIndex, topoById, topology],
  )

  // Reverse focus from @ chip / Workbench jump
  const lastFocusedRef = useRef<string | undefined>(undefined)
  const [focusHighlightId, setFocusHighlightId] = useState<string | null>(null)
  useEffect(() => {
    if (!focusItemId) {
      lastFocusedRef.current = undefined
      setFocusHighlightId(null)
      return
    }
    if (focusItemId === lastFocusedRef.current) return
    if (!topoById.has(focusItemId)) return
    lastFocusedRef.current = focusItemId
    setFocusHighlightId(focusItemId)
    const nextSel = new Set([focusItemId])
    onSelectionChange(nextSel)
    if (mode === 'infinite') {
      runModZeroReset(nextSel)
    } else {
      const cardEl = rootRef.current?.querySelector<HTMLElement>(`[data-spatial-card-id="${escapeAttrValue(focusItemId)}"]`)
      cardEl?.scrollIntoView?.({ block: 'center', behavior: reducedMotion ? 'auto' : 'smooth' })
    }
  }, [focusItemId, mode, onSelectionChange, reducedMotion, runModZeroReset, topoById])

  // Keyboard shortcuts: mod+0, shift+i, Space pan, Escape clear selection
  useEffect(() => {
    const resetBinding = keyBinding('spatial-reset')
    const toggleBinding = keyBinding('spatial-toggle-infinite')

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.isComposing) return
      if (ev.key === ' ' && !isEditableTarget(ev.target) && !heroItemId) {
        spaceDownRef.current = true
        setSpacePressed(true)
      }
      if (resetBinding && matchKey(ev, resetBinding)) {
        ev.preventDefault()
        if (modeRef.current === 'infinite') {
          runModZeroReset()
        } else if (selectedIdsRef.current.size > 0) {
          const first = Array.from(selectedIdsRef.current)[0]
          if (first) {
            const el = rootRef.current?.querySelector<HTMLElement>(`[data-spatial-card-id="${escapeAttrValue(first)}"]`)
            el?.scrollIntoView?.({ block: 'center', behavior: reducedMotion ? 'auto' : 'smooth' })
          }
        }
        return
      }
      if (toggleBinding && !isEditableTarget(ev.target) && matchKey(ev, toggleBinding)) {
        ev.preventDefault()
        onModeChange(modeRef.current === 'infinite' ? 'waterfall' : 'infinite')
        return
      }
      if (ev.key === 'Escape' && !heroItemId) {
        if (copyFeedback) {
          setCopyFeedback(null)
          return
        }
        if (selectedIdsRef.current.size > 0) {
          onSelectionChange(new Set())
        }
      }
    }

    const onKeyUp = (ev: KeyboardEvent) => {
      if (ev.key === ' ') {
        spaceDownRef.current = false
        setSpacePressed(false)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [copyFeedback, heroItemId, onModeChange, onSelectionChange, reducedMotion, runModZeroReset])

  // Non-passive wheel gesture handler: Shift+pinch / Meta+wheel -> gap; Ctrl+wheel -> zoom; plain -> pan
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return undefined

    const onWheel = (ev: WheelEvent) => {
      // Shift+pinch (ctrlKey && shiftKey) or Cmd/Meta+wheel adjusts gap in BOTH waterfall & infinite modes
      if ((ev.ctrlKey && ev.shiftKey) || ev.metaKey) {
        ev.preventDefault()
        const rawDelta = Math.abs(ev.deltaY) >= Math.abs(ev.deltaX) ? ev.deltaY : ev.deltaX
        const step = -rawDelta * 0.12
        setGapWithAnchor(gapRef.current + step)
        return
      }

      if (modeRef.current !== 'infinite') return

      // Pinch / Ctrl+wheel zooms around cursor focal point
      if (ev.ctrlKey && !ev.shiftKey) {
        ev.preventDefault()
        cancelCameraAnimation()
        const rect = el.getBoundingClientRect()
        const focalX = ev.clientX - rect.left
        const focalY = ev.clientY - rect.top
        const cur = cameraRef.current
        const factor = Math.exp(-ev.deltaY * 0.0045)
        const nextCam = zoomAtFocalPoint(cur, cur.zoom * factor, focalX, focalY)
        cameraRef.current = nextCam
        setCamera(nextCam)
        setLodLevel((prev) => resolveLodLevel(nextCam.zoom, prev, { inGesture: true }))
        if (wheelReboundTimerRef.current !== undefined) clearTimeout(wheelReboundTimerRef.current)
        wheelReboundTimerRef.current = setTimeout(() => {
          wheelReboundTimerRef.current = undefined
          triggerSpringReboundIfNeeded()
        }, 120)
        return
      }

      // Two-finger trackpad pan with soft rubber-band overscroll
      ev.preventDefault()
      cancelCameraAnimation()
      const cur = cameraRef.current
      const { width, height } = viewportSizeRef.current
      const rawNext: CameraState = {
        panX: cur.panX - ev.deltaX,
        panY: cur.panY - ev.deltaY,
        zoom: cur.zoom,
      }
      const nextCam = applyRubberBandPan(rawNext, contentBounds, width, height)
      cameraRef.current = nextCam
      setCamera(nextCam)
      if (wheelReboundTimerRef.current !== undefined) clearTimeout(wheelReboundTimerRef.current)
      wheelReboundTimerRef.current = setTimeout(() => {
        wheelReboundTimerRef.current = undefined
        triggerSpringReboundIfNeeded()
      }, 120)
    }

    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [cancelCameraAnimation, contentBounds, setGapWithAnchor, triggerSpringReboundIfNeeded])

  // Visible indices in Detail LOD (virtualized!)
  const visibleIndices = useMemo(() => {
    if (mode !== 'infinite' || lodLevel !== 'detail') return []
    const bounds = viewportToWorldBounds(camera, viewportSize.width, viewportSize.height)
    const overscan = computeViewportOverscanPx(SPATIAL_CARD_BASE_WIDTH, camera.zoom)
    return spatialIndex.queryViewport(bounds, overscan)
  }, [camera, lodLevel, mode, spatialIndex, viewportSize.height, viewportSize.width])

  // Microtask-batch media URLs for visible cards (detail infinite or waterfall)
  useEffect(() => {
    const visibleDigests = new Set<string>()
    if (mode === 'infinite' && lodLevel === 'detail') {
      for (let i = 0; i < visibleIndices.length; i += 1) {
        const item = items[visibleIndices[i]!]
        if (item?.sha256) {
          visibleDigests.add(item.sha256)
          void mediaQueue.requestUrl(item.sha256, item.mimeType ?? 'image/png')
        }
      }
      mediaQueue.setVisibleDigests(visibleDigests)
    } else if (mode === 'waterfall') {
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i]
        if (item?.sha256) {
          visibleDigests.add(item.sha256)
          void mediaQueue.requestUrl(item.sha256, item.mimeType ?? 'image/png')
        }
      }
      mediaQueue.setVisibleDigests(visibleDigests)
    }
  }, [items, lodLevel, mediaQueue, mode, visibleIndices])

  // Selection helpers
  const selectedItems = useMemo(() => {
    if (selectedIds.size === 0) return [] as SpatialCanvasItem<T>[]
    return items.filter((it) => selectedIds.has(it.id) && Boolean(it.agentRef))
  }, [items, selectedIds])

  const selectItem = useCallback(
    (itemId: string, additive: boolean) => {
      if (additive) {
        const next = new Set(selectedIdsRef.current)
        if (next.has(itemId)) next.delete(itemId)
        else next.add(itemId)
        onSelectionChange(next)
      } else {
        onSelectionChange(new Set([itemId]))
      }
    },
    [onSelectionChange],
  )

  // Open Hero Zoom with unclipped screen rect
  const openHeroForIndex = useCallback(
    (itemIndex: number, sourceEl?: HTMLElement | null) => {
      const item = items[itemIndex]
      if (!item) return
      let originRect: SpatialRect
      if (modeRef.current === 'infinite') {
        const worldRect = spatialIndex.getRect(itemIndex) ?? evalCardRect(topology[itemIndex]!, gapRef.current)
        const vpRect = viewportRef.current?.getBoundingClientRect() ?? { left: 0, top: 0 }
        originRect = computeUnclippedHeroRect(worldRect, vpRect, cameraRef.current)
      } else if (sourceEl) {
        const b = sourceEl.getBoundingClientRect()
        originRect = { x: b.left, y: b.top, width: b.width || 220, height: b.height || 293 }
      } else {
        originRect = { x: 240, y: 120, width: 220, height: 293 }
      }
      setHeroRestoreEl(sourceEl ?? (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null))
      setHeroOrigin({ rect: originRect, startRadiusPx: density.heroStartRadiusPx })
      setHeroItemId(item.id)
      onOpenHero?.(item)
    },
    [density.heroStartRadiusPx, items, onOpenHero, spatialIndex, topology],
  )

  const heroIndex = useMemo(() => (heroItemId ? topoById.get(heroItemId) ?? -1 : -1), [heroItemId, topoById])
  const heroItem = heroIndex >= 0 ? items[heroIndex] ?? null : null

  // Ensure Hero Zoom always requests the active item's media URL (including Overview hits or ←/→ offscreen steps)
  useEffect(() => {
    if (!heroItem?.sha256) return
    if (!mediaQueue.getUrlSync(heroItem.sha256)) {
      void mediaQueue.requestUrl(heroItem.sha256, heroItem.mimeType ?? 'image/png')
    }
  }, [heroItem?.mimeType, heroItem?.sha256, mediaQueue])

  const stepHero = useCallback(
    (delta: number) => {
      if (heroIndex < 0) return
      const nextIdx = heroIndex + delta
      if (nextIdx < 0 || nextIdx >= items.length) return
      const nextItem = items[nextIdx]!
      if (modeRef.current === 'infinite') {
        const worldRect = spatialIndex.getRect(nextIdx) ?? evalCardRect(topology[nextIdx]!, gapRef.current)
        const vpRect = viewportRef.current?.getBoundingClientRect() ?? { left: 0, top: 0 }
        setHeroOrigin({
          rect: computeUnclippedHeroRect(worldRect, vpRect, cameraRef.current),
          startRadiusPx: density.heroStartRadiusPx,
        })
      }
      setHeroItemId(nextItem.id)
      onSelectionChange(new Set([nextItem.id]))
    },
    [density.heroStartRadiusPx, heroIndex, items, onSelectionChange, spatialIndex, topology],
  )

  // Copy Agent Links & Stage to Agent actions
  const handleCopyAgentLinks = useCallback(
    async (targetItems: readonly SpatialCanvasItem<T>[], copyMode: AgentLinkCopyMode = 'structured') => {
      const refs = targetItems
        .map((it) => it.agentRef)
        .filter((ref): ref is NonNullable<SpatialCanvasItem<T>['agentRef']> => Boolean(ref))
      if (refs.length === 0) return
      const res = await copyAgentLinks(
        refs,
        { mode: copyMode, projectId, revision },
      )
      if (!res.ok) {
        setCopyFeedback({
          kind: 'error',
          message: isEn ? `Redaction guard blocked copy: ${res.reason}` : `脱敏守卫已拦截复制：${res.reason}`,
        })
        return
      }
      if (onCopyAgentLinks && copyMode === 'structured') {
        await onCopyAgentLinks(targetItems)
      }
      if (res.fallbackRequired) {
        setCopyFeedback({
          kind: 'fallback',
          message: isEn
            ? `Clipboard unavailable — select and copy ${res.includedCount} agent link(s) below:`
            : `剪贴板不可用，请直接全选复制下方 ${res.includedCount} 条 Agent 链接：`,
          text: res.text,
        })
        return
      }
      setCopyFeedback({
        kind: 'copied',
        message: isEn
          ? `Copied ${res.includedCount} ${copyMode === 'uri_only' ? 'URI(s)' : 'agent link(s)'}${res.truncatedCount > 0 ? ` (${res.truncatedCount} truncated)` : ''}`
          : `已复制 ${res.includedCount} 条${copyMode === 'uri_only' ? ' URI' : ' Agent 链接'}${res.truncatedCount > 0 ? `（截断 ${res.truncatedCount} 条）` : ''}`,
      })
    },
    [isEn, onCopyAgentLinks, projectId, revision],
  )

  useEffect(() => {
    if (copyFeedback?.kind === 'fallback') {
      fallbackTextareaRef.current?.focus()
      fallbackTextareaRef.current?.select()
    }
    if (copyFeedback?.kind === 'copied') {
      const timer = setTimeout(() => setCopyFeedback(null), 2600)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [copyFeedback])

  const handleStageToAgent = useCallback(
    (targetItems: readonly SpatialCanvasItem<T>[]) => {
      const refItems = targetItems.filter((it) => Boolean(it.agentRef))
      if (refItems.length === 0) return
      if (onStageToAgent) {
        onStageToAgent(refItems)
      } else if (surface) {
        const refs = refItems.map((it) => it.agentRef)
        const modeTag = engine?.id === 'lanes' || engine?.id === 'pinned' ? 'story_flow' : 'reference_wall'
        surface.stageRefs(refs, {
          header: `MuWeave 画布选区（${refs.length} 项 · ${modeTag}）`,
        })
      } else {
        stageAgentRefsToFloatingAgent(
          refItems.map((it) => it.agentRef),
          { lang: isEn ? 'en' : 'zh' },
        )
      }
    },
    [engine?.id, isEn, onStageToAgent, surface],
  )

  const handleBindToTarget = useCallback(
    async (targetItems: readonly SpatialCanvasItem<T>[], target: SpatialBindDropTarget, role?: string) => {
      if (targetItems.length === 0) return
      if (target.group === 'agent') {
        handleStageToAgent(targetItems)
        return
      }
      if (target.group === 'compare' && onOpenCompare) {
        onOpenCompare(targetItems.slice(0, 4))
        return
      }
      await onDropBind?.(targetItems, target, role)
    },
    [handleStageToAgent, onDropBind, onOpenCompare],
  )

  // Blank canvas pointer down -> Shift+drag marquee OR pan drag
  const handleViewportPointerDown = (ev: ReactPointerEvent<HTMLDivElement>) => {
    if (ev.button !== 0) return
    const targetEl = ev.target instanceof Element ? ev.target : null
    const isCard = Boolean(targetEl?.closest('[data-spatial-card-id]'))
    const isInteractiveUi = Boolean(
      targetEl?.closest('button, input, textarea, [data-spatial-bind-dock], [data-spatial-selection-bar]'),
    )
    if (isInteractiveUi) return
    if (isCard && !spaceDownRef.current) return

    const vp = viewportRef.current
    if (!vp) return
    const rect = vp.getBoundingClientRect()
    const lx = ev.clientX - rect.left
    const ly = ev.clientY - rect.top

    if (ev.shiftKey && mode === 'infinite') {
      ev.preventDefault()
      setMarquee({
        startX: lx,
        startY: ly,
        curX: lx,
        curY: ly,
        baseSelection: new Set(selectedIdsRef.current),
      })
      return
    }

    if (mode === 'infinite') {
      ev.preventDefault()
      cancelCameraAnimation()
      panDragRef.current = {
        pointerId: ev.pointerId,
        startX: ev.clientX,
        startY: ev.clientY,
        rawPanX: cameraRef.current.panX,
        rawPanY: cameraRef.current.panY,
        moved: false,
      }
      setIsPanning(true)
    }
  }

  // Card pointer down -> initiate potential drag-to-bind (>6px threshold)
  const handleCardPointerDown = (itemId: string, ev: ReactPointerEvent<HTMLElement>) => {
    if (ev.button !== 0 || spaceDownRef.current) return
    const targetEl = ev.target instanceof Element ? ev.target : null
    if (targetEl?.closest('button, input, a')) return
    const itemIndex = topoById.get(itemId)
    const itemNode = itemIndex === undefined ? undefined : (items[itemIndex] as SpatialCanvasItem<T> & Partial<CanvasNode<T>>)
    if (onNodeDragEnd && itemIndex !== undefined && (mode === 'infinite' || Boolean(itemNode?.pinned))) {
      setNodeDrag({ pointerId: ev.pointerId, nodeId: itemId, index: itemIndex, startX: ev.clientX, startY: ev.clientY, moved: false })
      return
    }
    if (dropTargets.length === 0) return
    const draggedIds = selectedIdsRef.current.has(itemId)
      ? Array.from(selectedIdsRef.current)
      : [itemId]
    setDragBind({
      pointerId: ev.pointerId,
      startX: ev.clientX,
      startY: ev.clientY,
      curX: ev.clientX,
      curY: ev.clientY,
      active: false,
      itemIds: draggedIds,
      hoveredTargetId: null,
    })
  }

  // Global pointermove / pointerup listeners for Pan, Marquee, and Drag-to-Bind
  useEffect(() => {
    if (!isPanning && !marquee && !dragBind && !nodeDrag) return undefined

    const onMove = (ev: PointerEvent) => {
      if (panDragRef.current) {
        const pan = panDragRef.current
        const dx = ev.clientX - pan.startX
        const dy = ev.clientY - pan.startY
        if (Math.hypot(dx, dy) > 3) pan.moved = true
        const { width, height } = viewportSizeRef.current
        const nextCam = applyRubberBandPan(
          { panX: pan.rawPanX + dx, panY: pan.rawPanY + dy, zoom: cameraRef.current.zoom },
          contentBounds,
          width,
          height,
        )
        cameraRef.current = nextCam
        setCamera(nextCam)
        return
      }

      if (marquee && viewportRef.current) {
        const rect = viewportRef.current.getBoundingClientRect()
        const lx = ev.clientX - rect.left
        const ly = ev.clientY - rect.top
        setMarquee((prev) => (prev ? { ...prev, curX: lx, curY: ly } : null))
        const screenBox = rectFromPoints(marquee.startX, marquee.startY, lx, ly)
        const p1 = screenToWorld(cameraRef.current, screenBox.x, screenBox.y)
        const p2 = screenToWorld(cameraRef.current, screenBox.x + screenBox.width, screenBox.y + screenBox.height)
        const hits = spatialIndex.queryRect({
          x: Math.min(p1.x, p2.x),
          y: Math.min(p1.y, p2.y),
          width: Math.abs(p2.x - p1.x),
          height: Math.abs(p2.y - p1.y),
        })
        const nextSel = new Set<string>(marquee.baseSelection)
        for (let i = 0; i < hits.length; i += 1) {
          const item = items[hits[i]!]
          if (item) nextSel.add(item.id)
        }
        onSelectionChange(nextSel)
        return
      }

      if (dragBind) {
        const dist = Math.hypot(ev.clientX - dragBind.startX, ev.clientY - dragBind.startY)
        const active = dragBind.active || dist > 6
        const hovered = active ? findDropTargetAtPoint(rootRef.current, ev.clientX, ev.clientY) : null
        setDragBind((prev) =>
          prev
            ? { ...prev, curX: ev.clientX, curY: ev.clientY, active, hoveredTargetId: hovered }
            : null,
        )
      }

      if (nodeDrag) {
        const moved = nodeDrag.moved || Math.hypot(ev.clientX - nodeDrag.startX, ev.clientY - nodeDrag.startY) > 3
        setNodeDrag((prev) => (prev ? { ...prev, moved } : null))
      }
    }

    const onUp = (ev: PointerEvent) => {
      if (panDragRef.current) {
        const wasMoved = panDragRef.current.moved
        panDragRef.current = null
        setIsPanning(false)
        if (!wasMoved && selectedIdsRef.current.size > 0) {
          onSelectionChange(new Set())
        }
        triggerSpringReboundIfNeeded()
      }

      if (marquee) {
        setMarquee(null)
      }

      if (dragBind) {
        const current = dragBind
        setDragBind(null)
        if (current.active) {
          const hitTargetId =
            current.hoveredTargetId ?? findDropTargetAtPoint(rootRef.current, ev.clientX, ev.clientY)
          const target = hitTargetId ? dropTargets.find((dt) => dt.id === hitTargetId) : undefined
          if (target) {
            const draggedSet = new Set(current.itemIds)
            const draggedItems = items.filter((it) => draggedSet.has(it.id))
            void handleBindToTarget(draggedItems, target, target.acceptRoles?.[0])
          }
        }
      }

      if (nodeDrag) {
        const current = nodeDrag
        setNodeDrag(null)
        if (current.moved && onNodeDragEnd) {
          const rect = spatialIndex.getRect(current.index)
          if (rect) {
            const dx = (ev.clientX - current.startX) / Math.max(0.001, cameraRef.current.zoom)
            const dy = (ev.clientY - current.startY) / Math.max(0.001, cameraRef.current.zoom)
            onNodeDragEnd(current.nodeId, { ...rect, x: rect.x + dx, y: rect.y + dy })
          }
        }
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [
    contentBounds,
    dragBind,
    nodeDrag,
    dropTargets,
    handleBindToTarget,
    isPanning,
    items,
    marquee,
    onSelectionChange,
    spatialIndex,
    onNodeDragEnd,
    triggerSpringReboundIfNeeded,
  ])

  const stepZoomButton = (direction: 1 | -1) => {
    const cur = cameraRef.current
    const factor = direction > 0 ? 1.25 : 0.8
    const { width, height } = viewportSizeRef.current
    const nextCam = zoomAtFocalPoint(cur, cur.zoom * factor, width / 2, height / 2)
    cameraRef.current = nextCam
    setCamera(nextCam)
    setLodLevel(resolveLodLevel(nextCam.zoom))
  }

  const marqueeRect = marquee ? rectFromPoints(marquee.startX, marquee.startY, marquee.curX, marquee.curY) : null
  const zoomPct = Math.round(camera.zoom * 100)
  const resetBtnLabel =
    selectedIds.size > 0
      ? isEn
        ? 'Focus selection (⌘0)'
        : '聚焦选中 (⌘0)'
      : isEn
        ? 'Center canvas (⌘0)'
        : '回到中心 (⌘0)'

  const handleCardKeyDown = (itemIndex: number, ev: ReactKeyboardEvent<HTMLElement>) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault()
      openHeroForIndex(itemIndex, ev.currentTarget)
    }
  }

  const renderCardMedia = (item: SpatialCanvasItem<T>) => {
    const canvasNode = item as SpatialCanvasItem<T> & Partial<CanvasNode<T>>
    if (canvasNode.kind === 'note') {
      return <div className="mw-sc-note-body">{canvasNode.noteText ?? item.title}</div>
    }
    const url = item.sha256 ? mediaQueue.getUrlSync(item.sha256) : undefined
    if (url) {
      return <img className="mw-sc-card-img" src={url} alt={item.title} loading="lazy" draggable={false} />
    }
    return (
      <div className="mw-sc-card-tone" aria-hidden="true">
        <Icon name="image" />
      </div>
    )
  }

  const portalHost = rootRef.current?.closest('.mw-dsh-root') ?? null

  return (
    <div
      ref={rootRef}
      className="mw-sc-root"
      data-spatial-canvas="true"
      data-spatial-mode={mode}
      data-spatial-lod={mode === 'infinite' ? lodLevel : 'detail'}
      data-spatial-mosaic={density.isMosaic ? 'true' : 'false'}
      style={{
        '--mw-sc-gap': pxToRem(density.gapPx),
        '--mw-sc-radius': pxToRem(density.cardRadiusPx),
        '--mw-sc-ring-r': pxToRem(density.ringRadiusPx),
        '--mw-sc-ring-off': pxToRem(density.ringOffsetPx),
        '--mw-sc-stack-off': pxToRem(density.stackEdgeOffsetPx),
      } as CSSProperties}
    >
      <div className="mw-sc-toolbar" role="toolbar" aria-label={isEn ? 'Spatial canvas controls' : '空间参考墙控制栏'}>
        <Segmented<SpatialLayoutMode>
          label={isEn ? 'Canvas mode' : '画布模式'}
          value={mode}
          onChange={onModeChange}
          options={[
            { value: 'waterfall', label: isEn ? 'Waterfall' : '瀑布流' },
            { value: 'infinite', label: isEn ? 'Infinite' : '无限画布' },
          ]}
        />

        <div className="mw-sc-density-ctl" data-spatial-density="true">
          <button
            type="button"
            className="mw-dsh-btn"
            data-icon="true"
            data-variant="ghost"
            data-size="sm"
            data-spatial-gap-reset="true"
            aria-label={isEn ? 'Double-click to reset gap to 8px' : '双击复位间距为 8px'}
            title={isEn ? 'Double-click to reset gap to 8px (⇧+pinch / ⌘+wheel)' : '双击复位间距为 8px（支持 ⇧+捏合 / ⌘+滚轮）'}
            onDoubleClick={() => setGapWithAnchor(SPATIAL_GAP_DEFAULT)}
          >
            <Icon name="sliders" />
          </button>
          <input
            type="range"
            className="mw-sc-slider"
            min={SPATIAL_GAP_MIN}
            max={SPATIAL_GAP_MAX}
            step={1}
            value={Math.round(gapPx)}
            data-spatial-gap-slider="true"
            aria-label={isEn ? 'Card density gap' : '卡片间距密度'}
            onChange={(ev) => setGapWithAnchor(Number(ev.target.value))}
          />
          <span className="mw-sc-readout" data-spatial-gap-value={Math.round(gapPx)}>
            {`${Math.round(gapPx)}px`}
          </span>
        </div>

        {mode === 'infinite' ? (
          <div className="mw-sc-zoom-ctl" data-spatial-zoom-ctl="true">
            <IconButton
              icon="zoomOut"
              size="sm"
              label={isEn ? 'Zoom out' : '缩小画布'}
              disabled={camera.zoom <= SPATIAL_ZOOM_MIN + 0.001}
              onClick={() => stepZoomButton(-1)}
              data-spatial-zoom-out="true"
            />
            <span className="mw-sc-readout" data-spatial-zoom-label="true" data-zoom-pct={zoomPct}>
              {`${zoomPct}%`}
            </span>
            <IconButton
              icon="zoomIn"
              size="sm"
              label={isEn ? 'Zoom in' : '放大画布'}
              disabled={camera.zoom >= SPATIAL_ZOOM_MAX - 0.001}
              onClick={() => stepZoomButton(1)}
              data-spatial-zoom-in="true"
            />
            <button
              type="button"
              className="mw-dsh-btn"
              data-variant="ghost"
              data-size="sm"
              data-spatial-reset-btn="true"
              onClick={() => runModZeroReset()}
            >
              <span>{resetBtnLabel}</span>
            </button>
            {lodLevel === 'overview' ? (
              <span className="mw-sc-lod-pill" data-spatial-lod-badge="overview">
                {isEn ? 'Overview' : '概览层'}
              </span>
            ) : null}
          </div>
        ) : null}

        {extraToolbarActions ? <div className="mw-sc-extra-actions">{extraToolbarActions}</div> : null}
      </div>

      {copyFeedback ? (
        <div
          className="mw-sc-copy-feedback"
          data-copy-kind={copyFeedback.kind}
          data-spatial-copy-fallback={copyFeedback.kind === 'fallback' ? 'true' : undefined}
          role={copyFeedback.kind === 'fallback' ? 'dialog' : 'status'}
          aria-label={isEn ? 'Agent link copy status' : 'Agent 链接复制结果'}
        >
          <div className="mw-spread">
            <span>{copyFeedback.message}</span>
            <IconButton
              icon="close"
              size="sm"
              label={t('dismissNotice')}
              onClick={() => setCopyFeedback(null)}
            />
          </div>
          {copyFeedback.kind === 'fallback' && copyFeedback.text ? (
            <textarea
              ref={fallbackTextareaRef}
              className="mw-sc-copy-textarea"
              readOnly
              rows={4}
              value={copyFeedback.text}
              aria-label={isEn ? 'Copyable agent references' : '可复制的 Agent 引用文本'}
              onFocus={(ev) => ev.currentTarget.select()}
            />
          ) : null}
        </div>
      ) : null}

      {items.length === 0 ? (
        <EmptyState icon="image">{emptyLabel ?? t('emptyElements')}</EmptyState>
      ) : mode === 'infinite' ? (
        <div
          ref={viewportRef}
          className="mw-sc-viewport"
          data-spatial-viewport="true"
          data-panning={isPanning ? 'true' : undefined}
          data-space-pan={spacePressed ? 'true' : undefined}
          onPointerDown={handleViewportPointerDown}
        >
          {lodLevel === 'overview' ? (
            <OverviewCanvas
              items={items}
              topology={topology}
              topologyV2={topologyV2}
              edges={edges}
              idToIndex={topoById}
              index={spatialIndex}
              camera={camera}
              density={density}
              viewportWidth={viewportSize.width}
              viewportHeight={viewportSize.height}
              selectedIds={selectedIds}
              marqueeScreenRect={marqueeRect}
              mediaQueue={mediaQueue}
              mediaVersion={mediaVersion}
              label={isEn ? 'Spatial reference overview canvas' : '空间参考墙概览画布'}
              onHitClick={(idx, ev: ReactMouseEvent<HTMLCanvasElement>) => {
                const hitItem = items[idx]
                if (!hitItem) return
                selectItem(hitItem.id, ev.shiftKey || ev.metaKey || ev.ctrlKey)
              }}
              onHitDoubleClick={(idx) => openHeroForIndex(idx)}
            />
          ) : (
            <div
              className="mw-sc-world"
              data-spatial-world="true"
              style={{
                '--mw-sc-pan-x': pxToRem(camera.panX),
                '--mw-sc-pan-y': pxToRem(camera.panY),
                '--mw-sc-zoom': String(camera.zoom),
              } as CSSProperties}
            >
              {(topologyV2.frames ?? []).map((frame) => {
                const rect = frame.rectAt(gapPx)
                return (
                  <div
                    key={frame.id}
                    className="mw-sc-frame"
                    style={{ '--mw-sc-x': pxToRem(rect.x), '--mw-sc-y': pxToRem(rect.y), '--mw-sc-w': pxToRem(rect.width), '--mw-sc-h': pxToRem(rect.height) } as CSSProperties}
                  >
                    {renderFrameHeader ? <div className="mw-sc-frame-head">{renderFrameHeader(frame)}</div> : null}
                  </div>
                )
              })}
              {edges.length > 0 ? <EdgesLayer edges={edges} idToIndex={topoById} index={spatialIndex} visibleSet={new Set(visibleIndices)} /> : null}
              {visibleIndices.map((idx) => {
                const item = items[idx]!
                const rect = spatialIndex.getRect(idx) ?? topologyV2.rectAt(idx, gapPx) ?? evalCardRect(topology[idx]!, gapPx)
                const selected = selectedIds.has(item.id)
                const tone = resolveSafeOklchTone(item.dominantTone, item.id)
                const stacked = (item.stackCount ?? 1) > 1
                return (
                  <article
                    key={item.id}
                    tabIndex={0}
                    className="mw-sc-card"
                    data-spatial-card-id={item.id}
                    data-selected={selected ? 'true' : 'false'}
                    data-focus-highlight={focusHighlightId === item.id ? 'true' : undefined}
                    data-stacked={stacked ? 'true' : undefined}
                    data-hero-hidden={heroItemId === item.id ? 'true' : undefined}
                    aria-selected={selected}
                    style={{
                      '--mw-sc-x': pxToRem(rect.x),
                      '--mw-sc-y': pxToRem(rect.y),
                      '--mw-sc-w': pxToRem(rect.width),
                      '--mw-sc-h': pxToRem(rect.height),
                      '--mw-sc-tone-l': String(tone.l),
                      '--mw-sc-tone-c': String(tone.c),
                      '--mw-sc-tone-h': String(tone.h),
                    } as CSSProperties}
                    onPointerDown={(ev) => handleCardPointerDown(item.id, ev)}
                    onClick={(ev) => {
                      ev.stopPropagation()
                      selectItem(item.id, ev.shiftKey || ev.metaKey || ev.ctrlKey)
                    }}
                    onDoubleClick={(ev) => {
                      ev.stopPropagation()
                      openHeroForIndex(idx, ev.currentTarget)
                    }}
                    onKeyDown={(ev) => handleCardKeyDown(idx, ev)}
                  >
                    <div className="mw-sc-card-media">
                      {renderCardMedia(item)}
                      {item.badgeTone ? (
                        <span
                          className="mw-sc-badge-dot"
                          data-tone={item.badgeTone}
                          title={item.badgeLabel ?? item.title}
                        />
                      ) : null}
                      {stacked ? <span className="mw-sc-stack-count">{item.stackCount}</span> : null}
                    </div>
                    {!density.isMosaic ? (
                      <div className="mw-sc-card-meta">
                        <span className="mw-sc-card-title">{item.title}</span>
                        {renderCardOverlay ? renderCardOverlay(item, { selected, density }) : null}
                      </div>
                    ) : null}
                  </article>
                )
              })}
            </div>
          )}

          {marqueeRect && lodLevel === 'detail' ? (
            <div
              className="mw-sc-marquee"
              data-spatial-marquee="true"
              style={{
                '--mw-sc-marquee-x': pxToRem(marqueeRect.x),
                '--mw-sc-marquee-y': pxToRem(marqueeRect.y),
                '--mw-sc-marquee-w': pxToRem(marqueeRect.width),
                '--mw-sc-marquee-h': pxToRem(marqueeRect.height),
              } as CSSProperties}
            />
          ) : null}
        </div>
      ) : (
        <div
          ref={viewportRef}
          className="mw-sc-waterfall"
          data-spatial-waterfall="true"
          data-columns={waterfallColumns ? String(waterfallColumns) : undefined}
        >
          {items.map((item, idx) => {
            const selected = selectedIds.has(item.id)
            const tone = resolveSafeOklchTone(item.dominantTone, item.id)
            const aspect = clampAspectRatio(item.aspectRatio)
            const stacked = (item.stackCount ?? 1) > 1
            return (
              <article
                key={item.id}
                tabIndex={0}
                className="mw-sc-wf-card"
                data-spatial-card-id={item.id}
                data-selected={selected ? 'true' : 'false'}
                data-focus-highlight={focusHighlightId === item.id ? 'true' : undefined}
                data-stacked={stacked ? 'true' : undefined}
                data-hero-hidden={heroItemId === item.id ? 'true' : undefined}
                aria-selected={selected}
                style={{
                  '--mw-sc-aspect': String(aspect),
                  '--mw-sc-tone-l': String(tone.l),
                  '--mw-sc-tone-c': String(tone.c),
                  '--mw-sc-tone-h': String(tone.h),
                } as CSSProperties}
                onPointerDown={(ev) => handleCardPointerDown(item.id, ev)}
                onClick={(ev) => selectItem(item.id, ev.shiftKey || ev.metaKey || ev.ctrlKey)}
                onDoubleClick={(ev) => openHeroForIndex(idx, ev.currentTarget)}
                onKeyDown={(ev) => handleCardKeyDown(idx, ev)}
              >
                <div className="mw-sc-wf-media">
                  {renderCardMedia(item)}
                  {item.badgeTone ? (
                    <span
                      className="mw-sc-badge-dot"
                      data-tone={item.badgeTone}
                      title={item.badgeLabel ?? item.title}
                    />
                  ) : null}
                  {stacked ? <span className="mw-sc-stack-count">{item.stackCount}</span> : null}
                </div>
                {!density.isMosaic ? (
                  <div className="mw-sc-card-meta">
                    <span className="mw-sc-card-title">{item.title}</span>
                    {renderCardOverlay ? renderCardOverlay(item, { selected, density }) : null}
                  </div>
                ) : null}
              </article>
            )
          })}
        </div>
      )}

      <BindTargetDock
        visible={Boolean(dragBind?.active)}
        dragCount={dragBind?.itemIds.length ?? 0}
        targets={dropTargets}
        hoveredTargetId={dragBind?.hoveredTargetId ?? null}
        t={t}
        onSelectTarget={(target, role) => {
          const ids = new Set(dragBind?.itemIds ?? Array.from(selectedIds))
          const picked = items.filter((it) => ids.has(it.id))
          setDragBind(null)
          void handleBindToTarget(picked, target, role)
        }}
      />

      {dragBind?.active ? (
        <div
          className="mw-sc-drag-badge"
          data-spatial-drag-ghost="true"
          style={{
            '--mw-sc-drag-x': pxToRem(dragBind.curX),
            '--mw-sc-drag-y': pxToRem(dragBind.curY),
          } as CSSProperties}
        >
          {isEn ? `Moving ${dragBind.itemIds.length}` : `拖拽 ${dragBind.itemIds.length} 项`}
        </div>
      ) : null}

      {!dragBind?.active ? (
        <SpatialSelectionBar
          selectedCount={selectedItems.length}
          targets={dropTargets}
          canCompare={Boolean(onOpenCompare) && selectedItems.length >= 2 && selectedItems.length <= 4}
          t={t}
          onCopyAgentLinks={(copyMode) => void handleCopyAgentLinks(selectedItems, copyMode)}
          onStageToAgent={() => handleStageToAgent(selectedItems)}
          onOpenCompare={onOpenCompare ? () => onOpenCompare(selectedItems.slice(0, 4)) : undefined}
          onBatchEstimate={onBatchEstimate ? () => void onBatchEstimate(selectedItems.map((it) => it.id)) : undefined}
          onBindTarget={(target, role) => void handleBindToTarget(selectedItems, target, role)}
          onFocusSelection={() => runModZeroReset()}
          onClearSelection={() => onSelectionChange(new Set())}
        />
      ) : null}

      <HeroZoomPortal
        item={heroItem}
        origin={heroOrigin}
        portalHost={portalHost}
        mediaUrl={heroItem?.sha256 ? mediaQueue.getUrlSync(heroItem.sha256) : undefined}
        t={t}
        hasPrev={heroIndex > 0}
        hasNext={heroIndex >= 0 && heroIndex < items.length - 1}
        onPrev={() => stepHero(-1)}
        onNext={() => stepHero(1)}
        onClose={() => {
          setHeroItemId(null)
          setHeroOrigin(null)
        }}
        onCopyAgentLink={(item, copyMode) => handleCopyAgentLinks([item], copyMode)}
        onStageToAgent={(item) => handleStageToAgent([item])}
        renderHeroDetail={renderHeroDetail}
        restoreFocusTo={heroRestoreEl}
      />
    </div>
  )
}
