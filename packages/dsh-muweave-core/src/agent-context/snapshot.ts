import {
  readBundleIndexFromDisk,
  readBundleManifestFromDisk,
  readElementFromDisk,
  stripHostPaths,
  type MuweaveBundleManifestV1,
  type MuweaveElementV1,
  type MuweaveIndexV1,
} from '@yeisme/muweave-bundle'
import {
  CHART_IDS,
  buildProductionIndex,
  deriveChart,
  deriveGuidedProjection,
  type ProductionIndex,
} from '../projections'
import type { CanvasBoardV1, ContinuityBibleV1, ShotReviewRecordV1 } from '../protocol'
import { AgentContextInputError } from './memory'
import {
  DEFAULT_SNAPSHOT_MAX_CHARS,
  SNAPSHOT_VIEWS,
  type AgentSnapshotInputV1,
  type AgentSnapshotResultV1,
  type SnapshotRefKind,
  type SnapshotRefTargetV1,
  type SnapshotView,
} from './types'

export interface SnapshotContextLike {
  resolveWorkspace(workspaceId?: unknown): { id: string; label: string; dir: string }
  capabilities: { engine: { list(workspaceId?: string): any[] } }
  dramaReviews: { list(filter?: { workspaceId?: string }): { reviews: ShotReviewRecordV1[] } }
  continuityBibles: { get(workspaceId: string): ContinuityBibleV1 }
  canvasBoards: { get(workspaceId: string): CanvasBoardV1 }
  vaultOverlay: { get(projectId: string): any }
  schedule: { list(): { entries?: unknown[] } }
}

interface DraftRefItem {
  kind: SnapshotRefKind
  label: string
  uri?: string
  elementId?: string
  episodeRef?: string
  sceneRef?: string
  shotRef?: string
  assetRef?: string
  artifactId?: string
  candidateLocator?: string
}

interface LoadedBundle {
  manifest: MuweaveBundleManifestV1
  index: MuweaveIndexV1
  elements: MuweaveElementV1[]
}

function isSnapshotView(v: unknown): v is SnapshotView {
  return typeof v === 'string' && (SNAPSHOT_VIEWS as readonly string[]).includes(v)
}

function safeText(value: unknown, maxLen = 120): string {
  if (typeof value !== 'string') return ''
  return stripHostPaths(value).replace(/\s+/g, ' ').trim().slice(0, maxLen)
}

async function readBundleSafe(wsDir: string): Promise<LoadedBundle | null> {
  try {
    const manifest = await readBundleManifestFromDisk(wsDir)
    const index = await readBundleIndexFromDisk(wsDir)
    const elements: MuweaveElementV1[] = []
    for (const summary of index.elements) {
      elements.push(await readElementFromDisk(wsDir, summary.elementId))
    }
    return { manifest, index, elements }
  } catch {
    return null
  }
}

class SnapshotRefRegistry {
  private readonly items: DraftRefItem[] = []
  private readonly locatorCounts = new Map<string, number>()

  add(item: DraftRefItem): string {
    const ref = `@${this.items.length + 1}`
    const clean: DraftRefItem = {
      ...item,
      label: safeText(item.label, 120) || ref,
      ...(item.uri ? { uri: safeText(item.uri, 240) } : {}),
    }
    if (clean.candidateLocator) {
      this.locatorCounts.set(clean.candidateLocator, (this.locatorCounts.get(clean.candidateLocator) ?? 0) + 1)
    }
    this.items.push(clean)
    return ref
  }

  finalize(): Record<string, SnapshotRefTargetV1> {
    const out: Record<string, SnapshotRefTargetV1> = {}
    this.items.forEach((item, idx) => {
      const ref = `@${idx + 1}`
      const isUnique = Boolean(item.candidateLocator && this.locatorCounts.get(item.candidateLocator) === 1)
      out[ref] = {
        ref,
        kind: item.kind,
        label: item.label,
        ...(item.uri ? { uri: item.uri } : {}),
        ...(item.elementId ? { elementId: item.elementId } : {}),
        ...(item.episodeRef ? { episodeRef: item.episodeRef } : {}),
        ...(item.sceneRef ? { sceneRef: item.sceneRef } : {}),
        ...(item.shotRef ? { shotRef: item.shotRef } : {}),
        ...(item.assetRef ? { assetRef: item.assetRef } : {}),
        ...(item.artifactId ? { artifactId: item.artifactId } : {}),
        ...(isUnique && item.candidateLocator ? { stableLocator: item.candidateLocator } : {}),
      }
    })
    return out
  }
}

