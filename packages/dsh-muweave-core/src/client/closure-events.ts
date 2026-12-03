import { publishMuweaveDataChanged } from './data-events'
import { getSharedMuweaveRpcClient, type MuweaveRpcClient } from './rpc-client'
import { MUWEAVE_EVENTS_PATH } from '../protocol'
import {
  GO_CLOSURE_EVENT_TYPES,
  parseGoPendingAction,
  parseGoTraceStep,
  type GoInternalTraceStep,
  type GoPendingAction,
  type GoRelayEvent,
} from '../go-kernel/types'

export interface GoClosureClientState {
  connected: boolean
  fallbackPolling: boolean
  latestSeq: number
  liveSteps: GoInternalTraceStep[]
  lastTurnReply?: string
  lastPendingActions: GoPendingAction[]
  lastEventType?: string
}

interface SharedHolder {
  state: GoClosureClientState
  listeners: Set<() => void>
  source: EventSource | null
  openTimer: ReturnType<typeof setTimeout> | null
  pollTimer: ReturnType<typeof setInterval> | null
  refCount: number
  rpc?: MuweaveRpcClient
}

declare global {
  // eslint-disable-next-line no-var
  var __YEISME_MUWEAVE_CLOSURE_EVENTS__: SharedHolder | undefined
}

const DATA_REFRESH_EVENTS = new Set([
  'project.updated',
  'project.switched',
  'bible.locked',
  'shot.reviewed',
  'qa.progress',
  'cost.updated',
  'taste_rule.updated',
  'export.completed',
  'assistant.turn_done',
])

function holder(): SharedHolder {
  if (!globalThis.__YEISME_MUWEAVE_CLOSURE_EVENTS__) {
    globalThis.__YEISME_MUWEAVE_CLOSURE_EVENTS__ = {
      state: {
        connected: false,
        fallbackPolling: false,
        latestSeq: 0,
        liveSteps: [],
        lastPendingActions: [],
      },
      listeners: new Set(),
      source: null,
      openTimer: null,
      pollTimer: null,
      refCount: 0,
    }
  }
  return globalThis.__YEISME_MUWEAVE_CLOSURE_EVENTS__
}

function emit(): void {
  for (const fn of holder().listeners) fn()
}

export function ingestGoRelayEvent(ev: { seq?: number; type: string; data?: Record<string, unknown> }): void {
  const h = holder()
  const seq = typeof ev.seq === 'number' && ev.seq > h.state.latestSeq ? ev.seq : h.state.latestSeq
  const data = ev.data ?? {}
  let nextSteps = h.state.liveSteps
  let nextReply = h.state.lastTurnReply
  let nextActions = h.state.lastPendingActions

  if (ev.type === 'assistant.step') {
    const step = parseGoTraceStep(data.step ?? data, nextSteps.length)
    if (step) {
      const idx = nextSteps.findIndex((s) => s.id === step.id)
      nextSteps = idx >= 0
        ? nextSteps.map((s, i) => (i === idx ? step : s))
        : [...nextSteps.slice(-19), step]
    }
  } else if (ev.type === 'assistant.turn_done') {
    const rawTrace = Array.isArray(data.internal_trace) ? data.internal_trace : Array.isArray(data.trace) ? data.trace : []
    if (rawTrace.length > 0) {
      nextSteps = rawTrace.map((s, i) => parseGoTraceStep(s, i)).filter((x): x is GoInternalTraceStep => x !== null)
    }
    if (typeof data.reply === 'string') nextReply = data.reply
    else if (typeof data.content === 'string') nextReply = data.content
    if (Array.isArray(data.pending_actions)) {
      nextActions = data.pending_actions
        .map((a, i) => parseGoPendingAction(a, i))
        .filter((x): x is GoPendingAction => x !== null)
    }
  }

  h.state = {
    ...h.state,
    latestSeq: seq,
    liveSteps: nextSteps,
    lastTurnReply: nextReply,
    lastPendingActions: nextActions,
    lastEventType: ev.type,
  }
  emit()
  if (DATA_REFRESH_EVENTS.has(ev.type)) {
    publishMuweaveDataChanged({ source: 'go-kernel' })
  }
}

