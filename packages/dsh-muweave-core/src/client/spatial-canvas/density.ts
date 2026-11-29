import type { MuweaveOklchToneV1 } from '@yeisme/muweave-bundle/consumer'
import type { DensityGeometry } from './types'

export const SPATIAL_GAP_MIN = 0
export const SPATIAL_GAP_MAX = 48
export const SPATIAL_GAP_DEFAULT = 8
export const SPATIAL_BASE_RADIUS_PX = 12 // 0.75rem === var(--mw-r-xl)

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.max(min, Math.min(max, value))
}

export function clampGapPx(gapPx: number): number {
  if (!Number.isFinite(gapPx)) return SPATIAL_GAP_DEFAULT
  return Math.max(SPATIAL_GAP_MIN, Math.min(SPATIAL_GAP_MAX, gapPx))
}

/** Converts CSS px length to rem string (16px root) for `--mw-*` custom properties. */
export function pxToRem(px: number): string {
  const safe = Number.isFinite(px) && Math.abs(px) > 1e-9 ? px : 0
  return `${(safe / 16).toFixed(4)}rem`
}

/**
 * Single-slider `gap <-> radius / ring / stack / heroStartRadius` continuous geometry.
 * Works identically in waterfall and infinite modes; infinite zoom < 1 also converges smoothly.
 */
export function computeDensityMetrics(gapPx: number, zoom = 1): DensityGeometry {
  const clampedGap = clampGapPx(gapPx)
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1
  const effectiveGapPx = clampedGap * Math.min(1, safeZoom)
  const roundnessFactor = clamp(effectiveGapPx / SPATIAL_GAP_DEFAULT, 0, 1)
  const cardRadiusPx = SPATIAL_BASE_RADIUS_PX * roundnessFactor
  const ringRadiusPx = cardRadiusPx + 2 * roundnessFactor
  const ringOffsetPx = 2 * roundnessFactor
  const stackEdgeOffsetPx = 4 * roundnessFactor
  const heroStartRadiusPx = cardRadiusPx
  return {
    gapPx: clampedGap,
    effectiveGapPx,
    roundnessFactor,
    cardRadiusPx,
    ringRadiusPx,
    ringOffsetPx,
    stackEdgeOffsetPx,
    heroStartRadiusPx,
    isMosaic: effectiveGapPx <= 1,
  }
}

export function densityToCssVars(density: DensityGeometry): Record<`--mw-sc-${string}`, string> {
  return {
    '--mw-sc-gap': pxToRem(density.gapPx),
    '--mw-sc-radius': pxToRem(density.cardRadiusPx),
    '--mw-sc-ring-r': pxToRem(density.ringRadiusPx),
    '--mw-sc-ring-off': pxToRem(density.ringOffsetPx),
    '--mw-sc-stack-off': pxToRem(density.stackEdgeOffsetPx),
  }
}

function hashSeed(seed: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/**
 * Deterministic neutral-tinted OKLCH placeholder tone for items without `dominantTone`.
 * Hue strictly stays in [115, 285] (zero orange [30..80], zero dusk violet [290..320])
 * and chroma stays faint (<= 0.05).
 */
export function deriveFallbackTone(seed: string): MuweaveOklchToneV1 {
  const h = hashSeed(seed || 'muweave')
  const l = Number((0.66 + ((h & 0xff) / 255) * 0.14).toFixed(3))
  const c = Number((0.018 + (((h >>> 8) & 0xff) / 255) * 0.028).toFixed(3))
  const hue = Number((115 + (((h >>> 16) & 0xff) / 255) * 170).toFixed(1))
  return { l, c, h: hue }
}

/**
 * Normalizes an item's OKLCH dominantTone so it is always valid and never enters the forbidden
 * orange hue band [30..80] with noticeable chroma.
 */
export function resolveSafeOklchTone(
  tone: MuweaveOklchToneV1 | undefined,
  fallbackSeed: string,
): MuweaveOklchToneV1 {
  if (
    !tone ||
    !Number.isFinite(tone.l) ||
    !Number.isFinite(tone.c) ||
    !Number.isFinite(tone.h)
  ) {
    return deriveFallbackTone(fallbackSeed)
  }
  const l = clamp(tone.l, 0.25, 0.92)
  let c = clamp(tone.c, 0, 0.14)
  let h = ((tone.h % 360) + 360) % 360
  if (h >= 30 && h <= 80 && c > 0.02) {
    // Shift out of the forbidden orange band to a cool slate-neutral hue.
    h = 220
    c = Math.min(c, 0.04)
  }
  if (h >= 290 && h <= 320 && c > 0.08) {
    c = 0.06
  }
  return { l: Number(l.toFixed(3)), c: Number(c.toFixed(3)), h: Number(h.toFixed(1)) }
}

export function formatOklchColor(tone: MuweaveOklchToneV1): string {
  return `oklch(${tone.l} ${tone.c} ${tone.h})`
}
