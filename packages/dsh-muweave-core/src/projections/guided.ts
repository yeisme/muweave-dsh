import type { MuweaveAgentRefV1 } from '@yeisme/muweave-bundle/consumer'
import type { CapabilityKind, ProductionAnchorV1 } from '../capability-protocol'
import type { DataGap, Measured } from './measured'
import { measuredUnknown, measuredValue } from './measured'
import type { ProductionIndex } from './production-index'

export type GuidedMilestoneId = 'project_bible' | 'script_pacing' | 'masters' | 'storyboard' | 'generation_qc' | 'handoff'
export type GuidedMilestoneStatus = 'done' | 'active' | 'blocked' | 'todo'
export interface GuidedBlocker { id: string; severity: 'blocking' | 'warning'; rule: string; count: number; refs: readonly MuweaveAgentRefV1[] }
export interface GuidedMilestone { id: GuidedMilestoneId; status: GuidedMilestoneStatus; progress: Measured<number>; blockers: readonly GuidedBlocker[] }
export type GuidedCta =
  | { kind: 'agent_prompt'; templateId: string; slots: Record<string, string | number> }
  | { kind: 'open_view'; target: { roomId: string; segment?: string; focus?: string } }
  | { kind: 'estimate_batch'; capabilityKind: CapabilityKind; anchors: readonly ProductionAnchorV1[] }
  | { kind: 'sync' }
  | { kind: 'bind' }
export interface GuidedNextAction { id: string; milestone: GuidedMilestoneId; severity: 'blocking' | 'warning' | 'info'; title: string; detail: string; counts: Readonly<Record<string, number>>; refs: readonly MuweaveAgentRefV1[]; cta: GuidedCta }
export interface GuidedProjectionV1 { v: 1; revision: string; bound: boolean; current: GuidedMilestoneId; milestones: readonly GuidedMilestone[]; nextAction: GuidedNextAction | null; gaps: readonly DataGap[] }

const ids: readonly GuidedMilestoneId[] = ['project_bible', 'script_pacing', 'masters', 'storyboard', 'generation_qc', 'handoff']
function refs(ids: readonly string[]): MuweaveAgentRefV1[] { return ids.slice(0, 16).map((id) => ({ elementId: id, owner: 'muweave', sourceRef: id, title: id } as MuweaveAgentRefV1)) }
function ratio(done: number, total: number, unknown: boolean): Measured<number> { return unknown ? measuredUnknown('field_absent') : measuredValue(total ? Math.max(0, Math.min(1, done / total)) : 0) }

