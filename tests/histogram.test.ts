import { describe, expect, it } from 'vitest'
import { computeHistogram } from '@yeisme/dsh-muweave-core/projections'

describe('computeHistogram', () => {
  it('handles black and white pixels', () => {
    const black = new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 255])
    const white = new Uint8ClampedArray([255, 255, 255, 255])
    expect(computeHistogram(black).luma[0]).toBe(2)
    expect(computeHistogram(black).clippedShadows).toBe(1)
    expect(computeHistogram(white).luma[255]).toBe(1)
    expect(computeHistogram(white).clippedHighlights).toBe(1)
  })

  it('uses Rec.709 rounded luma and stays fast for thumbnails', () => {
    const rgba = new Uint8ClampedArray(160 * 160 * 4)
    for (let i = 0; i < rgba.length; i += 4) { rgba[i] = 100; rgba[i + 1] = 150; rgba[i + 2] = 200; rgba[i + 3] = 255 }
    const expected = Math.round(0.2126 * 100 + 0.7152 * 150 + 0.0722 * 200)
    expect(computeHistogram(rgba).luma[expected]).toBe(160 * 160)
    const samples: number[] = []
    for (let run = 0; run < 50; run += 1) { const start = performance.now(); computeHistogram(rgba); samples.push(performance.now() - start) }
    samples.sort((a, b) => a - b)
    expect(samples[25]).toBeLessThan(5)
  })
})
