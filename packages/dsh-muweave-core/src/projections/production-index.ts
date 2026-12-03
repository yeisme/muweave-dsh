import type { MuweaveElementSummaryV1, MuweaveElementV1, MuweaveIndexV1, MuweaveOklchToneV1, MuweaveShotMediaEntryV1 } from '@yeisme/muweave-bundle/consumer'
import type { CapabilityKind, JobRecordV1, ShotMediaLinkV1 } from '../capability-protocol'
import type { ContinuityBibleV1, EpisodeQcReportV1, ShotReviewStatus } from '../protocol'
import type { DataGap, Measured } from './measured'
import { measuredUnknown, measuredValue } from './measured'

export type FourAxes = { scaenaAdmission: string; subjectFreeze: string; productionAcceptance: string; currentUsability: string }
export type DramaQcReportV1 = EpisodeQcReportV1
export interface VaultOverlayV1 { v?: 1; revision: string; pockets: readonly { pocketId: string; label: string; itemIds: readonly string[] }[]; archived: readonly string[] }
export type VaultOp =
  | { op: 'pocket.assign' | 'pocket.unassign'; itemIds: readonly string[]; pocketId: string }
  | { op: 'archive.set'; itemIds: readonly string[]; archived: boolean }
  | { op: 'shot.media.link' | 'shot.media.unlink'; link: ShotMediaLinkV1 }
  | { op: 'candidate.review'; artifactId: string; decision: 'accept' | 'reject' }
  | { op: 'master.bind'; assetRef: string; artifactId: string; previousArtifactId?: string }
export interface VaultBatchV1 { batchId: string; label: string; ops: readonly VaultOp[]; inverse: readonly VaultOp[]; undoable: boolean; baseRevision: string; createdAt: string; state: 'applied' | 'undone' | 'partial' | 'failed' }

export interface BundleReadModel {
  index?: MuweaveIndexV1 | null
  elements?: readonly (MuweaveElementV1 | MuweaveElementSummaryV1)[]
  manifest?: { revision?: number; projectId?: string; bindings?: { shotMedia?: readonly MuweaveShotMediaEntryV1[] } } | null
  bindings?: { shotMedia?: readonly MuweaveShotMediaEntryV1[] }
  revision?: string | number
  bound?: boolean
}
export type MuweaveBundleReadModel = BundleReadModel

export interface EpisodeNode { episodeRef: string; index: number; sceneRefs: readonly string[]; scenesWithBeats?: readonly string[]; shotRefs: readonly string[] }
export interface ShotNode { shotRef: string; episodeRef?: string; sceneRef?: string; index: number; plannedDurationMicros: Measured<number>; characterRefs: readonly string[]; masterRefs: readonly string[]; media: readonly MuweaveShotMediaEntryV1[]; review: Measured<ShotReviewStatus | string>; qc: Measured<'red' | 'yellow' | 'green'> }
export interface AssetNode { assetRef: string; kind: 'character' | 'scene' | 'prop' | 'visual_ref' | 'voice_ref' | string; fourAxes: FourAxes; locked: boolean; episodeRefs: readonly string[]; shotRefs: readonly string[]; artifactId?: string; elementId?: string; sha256?: string; modelRef?: string; aspectRatio?: number; score?: Measured<number>; archived?: boolean }
export interface CandidateNode { artifactId: string; groupId?: string; runId?: string; shotRef?: string; capabilityId?: string; round?: number; score: Measured<number>; review: string; spec: { state: 'ok' | 'anomaly' | 'unknown'; width?: number; height?: number }; createdAt?: string; accepted?: boolean; assetRef?: string; elementId?: string; sha256?: string; modelRef?: string; aspectRatio?: number }
export interface ProductionIndexInput { bundle: MuweaveBundleReadModel | null; jobs: readonly JobRecordV1[]; qc?: EpisodeQcReportV1 | null; bible?: ContinuityBibleV1 | null; overlay?: VaultOverlayV1 | null; measuredTones?: ReadonlyMap<string, MuweaveOklchToneV1> }
export interface ProductionIndex { revision: string; bound: boolean; episodes: readonly EpisodeNode[]; shotsInOrder: readonly ShotNode[]; assets: readonly AssetNode[]; candidates: readonly CandidateNode[]; jobsByAnchor: ReadonlyMap<string, readonly JobRecordV1[]>; gaps: readonly DataGap[]; handoffReady?: boolean; pacingIssues?: readonly { sceneRef?: string; shotRef?: string; reason: 'missing_hook' | 'dull_shot' }[]; bible?: ContinuityBibleV1 | null; qc?: EpisodeQcReportV1 | null; overlay?: VaultOverlayV1 | null; measuredTones?: ReadonlyMap<string, MuweaveOklchToneV1> }

