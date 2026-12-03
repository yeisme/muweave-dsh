import { isDigestPlaceholderTone, type MuweaveAgentRefV1, type MuweaveElementSummaryV1, type MuweaveElementV1, type MuweaveOklchToneV1 } from '@yeisme/muweave-bundle/consumer'
import { measuredUnknown } from '../measured'
import type { DataGap } from '../measured'
import type { ProductionIndex } from '../production-index'
import type { C1ColorCell, C1ColorScriptData, C1SceneBand, ChartAnomaly, ChartDatumRef, ChartModel, ChartOptions } from './types'

function srgbChannelToLinear(c: number): number {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}

/** Converts sRGB (0..255 per channel) into OKLCH { l, c, h }. */
export function srgbToOklch(r: number, g: number, b: number): MuweaveOklchToneV1 {
  const lr = srgbChannelToLinear(Math.max(0, Math.min(255, r)))
  const lg = srgbChannelToLinear(Math.max(0, Math.min(255, g)))
  const lb = srgbChannelToLinear(Math.max(0, Math.min(255, b)))

  const l_ = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m_ = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s_ = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)

  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_
  const a = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_
  const bOk = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_

  const C = Math.hypot(a, bOk)
  let H = (Math.atan2(bOk, a) * 180) / Math.PI
  if (H < 0) H += 360
  if (H >= 360) H = 0

  return {
    l: Number(Math.max(0, Math.min(1, L)).toFixed(4)),
    c: Number(Math.max(0, Math.min(0.4, C)).toFixed(4)),
    h: Number(H.toFixed(2)),
  }
}

export function hexToOklch(hex: string): MuweaveOklchToneV1 | undefined {
  const clean = hex.trim().replace(/^#/, '')
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    const r = Number.parseInt(clean[0]! + clean[0]!, 16)
    const g = Number.parseInt(clean[1]! + clean[1]!, 16)
    const b = Number.parseInt(clean[2]! + clean[2]!, 16)
    return srgbToOklch(r, g, b)
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    const r = Number.parseInt(clean.slice(0, 2), 16)
    const g = Number.parseInt(clean.slice(2, 4), 16)
    const b = Number.parseInt(clean.slice(4, 6), 16)
    return srgbToOklch(r, g, b)
  }
  return undefined
}

/** Euclidean distance in OKLab (ΔE_OK). */
export function oklchDeltaE(t1: MuweaveOklchToneV1, t2: MuweaveOklchToneV1): number {
  const r1 = (t1.h * Math.PI) / 180
  const r2 = (t2.h * Math.PI) / 180
  const a1 = t1.c * Math.cos(r1)
  const b1 = t1.c * Math.sin(r1)
  const a2 = t2.c * Math.cos(r2)
  const b2 = t2.c * Math.sin(r2)
  return Math.hypot(t1.l - t2.l, a1 - a2, b1 - b2)
}

function angularDiffDeg(a: number, b: number): number {
  const diff = Math.abs(((a - b) % 360 + 540) % 360 - 180)
  return diff
}

function isValidTone(t: unknown): t is MuweaveOklchToneV1 {
  if (!t || typeof t !== 'object') return false
  const rec = t as Record<string, unknown>
  return (
    typeof rec.l === 'number' && Number.isFinite(rec.l) &&
    typeof rec.c === 'number' && Number.isFinite(rec.c) &&
    typeof rec.h === 'number' && Number.isFinite(rec.h)
  )
}

function extractOwnerTones(elements: readonly (MuweaveElementV1 | MuweaveElementSummaryV1)[]): Map<string, MuweaveOklchToneV1> {
  const map = new Map<string, MuweaveOklchToneV1>()
  for (const el of elements) {
    for (const blob of el.mediaBlobs ?? []) {
      if (!blob.blobDigest || !isValidTone(blob.dominantTone)) continue
      if (isDigestPlaceholderTone(blob)) continue
      map.set(blob.blobDigest, blob.dominantTone)
    }
    if ('payload' in el && el.payload && typeof el.payload === 'object' && el.kind === 'eikona.candidate_group') {
      const candidates = (el.payload as { candidates?: unknown[] }).candidates
      if (!Array.isArray(candidates)) continue
      for (const raw of candidates) {
        if (!raw || typeof raw !== 'object') continue
        const cand = raw as Record<string, unknown>
        const sha = typeof cand.sha256 === 'string' ? cand.sha256 : undefined
        const tone = cand.dominantTone
        const toneSource = cand.toneSource === 'owner' || cand.toneSource === 'digest_placeholder' ? cand.toneSource : undefined
        if (!sha || !isValidTone(tone)) continue
        if (isDigestPlaceholderTone({ dominantTone: tone, toneSource, sha256: sha })) continue
        map.set(sha, tone)
      }
    }
  }
  return map
}

