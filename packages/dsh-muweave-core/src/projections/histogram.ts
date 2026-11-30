export interface HistogramResultV1 {
  luma: Uint32Array
  r: Uint32Array
  g: Uint32Array
  b: Uint32Array
  total: number
  clippedShadows: number
  clippedHighlights: number
}

export function computeHistogram(
  rgba: Uint8ClampedArray,
  opts: { shadowMax?: number; highlightMin?: number } = {},
): HistogramResultV1 {
  const luma = new Uint32Array(256)
  const r = new Uint32Array(256)
  const g = new Uint32Array(256)
  const b = new Uint32Array(256)
  const shadowMax = opts.shadowMax ?? 2
  const highlightMin = opts.highlightMin ?? 253
  const total = Math.floor(rgba.length / 4)
  let shadows = 0
  let highlights = 0
  for (let i = 0; i < total; i += 1) {
    const offset = i * 4
    const red = rgba[offset] ?? 0
    const green = rgba[offset + 1] ?? 0
    const blue = rgba[offset + 2] ?? 0
    r[red] += 1
    g[green] += 1
    b[blue] += 1
    const y = Math.max(0, Math.min(255, Math.round(0.2126 * red + 0.7152 * green + 0.0722 * blue)))
    luma[y] += 1
    if (Math.max(red, green, blue) <= shadowMax) shadows += 1
    if (red >= highlightMin || green >= highlightMin || blue >= highlightMin) highlights += 1
  }
  return { luma, r, g, b, total, clippedShadows: total ? shadows / total : 0, clippedHighlights: total ? highlights / total : 0 }
}
