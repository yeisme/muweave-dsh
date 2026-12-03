import { useEffect, useMemo, useState } from 'react'
import { isDigestPlaceholderTone, type MuweaveOklchToneV1 } from '@yeisme/muweave-bundle/consumer'
import { srgbToOklch } from '../projections/charts/c1'
import type { MuweaveRpcClient } from './rpc-client'

export interface MeasuredToneProbeTarget {
  sha256: string
  mimeType?: string
  dominantTone?: MuweaveOklchToneV1
  toneSource?: 'owner' | 'digest_placeholder'
}

export interface UseMeasuredTonesOptions {
  maxSizePx?: number
  maxConcurrent?: number
}

const DEFAULT_MAX_SIZE_PX = 160
const DEFAULT_MAX_CONCURRENT = 4
const measuredToneCache = new Map<string, MuweaveOklchToneV1>()

/** Pure pixel sampler computing the average OKLCH tone from an RGBA pixel buffer (ignoring fully transparent pixels). */
export function measureRgbaAverageOklch(rgba: Uint8ClampedArray): MuweaveOklchToneV1 | undefined {
  const pixelCount = Math.floor(rgba.length / 4)
  if (pixelCount <= 0) return undefined
  let rSum = 0
  let gSum = 0
  let bSum = 0
  let weightSum = 0
  for (let i = 0; i < pixelCount; i += 1) {
    const offset = i * 4
    const alpha = rgba[offset + 3] ?? 255
    if (alpha <= 0) continue
    const w = alpha / 255
    rSum += (rgba[offset] ?? 0) * w
    gSum += (rgba[offset + 1] ?? 0) * w
    bSum += (rgba[offset + 2] ?? 0) * w
    weightSum += w
  }
  if (weightSum <= 0) return undefined
  return srgbToOklch(rSum / weightSum, gSum / weightSum, bSum / weightSum)
}

export function clearMeasuredToneCache(): void {
  measuredToneCache.clear()
}

function normalizeTargets(targets: readonly (string | MeasuredToneProbeTarget)[]): MeasuredToneProbeTarget[] {
  const seen = new Set<string>()
  const out: MeasuredToneProbeTarget[] = []
  for (const raw of targets) {
    const item: MeasuredToneProbeTarget = typeof raw === 'string' ? { sha256: raw } : raw
    if (!item.sha256 || seen.has(item.sha256)) continue
    seen.add(item.sha256)
    // Skip items that already carry a real non-placeholder owner tone; probe everything else (including digest placeholders).
    if (
      item.dominantTone &&
      !isDigestPlaceholderTone({
        dominantTone: item.dominantTone,
        toneSource: item.toneSource,
        sha256: item.sha256,
      })
    ) {
      continue
    }
    out.push(item)
  }
  return out
}

async function probeImageTone(url: string, maxSizePx: number): Promise<MuweaveOklchToneV1 | undefined> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return undefined
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const natW = img.naturalWidth || img.width || 1
        const natH = img.naturalHeight || img.height || 1
        const scale = Math.min(1, maxSizePx / Math.max(natW, natH))
        const width = Math.max(1, Math.min(maxSizePx, Math.round(natW * scale)))
        const height = Math.max(1, Math.min(maxSizePx, Math.round(natH * scale)))
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(undefined)
          return
        }
        ctx.drawImage(img, 0, 0, width, height)
        const data = ctx.getImageData(0, 0, width, height).data
        resolve(measureRgbaAverageOklch(data))
      } catch {
        resolve(undefined)
      }
    }
    img.onerror = () => resolve(undefined)
    img.src = url
  })
}

function snapshotFor(shas: readonly string[]): Map<string, MuweaveOklchToneV1> {
  const map = new Map<string, MuweaveOklchToneV1>()
  for (const sha of shas) {
    const cached = measuredToneCache.get(sha)
    if (cached) map.set(sha, cached)
  }
  return map
}

/**
 * Client-side <=160px canvas pixel tone probe. Strictly excludes digest-derived placeholder tones
 * and never accesses browser globals at module top level so bare Node VM checks remain pure.
 */
export function useMeasuredTones(
  rpc: MuweaveRpcClient,
  targets: readonly (string | MeasuredToneProbeTarget)[],
  opts: UseMeasuredTonesOptions = {},
): ReadonlyMap<string, MuweaveOklchToneV1> {
  const maxSizePx = Math.max(1, Math.min(DEFAULT_MAX_SIZE_PX, Math.round(opts.maxSizePx ?? DEFAULT_MAX_SIZE_PX)))
  const maxConcurrent = Math.max(1, Math.round(opts.maxConcurrent ?? DEFAULT_MAX_CONCURRENT))

  const normalized = useMemo(() => normalizeTargets(targets), [targets])
  const signature = useMemo(() => normalized.map((t) => t.sha256).sort().join('|'), [normalized])
  const shaList = useMemo(() => normalized.map((t) => t.sha256), [normalized])

  const [tones, setTones] = useState<Map<string, MuweaveOklchToneV1>>(() => snapshotFor(shaList))

  useEffect(() => {
    setTones(snapshotFor(shaList))
    if (typeof document === 'undefined' || typeof Image === 'undefined') return
    const pending = normalized.filter((t) => !measuredToneCache.has(t.sha256))
    if (pending.length === 0) return

    let cancelled = false
    let cursor = 0

    const worker = async () => {
      while (!cancelled) {
        const index = cursor
        cursor += 1
        const target = pending[index]
        if (!target) return
        try {
          const url = await rpc.resolveMediaUrl(target.sha256, target.mimeType ?? 'image/png')
          if (!url || cancelled) continue
          const tone = await probeImageTone(url, maxSizePx)
          if (tone && !cancelled) {
            measuredToneCache.set(target.sha256, tone)
            setTones(snapshotFor(shaList))
          }
        } catch {
          // Best-effort client probe: unmeasurable blobs stay unmeasured rather than fabricating digest tones.
        }
      }
    }

    const workers = Array.from({ length: Math.min(maxConcurrent, pending.length) }, () => worker())
    void Promise.all(workers)

    return () => {
      cancelled = true
    }
  }, [rpc, signature, maxSizePx, maxConcurrent])

  return tones
}