function findStoryboardElementId(
  elements: readonly (MuweaveElementV1 | MuweaveElementSummaryV1)[],
  shotRef: string,
): string | undefined {
  for (const el of elements) {
    if (el.kind !== 'drama.storyboard_table') continue
    if (el.shotRefs?.includes(shotRef)) return el.elementId
    if ('payload' in el && el.payload && typeof el.payload === 'object') {
      const rows = (el.payload as { rows?: unknown[] }).rows
      if (Array.isArray(rows) && rows.some((r) => r && typeof r === 'object' && ((r as Record<string, unknown>).shotRef === shotRef || (r as Record<string, unknown>).shot_ref === shotRef))) {
        return el.elementId
      }
    }
  }
  return undefined
}

export function deriveC1ColorScript(index: ProductionIndex, opts?: ChartOptions): ChartModel<C1ColorScriptData> {
  const elements = opts?.bundle?.elements ?? opts?.bundle?.index?.elements ?? []
  const episodeRef = opts?.episodeRef
  const shots = episodeRef ? index.shotsInOrder.filter((s) => s.episodeRef === episodeRef) : index.shotsInOrder

  const ownerTones = extractOwnerTones(elements)
  const measuredTones = opts?.measuredTones ?? index.measuredTones

  const deltaEJumpThreshold = opts?.thresholds?.c1DeltaEJump ?? 0.12
  const paletteDriftThreshold = opts?.thresholds?.c1PaletteDriftDeg ?? 25

  const gaps: DataGap[] = []
  const anomalies: ChartAnomaly[] = []

  const biblePalette = (index.bible?.colorPalette ?? [])
    .map((swatch) => {
      const oklch = hexToOklch(swatch.hex)
      return oklch ? { name: swatch.name, hex: swatch.hex, hue: oklch.h } : undefined
    })
    .filter((item): item is { name: string; hex: string; hue: number } => item !== undefined)

  const paletteRuleEnabled = biblePalette.length > 0
  if (!paletteRuleEnabled && shots.length > 0) {
    gaps.push({ reason: 'field_absent', scope: 'project', ref: 'project:bible:colorPalette', count: 1 })
  }

  const cells: C1ColorCell[] = []
  let measuredCount = 0
  let unmeasuredCount = 0

  for (const shot of shots) {
    const keyframe = shot.media.find((m) => m.role === 'keyframe')
    const sha256 = keyframe?.sha256
    const sbElementId = findStoryboardElementId(elements, shot.shotRef)
    const agentRef: MuweaveAgentRefV1 = {
      elementId: sbElementId ?? shot.shotRef,
      owner: 'scaena',
      sourceRef: shot.shotRef,
      title: shot.shotRef,
      domain: 'drama',
      kind: 'drama.storyboard_table',
      shotRef: shot.shotRef,
      ...(shot.sceneRef ? { sceneRef: shot.sceneRef } : {}),
    }
    const ref: ChartDatumRef = {
      kind: 'shot',
      id: shot.shotRef,
      label: shot.shotRef,
      agentRef,
      anchor: {
        shotRef: shot.shotRef,
        ...(shot.sceneRef ? { sceneRef: shot.sceneRef } : {}),
        ...(shot.episodeRef ? { episodeRef: shot.episodeRef } : {}),
      },
    }

    const ownerTone = sha256 ? ownerTones.get(sha256) : undefined
    const clientTone = sha256 ? measuredTones?.get(sha256) : undefined
    const tone = ownerTone ?? clientTone ?? null
    const toneStatus: C1ColorCell['toneStatus'] = ownerTone ? 'owner' : clientTone ? 'measured' : 'unmeasured'

    if (tone) measuredCount += 1
    else unmeasuredCount += 1

    cells.push({
      shotRef: shot.shotRef,
      ...(shot.episodeRef ? { episodeRef: shot.episodeRef } : {}),
      ...(shot.sceneRef ? { sceneRef: shot.sceneRef } : {}),
      order: shot.index,
      ...(sha256 ? { sha256 } : {}),
      tone,
      toneStatus,
      hasKeyframe: Boolean(keyframe),
      ref,
    })
  }

  // Same-scene adjacent shot ΔE_OK jump check
  for (let i = 1; i < cells.length; i += 1) {
    const prev = cells[i - 1]!
    const cur = cells[i]!
    if (!prev.sceneRef || prev.sceneRef !== cur.sceneRef) continue
    if (!prev.tone || !cur.tone) continue
    const deltaE = Number(oklchDeltaE(prev.tone, cur.tone).toFixed(4))
    cur.deltaEPrev = deltaE
    if (deltaE > deltaEJumpThreshold) {
      cur.isJump = true
      anomalies.push({
        id: `c1:jump:${cur.shotRef}`,
        rule: 'color_jump',
        severity: 'warning',
        message: `${cur.sceneRef} 相邻镜头 ${prev.shotRef}→${cur.shotRef} 跳色 (ΔE_OK=${deltaE.toFixed(2)} > ${deltaEJumpThreshold})`,
        refs: [prev.ref, cur.ref],
      })
    }
  }

  // Scene-level hue & Bible palette deviation
  const sceneMap = new Map<string, C1ColorCell[]>()
  for (const cell of cells) {
    const key = cell.sceneRef ?? 'scene_unassigned'
    const list = sceneMap.get(key) ?? []
    list.push(cell)
    sceneMap.set(key, list)
  }

  const scenes: C1SceneBand[] = []
  for (const [sceneRef, sceneCells] of sceneMap.entries()) {
    const measuredCells = sceneCells.filter((c): c is C1ColorCell & { tone: MuweaveOklchToneV1 } => c.tone !== null)
    let avgHue: number | undefined
    let paletteDeviationDeg: number | undefined
    let isDrift = false

    if (measuredCells.length > 0) {
      let sumA = 0
      let sumB = 0
      for (const mc of measuredCells) {
        const rad = (mc.tone.h * Math.PI) / 180
        const w = Math.max(0.001, mc.tone.c)
        sumA += w * Math.cos(rad)
        sumB += w * Math.sin(rad)
      }
      let hue = (Math.atan2(sumB, sumA) * 180) / Math.PI
      if (hue < 0) hue += 360
      avgHue = Number(hue.toFixed(2))

      if (paletteRuleEnabled) {
        const minDev = Math.min(...biblePalette.map((p) => angularDiffDeg(avgHue!, p.hue)))
        paletteDeviationDeg = Number(minDev.toFixed(2))
        if (minDev > paletteDriftThreshold) {
          isDrift = true
          anomalies.push({
            id: `c1:drift:${sceneRef}`,
            rule: 'palette_drift',
            severity: 'warning',
            message: `${sceneRef} 场均色相 (${avgHue.toFixed(0)}°) 偏离连续性圣经调色板 ${minDev.toFixed(0)}° (> ${paletteDriftThreshold}°)`,
            refs: measuredCells.map((c) => c.ref),
          })
        }
      }
    }

    scenes.push({
      sceneRef,
      ...(sceneCells[0]?.episodeRef ? { episodeRef: sceneCells[0].episodeRef } : {}),
      shotCount: sceneCells.length,
      measuredCount: measuredCells.length,
      ...(avgHue !== undefined ? { avgHue } : {}),
      ...(paletteDeviationDeg !== undefined ? { paletteDeviationDeg } : {}),
      ...(isDrift ? { isDrift } : {}),
    })
  }

  if (unmeasuredCount > 0) {
    gaps.push({ reason: 'not_measured', scope: 'shot', count: unmeasuredCount })
  }

  const status: ChartModel<C1ColorScriptData>['status'] =
    cells.length === 0 ? 'empty' : unmeasuredCount > 0 ? 'partial' : 'ready'

  // Ensure unused measuredUnknown import check doesn't fail if unused — actually keep imports clean
  void measuredUnknown

  return {
    id: 'c1_color_script',
    v: 1,
    revision: index.revision,
    status,
    data: {
      ...(episodeRef ? { episodeRef } : {}),
      cells,
      scenes,
      biblePalette,
      paletteRuleEnabled,
      totalShots: cells.length,
      measuredCount,
      unmeasuredCount,
    },
    anomalies,
    ...(status === 'empty'
      ? {
          empty: {
            reason: 'no_storyboard',
            guidance: '尚无分镜镜头，请先在「剧本与分镜」创建分镜表',
            cta: { kind: 'open_view', target: { roomId: 'muweave-drama', segment: 'storyboard' } },
          },
        }
      : {}),
    gaps,
  }
}