function truncateOutline(raw: string, maxChars: number): { outline: string; truncated: boolean } {
  const sanitized = stripHostPaths(raw)
  if (sanitized.length <= maxChars) {
    return { outline: sanitized, truncated: false }
  }
  const suffix = '\n...[truncated]'
  if (maxChars <= suffix.length + 16) {
    return { outline: sanitized.slice(0, maxChars), truncated: true }
  }
  const budget = maxChars - suffix.length
  const lines = sanitized.split('\n')
  const kept: string[] = []
  let len = 0
  for (const line of lines) {
    const nextLen = len + (kept.length > 0 ? 1 : 0) + line.length
    if (nextLen > budget) break
    kept.push(line)
    len = nextLen
  }
  if (kept.length === 0) {
    return { outline: `${sanitized.slice(0, budget - 3)}...`, truncated: true }
  }
  return { outline: `${kept.join('\n')}${suffix}`, truncated: true }
}

export async function buildAgentSnapshot(
  ctx: SnapshotContextLike,
  input: AgentSnapshotInputV1 = {},
): Promise<AgentSnapshotResultV1> {
  const view: SnapshotView = input.view === undefined ? 'production' : isSnapshotView(input.view)
    ? input.view
    : (() => {
        throw new AgentContextInputError('muweave/invalid_payload', `view must be one of: ${SNAPSHOT_VIEWS.join(', ')}`)
      })()

  let maxChars: number = DEFAULT_SNAPSHOT_MAX_CHARS
  if (input.maxChars !== undefined) {
    if (typeof input.maxChars !== 'number' || !Number.isFinite(input.maxChars) || input.maxChars < 128) {
      throw new AgentContextInputError('muweave/invalid_payload', 'maxChars must be a finite number >= 128')
    }
    maxChars = Math.min(32000, Math.floor(input.maxChars))
  }

  const episodeRef = typeof input.episodeRef === 'string' && input.episodeRef.trim() ? input.episodeRef.trim() : undefined
  const ws = ctx.resolveWorkspace(input.workspaceId)
  const loaded = await readBundleSafe(ws.dir)
  const bound = Boolean(loaded)
  const jobs = ctx.capabilities.engine.list(ws.id)
  const reviews = ctx.dramaReviews.list({ workspaceId: ws.id }).reviews
  const reviewMap = new Map(reviews.map((r) => [r.shotRef, r]))
  const bible = ctx.continuityBibles.get(ws.id)
  const overlay = loaded?.index.projectId ? ctx.vaultOverlay.get(loaded.index.projectId) : ctx.vaultOverlay.get(ws.id)

  const index: ProductionIndex = buildProductionIndex({
    bundle: loaded ? { bound: true, index: loaded.index, elements: loaded.elements, manifest: loaded.manifest } : null,
    jobs,
    bible,
    overlay,
  })

  const refs = new SnapshotRefRegistry()
  const lines: string[] = []
  const counts: Record<string, number> = {}
  const revision = loaded ? `${loaded.index.revision}:${index.revision}` : index.revision

  if (view === 'production') {
    const guided = deriveGuidedProjection(index)
    const scheduleEntries = ctx.schedule.list().entries ?? []
    const epList = episodeRef ? index.episodes.filter((e) => e.episodeRef === episodeRef) : index.episodes
    const shotsList = episodeRef ? index.shotsInOrder.filter((s) => s.episodeRef === episodeRef) : index.shotsInOrder
    counts.episodes = epList.length
    counts.shots = shotsList.length
    counts.assets = index.assets.length
    counts.candidates = index.candidates.length
    counts.jobs = jobs.length
    counts.schedule = scheduleEntries.length

    lines.push(`# Snapshot [production] workspace=${ws.id} bound=${bound} rev=${revision}`)
    if (loaded?.index.title) lines.push(`project: ${safeText(loaded.index.title, 80)}`)
    if (episodeRef) lines.push(`filter.episodeRef: ${safeText(episodeRef, 64)}`)
    lines.push(
      `guided: milestone=${guided.current}` +
      (guided.nextAction ? ` next=${guided.nextAction.id} (${safeText(guided.nextAction.title, 60)})` : ''),
    )
    lines.push(
      `counts: episodes=${epList.length} shots=${shotsList.length} assets=${index.assets.length} candidates=${index.candidates.length} jobs=${jobs.length} schedule=${scheduleEntries.length}`,
    )

    if (epList.length > 0) {
      lines.push('## Episodes')
      for (const ep of epList) {
        const ref = refs.add({
          kind: 'episode',
          label: ep.episodeRef,
          episodeRef: ep.episodeRef,
          candidateLocator: `episode:${ep.episodeRef}`,
        })
        lines.push(`${ref} episode=${ep.episodeRef} scenes=${ep.sceneRefs.length} shots=${ep.shotRefs.length}`)
      }
    }

    const sceneCards = (loaded?.elements ?? [])
      .filter((el) => el.kind === 'script.scene_card')
      .filter((el) => !episodeRef || el.episodeRef === episodeRef)
      .sort((a, b) => a.elementId.localeCompare(b.elementId))
    if (sceneCards.length > 0) {
      lines.push('## Scenes')
      for (const el of sceneCards) {
        const sceneRef = el.sceneRef ?? el.sourceRef
        const uri = sceneRef
          ? `muweave://element/${el.elementId}?scene=${encodeURIComponent(sceneRef)}`
          : `muweave://element/${el.elementId}`
        const ref = refs.add({
          kind: 'scene',
          label: el.title,
          uri,
          elementId: el.elementId,
          ...(el.episodeRef ? { episodeRef: el.episodeRef } : {}),
          ...(sceneRef ? { sceneRef } : {}),
          candidateLocator: sceneRef ? `scene:${sceneRef}` : `element:${el.elementId}`,
        })
        lines.push(`${ref} ${safeText(el.title, 80)} [${el.status}] -> ${uri}`)
      }
    }

    if (index.assets.length > 0) {
      lines.push('## Assets')
      for (const asset of index.assets.slice().sort((a, b) => a.assetRef.localeCompare(b.assetRef))) {
        const uri = asset.elementId
          ? `muweave://element/${asset.elementId}?asset=${encodeURIComponent(asset.assetRef)}`
          : undefined
        const ref = refs.add({
          kind: 'asset',
          label: asset.assetRef,
          ...(uri ? { uri } : {}),
          ...(asset.elementId ? { elementId: asset.elementId } : {}),
          assetRef: asset.assetRef,
          candidateLocator: `asset:${asset.assetRef}`,
        })
        lines.push(
          `${ref} asset=${asset.assetRef} kind=${asset.kind} locked=${asset.locked} usability=${asset.fourAxes.currentUsability}` +
          (uri ? ` -> ${uri}` : ''),
        )
      }
    }

    if (shotsList.length > 0) {
      lines.push('## Shots')
      const sbElementId = loaded?.elements.find((e) => e.kind === 'drama.storyboard_table')?.elementId
      for (const shot of shotsList) {
        const uri = sbElementId
          ? `muweave://element/${sbElementId}?shot=${encodeURIComponent(shot.shotRef)}`
          : undefined
        const rev = reviewMap.get(shot.shotRef)
        const ref = refs.add({
          kind: 'shot',
          label: shot.shotRef,
          ...(uri ? { uri } : {}),
          ...(sbElementId ? { elementId: sbElementId } : {}),
          ...(shot.episodeRef ? { episodeRef: shot.episodeRef } : {}),
          ...(shot.sceneRef ? { sceneRef: shot.sceneRef } : {}),
          shotRef: shot.shotRef,
          candidateLocator: `shot:${shot.shotRef}`,
        })
        lines.push(
          `${ref} shot=${shot.shotRef} scene=${shot.sceneRef ?? 'n/a'} review=${rev?.status ?? 'draft'} media=${shot.media.length}`,
        )
      }
    }
  } else if (view === 'canvas') {
    const board = ctx.canvasBoards.get(ws.id)
    const nodes = [...board.nodes].sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id))
    const edges = [...board.edges].sort((a, b) => a.id.localeCompare(b.id))
    counts.nodes = nodes.length
    counts.edges = edges.length

    lines.push(`# Snapshot [canvas] workspace=${ws.id} rev=${board.revision}`)
    lines.push(`counts: nodes=${nodes.length} edges=${edges.length}`)
    if (nodes.length > 0) {
      lines.push('## Nodes')
      for (const node of nodes) {
        const uri = node.elementId ? `muweave://element/${node.elementId}` : undefined
        const ref = refs.add({
          kind: 'canvas_node',
          label: node.title,
          ...(uri ? { uri } : {}),
          ...(node.elementId ? { elementId: node.elementId } : {}),
          candidateLocator: node.id ? `canvas_node:${node.id}` : undefined,
        })
        lines.push(`${ref} (${node.kind}) ${safeText(node.title, 70)} [${Math.round(node.x)},${Math.round(node.y)}]${uri ? ` -> ${uri}` : ''}`)
      }
    }
    if (edges.length > 0) {
      lines.push('## Edges')
      for (const edge of edges.slice(0, 40)) {
        lines.push(`- ${edge.from} -> ${edge.to}${edge.label ? ` (${safeText(edge.label, 40)})` : ''}`)
      }
    }
  } else if (view === 'assets') {
    const assets = [...index.assets]
      .filter((a) => !episodeRef || a.episodeRefs.length === 0 || a.episodeRefs.includes(episodeRef))
      .sort((a, b) => a.assetRef.localeCompare(b.assetRef))
    const candidates = [...index.candidates].sort(
      (a, b) => (a.elementId ?? '').localeCompare(b.elementId ?? '') || a.artifactId.localeCompare(b.artifactId),
    )
    counts.assets = assets.length
    counts.candidates = candidates.length

    lines.push(`# Snapshot [assets] workspace=${ws.id} bound=${bound} rev=${revision}`)
    lines.push(`counts: assets=${assets.length} candidates=${candidates.length}`)
    if (assets.length > 0) {
      lines.push('## Master & Readiness Assets')
      for (const asset of assets) {
        const uri = asset.elementId
          ? `muweave://element/${asset.elementId}?asset=${encodeURIComponent(asset.assetRef)}`
          : undefined
        const ref = refs.add({
          kind: 'asset',
          label: asset.assetRef,
          ...(uri ? { uri } : {}),
          ...(asset.elementId ? { elementId: asset.elementId } : {}),
          assetRef: asset.assetRef,
          candidateLocator: `asset:${asset.assetRef}`,
        })
        lines.push(
          `${ref} ${asset.assetRef} kind=${asset.kind} locked=${asset.locked} axes=${asset.fourAxes.scaenaAdmission}/${asset.fourAxes.subjectFreeze}/${asset.fourAxes.productionAcceptance}/${asset.fourAxes.currentUsability}`,
        )
      }
    }
    if (candidates.length > 0) {
      lines.push('## Visual Candidates')
      for (const cand of candidates) {
        const uri = cand.elementId
          ? `muweave://element/${cand.elementId}?artifact=${encodeURIComponent(cand.artifactId)}`
          : undefined
        const scoreStr = cand.score.kind === 'value' ? String(cand.score.value) : 'n/a'
        const specStr = cand.spec.width && cand.spec.height ? `${cand.spec.width}x${cand.spec.height}` : cand.spec.state
        const ref = refs.add({
          kind: 'candidate',
          label: cand.artifactId,
          ...(uri ? { uri } : {}),
          ...(cand.elementId ? { elementId: cand.elementId } : {}),
          artifactId: cand.artifactId,
          ...(cand.shotRef ? { shotRef: cand.shotRef } : {}),
          candidateLocator: cand.artifactId ? `candidate:${cand.elementId ?? ''}:${cand.artifactId}` : undefined,
        })
        lines.push(`${ref} ${cand.artifactId} review=${cand.review} score=${scoreStr} spec=${specStr}${uri ? ` -> ${uri}` : ''}`)
      }
    }
  } else if (view === 'drama') {
    const sceneCards = (loaded?.elements ?? [])
      .filter((el) => el.kind === 'script.scene_card')
      .filter((el) => !episodeRef || el.episodeRef === episodeRef)
      .sort((a, b) => a.elementId.localeCompare(b.elementId))
    const sbElByShot = new Map<string, string>()
    for (const el of loaded?.elements ?? []) {
      if (el.kind !== 'drama.storyboard_table') continue
      const rows = Array.isArray((el.payload as any)?.rows) ? ((el.payload as any).rows as Array<Record<string, unknown>>) : []
      for (const r of rows) {
        const shotRef = typeof r.shotRef === 'string' ? r.shotRef : undefined
        if (shotRef && !sbElByShot.has(shotRef)) sbElByShot.set(shotRef, el.elementId)
      }
    }
    const shots = episodeRef ? index.shotsInOrder.filter((s) => s.episodeRef === episodeRef) : index.shotsInOrder
    counts.scenes = sceneCards.length
    counts.shots = shots.length

    lines.push(`# Snapshot [drama] workspace=${ws.id} bound=${bound} rev=${revision}`)
    lines.push(`counts: scenes=${sceneCards.length} shots=${shots.length}`)
    if (sceneCards.length > 0) {
      lines.push('## Scene Cards')
      for (const el of sceneCards) {
        const sceneRef = el.sceneRef ?? el.sourceRef
        const uri = sceneRef
          ? `muweave://element/${el.elementId}?scene=${encodeURIComponent(sceneRef)}`
          : `muweave://element/${el.elementId}`
        const ref = refs.add({
          kind: 'scene',
          label: el.title,
          uri,
          elementId: el.elementId,
          ...(el.episodeRef ? { episodeRef: el.episodeRef } : {}),
          ...(sceneRef ? { sceneRef } : {}),
          candidateLocator: sceneRef ? `scene:${sceneRef}` : `element:${el.elementId}`,
        })
        lines.push(`${ref} ${safeText(el.title, 80)} [${el.status}]`)
      }
    }
    if (shots.length > 0) {
      lines.push('## Storyboard Shots')
      for (const shot of shots) {
        const elementId = sbElByShot.get(shot.shotRef)
        const uri = elementId ? `muweave://element/${elementId}?shot=${encodeURIComponent(shot.shotRef)}` : undefined
        const rev = reviewMap.get(shot.shotRef)
        const durMs = shot.plannedDurationMicros.kind === 'value' ? Math.round(shot.plannedDurationMicros.value / 1000) : 'n/a'
        const roles = [...new Set(shot.media.map((m) => m.role))].join(',') || 'none'
        const ref = refs.add({
          kind: 'shot',
          label: shot.shotRef,
          ...(uri ? { uri } : {}),
          ...(elementId ? { elementId } : {}),
          ...(shot.episodeRef ? { episodeRef: shot.episodeRef } : {}),
          ...(shot.sceneRef ? { sceneRef: shot.sceneRef } : {}),
          shotRef: shot.shotRef,
          candidateLocator: `shot:${shot.shotRef}`,
        })
        lines.push(`${ref} ${shot.shotRef} scene=${shot.sceneRef ?? 'n/a'} durMs=${durMs} review=${rev?.status ?? 'draft'} roles=${roles}`)
      }
    }
  } else {
    // view === 'charts'
    counts.charts = CHART_IDS.length
    let anomalyCount = 0
    lines.push(`# Snapshot [charts] workspace=${ws.id} bound=${bound} rev=${revision}`)
    const chartOpts = {
      ...(episodeRef ? { episodeRef } : {}),
      bundle: loaded ? { bound: true, index: loaded.index, elements: loaded.elements, manifest: loaded.manifest } : null,
      jobs,
      reviews,
    }
    for (const chartId of CHART_IDS) {
      const model = deriveChart(chartId, index, chartOpts)
      anomalyCount += model.anomalies.length
      const chartRef = refs.add({
        kind: 'chart',
        label: chartId,
        uri: `muweave://chart/${chartId}${episodeRef ? `?episodeRef=${encodeURIComponent(episodeRef)}` : ''}`,
        candidateLocator: `chart:${chartId}`,
      })
      lines.push(`${chartRef} ${chartId} status=${model.status} anomalies=${model.anomalies.length}`)
      for (const anomaly of model.anomalies.slice(0, 3)) {
        const firstRef = anomaly.refs[0]
        const anomalySubRef = firstRef
          ? refs.add({
              kind: firstRef.kind === 'character' || firstRef.kind === 'job' ? 'element' : firstRef.kind,
              label: firstRef.label,
              ...(firstRef.agentRef ? { uri: `muweave://element/${firstRef.agentRef.elementId}` } : {}),
              ...(firstRef.agentRef?.elementId ? { elementId: firstRef.agentRef.elementId } : {}),
              ...(firstRef.anchor?.shotRef ? { shotRef: firstRef.anchor.shotRef } : {}),
              ...(firstRef.anchor?.sceneRef ? { sceneRef: firstRef.anchor.sceneRef } : {}),
              ...(firstRef.anchor?.episodeRef ? { episodeRef: firstRef.anchor.episodeRef } : {}),
              candidateLocator: firstRef.id ? `chart_datum:${firstRef.kind}:${firstRef.id}` : undefined,
            })
          : undefined
        lines.push(`  - [${anomaly.severity}] ${safeText(anomaly.message, 80)}${anomalySubRef ? ` (${anomalySubRef})` : ''}`)
      }
    }
    counts.anomalies = anomalyCount
  }

  const { outline, truncated } = truncateOutline(lines.join('\n'), maxChars)
  return {
    schema: 'muweave.agent-snapshot.v1',
    view,
    workspaceId: ws.id,
    ...(episodeRef ? { episodeRef } : {}),
    revision,
    bound,
    outline,
    truncated,
    charCount: outline.length,
    maxChars,
    refs: refs.finalize(),
    counts,
    generatedAt: new Date().toISOString(),
  }
}
