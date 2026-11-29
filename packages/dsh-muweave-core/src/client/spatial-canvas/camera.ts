import type { CameraState, SpatialBounds, SpatialRect } from './types'

export const SPATIAL_ZOOM_MIN = 0.25
export const SPATIAL_ZOOM_MAX = 2.5
export const SPATIAL_ZOOM_DEFAULT = 1.0
export const SPATIAL_OVERSCROLL_RESISTANCE = 240

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return SPATIAL_ZOOM_DEFAULT
  return Math.max(SPATIAL_ZOOM_MIN, Math.min(SPATIAL_ZOOM_MAX, zoom))
}

export function createCenteredCamera(viewportWidth: number, viewportHeight: number, zoom = SPATIAL_ZOOM_DEFAULT): CameraState {
  return {
    panX: viewportWidth / 2,
    panY: viewportHeight / 2,
    zoom: clampZoom(zoom),
  }
}

export function worldToScreen(camera: CameraState, wx: number, wy: number): { x: number; y: number } {
  return {
    x: camera.panX + wx * camera.zoom,
    y: camera.panY + wy * camera.zoom,
  }
}

export function screenToWorld(camera: CameraState, sx: number, sy: number): { x: number; y: number } {
  const z = clampZoom(camera.zoom)
  return {
    x: (sx - camera.panX) / z,
    y: (sy - camera.panY) / z,
  }
}

export function worldRectToScreenRect(
  camera: CameraState,
  rect: SpatialRect,
  viewportOffset: { left: number; top: number } = { left: 0, top: 0 },
): SpatialRect {
  return {
    x: viewportOffset.left + camera.panX + rect.x * camera.zoom,
    y: viewportOffset.top + camera.panY + rect.y * camera.zoom,
    width: rect.width * camera.zoom,
    height: rect.height * camera.zoom,
  }
}

export function viewportToWorldBounds(camera: CameraState, viewportWidth: number, viewportHeight: number): SpatialBounds {
  const z = clampZoom(camera.zoom)
  const minX = -camera.panX / z
  const minY = -camera.panY / z
  const maxX = (viewportWidth - camera.panX) / z
  const maxY = (viewportHeight - camera.panY) / z
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY }
}

/** Zooms around a focal screen point `(focalX, focalY)`, keeping the world point beneath stationary. */
export function zoomAtFocalPoint(
  camera: CameraState,
  nextZoom: number,
  focalScreenX: number,
  focalScreenY: number,
): CameraState {
  const clamped = clampZoom(nextZoom)
  const world = screenToWorld(camera, focalScreenX, focalScreenY)
  return {
    panX: focalScreenX - world.x * clamped,
    panY: focalScreenY - world.y * clamped,
    zoom: clamped,
  }
}

/** Soft rubber-band resistance: `overshoot / (1 + |overshoot| / resistance)`. */
export function rubberBandOvershoot(overshoot: number, resistance = SPATIAL_OVERSCROLL_RESISTANCE): number {
  if (!Number.isFinite(overshoot) || overshoot === 0) return 0
  return overshoot / (1 + Math.abs(overshoot) / resistance)
}

export interface SafePanRange {
  minPanX: number
  maxPanX: number
  minPanY: number
  maxPanY: number
}

/**
 * Computes the safe pan range keeping at least 35% of content (or viewport) visible so users
 * can never drag the canvas into an unrecoverable empty void.
 */
export function computeSafePanRange(
  contentBounds: SpatialBounds,
  viewportWidth: number,
  viewportHeight: number,
  zoom: number,
): SafePanRange {
  const z = clampZoom(zoom)
  if (contentBounds.width <= 0 || contentBounds.height <= 0) {
    return {
      minPanX: viewportWidth / 2,
      maxPanX: viewportWidth / 2,
      minPanY: viewportHeight / 2,
      maxPanY: viewportHeight / 2,
    }
  }
  const scaledW = contentBounds.width * z
  const scaledH = contentBounds.height * z
  const marginX = Math.min(viewportWidth * 0.35, Math.max(72, scaledW * 0.35))
  const marginY = Math.min(viewportHeight * 0.35, Math.max(72, scaledH * 0.35))

  let minPanX = marginX - contentBounds.maxX * z
  let maxPanX = viewportWidth - marginX - contentBounds.minX * z
  if (minPanX > maxPanX) {
    const mid = (minPanX + maxPanX) / 2
    minPanX = mid
    maxPanX = mid
  }

  let minPanY = marginY - contentBounds.maxY * z
  let maxPanY = viewportHeight - marginY - contentBounds.minY * z
  if (minPanY > maxPanY) {
    const mid = (minPanY + maxPanY) / 2
    minPanY = mid
    maxPanY = mid
  }

  return { minPanX, maxPanX, minPanY, maxPanY }
}

export function clampPanToBounds(
  camera: CameraState,
  contentBounds: SpatialBounds,
  viewportWidth: number,
  viewportHeight: number,
): CameraState {
  const range = computeSafePanRange(contentBounds, viewportWidth, viewportHeight, camera.zoom)
  return {
    panX: Math.max(range.minPanX, Math.min(range.maxPanX, camera.panX)),
    panY: Math.max(range.minPanY, Math.min(range.maxPanY, camera.panY)),
    zoom: clampZoom(camera.zoom),
  }
}

