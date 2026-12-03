import { evalCardRect } from './layout'
import type { SpatialBounds, SpatialCardTopology, SpatialRect } from './types'
import type { SpatialTopologyV2 } from './model'

export const SPATIAL_CHUNK_SIZE = 1024

/**
 * 1024px chunk grid hash index for O(visible) viewport culling, marquee queries, and point hits.
 * Uses a monotonic Uint32Array stamp for zero-allocation deduplication per query.
 */
export class SpatialIndex {
  private readonly chunkSize: number
  private rects: SpatialRect[] = []
  private chunks = new Map<string, number[]>()
  private seenStamp = new Uint32Array(0)
  private stamp = 0

  constructor(topos: readonly SpatialCardTopology[] | SpatialTopologyV2 = [], gapPx = 8, chunkSize = SPATIAL_CHUNK_SIZE) {
    this.chunkSize = chunkSize > 0 ? chunkSize : SPATIAL_CHUNK_SIZE
    if ((Array.isArray(topos) ? topos.length : (topos as SpatialTopologyV2).count) > 0) this.rebuild(topos, gapPx)
  }

  get size(): number {
    return this.rects.length
  }

  rebuild(topos: readonly SpatialCardTopology[] | SpatialTopologyV2, gapPx: number): void {
    const n = Array.isArray(topos) ? topos.length : (topos as SpatialTopologyV2).count
    this.rects = new Array<SpatialRect>(n)
    this.chunks.clear()
    if (this.seenStamp.length < n) {
      this.seenStamp = new Uint32Array(n)
      this.stamp = 0
    }

    const cs = this.chunkSize
    for (let i = 0; i < n; i += 1) {
      const rect = Array.isArray(topos) ? evalCardRect(topos[i]!, gapPx) : ((topos as SpatialTopologyV2).rectAt(i, gapPx) ?? { x: 0, y: 0, width: 0, height: 0 })
      this.rects[i] = rect
      const cx0 = Math.floor(rect.x / cs)
      const cx1 = Math.floor((rect.x + rect.width) / cs)
      const cy0 = Math.floor(rect.y / cs)
      const cy1 = Math.floor((rect.y + rect.height) / cs)
      for (let cx = cx0; cx <= cx1; cx += 1) {
        for (let cy = cy0; cy <= cy1; cy += 1) {
          const key = `${cx}:${cy}`
          let bucket = this.chunks.get(key)
          if (!bucket) {
            bucket = []
            this.chunks.set(key, bucket)
          }
          bucket.push(i)
        }
      }
    }
  }

  getRect(index: number): SpatialRect | undefined {
    return this.rects[index]
  }

  private nextStamp(): number {
    this.stamp += 1
    if (this.stamp >= 0xfffffffe) {
      this.seenStamp.fill(0)
      this.stamp = 1
    }
    return this.stamp
  }

  queryRect(worldRect: SpatialRect): number[] {
    if (this.rects.length === 0) return []
    const minX = Math.min(worldRect.x, worldRect.x + worldRect.width)
    const maxX = Math.max(worldRect.x, worldRect.x + worldRect.width)
    const minY = Math.min(worldRect.y, worldRect.y + worldRect.height)
    const maxY = Math.max(worldRect.y, worldRect.y + worldRect.height)

    const cs = this.chunkSize
    const cx0 = Math.floor(minX / cs)
    const cx1 = Math.floor(maxX / cs)
    const cy0 = Math.floor(minY / cs)
    const cy1 = Math.floor(maxY / cs)

    const mark = this.nextStamp()
    const hits: number[] = []

    for (let cx = cx0; cx <= cx1; cx += 1) {
      for (let cy = cy0; cy <= cy1; cy += 1) {
        const bucket = this.chunks.get(`${cx}:${cy}`)
        if (!bucket) continue
        for (let b = 0; b < bucket.length; b += 1) {
          const idx = bucket[b]!
          if (this.seenStamp[idx] === mark) continue
          this.seenStamp[idx] = mark
          const r = this.rects[idx]!
          if (r.x <= maxX && r.x + r.width >= minX && r.y <= maxY && r.y + r.height >= minY) {
            hits.push(idx)
          }
        }
      }
    }

    hits.sort((a, b) => a - b)
    return hits
  }

  queryViewport(bounds: Pick<SpatialBounds, 'minX' | 'minY' | 'maxX' | 'maxY'>, overscanPx = 0): number[] {
    const pad = Number.isFinite(overscanPx) && overscanPx > 0 ? overscanPx : 0
    return this.queryRect({
      x: bounds.minX - pad,
      y: bounds.minY - pad,
      width: bounds.maxX - bounds.minX + pad * 2,
      height: bounds.maxY - bounds.minY + pad * 2,
    })
  }

  queryPoint(worldX: number, worldY: number): number | undefined {
    if (this.rects.length === 0) return undefined
    const cx = Math.floor(worldX / this.chunkSize)
    const cy = Math.floor(worldY / this.chunkSize)
    const bucket = this.chunks.get(`${cx}:${cy}`)
    if (!bucket) return undefined
    let hit: number | undefined
    for (let b = 0; b < bucket.length; b += 1) {
      const idx = bucket[b]!
      const r = this.rects[idx]!
      if (worldX >= r.x && worldX <= r.x + r.width && worldY >= r.y && worldY <= r.y + r.height) {
        hit = idx
      }
    }
    return hit
  }
}
