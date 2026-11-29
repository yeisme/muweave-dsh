import { useCallback, useMemo, useRef, useState } from 'react'
import type {
  MuweaveElementSummaryV1,
  MuweaveElementV1,
  MuweaveRpcClient,
  MuweaveTranslator,
  WorkspaceNotice,
} from '@yeisme/dsh-muweave-core/client'

export interface ScriptViewProps {
  elements: readonly MuweaveElementSummaryV1[]
  details: Readonly<Record<string, MuweaveElementV1>>
  t: (key: string) => string
  coreT: MuweaveTranslator
}

export type ScriptSubview = 'dual-timeline' | 'scene-cards' | 'context-graph' | 'candidate-diff'
export type SceneViewMode = 'cards' | 'reader'

function sceneRefOf(element: MuweaveElementSummaryV1, payload?: Record<string, unknown>): string {
  return String(payload?.sceneRef || element.sceneRef || element.sourceRef)
}

export function sceneCardRevision(element: MuweaveElementSummaryV1, payload?: Record<string, unknown>): string {
  return String(payload?.revision ?? element.sourceRevision ?? '1')
}

type SceneDraftField = 'goal' | 'obstacle' | 'turn'

function readDraft(payload?: Record<string, unknown>): Record<SceneDraftField, string> {
  return {
    goal: String(payload?.goal ?? ''),
    obstacle: String(payload?.obstacle ?? ''),
    turn: String(payload?.turn ?? ''),
  }
}

interface SceneDraft {
  elementId: string
  sceneRef: string
  revision: string
  fields: Record<SceneDraftField, string>
}

function saveKey(revision: string, card: Record<string, string>): string {
  // Use the whole request to distinguish edits to any field without exposing draft text in the ledger.
  let hash = 0xcbf29ce484222325n
  const input = JSON.stringify([revision, card])
  for (let i = 0; i < input.length; i++) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(input.charCodeAt(i))) * 0x100000001b3n)
  }
  return 'save-scene-card-' + hash.toString(16)
}

export function estimateReadingSeconds(payload: Record<string, unknown> | undefined, title?: string): number {
  const parts = [payload?.goal, payload?.obstacle, payload?.turn, payload?.summary, payload?.dialogue, payload?.body, title]
  const text = parts
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    .join('')
    .replace(/\s+/g, '')
  return Math.max(3, Math.round(text.length / 4))
}

