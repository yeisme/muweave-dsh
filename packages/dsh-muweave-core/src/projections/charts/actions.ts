import { formatAgentRefUri, type MuweaveAgentRefV1 } from '@yeisme/muweave-bundle/consumer'
import type { CapabilityKind, ProductionAnchorV1 } from '../../capability-protocol'
import type { ChartAction, ChartAnomaly, ChartDatumRef, ChartId, ChartNavTarget } from './types'

function isChartAnomaly(value: ChartDatumRef | ChartAnomaly | readonly ChartDatumRef[]): value is ChartAnomaly {
  return !Array.isArray(value) && typeof value === 'object' && value !== null && 'rule' in value && 'refs' in value
}

function encodeBase64Url(value: string): string {
  const bytes = new TextEncoder().encode(value)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function focusTokenForRef(ref: ChartDatumRef, chart: ChartId, segment: string, anomalyId?: string): string {
  if (ref.agentRef) {
    try {
      return formatAgentRefUri(ref.agentRef)
    } catch {
      // Fallback to mwf1 token if agentRef fails strict URI formatting.
    }
  }
  const payload = {
    v: 1,
    segment,
    chart,
    ...(anomalyId ? { anomalyId } : {}),
    ...(ref.kind === 'shot' || ref.kind === 'asset' || ref.kind === 'candidate' ? { subRef: ref.id } : {}),
    rawRef: ref.id,
  }
  const token = `mwf1:${encodeBase64Url(JSON.stringify(payload))}`
  return token.length <= 2048 ? token : `mwf1:${encodeBase64Url(JSON.stringify({ v: 1, segment, chart }))}`
}

function navTargetForRef(chart: ChartId, ref: ChartDatumRef | undefined, anomalyId?: string): ChartNavTarget {
  if (!ref) {
    switch (chart) {
      case 'c1_color_script':
      case 'c2_pacing':
      case 'c3_readiness':
        return { view: 'muweave-drama', segment: 'storyboard' }
      case 'c4_asset_health':
      case 'c7_take_quality':
        return { view: 'muweave-assets', segment: chart === 'c4_asset_health' ? 'masters' : 'candidates' }
      case 'c5_dual_timeline':
      case 'c6_character_share':
        return { view: 'muweave-drama', segment: 'scenes' }
      case 'c8_cost_ledger':
        return { view: 'muweave-workbench', segment: 'charts' }
    }
  }

  let view: ChartNavTarget['view'] = 'muweave-drama'
  let segment = 'storyboard'

  switch (chart) {
    case 'c1_color_script':
    case 'c3_readiness':
      if (ref.kind === 'asset') {
        view = 'muweave-assets'
        segment = 'masters'
      } else if (ref.kind === 'candidate') {
        view = 'muweave-assets'
        segment = 'candidates'
      } else {
        view = 'muweave-drama'
        segment = 'storyboard'
      }
      break
    case 'c2_pacing':
      view = 'muweave-drama'
      segment = ref.kind === 'scene' ? 'scenes' : 'storyboard'
      break
    case 'c4_asset_health':
      view = 'muweave-assets'
      segment = ref.kind === 'shot' ? 'usage' : 'masters'
      break
    case 'c5_dual_timeline':
    case 'c6_character_share':
      view = 'muweave-drama'
      segment = ref.kind === 'shot' ? 'storyboard' : 'scenes'
      break
    case 'c7_take_quality':
      if (ref.kind === 'shot' || ref.kind === 'job') {
        view = 'muweave-drama'
        segment = 'storyboard'
      } else {
        view = 'muweave-assets'
        segment = 'candidates'
      }
      break
    case 'c8_cost_ledger':
      if (ref.kind === 'shot') {
        view = 'muweave-drama'
        segment = 'storyboard'
      } else {
        view = 'muweave-workbench'
        segment = 'charts'
      }
      break
  }

  return {
    view,
    segment,
    focus: focusTokenForRef(ref, chart, segment, anomalyId),
  }
}

function toAgentRef(chart: ChartId, ref: ChartDatumRef): MuweaveAgentRefV1 {
  if (ref.agentRef) return ref.agentRef
  return {
    elementId: ref.id,
    owner: chart === 'c4_asset_health' || chart === 'c7_take_quality' ? 'eikona' : chart === 'c5_dual_timeline' || chart === 'c6_character_share' ? 'auctra' : 'scaena',
    sourceRef: ref.id,
    title: ref.label || ref.id,
    ...(ref.kind === 'shot' ? { shotRef: ref.id } : {}),
    ...(ref.kind === 'scene' ? { sceneRef: ref.id } : {}),
    ...(ref.kind === 'asset' ? { assetRef: ref.id } : {}),
    ...(ref.kind === 'candidate' ? { artifactId: ref.id } : {}),
  }
}

function templateIdFor(chart: ChartId, anomaly?: ChartAnomaly): string {
  if (chart === 'c2_pacing' || anomaly?.rule === 'missing_hook' || anomaly?.rule === 'dull_shot') {
    return 'guided.fix-pacing.v1'
  }
  if (chart === 'c4_asset_health' || anomaly?.rule === 'unfrozen_cross_episode') {
    return 'guided.fix-masters.v1'
  }
  return `chart.${chart}.v1`
}

function anchorsFromRefs(refs: readonly ChartDatumRef[]): ProductionAnchorV1[] {
  const seen = new Set<string>()
  const out: ProductionAnchorV1[] = []
  for (const ref of refs) {
    const shotRef = ref.anchor?.shotRef ?? ref.agentRef?.shotRef ?? (ref.kind === 'shot' ? ref.id : undefined)
    const sceneRef = ref.anchor?.sceneRef ?? ref.agentRef?.sceneRef ?? (ref.kind === 'scene' ? ref.id : undefined)
    const episodeRef = ref.anchor?.episodeRef
    const key = `${episodeRef ?? ''}:${sceneRef ?? ''}:${shotRef ?? ''}`
    if (!shotRef && !sceneRef && !episodeRef) continue
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      ...(episodeRef ? { episodeRef } : {}),
      ...(sceneRef ? { sceneRef } : {}),
      ...(shotRef ? { shotRef } : {}),
    })
  }
  return out
}

