import type { MuweaveAgentRefV1, MuweaveElementSummaryV1, MuweaveElementV1 } from '@yeisme/muweave-bundle/consumer'
import { measuredUnknown, measuredValue, type DataGap, type Measured } from '../measured'
import type { ProductionIndex } from '../production-index'
import type { C2PacingData, C2PacingPoint, C2SceneMarker, ChartAnomaly, ChartDatumRef, ChartModel, ChartOptions } from './types'

interface SceneMeta {
  elementId?: string
  hasBeat: boolean
  beatsCount: number
  hasHook: boolean
  turn?: string
  stakes?: string
}

function beatHasHook(beats: readonly unknown[], turn?: string): boolean {
  const hit = beats.some((beat) => {
    if (beat && typeof beat === 'object') {
      const item = beat as Record<string, unknown>
      if (item.hook === true || item.isHook === true) return true
      return Object.values(item).some((v) => typeof v === 'string' && /hook|钩子/i.test(v))
    }
    return typeof beat === 'string' && /hook|钩子/i.test(beat)
  })
  if (hit) return true
  return typeof turn === 'string' && /hook|钩子/i.test(turn)
}

function extractSceneMeta(
  index: ProductionIndex,
  elements: readonly (MuweaveElementV1 | MuweaveElementSummaryV1)[],
): Map<string, SceneMeta> {
  const map = new Map<string, SceneMeta>()
  for (const ep of index.episodes) {
    for (const sceneRef of ep.sceneRefs) {
      const hasBeat = Boolean(ep.scenesWithBeats?.includes(sceneRef))
      map.set(sceneRef, {
        hasBeat,
        beatsCount: hasBeat ? 1 : 0,
        hasHook: false,
      })
    }
  }
  for (const issue of index.pacingIssues ?? []) {
    if (issue.sceneRef && issue.reason === 'missing_hook') {
      const cur = map.get(issue.sceneRef)
      if (cur) cur.hasHook = false
    }
  }
  for (const el of elements) {
    if (el.kind !== 'script.scene_card') continue
    const payload = 'payload' in el && el.payload && typeof el.payload === 'object' ? (el.payload as Record<string, unknown>) : {}
    const sceneRef = typeof el.sceneRef === 'string' && el.sceneRef
      ? el.sceneRef
      : typeof payload.sceneRef === 'string' && payload.sceneRef
        ? payload.sceneRef
        : typeof payload.scene_ref === 'string' && payload.scene_ref
          ? payload.scene_ref
          : undefined
    if (!sceneRef) continue
    const beats = Array.isArray(payload.beats) ? payload.beats : []
    const turn = typeof payload.turn === 'string' && payload.turn.trim() ? payload.turn.trim() : undefined
    const stakes = typeof payload.stakes === 'string' && payload.stakes.trim() ? payload.stakes.trim() : undefined
    map.set(sceneRef, {
      elementId: el.elementId,
      hasBeat: beats.length > 0,
      beatsCount: beats.length,
      hasHook: beatHasHook(beats, turn),
      ...(turn ? { turn } : {}),
      ...(stakes ? { stakes } : {}),
    })
  }
  return map
}

