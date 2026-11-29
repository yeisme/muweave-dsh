import type { SpatialLodLevel } from './types'

export const SPATIAL_OVERVIEW_THRESHOLD = 0.55
export const SPATIAL_OVERVIEW_EXIT_THRESHOLD = 0.57

/**
 * Resolves Detail vs Overview LOD:
 * - Direct / non-gesture state (including `mod+0`, button zoom, initial load): deterministic `< 0.55`.
 * - Active pinch/wheel gesture: 2% hysteresis (`< 0.55` enters overview, `>= 0.57` returns to detail)
 *   to prevent DOM mount/unmount thrash near the threshold.
 */
export function resolveLodLevel(
  zoom: number,
  prevLod?: SpatialLodLevel,
  options?: { inGesture?: boolean },
): SpatialLodLevel {
  const z = Number.isFinite(zoom) ? zoom : 1
  if (!options?.inGesture || !prevLod) {
    return z < SPATIAL_OVERVIEW_THRESHOLD ? 'overview' : 'detail'
  }
  if (prevLod === 'overview') {
    return z >= SPATIAL_OVERVIEW_EXIT_THRESHOLD ? 'detail' : 'overview'
  }
  return z < SPATIAL_OVERVIEW_THRESHOLD ? 'overview' : 'detail'
}

/** Overscan padding in world coordinates for viewport chunk queries. */
export function computeViewportOverscanPx(cardWidth: number, zoom: number): number {
  const w = Number.isFinite(cardWidth) && cardWidth > 0 ? cardWidth : 220
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1
  return Math.max(w, Math.min(4 * w, (1.5 * w) / z))
}