export function applyRubberBandPan(
  rawCamera: CameraState,
  contentBounds: SpatialBounds,
  viewportWidth: number,
  viewportHeight: number,
  resistance = SPATIAL_OVERSCROLL_RESISTANCE,
): CameraState {
  const z = clampZoom(rawCamera.zoom)
  const range = computeSafePanRange(contentBounds, viewportWidth, viewportHeight, z)
  let panX = rawCamera.panX
  if (panX < range.minPanX) {
    panX = range.minPanX + rubberBandOvershoot(panX - range.minPanX, resistance)
  } else if (panX > range.maxPanX) {
    panX = range.maxPanX + rubberBandOvershoot(panX - range.maxPanX, resistance)
  }

  let panY = rawCamera.panY
  if (panY < range.minPanY) {
    panY = range.minPanY + rubberBandOvershoot(panY - range.minPanY, resistance)
  } else if (panY > range.maxPanY) {
    panY = range.maxPanY + rubberBandOvershoot(panY - range.maxPanY, resistance)
  }

  return { panX, panY, zoom: z }
}

export function needsCameraRebound(
  camera: CameraState,
  contentBounds: SpatialBounds,
  viewportWidth: number,
  viewportHeight: number,
): boolean {
  const clamped = clampPanToBounds(camera, contentBounds, viewportWidth, viewportHeight)
  return Math.abs(camera.panX - clamped.panX) > 0.5 || Math.abs(camera.panY - clamped.panY) > 0.5
}

export interface SpringStepResult {
  value: number
  velocity: number
  settled: boolean
}

/** Analytical critically damped spring step (zero overshoot, settles in ~220ms at omega=22). */
export function stepCriticallyDamped(
  current: number,
  target: number,
  velocity: number,
  dtSec: number,
  omega = 22,
): SpringStepResult {
  const dt = Math.max(0.001, Math.min(0.05, dtSec))
  const delta = current - target
  const decay = Math.exp(-omega * dt)
  const nextValue = target + (delta + (velocity + omega * delta) * dt) * decay
  const nextVelocity = (velocity - (velocity + omega * delta) * omega * dt) * decay
  const settled = Math.abs(nextValue - target) < 0.25 && Math.abs(nextVelocity) < 0.5
  return {
    value: settled ? target : nextValue,
    velocity: settled ? 0 : nextVelocity,
    settled,
  }
}

export interface ModZeroTargetOptions {
  viewportWidth: number
  viewportHeight: number
  selectedBounds?: SpatialBounds | null
  selectedCount?: number
  origin?: { x: number; y: number }
}

/**
 * Dual-semantic `mod+0` (`⌘0` / `Ctrl+0`) reset target:
 * - When items are selected: fly to fit their merged bounding box cleanly inside the viewport.
 * - When nothing is selected: fly back to origin `(0, 0)` at `zoom = 1.0`.
 */
export function computeModZeroTarget(options: ModZeroTargetOptions): CameraState {
  const { viewportWidth, viewportHeight, selectedBounds, selectedCount = 0, origin } = options
  const vw = Math.max(1, viewportWidth)
  const vh = Math.max(1, viewportHeight)

  if (selectedBounds && selectedCount > 0 && selectedBounds.width > 0 && selectedBounds.height > 0) {
    const rawFit = Math.min((vw * 0.72) / selectedBounds.width, (vh * 0.72) / selectedBounds.height)
    const clampedFit = Math.max(0.45, Math.min(1.5, rawFit))
    const targetZoom = selectedCount === 1 ? Math.max(1.0, clampedFit) : clampedFit
    const centerX = (selectedBounds.minX + selectedBounds.maxX) / 2
    const centerY = (selectedBounds.minY + selectedBounds.maxY) / 2
    return {
      panX: vw / 2 - centerX * targetZoom,
      panY: vh / 2 - centerY * targetZoom,
      zoom: clampZoom(targetZoom),
    }
  }

  const ox = origin?.x ?? 0
  const oy = origin?.y ?? 0
  return {
    panX: vw / 2 - ox * SPATIAL_ZOOM_DEFAULT,
    panY: vh / 2 - oy * SPATIAL_ZOOM_DEFAULT,
    zoom: SPATIAL_ZOOM_DEFAULT,
  }
}

/** Keeps the focal card stationary on screen when `gap` changes continuously. */
export function adjustCameraForGapChange(
  camera: CameraState,
  beforeRect: SpatialRect,
  afterRect: SpatialRect,
): CameraState {
  const oldCx = beforeRect.x + beforeRect.width / 2
  const oldCy = beforeRect.y + beforeRect.height / 2
  const newCx = afterRect.x + afterRect.width / 2
  const newCy = afterRect.y + afterRect.height / 2
  return {
    panX: camera.panX - (newCx - oldCx) * camera.zoom,
    panY: camera.panY - (newCy - oldCy) * camera.zoom,
    zoom: camera.zoom,
  }
}