export function deriveGuidedMilestones(index: ProductionIndex): readonly GuidedMilestone[] {
  if (!index.bound || index.episodes.length === 0) return ids.map((id) => ({ id, status: 'todo', progress: measuredUnknown('unbound'), blockers: [] }))
  const bibleDone = Boolean(index.bible && index.episodes.length > 0 && index.bible.characterAnchors.length > 0 && index.bible.visualGrammar.styleDirective && index.bible.colorPalette.length > 0)
  const mastersTotal = index.assets.filter((a) => a.kind === 'character' || a.kind === 'scene').length
  const mastersDone = index.assets.filter((a) => (a.kind === 'character' || a.kind === 'scene') && a.locked && a.fourAxes.currentUsability === 'ready').length
  const storyboardKnown = index.shotsInOrder.length > 0
  const storyboardDone = index.shotsInOrder.filter((s) => s.plannedDurationMicros.kind === 'value' && s.masterRefs.length > 0).length
  const mediaDone = index.shotsInOrder.filter((s) => s.media.some((m) => m.role === 'keyframe' || m.role === 'video')).length
  const qcClean = !index.qc || index.qc.counts.blocker === 0
  const pending = index.candidates.filter((c) => c.review === 'unreviewed' || c.review === 'pending' || c.review === 'in_review').length
  const values: Record<GuidedMilestoneId, { progress: Measured<number>; done: boolean; blockers: GuidedBlocker[] }> = {
    project_bible: { progress: ratio(bibleDone ? 1 : 0, 1, !index.bible), done: bibleDone, blockers: bibleDone ? [] : [{ id: 'bible_missing', severity: 'blocking', rule: 'continuity bible requires characters and visual style', count: 1, refs: refs(['project:bible']) }] },
    script_pacing: { progress: ratio(index.episodes.filter((e) => e.sceneRefs.length > 0 && (e.scenesWithBeats?.length ?? 0) === e.sceneRefs.length).length, index.episodes.length, index.episodes.length === 0), done: index.episodes.length > 0 && index.episodes.every((e) => e.sceneRefs.length > 0 && (e.scenesWithBeats?.length ?? 0) === e.sceneRefs.length), blockers: index.episodes.length > 0 && index.episodes.every((e) => e.sceneRefs.length > 0 && (e.scenesWithBeats?.length ?? 0) === e.sceneRefs.length) ? [] : [{ id: 'scene_missing', severity: 'blocking', rule: 'every episode needs a scene card with beats', count: Math.max(1, index.episodes.filter((e) => e.sceneRefs.length === 0 || (e.scenesWithBeats?.length ?? 0) < e.sceneRefs.length).length), refs: refs(index.episodes.map((e) => e.episodeRef)) }] },
    masters: { progress: ratio(mastersDone, mastersTotal, mastersTotal === 0), done: mastersTotal > 0 && mastersDone === mastersTotal, blockers: mastersDone === mastersTotal && mastersTotal > 0 ? [] : [{ id: 'masters_missing', severity: 'blocking', rule: 'principal characters and locations need locked masters', count: Math.max(0, mastersTotal - mastersDone), refs: refs(index.assets.filter((a) => !a.locked).map((a) => a.assetRef)) }] },
    storyboard: { progress: ratio(storyboardDone, index.shotsInOrder.length, !storyboardKnown), done: storyboardKnown && storyboardDone === index.shotsInOrder.length, blockers: storyboardDone === index.shotsInOrder.length && storyboardKnown ? [] : [{ id: 'storyboard_missing', severity: 'blocking', rule: 'shots need duration and master references', count: Math.max(0, index.shotsInOrder.length - storyboardDone), refs: refs(index.shotsInOrder.filter((s) => s.plannedDurationMicros.kind !== 'value' || s.masterRefs.length === 0).map((s) => s.shotRef)) }] },
    generation_qc: { progress: ratio(mediaDone, index.shotsInOrder.length, !storyboardKnown), done: storyboardKnown && mediaDone === index.shotsInOrder.length && qcClean && pending === 0, blockers: pending > 0 ? [{ id: 'candidate_review', severity: 'blocking', rule: 'candidate review pending', count: pending, refs: refs(index.candidates.map((c) => c.artifactId)) }] : [] },
    handoff: { progress: index.handoffReady ? measuredValue(1) : measuredUnknown('not_reported'), done: index.handoffReady === true, blockers: index.handoffReady ? [] : [{ id: 'handoff_missing', severity: 'blocking', rule: 'no handoff artifact reported', count: 1, refs: [] }] },
  }
  let priorDone = true
  return ids.map((id) => { const item = values[id]; const status: GuidedMilestoneStatus = item.done ? 'done' : !priorDone ? 'todo' : item.blockers.some((b) => b.severity === 'blocking') ? 'blocked' : 'active'; priorDone = priorDone && item.done; return { id, status, progress: item.progress, blockers: item.blockers } })
}