function capabilityKindForChart(chart: ChartId): CapabilityKind {
  return chart === 'c7_take_quality' || chart === 'c1_color_script' || chart === 'c3_readiness' ? 'image' : 'image'
}

export function chartActionsFor(
  chart: ChartId,
  target: ChartDatumRef | ChartAnomaly | readonly ChartDatumRef[],
): readonly ChartAction[] {
  const anomaly = isChartAnomaly(target) ? target : undefined
  const refs: readonly ChartDatumRef[] = anomaly ? anomaly.refs : Array.isArray(target) ? target : [target]
  const actions: ChartAction[] = []

  if (refs.length > 0 || anomaly) {
    actions.push({
      type: 'locate',
      target: navTargetForRef(chart, refs[0], anomaly?.id),
    })
  }

  const agentRefs = refs.map((ref) => toAgentRef(chart, ref))
  if (agentRefs.length > 0) {
    actions.push({
      type: 'stage_to_agent',
      refs: agentRefs,
      templateId: templateIdFor(chart, anomaly),
      context: {
        chart,
        ...(anomaly ? { anomalyId: anomaly.id } : {}),
      },
    })
  }

  if (chart === 'c3_readiness' || chart === 'c1_color_script' || chart === 'c7_take_quality') {
    const anchors = anchorsFromRefs(refs)
    if (anchors.length > 0) {
      actions.push({
        type: 'batch_estimate',
        capabilityKind: capabilityKindForChart(chart),
        anchors,
      })
    }
  }

  return actions
}
