import type { MuweaveAgentRefV1, MuweaveElementSummaryV1, MuweaveElementV1 } from '@yeisme/muweave-bundle/consumer'
import { measuredUnknown, measuredValue, type DataGap } from '../measured'
import type { ProductionIndex } from '../production-index'
import type {
  C6CharacterShareData,
  C6CharacterSlice,
  C6CooccurrenceEdge,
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

export function deriveC6CharacterShare(index: ProductionIndex, opts?: ChartOptions): ChartModel<C6CharacterShareData> {
  const elements = opts?.bundle?.elements ?? opts?.bundle?.index?.elements ?? []
  const episodeRef = opts?.episodeRef
  const shots = episodeRef ? index.shotsInOrder.filter((s) => s.episodeRef === episodeRef) : index.shotsInOrder

  const gaps: DataGap[] = []
  const anomalies: ChartAnomaly[] = []
  const minProtagonistShare = opts?.thresholds?.c6ProtagonistMinShare ?? 0.15

  const labelByChar = new Map<string, string>()
  const roleByChar = new Map<string, 'protagonist' | 'supporting'>()
  const graphElementByChar = new Map<string, string>()
  const relationByPair = new Map<string, string>()

  const anchors = index.bible?.characterAnchors ?? []
  anchors.forEach((anchor, idx) => {
    const key = anchor.roleRef ?? anchor.name
    if (!key) return
    labelByChar.set(key, anchor.name || key)
    roleByChar.set(key, idx === 0 ? 'protagonist' : 'supporting')
  })

  for (const el of elements) {
    if (el.kind === 'script.scene_card') {
      const p = payloadOf(el)
      const ep = str(el.episodeRef ?? p.episodeRef ?? p.episode_ref)
      if (episodeRef && ep && ep !== episodeRef) continue
      const chars = Array.isArray(p.characters) ? p.characters : []
      for (const c of chars) {
        if (typeof c === 'string' && c.trim() && !labelByChar.has(c.trim())) {
          labelByChar.set(c.trim(), c.trim())
        }
      }
    }
    if (el.kind === 'script.context_graph') {
      const p = payloadOf(el)
      const nodes = Array.isArray(p.nodes) ? p.nodes : []
      const edges = Array.isArray(p.edges) ? p.edges : []
      const nodeIdToChar = new Map<string, string>()
      for (const rawNode of nodes) {
        if (!rawNode || typeof rawNode !== 'object') continue
        const n = rawNode as Record<string, unknown>
        const id = str(n.characterRef ?? n.character_ref ?? n.roleRef ?? n.id)
        const label = str(n.label ?? n.name)
        if (!id) continue
        const rawId = str(n.id) ?? id
        nodeIdToChar.set(rawId, id)
        if (label) labelByChar.set(id, label)
        graphElementByChar.set(id, el.elementId)
        const role = str(n.role)
        if (role === 'protagonist' || role === 'lead' || role === 'main') roleByChar.set(id, 'protagonist')
        else if (role === 'supporting') roleByChar.set(id, 'supporting')
      }
      for (const rawEdge of edges) {
        if (!rawEdge || typeof rawEdge !== 'object') continue
        const e = rawEdge as Record<string, unknown>
        const fromRaw = str(e.from)
        const toRaw = str(e.to)
        const relation = str(e.relation ?? e.label)
        if (!fromRaw || !toRaw || !relation) continue
        const from = nodeIdToChar.get(fromRaw) ?? fromRaw
        const to = nodeIdToChar.get(toRaw) ?? toRaw
        const pairKey = from < to ? `${from}\u0000${to}` : `${to}\u0000${from}`
        relationByPair.set(pairKey, relation)
      }
    }
  }

  const charStats = new Map<string, { shotCount: number; measuredDuration: number; measuredShots: number }>()
  const pairCounts = new Map<string, { from: string; to: string; sharedShotCount: number }>()
  let totalMeasuredDurationMicros = 0
  let unknownDurationShots = 0

  for (const shot of shots) {
    const chars = [...new Set(shot.characterRefs.filter((c) => typeof c === 'string' && c.trim()))]
    if (chars.length === 0) continue

    const hasDur = shot.plannedDurationMicros.kind === 'value' && Number.isFinite(shot.plannedDurationMicros.value) && shot.plannedDurationMicros.value > 0
    const dur = shot.plannedDurationMicros.kind === 'value' && hasDur ? shot.plannedDurationMicros.value : 0
    if (!hasDur) {
      unknownDurationShots += 1
    } else {
      totalMeasuredDurationMicros += dur
    }

    for (const c of chars) {
      const cur = charStats.get(c) ?? { shotCount: 0, measuredDuration: 0, measuredShots: 0 }
      cur.shotCount += 1
      if (hasDur) {
        cur.measuredDuration += dur
        cur.measuredShots += 1
      }
      charStats.set(c, cur)
    }

    for (let i = 0; i < chars.length; i += 1) {
      for (let j = i + 1; j < chars.length; j += 1) {
        const a = chars[i]!
        const b = chars[j]!
        const [from, to] = a < b ? [a, b] : [b, a]
        const key = `${from}\u0000${to}`
        const pair = pairCounts.get(key) ?? { from, to, sharedShotCount: 0 }
        pair.sharedShotCount += 1
        pairCounts.set(key, pair)
      }
    }
  }

  if (unknownDurationShots > 0) {
    gaps.push({ reason: 'field_absent', scope: 'shot', count: unknownDurationShots })
  }

  const characters: C6CharacterSlice[] = [...charStats.entries()]
    .map(([characterRef, stat]) => {
      const label = labelByChar.get(characterRef) ?? characterRef
      const role: C6CharacterSlice['role'] = roleByChar.get(characterRef) ?? 'unknown'
      const elementId = graphElementByChar.get(characterRef) ?? characterRef
      const agentRef: MuweaveAgentRefV1 = {
        elementId,
        owner: 'auctra',
        sourceRef: characterRef,
        title: label,
        domain: 'script',
      }
      const ref: ChartDatumRef = {
        kind: 'character',
        id: characterRef,
        label,
        agentRef,
      }
      const durationMicros = stat.measuredShots > 0 ? measuredValue(stat.measuredDuration) : measuredUnknown('field_absent')
      const shareRatio = totalMeasuredDurationMicros > 0 && stat.measuredShots > 0
        ? measuredValue(stat.measuredDuration / totalMeasuredDurationMicros)
        : measuredUnknown('field_absent')
      return {
        characterRef,
        label,
        role,
        shotCount: stat.shotCount,
        durationMicros,
        shareRatio,
        ref,
      }
    })
    .sort((a, b) => {
      const aDur = a.durationMicros.kind === 'value' ? a.durationMicros.value : -1
      const bDur = b.durationMicros.kind === 'value' ? b.durationMicros.value : -1
      return bDur - aDur || b.shotCount - a.shotCount || a.characterRef.localeCompare(b.characterRef)
    })

  const cooccurrences: C6CooccurrenceEdge[] = [...pairCounts.entries()]
    .map(([key, pair]) => {
      const relation = relationByPair.get(key)
      return {
        from: pair.from,
        to: pair.to,
        sharedShotCount: pair.sharedShotCount,
        ...(relation ? { relation } : {}),
      }
    })
    .sort((a, b) => b.sharedShotCount - a.sharedShotCount || a.from.localeCompare(b.from))

  const protagonists = characters.filter((c) => c.role === 'protagonist')
  const lead = protagonists[0]
  if (lead && lead.shareRatio.kind === 'value' && lead.durationMicros.kind === 'value') {
    if (lead.shareRatio.value < minProtagonistShare) {
      anomalies.push({
        id: `c6:under_share:${lead.characterRef}`,
        rule: 'protagonist_under_share',
        severity: 'warning',
        message: `主角 ${lead.label} 戏份占比 ${(lead.shareRatio.value * 100).toFixed(1)}% 低于 ${(minProtagonistShare * 100).toFixed(0)}%`,
        refs: [lead.ref],
      })
    }
    const leadDur = lead.durationMicros.value
    for (const other of characters) {
      if (other.characterRef === lead.characterRef) continue
      if (other.role === 'supporting' && other.durationMicros.kind === 'value' && other.durationMicros.value > leadDur) {
        anomalies.push({
          id: `c6:supporting_exceeds:${other.characterRef}`,
          rule: 'supporting_exceeds_protagonist',
          severity: 'warning',
          message: `配角 ${other.label} 戏份时长 (${(other.durationMicros.value / 1_000_000).toFixed(1)}s) 高于主角 ${lead.label} (${(leadDur / 1_000_000).toFixed(1)}s)`,
          refs: [other.ref, lead.ref],
        })
      }
    }
  }

  const status: ChartModel<C6CharacterShareData>['status'] =
    characters.length === 0 ? 'empty' : unknownDurationShots > 0 ? 'partial' : 'ready'

  return {
    id: 'c6_character_share',
    v: 1,
    revision: index.revision,
    status,
    data: {
      ...(episodeRef ? { episodeRef } : {}),
      characters,
      cooccurrences,
      totalMeasuredDurationMicros,
      unknownDurationShots,
    },
    anomalies,
    ...(status === 'empty'
      ? {
          empty: {
            reason: 'field_absent',
            guidance: '尚无角色出场镜头或关系图谱数据',
            cta: { kind: 'open_view', target: { roomId: 'muweave-drama', segment: 'scenes' } },
          },
        }
      : {}),
    gaps,
  }
}
