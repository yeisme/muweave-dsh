import { isDigestPlaceholderTone } from '@yeisme/muweave-bundle/consumer'
import type { CanvasNode, ClusterBy } from './model'

function scoreOf(node: CanvasNode): number | undefined {
  const value = (node.data as { score?: unknown } | undefined)?.score
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (value && typeof value === 'object' && 'kind' in value && (value as { kind?: string }).kind === 'value') {
    const measured = (value as { value?: unknown }).value
    if (typeof measured === 'number' && Number.isFinite(measured)) return measured
  }
  const match = node.badgeLabel?.match(/(?:^|\D)(\d{1,3})(?:\D|$)/)
  return match ? Number(match[1]) : undefined
}

function characterKey(node: CanvasNode): string {
  const data = node.data as { characterRefs?: unknown; character?: unknown; characterRef?: unknown } | undefined
  const agent = (node.agentRef as (typeof node.agentRef & { entityRef?: string }) | undefined)?.entityRef ?? node.agentRef?.assetRef
  const value = Array.isArray(data?.characterRefs) ? data.characterRefs.find((item): item is string => typeof item === 'string' && item.length > 0) : typeof data?.characterRefs === 'string' ? data.characterRefs : typeof data?.character === 'string' ? data.character : typeof data?.characterRef === 'string' ? data.characterRef : agent
  return value || node.laneId || 'unassigned'
}

export function clusterNodes(nodes: readonly CanvasNode[], by: ClusterBy): { order: readonly string[]; clusters: readonly { key: string; label: string; ids: readonly string[] }[] } {
  if (by === 'none') return { order: nodes.map((node) => node.id), clusters: [] }
  const groups = new Map<string, string[]>()
  const labels = new Map<string, string>()
  for (const node of nodes) {
    let key = 'unassigned'
    let label = '未分配'
    if (by === 'hue') {
      const tone = node.dominantTone
      const placeholderToneSource = (node as CanvasNode & { toneSource?: string }).toneSource ?? (node.data as { toneSource?: string } | undefined)?.toneSource
      const placeholder = isDigestPlaceholderTone({ dominantTone: tone, toneSource: placeholderToneSource as 'digest_placeholder' | 'owner' | undefined, sha256: node.sha256 })
      if (placeholder || !tone || !Number.isFinite(tone.c) || tone.c <= 0.001 || !Number.isFinite(tone.h)) { key = 'unmeasured'; label = '未测色' }
      else { const bucket = Math.min(11, Math.max(0, Math.floor((((tone.h % 360) + 360) % 360) / 30))); key = `hue:${bucket}`; label = `${bucket * 30}–${bucket * 30 + 30}°` }
    } else if (by === 'score') {
      const score = scoreOf(node)
      if (score === undefined) { key = 'none'; label = '无评分' }
      else if (score >= 85) { key = '85_plus'; label = '≥85' }
      else if (score >= 70) { key = '70_84'; label = '70–84' }
      else { key = 'under_70'; label = '<70' }
    } else { key = characterKey(node); label = key === 'unassigned' ? '未分配' : key }
    const ids = groups.get(key) ?? []
    ids.push(node.id); groups.set(key, ids); labels.set(key, label)
  }
  const clusters = [...groups.entries()].map(([key, ids]) => ({ key, label: labels.get(key) ?? key, ids }))
  return { order: clusters.flatMap((cluster) => cluster.ids), clusters }
}