function payloadOf(el: MuweaveElementV1 | MuweaveElementSummaryV1): Record<string, unknown> { return 'payload' in el && el.payload && typeof el.payload === 'object' ? el.payload as Record<string, unknown> : {} }
function str(value: unknown): string | undefined { return typeof value === 'string' && value ? value : undefined }
function num(value: unknown): number | undefined { return typeof value === 'number' && Number.isFinite(value) ? value : undefined }
function axis(value: unknown, fallback: string): string { return typeof value === 'string' && value ? value : fallback }
function stableRevision(input: ProductionIndexInput, elements: readonly (MuweaveElementV1 | MuweaveElementSummaryV1)[]): string {
  return [String(input.bundle?.revision ?? input.bundle?.index?.revision ?? '0'), String(input.bundle?.manifest?.revision ?? ''), String(input.overlay?.revision ?? ''), String(input.jobs.length), String(elements.length)].join(':')
}

export function buildProductionIndex(input: ProductionIndexInput): ProductionIndex {
  const elements = input.bundle?.elements ?? input.bundle?.index?.elements ?? []
  const bound = Boolean(input.bundle && (input.bundle.bound ?? elements.length > 0))
  const gaps: DataGap[] = []
  if (!input.bundle) gaps.push({ reason: 'unbound', scope: 'project', count: 1 })
  else if (!elements.length) gaps.push({ reason: 'not_synced', scope: 'project', count: 1 })
  const shots: ShotNode[] = []
  const episodes = new Map<string, { scenes: Set<string>; shots: string[] }>()
  const assets: AssetNode[] = []
  const candidates: CandidateNode[] = []
  const assetMediaKeys = new Map<string, { elementId?: string; artifactId?: string; sha256?: string; modelRef?: string; aspectRatio?: number }>()
  let handoffReady = false
  const scenesWithBeats = new Map<string, Set<string>>()
  const scenePacing = new Map<string, { hasBeats: boolean; hasHook: boolean }>()
  const media = input.bundle?.manifest?.bindings?.shotMedia ?? input.bundle?.bindings?.shotMedia ?? []
  const mediaByShot = new Map<string, MuweaveShotMediaEntryV1[]>()
  for (const entry of media) { const list = mediaByShot.get(entry.shotRef) ?? []; list.push(entry); mediaByShot.set(entry.shotRef, list) }
  for (const el of elements) {
    const payload = payloadOf(el)
    if (el.kind === 'script.scene_card') {
      const episodeRef = str(el.episodeRef ?? payload.episodeRef ?? payload.episode_ref)
      const sceneRef = str(el.sceneRef ?? payload.sceneRef ?? payload.scene_ref)
      const beats = Array.isArray(payload.beats) ? payload.beats : []
      if (episodeRef) {
        const ep = episodes.get(episodeRef) ?? { scenes: new Set<string>(), shots: [] }
        if (sceneRef) ep.scenes.add(sceneRef)
        episodes.set(episodeRef, ep)
        if (sceneRef && beats.length > 0) (scenesWithBeats.get(episodeRef) ?? (scenesWithBeats.set(episodeRef, new Set<string>()), scenesWithBeats.get(episodeRef)!)).add(sceneRef)
      }
      if (sceneRef) {
        const hasHook = beats.some((beat) => {
          if (beat && typeof beat === 'object') {
            const item = beat as Record<string, unknown>
            if (item.hook === true || item.isHook === true) return true
            return Object.values(item).some((value) => typeof value === 'string' && /hook|钩子/i.test(value))
          }
          return typeof beat === 'string' && /hook|钩子/i.test(beat)
        })
        scenePacing.set(sceneRef, { hasBeats: beats.length > 0, hasHook })
      }
    }
    if (el.kind === 'drama.storyboard_table') {
      const rows = Array.isArray(payload.rows) ? payload.rows : []
      rows.forEach((raw, rowIndex) => {
        const row = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
        const shotRef = str(row.shotRef ?? row.shot_ref); if (!shotRef) return
        const episodeRef = str(row.episodeRef ?? row.episode_ref ?? el.episodeRef)
        const sceneRef = str(row.sceneRef ?? row.scene_ref)
        if (sceneRef && !scenePacing.has(sceneRef)) scenePacing.set(sceneRef, { hasBeats: false, hasHook: false })
        const duration = num(row.plannedDurationMicros ?? row.planned_duration_micros)
        const cells = row.cells && typeof row.cells === 'object' ? row.cells as Record<string, unknown> : {}
        const chars = Array.isArray(row.characterRefs) ? row.characterRefs.filter((v): v is string => typeof v === 'string') : Array.isArray(cells.characters) ? cells.characters.filter((v): v is string => typeof v === 'string') : []
        const mediaItems = mediaByShot.get(shotRef) ?? []
        shots.push({ shotRef, ...(episodeRef ? { episodeRef } : {}), ...(sceneRef ? { sceneRef } : {}), index: num(row.order) ?? rowIndex, plannedDurationMicros: duration === undefined ? measuredUnknown('field_absent') : measuredValue(duration), characterRefs: chars, masterRefs: Array.isArray(row.masterRefs) ? row.masterRefs.filter((v): v is string => typeof v === 'string') : [], media: mediaItems, review: measuredUnknown('not_reported'), qc: measuredUnknown('not_reported') })
        if (episodeRef) { const ep = episodes.get(episodeRef) ?? { scenes: new Set<string>(), shots: [] }; if (sceneRef) ep.scenes.add(sceneRef); ep.shots.push(shotRef); episodes.set(episodeRef, ep) }
      })
    }
    if (el.kind === 'drama.asset_readiness') {
      const rows = Array.isArray(payload.assets) ? payload.assets : []
      rows.forEach((raw) => { const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>; const assetRef = str(item.assetRef ?? item.asset_ref); if (!assetRef) return; const axesRaw = item.axes && typeof item.axes === 'object' ? item.axes as Record<string, unknown> : item; const keys = { elementId: str(item.elementId ?? item.element_id) ?? el.elementId, artifactId: str(item.artifactId ?? item.artifact_id) ?? assetRef, sha256: str(item.sha256) }; assetMediaKeys.set(assetRef, { ...(assetMediaKeys.get(assetRef) ?? {}), ...Object.fromEntries(Object.entries(keys).filter(([, value]) => value !== undefined)) }); assets.push({ assetRef, kind: str(item.role ?? item.kind) ?? 'visual_ref', fourAxes: { scaenaAdmission: axis(axesRaw.scaenaAdmission ?? axesRaw.scaena_admission, 'unknown'), subjectFreeze: axis(axesRaw.subjectFreeze ?? axesRaw.subject_freeze, 'unknown'), productionAcceptance: axis(axesRaw.productionAcceptance ?? axesRaw.production_acceptance, 'unknown'), currentUsability: axis(axesRaw.currentUsability ?? axesRaw.current_usability, 'unknown') }, locked: axis(axesRaw.subjectFreeze ?? axesRaw.subject_freeze, '') === 'ready', episodeRefs: [], shotRefs: [], elementId: keys.elementId, artifactId: keys.artifactId, sha256: keys.sha256, archived: input.overlay?.archived.includes(assetRef) }) })
    }
    if (el.kind === 'eikona.master_binding') {
      const assetRef = str(payload.assetRef ?? payload.asset_ref ?? el.sourceRef)
      if (assetRef) {
        const keys = { elementId: el.elementId, artifactId: str(payload.artifactId ?? payload.artifact_id), sha256: str(payload.sha256 ?? el.mediaBlobs?.[0]?.blobDigest), modelRef: str(payload.modelRef ?? payload.model_ref), aspectRatio: num(payload.aspectRatio ?? payload.aspect_ratio) }
        assetMediaKeys.set(assetRef, { ...(assetMediaKeys.get(assetRef) ?? {}), ...Object.fromEntries(Object.entries(keys).filter(([, value]) => value !== undefined)) })
        const existing = assets.find((asset) => asset.assetRef === assetRef)
        if (existing) { existing.locked = true; existing.elementId = existing.elementId ?? keys.elementId; existing.artifactId = existing.artifactId ?? keys.artifactId; existing.sha256 = existing.sha256 ?? keys.sha256; existing.modelRef = existing.modelRef ?? keys.modelRef; existing.aspectRatio = existing.aspectRatio ?? keys.aspectRatio }
        else assets.push({ assetRef, kind: el.role === 'scene' ? 'scene' : 'character', fourAxes: { scaenaAdmission: 'ready', subjectFreeze: 'ready', productionAcceptance: 'ready', currentUsability: 'ready' }, locked: true, episodeRefs: [], shotRefs: [], elementId: keys.elementId, artifactId: keys.artifactId, sha256: keys.sha256, modelRef: keys.modelRef, aspectRatio: keys.aspectRatio })
      }
    }
    if (el.kind === 'drama.edit_timeline' || el.kind === 'eikona.handoff') handoffReady = true
    if (el.kind === 'eikona.candidate_group') {
      const groupId = str(payload.groupId ?? payload.candidateGroupId ?? el.elementId)
      const rows = Array.isArray(payload.candidates) ? payload.candidates : []
      rows.forEach((raw, rowIndex) => { const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>; const artifactId = str(item.artifactId ?? item.artifact_id); if (!artifactId) return; const score = num(item.overallScore); const width = num(item.width); const height = num(item.height); const linked = media.find((m) => m.artifactId === artifactId || (m.elementId === el.elementId && m.artifactId === artifactId) || (str(item.sha256) && m.sha256 === str(item.sha256))); const review = str(item.review ?? item.reviewState ?? item.status) ?? 'unreviewed'; const runId = str(item.runId ?? item.run_id ?? payload.runId ?? payload.run_id); candidates.push({ artifactId, ...(groupId ? { groupId } : {}), ...(runId ? { runId } : {}), ...(str(item.shotRef) ? { shotRef: str(item.shotRef) } : linked?.shotRef ? { shotRef: linked.shotRef } : {}), ...(str(item.capabilityId) ? { capabilityId: str(item.capabilityId) } : {}), round: num(item.round) ?? rowIndex, score: score === undefined ? measuredUnknown('field_absent') : measuredValue(score), review, spec: width && height ? { state: width > 0 && height > 0 ? 'ok' : 'anomaly', width, height } : { state: 'unknown' }, createdAt: str(item.createdAt ?? item.created_at), accepted: review === 'accepted' || review === 'accept', elementId: el.elementId, sha256: str(item.sha256), modelRef: str(item.modelRef ?? item.model_ref), aspectRatio: num(item.aspectRatio ?? item.aspect_ratio) ?? (width && height ? Math.round((width / height) * 10000) / 10000 : undefined) }) })
    }
  }
  shots.sort((a, b) => (a.episodeRef ?? '').localeCompare(b.episodeRef ?? '') || a.index - b.index || a.shotRef.localeCompare(b.shotRef))
  const shotsByRef = new Map(shots.map((shot) => [shot.shotRef, shot]))
  for (const asset of assets) {
    const keys = assetMediaKeys.get(asset.assetRef) ?? { elementId: asset.elementId, artifactId: asset.artifactId, sha256: asset.sha256 }
    const linked = media.filter((entry) => (keys.artifactId && entry.artifactId === keys.artifactId) || (keys.elementId && entry.elementId === keys.elementId) || (keys.sha256 && entry.sha256 === keys.sha256))
    const shotRefs = [...new Set(linked.map((entry) => entry.shotRef))]
    const episodeRefs = [...new Set(linked.map((entry) => entry.episodeRef ?? shotsByRef.get(entry.shotRef)?.episodeRef).filter((value): value is string => Boolean(value)))]
    asset.shotRefs = shotRefs
    asset.episodeRefs = episodeRefs
  }
  const episodeNodes = [...episodes.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([episodeRef, value], index) => ({ episodeRef, index, sceneRefs: [...value.scenes], scenesWithBeats: [...(scenesWithBeats.get(episodeRef) ?? [])], shotRefs: value.shots }))
  const jobsByAnchor = new Map<string, JobRecordV1[]>()
  for (const job of input.jobs) { const key = job.anchor?.shotRef ?? job.anchor?.sceneRef ?? job.anchor?.episodeRef; if (key) (jobsByAnchor.get(key) ?? (jobsByAnchor.set(key, []), jobsByAnchor.get(key)!)).push(job) }
  const pacingIssues = [...scenePacing.entries()].flatMap(([sceneRef, pacing]) => {
    const sceneShots = shots.filter((shot) => shot.sceneRef === sceneRef)
    const issues: { sceneRef?: string; shotRef?: string; reason: 'missing_hook' | 'dull_shot' }[] = []
    if (!pacing.hasHook && sceneShots.length > 0 && (pacing.hasBeats === false || sceneShots.some((shot) => shot.index === 0 && shot.plannedDurationMicros.kind === 'value' && shot.plannedDurationMicros.value <= 3_000_000))) issues.push({ sceneRef, reason: 'missing_hook' })
    for (const shot of sceneShots) if (shot.plannedDurationMicros.kind === 'value' && shot.plannedDurationMicros.value > 8_000_000 && !pacing.hasBeats) issues.push({ sceneRef, shotRef: shot.shotRef, reason: 'dull_shot' })
    return issues
  })
  return { revision: stableRevision(input, elements), bound, episodes: episodeNodes, shotsInOrder: shots, assets, candidates, jobsByAnchor, gaps, handoffReady, pacingIssues, bible: input.bible, qc: input.qc, overlay: input.overlay, measuredTones: input.measuredTones }
}