export function deriveC2Pacing(index: ProductionIndex, opts?: ChartOptions): ChartModel<C2PacingData> {
  const elements = opts?.bundle?.elements ?? opts?.bundle?.index?.elements ?? []
  const episodeRef = opts?.episodeRef
  const shots = episodeRef ? index.shotsInOrder.filter((s) => s.episodeRef === episodeRef) : index.shotsInOrder

  const sceneMeta = extractSceneMeta(index, elements)
  const hookWindowMicros = opts?.thresholds?.c2HookWindowMicros ?? 3_000_000
  const minDullMicros = opts?.thresholds?.c2DullShotMinMicros ?? 8_000_000
  const dullMult = opts?.thresholds?.c2DullShotP90Multiplier ?? 1.5

  const gaps: DataGap[] = []
  const anomalies: ChartAnomaly[] = []
  const points: C2PacingPoint[] = []
  const markers: C2SceneMarker[] = []
  const seenScenes = new Set<string>()
  let cumMicros = 0
  let missingDurationCount = 0

  for (const shot of shots) {
    const meta = shot.sceneRef ? sceneMeta.get(shot.sceneRef) : undefined
    const agentRef: MuweaveAgentRefV1 = {
      elementId: meta?.elementId ?? shot.sceneRef ?? shot.shotRef,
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

    if (shot.plannedDurationMicros.kind !== 'value' || !Number.isFinite(shot.plannedDurationMicros.value) || shot.plannedDurationMicros.value <= 0) {
      missingDurationCount += 1
      gaps.push({ reason: 'field_absent', scope: 'shot', ref: shot.shotRef, count: 1 })
      continue
    }

    const dur = shot.plannedDurationMicros.value
    if (shot.sceneRef && !seenScenes.has(shot.sceneRef)) {
      seenScenes.add(shot.sceneRef)
      const sceneAgentRef: MuweaveAgentRefV1 = {
        elementId: meta?.elementId ?? shot.sceneRef,
        owner: 'auctra',
        sourceRef: shot.sceneRef,
        title: shot.sceneRef,
        domain: 'script',
        kind: 'script.scene_card',
        sceneRef: shot.sceneRef,
      }
      markers.push({
        sceneRef: shot.sceneRef,
        atMicros: cumMicros,
        beatsCount: meta?.beatsCount ?? 0,
        hasHook: meta?.hasHook ?? false,
        ...(meta?.turn ? { turn: meta.turn } : {}),
        ...(meta?.stakes ? { stakes: meta.stakes } : {}),
        ref: { kind: 'scene', id: shot.sceneRef, label: shot.sceneRef, agentRef: sceneAgentRef },
      })
    }

    points.push({
      shotRef: shot.shotRef,
      ...(shot.sceneRef ? { sceneRef: shot.sceneRef } : {}),
      ...(shot.episodeRef ? { episodeRef: shot.episodeRef } : {}),
      order: shot.index,
      startMicros: cumMicros,
      endMicros: cumMicros + dur,
      durationMicros: dur,
      hasBeat: meta?.hasBeat ?? false,
      hasHook: meta?.hasHook ?? false,
      ref,
    })
    cumMicros += dur
  }

  let p90DurationMicros: Measured<number> = measuredUnknown('field_absent')
  let dullThresholdMicros: Measured<number> = measuredUnknown('field_absent')

  if (points.length > 0) {
    const sorted = [...points].map((p) => p.durationMicros).sort((a, b) => a - b)
    const p90Idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.9) - 1))
    const p90 = sorted[p90Idx]!
    const dullThreshold = Math.max(minDullMicros, Math.round(p90 * dullMult))
    p90DurationMicros = measuredValue(p90)
    dullThresholdMicros = measuredValue(dullThreshold)

    const midMin = cumMicros * 0.1
    const midMax = cumMicros * 0.9
    for (const pt of points) {
      const mid = (pt.startMicros + pt.endMicros) / 2
      if (mid >= midMin && mid <= midMax && pt.durationMicros > dullThreshold && !pt.hasBeat) {
        pt.isDull = true
        anomalies.push({
          id: `c2:dull:${pt.shotRef}`,
          rule: 'dull_shot',
          severity: 'warning',
          message: `中段镜头 ${pt.shotRef} 时长 ${(pt.durationMicros / 1_000_000).toFixed(1)}s 超出阈值且缺少节奏 beat`,
          refs: [pt.ref],
        })
      }
    }
  }

  const openingPoints = points.filter((p) => p.startMicros < hookWindowMicros)
  const hasOpeningHook = openingPoints.some((p) => p.hasHook)
  if (points.length > 0 && !hasOpeningHook) {
    anomalies.unshift({
      id: 'c2:missing_hook',
      rule: 'missing_hook',
      severity: 'blocking',
      message: `前 ${(hookWindowMicros / 1_000_000).toFixed(0)} 秒缺少开场钩子 beat`,
      refs: openingPoints.map((p) => p.ref),
    })
  }

  const status: ChartModel<C2PacingData>['status'] =
    points.length === 0 ? 'empty' : missingDurationCount > 0 ? 'partial' : 'ready'

  return {
    id: 'c2_pacing',
    v: 1,
    revision: index.revision,
    status,
    data: {
      ...(episodeRef ? { episodeRef } : {}),
      points,
      markers,
      totalDurationMicros: cumMicros,
      p90DurationMicros,
      dullThresholdMicros,
      hookWindowMicros,
      hasOpeningHook,
      missingDurationCount,
    },
    anomalies,
    ...(status === 'empty'
      ? {
          empty: {
            reason: shots.length === 0 ? 'no_storyboard' : 'field_absent',
            guidance: shots.length === 0
              ? '尚无分镜镜头，请先在「剧本与分镜」创建分镜表'
              : '当前分镜缺少 plannedDurationMicros 时长字段，无法绘制节奏曲线',
            cta: { kind: 'open_view', target: { roomId: 'muweave-drama', segment: 'storyboard' } },
          },
        }
      : {}),
    gaps,
  }
}