export async function pollGoClosureEventsOnce(rpc?: MuweaveRpcClient): Promise<void> {
  const h = holder()
  const client = rpc ?? h.rpc ?? getSharedMuweaveRpcClient()
  const res = await client.call<{ events?: GoRelayEvent[]; latestSeq?: number; connected?: boolean }>(
    'closure.events.poll' as never,
    { sinceSeq: h.state.latestSeq, limit: 50 },
  )
  if (!res.ok) return
  if (typeof res.data.connected === 'boolean' && res.data.connected !== h.state.connected) {
    h.state = { ...h.state, connected: res.data.connected }
    emit()
  }
  const events = Array.isArray(res.data.events) ? res.data.events : []
  for (const ev of events) {
    ingestGoRelayEvent(ev)
  }
  if (typeof res.data.latestSeq === 'number' && res.data.latestSeq > h.state.latestSeq) {
    h.state = { ...h.state, latestSeq: res.data.latestSeq }
    emit()
  }
}

const SSE_OPEN_TIMEOUT_MS = 3000

function activateFallbackPolling(h: SharedHolder): void {
  if (h.openTimer) {
    clearTimeout(h.openTimer)
    h.openTimer = null
  }
  if (h.source) {
    h.source.close()
    h.source = null
  }
  if (!h.state.fallbackPolling || h.state.connected) {
    h.state = { ...h.state, connected: false, fallbackPolling: true }
    emit()
  }
  void pollGoClosureEventsOnce()
  if (!h.pollTimer) {
    h.pollTimer = setInterval(() => {
      void pollGoClosureEventsOnce()
    }, 4000)
  }
}

function startTransport(rpc?: MuweaveRpcClient): void {
  const h = holder()
  if (rpc) h.rpc = rpc
  if (h.source || h.pollTimer) return
  if (typeof EventSource === 'undefined') return

  let errorStreak = 0
  try {
    const src = new EventSource(`${MUWEAVE_EVENTS_PATH}?sinceSeq=${h.state.latestSeq}`)
    h.source = src
    h.openTimer = setTimeout(() => {
      h.openTimer = null
      if (h.source === src && !h.state.connected) {
        activateFallbackPolling(h)
      }
    }, SSE_OPEN_TIMEOUT_MS)
    src.onopen = () => {
      if (h.openTimer) {
        clearTimeout(h.openTimer)
        h.openTimer = null
      }
      errorStreak = 0
      h.state = { ...h.state, connected: true, fallbackPolling: false }
      emit()
    }
    const onEv = (ev: MessageEvent) => {
      if (typeof ev.data !== 'string') return
      try {
        const parsed = JSON.parse(ev.data) as GoRelayEvent
        if (parsed && typeof parsed.type === 'string') ingestGoRelayEvent(parsed)
      } catch {
        // ignore invalid event frame
      }
    }
    for (const type of GO_CLOSURE_EVENT_TYPES) {
      src.addEventListener(type, onEv as EventListener)
    }
    src.onmessage = onEv
    src.onerror = () => {
      errorStreak += 1
      h.state = { ...h.state, connected: false }
      emit()
      if (errorStreak >= 2 && !h.pollTimer) {
        activateFallbackPolling(h)
      }
    }
  } catch {
    activateFallbackPolling(h)
  }
}

function stopTransport(): void {
  const h = holder()
  if (h.openTimer) {
    clearTimeout(h.openTimer)
    h.openTimer = null
  }
  if (h.source) {
    h.source.close()
    h.source = null
  }
  if (h.pollTimer) {
    clearInterval(h.pollTimer)
    h.pollTimer = null
  }
}

export function resetGoClosureEventsForTest(): void {
  stopTransport()
  globalThis.__YEISME_MUWEAVE_CLOSURE_EVENTS__ = undefined
}

export function getGoClosureEventsSnapshot(): GoClosureClientState {
  return holder().state
}

export function subscribeGoClosureEvents(listener: () => void, rpc?: MuweaveRpcClient): () => void {
  const h = holder()
  h.listeners.add(listener)
  h.refCount += 1
  if (h.refCount === 1) startTransport(rpc)
  return () => {
    h.listeners.delete(listener)
    h.refCount = Math.max(0, h.refCount - 1)
    if (h.refCount === 0) stopTransport()
  }
}