export function useScriptRoom({
  rpc,
  t,
  selectedEpisode,
  storyboardEpisodes,
  onNotice,
}: {
  rpc: MuweaveRpcClient
  t: ScriptViewProps['t']
  selectedEpisode: string
  storyboardEpisodes: ReadonlyMap<string, string>
  onNotice: (notice: WorkspaceNotice) => void
}) {
  const [snapshot, setSnapshot] = useState<{
    elements: MuweaveElementSummaryV1[]
    details: Record<string, MuweaveElementV1>
  }>({ elements: [], details: {} })
  const [subview, setSubview] = useState<ScriptSubview>('dual-timeline')
  const [sceneViewMode, setSceneViewMode] = useState<SceneViewMode>('cards')
  const [focusedSceneId, setFocusedSceneId] = useState<string>()
  const [draft, setDraft] = useState<SceneDraft>()
  const [busy, setBusy] = useState(false)
  const mutationInFlight = useRef(false)
  const loadSequence = useRef(0)

  const reload = useCallback(async () => {
    const sequence = ++loadSequence.current
    const res = await rpc.call<{ elements: MuweaveElementSummaryV1[] }>('bundle.elements.list', { domain: 'script' })
    if (!res.ok) return
    const elements = res.data.elements
    const entries = await Promise.all(elements.map(async (el) => {
      const full = await rpc.call<{ element: MuweaveElementV1 }>('bundle.element.get', { elementId: el.elementId })
      return full.ok ? [[el.elementId, full.data.element] as const] : []
    }))
    if (sequence !== loadSequence.current) return
    const details = Object.fromEntries(entries.flat())
    const next = { elements, details }
    setSnapshot(next)
    return next
  }, [rpc])

  const { elements, details } = snapshot
  const { episodes, episodeBySceneRef, sceneCardByRef, views } = useMemo(() => {
    const episodes = new Set<string>()
    const episodeBySceneRef = new Map(storyboardEpisodes)
    const sceneCardByRef = new Map<string, MuweaveElementSummaryV1>()
    const episodeOf = (el: MuweaveElementSummaryV1) => {
      const episode = el.episodeRef ?? details[el.elementId]?.payload.episodeRef
      return typeof episode === 'string' && episode ? episode : undefined
    }
    for (const el of elements) {
      const payload = details[el.elementId]?.payload
      const episode = episodeOf(el)
      if (episode) episodes.add(episode)
      if (el.kind !== 'script.scene_card') continue
      const sceneRef = sceneRefOf(el, payload)
      sceneCardByRef.set(sceneRef, el)
      sceneCardByRef.set(el.elementId, el)
      if (episode) episodeBySceneRef.set(sceneRef, episode)
    }
    const views: Record<ScriptSubview, MuweaveElementSummaryV1[]> = {
      'dual-timeline': [],
      'scene-cards': [],
      'context-graph': [],
      'candidate-diff': [],
    }
    for (const el of elements) {
      const sceneRef = sceneRefOf(el, details[el.elementId]?.payload)
      const episode = episodeOf(el) ?? episodeBySceneRef.get(sceneRef)
      if (selectedEpisode !== 'all' && episode && episode !== selectedEpisode) continue
      if (el.kind === 'script.timeline') views['dual-timeline'].push(el)
      if (el.kind === 'script.scene_card') views['scene-cards'].push(el)
      if (el.kind === 'script.context_graph') views['context-graph'].push(el)
      if (el.kind === 'script.candidate_diff') views['candidate-diff'].push(el)
    }
    return { episodes: Array.from(episodes), episodeBySceneRef, sceneCardByRef, views }
  }, [elements, details, selectedEpisode, storyboardEpisodes])

  const startEdit = (element: MuweaveElementSummaryV1) => {
    const payload = details[element.elementId]?.payload
    setDraft({
      elementId: element.elementId,
      sceneRef: sceneRefOf(element, payload),
      revision: sceneCardRevision(element, payload),
      fields: readDraft(payload),
    })
  }

  const selectTimelineScene = (elementId?: string) => {
    const element = elementId ? sceneCardByRef.get(elementId) : undefined
    if (element) {
      setFocusedSceneId(element.elementId)
      startEdit(element)
    }
    setSceneViewMode('cards')
    setSubview('scene-cards')
  }

  const updateDraft = (field: SceneDraftField, value: string) => {
    setDraft((current) => current && { ...current, fields: { ...current.fields, [field]: value } })
  }

  const mutateDraft = async (action: 'save' | 'submit') => {
    if (!draft || mutationInFlight.current) return
    const { sceneRef, revision: expectedRevision } = draft
    const card = { scene_ref: sceneRef, ...draft.fields }
    mutationInFlight.current = true
    setBusy(true)
    try {
      const res = action === 'save'
        ? await rpc.call('auctra.scene_card.save', { sceneRef, expectedRevision, idempotencyKey: saveKey(expectedRevision, card), card })
        : await rpc.call('auctra.scene_card.submit', { sceneRef, expectedRevision, idempotencyKey: 'submit-' + sceneRef + '-rev' + expectedRevision })
      onNotice(res.ok
        ? { tone: 'ok', text: action === 'save' ? t('savedReceipt').replace('{rev}', expectedRevision) : t('submittedReceipt') }
        : { tone: 'bad', text: '[' + res.error.code + '] ' + res.error.message })
      const refreshed = await reload()
      if (res.ok && action === 'save') {
        const element = refreshed?.elements.find((el) => el.elementId === draft.elementId)
        const payload = refreshed?.details[draft.elementId]?.payload
        if (element && payload) {
          const saved = readDraft(payload)
          if (saved.goal !== card.goal || saved.obstacle !== card.obstacle || saved.turn !== card.turn) return
          setDraft((current) => current === draft ? { ...draft, revision: sceneCardRevision(element, payload) } : current)
        }
      }
    } finally {
      mutationInFlight.current = false
      setBusy(false)
    }
  }

  return {
    episodes, episodeBySceneRef, sceneCardByRef, views, details, reload,
    subview, setSubview, sceneViewMode, setSceneViewMode, focusedSceneId,
    draft, busy, startEdit, updateDraft, mutateDraft, selectTimelineScene,
    cancelEdit: () => setDraft(undefined),
  }
}