export function deriveNextAction(milestones: readonly GuidedMilestone[], index: ProductionIndex): GuidedNextAction | null {
  if (!index.bound) return { id: 'bind', milestone: 'project_bible', severity: 'blocking', title: '绑定项目工作区', detail: '先绑定并同步 .muweave 工作区', counts: {}, refs: [], cta: { kind: 'bind' } }
  if (index.gaps.some((g) => g.reason === 'not_synced')) return { id: 'sync', milestone: 'project_bible', severity: 'blocking', title: '同步项目数据', detail: '工作区数据尚未同步', counts: {}, refs: [], cta: { kind: 'sync' } }
  const current = milestones.find((milestone) => milestone.status !== 'done') ?? milestones[milestones.length - 1]
  const qcRed = index.qc?.counts.blocker ?? 0
  if (qcRed > 0) {
    const firstRed = index.qc?.findings.find((finding) => finding.severity === 'blocker' && finding.shotRef)?.shotRef
    return { id: 'qc-red', milestone: 'generation_qc', severity: 'blocking', title: '当前集存在质检红灯', detail: '打开剧本与分镜并聚焦首个红灯镜头', counts: { red: qcRed }, refs: refs(firstRed ? [firstRed] : []), cta: { kind: 'open_view', target: { roomId: 'muweave-drama', segment: 'storyboard', ...(firstRed ? { focus: firstRed } : {}) } } }
  }
  const missingMasters = index.assets.filter((asset) => !asset.locked && (asset.kind === 'character' || asset.kind === 'scene'))
  if (missingMasters.length > 0) {
    return { id: 'fix-masters', milestone: 'masters', severity: 'blocking', title: `${missingMasters.length} 个主体缺冻结母版`, detail: '派 Agent 补齐三视图与场景母版', counts: { missing: missingMasters.length }, refs: refs(missingMasters.map((asset) => asset.assetRef)), cta: { kind: 'agent_prompt', templateId: 'guided.fix-masters.v1', slots: { count: missingMasters.length } } }
  }
  const missingKeyframes = index.shotsInOrder.filter((shot) => !shot.media.some((media) => media.role === 'keyframe' || media.role === 'video'))
  if (missingKeyframes.length > 0) {
    return { id: 'estimate-keyframes', milestone: 'storyboard', severity: 'blocking', title: `${missingKeyframes.length} 镜缺关键帧`, detail: '估价并提交审批', counts: { shots: missingKeyframes.length }, refs: refs(missingKeyframes.map((shot) => shot.shotRef)), cta: { kind: 'estimate_batch', capabilityKind: 'image', anchors: missingKeyframes.map((shot) => ({ shotRef: shot.shotRef, sceneRef: shot.sceneRef, episodeRef: shot.episodeRef })) } }
  }
  const pendingCandidates = index.candidates.filter((candidate) => candidate.review === 'unreviewed' || candidate.review === 'pending' || candidate.review === 'in_review')
  if (pendingCandidates.length > 0) {
    return { id: 'review-candidates', milestone: 'generation_qc', severity: 'warning', title: '候选待定妆审阅', detail: '打开资产库候选叠进行审阅', counts: { candidates: pendingCandidates.length }, refs: refs(pendingCandidates.map((candidate) => candidate.artifactId)), cta: { kind: 'open_view', target: { roomId: 'muweave-assets', segment: 'candidates' } } }
  }
  if ((index.pacingIssues?.length ?? 0) > 0) {
    const count = index.pacingIssues!.length
    return { id: 'fix-pacing', milestone: 'script_pacing', severity: 'warning', title: '节奏存在待修镜头', detail: '派 Agent 修复开场钩子与中段闷镜', counts: { issues: count }, refs: refs(index.pacingIssues!.map((issue) => issue.shotRef ?? issue.sceneRef ?? '')), cta: { kind: 'agent_prompt', templateId: 'guided.fix-pacing.v1', slots: { count } } }
  }
  if (!index.handoffReady) return { id: 'open-handoff', milestone: 'handoff', severity: 'info', title: '导出移交', detail: '打开剧本与分镜的移交段', counts: {}, refs: [], cta: { kind: 'open_view', target: { roomId: 'muweave-drama', segment: 'handoff' } } }
  if (!current) return null
  return { id: `open-${current.id}`, milestone: current.id, severity: current.status === 'blocked' ? 'blocking' : 'info', title: '继续当前阶段', detail: '打开对应工作区视图', counts: {}, refs: [], cta: { kind: 'open_view', target: { roomId: current.id === 'handoff' ? 'muweave-drama' : 'muweave-workbench', segment: current.id } } }
}

export function deriveGuidedProjection(index: ProductionIndex): GuidedProjectionV1 { const milestones = deriveGuidedMilestones(index); return { v: 1, revision: index.revision, bound: index.bound, current: milestones.find((m) => m.status !== 'done')?.id ?? 'handoff', milestones, nextAction: deriveNextAction(milestones, index), gaps: index.gaps } }
