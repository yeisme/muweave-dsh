import type { MuweaveAgentRefV1, MuweaveElementSummaryV1, MuweaveElementV1 } from '@yeisme/muweave-bundle/consumer'
import type { DataGap } from '../measured'
import type { ProductionIndex } from '../production-index'
import type {
  C5DualTimelineData,
  C5SetupPayoffArc,
  C5TimelineSceneNode,
  ChartAnomaly,
  ChartDatumRef,
  ChartModel,
  ChartOptions,
} from './types'

function payloadOf(el: MuweaveElementV1 | MuweaveElementSummaryV1): Record<string, unknown> {
  return 'payload' in el && el.payload && typeof el.payload === 'object' ? (el.payload as Record<string, unknown>) : {}
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined
}

function parseStoryTimeSortKey(raw: string | undefined): number | string | null {
  if (!raw || raw.toLowerCase() === 'unknown') return null
  const ts = Date.parse(raw)
  if (!Number.isNaN(ts)) return ts
  const hm = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(raw)
  if (hm) {
    return Number(hm[1]) * 3600 + Number(hm[2]) * 60 + Number(hm[3] ?? 0)
  }
  return raw
}

export function deriveC5DualTimeline(index: ProductionIndex, opts?: ChartOptions): ChartModel<C5DualTimelineData> {
  const elements = opts?.bundle?.elements ?? opts?.bundle?.index?.elements ?? []
  const episodeRef = opts?.episodeRef
  const gaps: DataGap[] = []
  const anomalies: ChartAnomaly[] = []

  const sceneEpisodeMap = new Map<string, string>()
  for (const ep of index.episodes) {
    for (const s of ep.sceneRefs) sceneEpisodeMap.set(s, ep.episodeRef)
  }

  const sceneCards = elements.filter((el) => el.kind === 'script.scene_card')
  const cardBySceneRef = new Map<string, { elementId: string; episodeRef?: string; storyTime?: string; title?: string; setupPayoff: unknown[] }>()
  for (const card of sceneCards) {
    const p = payloadOf(card)
    const sceneRef = str(card.sceneRef ?? p.sceneRef ?? p.scene_ref)
    if (!sceneRef) continue
    const ep = str(card.episodeRef ?? p.episodeRef ?? p.episode_ref) ?? sceneEpisodeMap.get(sceneRef)
    if (ep) sceneEpisodeMap.set(sceneRef, ep)
    const rawSp = Array.isArray(p.setupPayoff) ? p.setupPayoff : Array.isArray(p.setup_payoff) ? p.setup_payoff : []
    cardBySceneRef.set(sceneRef, {
      elementId: card.elementId,
      ...(ep ? { episodeRef: ep } : {}),
      ...(str(p.storyTime ?? p.story_time) ? { storyTime: str(p.storyTime ?? p.story_time) } : {}),
      ...(str(p.heading ?? p.title) ? { title: str(p.heading ?? p.title) } : {}),
      setupPayoff: rawSp,
    })
  }

  const timelines = elements.filter((el) => el.kind === 'script.timeline')
  const anchorByScene = new Map<string, string>()
  const rawScenes: Array<{
    sceneRef: string
    episodeRef?: string
    title: string
    order: number
    storyTime?: string
    timelineElementId: string
  }> = []

  for (const tl of timelines) {
    const p = payloadOf(tl)
    const anchors = Array.isArray(p.storyTimeAnchors) ? p.storyTimeAnchors : Array.isArray(p.story_time_anchors) ? p.story_time_anchors : []
    for (const rawAnchor of anchors) {
      if (!rawAnchor || typeof rawAnchor !== 'object') continue
      const a = rawAnchor as Record<string, unknown>
      const sRef = str(a.sceneRef ?? a.scene_ref)
      const label = str(a.label)
      if (sRef && label) anchorByScene.set(sRef, label)
    }

    const list = Array.isArray(p.scenes) ? p.scenes : []
    list.forEach((rawScene, idx) => {
      if (!rawScene || typeof rawScene !== 'object') return
      const s = rawScene as Record<string, unknown>
      const sceneRef = str(s.sceneRef ?? s.scene_ref)
      if (!sceneRef) return
      const cardMeta = cardBySceneRef.get(sceneRef)
      const ep = str(s.episodeRef ?? s.episode_ref) ?? cardMeta?.episodeRef ?? sceneEpisodeMap.get(sceneRef)
      if (episodeRef && ep && ep !== episodeRef) return
      if (episodeRef && !ep) return
      const order = typeof s.order === 'number' && Number.isFinite(s.order) ? s.order : idx
      const storyTime = str(s.storyTime ?? s.story_time) ?? cardMeta?.storyTime
      const title = str(s.heading ?? s.title) ?? cardMeta?.title ?? sceneRef
      rawScenes.push({
        sceneRef,
        ...(ep ? { episodeRef: ep } : {}),
        title,
        order,
        ...(storyTime ? { storyTime } : {}),
        timelineElementId: tl.elementId,
      })
    })
  }

  rawScenes.sort((a, b) => a.order - b.order || a.sceneRef.localeCompare(b.sceneRef))

  const sortable = rawScenes
    .map((s, idx) => ({ idx, sceneRef: s.sceneRef, key: parseStoryTimeSortKey(s.storyTime) }))
    .filter((item): item is { idx: number; sceneRef: string; key: number | string } => item.key !== null)

  sortable.sort((a, b) => {
    if (typeof a.key === 'number' && typeof b.key === 'number') return a.key - b.key || a.idx - b.idx
    return String(a.key).localeCompare(String(b.key)) || a.idx - b.idx
  })
  const storyOrderByIdx = new Map<number, number>()
  sortable.forEach((item, rank) => storyOrderByIdx.set(item.idx, rank))

  let unknownStoryTimeCount = 0
  const scenes: C5TimelineSceneNode[] = rawScenes.map((s, narrativeIndex) => {
    const storyOrder = storyOrderByIdx.get(narrativeIndex) ?? null
    if (storyOrder === null) unknownStoryTimeCount += 1
    const cardMeta = cardBySceneRef.get(s.sceneRef)
    const agentRef: MuweaveAgentRefV1 = {
      elementId: cardMeta?.elementId ?? s.timelineElementId,
      owner: 'auctra',
      sourceRef: s.sceneRef,
      title: s.title,
      domain: 'script',
      kind: cardMeta ? 'script.scene_card' : 'script.timeline',
      sceneRef: s.sceneRef,
    }
    const anchorLabel = anchorByScene.get(s.sceneRef)
    return {
      sceneRef: s.sceneRef,
      ...(s.episodeRef ? { episodeRef: s.episodeRef } : {}),
      title: s.title,
      narrativeIndex,
      ...(s.storyTime && s.storyTime !== 'unknown' ? { storyTime: s.storyTime } : {}),
      storyOrder,
      ...(anchorLabel ? { anchorLabel } : {}),
      ref: { kind: 'scene', id: s.sceneRef, label: s.title, agentRef },
    }
  })

  if (unknownStoryTimeCount > 0) {
    gaps.push({ reason: 'field_absent', scope: 'scene', count: unknownStoryTimeCount })
  }

  let hasChronologyShift = false
  let prevStoryRank = -1
  for (const s of scenes) {
    if (s.storyOrder === null) continue
    if (s.storyOrder < prevStoryRank) {
      hasChronologyShift = true
      break
    }
    prevStoryRank = s.storyOrder
  }

  // Build setupPayoff arcs across scenes in narrative order
  const sceneRefMap = new Map(scenes.map((s) => [s.sceneRef, s]))
  const orderedSceneRefs = scenes.length > 0 ? scenes.map((s) => s.sceneRef) : [...cardBySceneRef.keys()]
  const arcAcc = new Map<string, { label: string; setupSceneRef: string; payoffSceneRef?: string; closed: boolean; refs: ChartDatumRef[] }>()

  for (const sceneRef of orderedSceneRefs) {
    const cardMeta = cardBySceneRef.get(sceneRef)
    if (!cardMeta) continue
    if (episodeRef && cardMeta.episodeRef && cardMeta.episodeRef !== episodeRef) continue
    const sceneNodeRef: ChartDatumRef = sceneRefMap.get(sceneRef)?.ref ?? {
      kind: 'scene',
      id: sceneRef,
      label: cardMeta.title ?? sceneRef,
      agentRef: {
        elementId: cardMeta.elementId,
        owner: 'auctra',
        sourceRef: sceneRef,
        title: cardMeta.title ?? sceneRef,
        domain: 'script',
        kind: 'script.scene_card',
        sceneRef,
      },
    }

    for (const rawItem of cardMeta.setupPayoff) {
      if (typeof rawItem === 'string') {
        const arcId = rawItem.trim()
        if (!arcId) continue
        const existing = arcAcc.get(arcId)
        if (!existing) {
          arcAcc.set(arcId, { label: arcId, setupSceneRef: sceneRef, closed: false, refs: [sceneNodeRef] })
        } else {
          existing.payoffSceneRef = sceneRef
          existing.closed = true
          existing.refs.push(sceneNodeRef)
        }
        continue
      }
      if (!rawItem || typeof rawItem !== 'object') continue
      const obj = rawItem as Record<string, unknown>
      const arcId = str(obj.arcId ?? obj.arc_id ?? obj.id ?? obj.label ?? obj.name)
      if (!arcId) continue
      const label = str(obj.label ?? obj.name) ?? arcId
      const explicitRole = str(obj.kind ?? obj.role ?? obj.type)
      const explicitPayoffScene = str(obj.payoffSceneRef ?? obj.payoff_scene_ref)
      const explicitSetupScene = str(obj.setupSceneRef ?? obj.setup_scene_ref)
      const isClosedFlag = obj.status === 'closed' || obj.resolved === true || Boolean(explicitPayoffScene)

      const existing = arcAcc.get(arcId)
      if (!existing) {
        arcAcc.set(arcId, {
          label,
          setupSceneRef: explicitSetupScene ?? sceneRef,
          ...(explicitPayoffScene ? { payoffSceneRef: explicitPayoffScene } : {}),
          closed: isClosedFlag || explicitRole === 'payoff',
          refs: [sceneNodeRef],
        })
      } else {
        if (explicitRole === 'payoff' || isClosedFlag || !existing.payoffSceneRef) {
          existing.payoffSceneRef = explicitPayoffScene ?? sceneRef
          existing.closed = true
        }
        if (!existing.refs.some((r) => r.id === sceneNodeRef.id)) existing.refs.push(sceneNodeRef)
      }
    }
  }

  const arcs: C5SetupPayoffArc[] = [...arcAcc.entries()].map(([arcId, item]) => ({
    arcId,
    label: item.label,
    setupSceneRef: item.setupSceneRef,
    ...(item.payoffSceneRef ? { payoffSceneRef: item.payoffSceneRef } : {}),
    status: item.closed ? 'closed' : 'open',
    refs: item.refs,
  }))

  const openArcs = arcs.filter((a) => a.status === 'open')
  for (const arc of openArcs) {
    anomalies.push({
      id: `c5:unclosed:${arc.arcId}`,
      rule: 'unclosed_payoff',
      severity: 'warning',
      message: `伏笔「${arc.label}」自 ${arc.setupSceneRef} 埋设后在当前范围末集仍未回收`,
      refs: arc.refs,
    })
  }

  const status: ChartModel<C5DualTimelineData>['status'] =
    scenes.length === 0 ? 'empty' : unknownStoryTimeCount > 0 ? 'partial' : 'ready'

  return {
    id: 'c5_dual_timeline',
    v: 1,
    revision: index.revision,
    status,
    data: {
      ...(episodeRef ? { episodeRef } : {}),
      scenes,
      arcs,
      openArcCount: openArcs.length,
      closedArcCount: arcs.length - openArcs.length,
      hasChronologyShift,
    },
    anomalies,
    ...(status === 'empty'
      ? {
          empty: {
            reason: 'field_absent',
            guidance: '尚无双时间轴数据，请先同步剧本场次卡与时间轴',
            cta: { kind: 'open_view', target: { roomId: 'muweave-drama', segment: 'scenes' } },
          },
        }
      : {}),
    gaps,
  }
}
