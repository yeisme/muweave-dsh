import {
  isGoClosureEventType,
  sanitizeGoValue,
  type GoClosureEventType,
  type GoRelayEvent,
} from './types'

const MAX_RING_EVENTS = 200
const IDLE_DISCONNECT_MS = 60_000
const INITIAL_RETRY_MS = 1000
const MAX_RETRY_MS = 30_000

export interface GoKernelEventRelayOptions {
  baseUrl: string
  fetchImpl?: typeof globalThis.fetch
  idleDisconnectMs?: number
}

export class GoKernelEventRelay {
  private readonly baseUrl: string
  private readonly fetchImpl: typeof globalThis.fetch
  private readonly idleDisconnectMs: number
  private readonly buffer: GoRelayEvent[] = []
  private readonly listeners = new Set<(event: GoRelayEvent) => void>()
  private seq = 0
  private connected = false
  private disposed = false
  private running = false
  private abortController: AbortController | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private lastActivityMs = 0
  private backoffMs = INITIAL_RETRY_MS

  constructor(options: GoKernelEventRelayOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '')
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis)
    this.idleDisconnectMs = options.idleDisconnectMs ?? IDLE_DISCONNECT_MS
  }

  private touch(): void {
    this.lastActivityMs = Date.now()
    if (!this.running && !this.disposed) {
      this.startLoop()
    }
    this.scheduleIdleCheck()
  }

  private scheduleIdleCheck(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer)
    if (this.disposed) return
    this.idleTimer = setTimeout(() => {
      if (this.listeners.size === 0 && Date.now() - this.lastActivityMs >= this.idleDisconnectMs) {
        this.stopUpstream()
      } else if (this.running && !this.disposed) {
        this.scheduleIdleCheck()
      }
    }, this.idleDisconnectMs)
    this.idleTimer.unref?.()
  }

  private stopUpstream(): void {
    this.running = false
    this.connected = false
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    if (this.idleTimer) {
      clearTimeout(this.idleTimer)
      this.idleTimer = null
    }
    this.abortController?.abort()
    this.abortController = null
  }

  private startLoop(): void {
    if (this.running || this.disposed) return
    this.running = true
    this.backoffMs = INITIAL_RETRY_MS
    void this.pump()
  }

  private scheduleReconnect(): void {
    if (!this.running || this.disposed) return
    if (this.listeners.size === 0 && Date.now() - this.lastActivityMs >= this.idleDisconnectMs) {
      this.stopUpstream()
      return
    }
    const wait = this.backoffMs
    this.backoffMs = Math.min(MAX_RETRY_MS, this.backoffMs * 2)
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      if (this.running && !this.disposed) void this.pump()
    }, wait)
    this.reconnectTimer.unref?.()
  }

  private async pump(): Promise<void> {
    if (!this.running || this.disposed) return
    const controller = new AbortController()
    this.abortController = controller
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/api/v1/events`, {
        method: 'GET',
        headers: { accept: 'text/event-stream' },
        signal: controller.signal,
      })
      if (!res.ok || !res.body) {
        this.connected = false
        this.scheduleReconnect()
        return
      }
      this.connected = true
      this.backoffMs = INITIAL_RETRY_MS
      await this.readStream(res.body, controller.signal)
    } catch {
      this.connected = false
    } finally {
      if (this.abortController === controller) {
        this.abortController = null
      }
      this.connected = false
      if (this.running && !this.disposed && !controller.signal.aborted) {
        this.scheduleReconnect()
      }
    }
  }

  private async readStream(body: ReadableStream<Uint8Array>, signal: AbortSignal): Promise<void> {
    const reader = body.getReader()
    const decoder = new TextDecoder()
    let pending = ''
    let eventName = ''
    let dataLines: string[] = []

    const flushFrame = () => {
      if (dataLines.length === 0) {
        eventName = ''
        return
      }
      const rawData = dataLines.join('\n')
      dataLines = []
      const frameEvent = eventName.trim()
      eventName = ''
      this.ingestFrame(frameEvent, rawData)
    }

    try {
      while (!signal.aborted && !this.disposed) {
        const { done, value } = await reader.read()
        if (done) break
        pending += decoder.decode(value, { stream: true })
        let idx: number
        while ((idx = pending.indexOf('\n')) !== -1) {
          const line = pending.slice(0, idx).replace(/\r$/, '')
          pending = pending.slice(idx + 1)
          if (line === '') {
            flushFrame()
          } else if (line.startsWith(':')) {
            continue
          } else if (line.startsWith('event:')) {
            eventName = line.slice(6).trim()
          } else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trimStart())
          }
        }
      }
      flushFrame()
    } finally {
      try {
        await reader.cancel()
      } catch {
        // ignore cancel error on closed stream
      }
    }
  }

  /** Accepts raw SSE frame (useful both from live stream and unit tests). */
  ingestFrame(eventName: string, rawData: string): GoRelayEvent | null {
    if (!rawData) return null
    let parsed: unknown
    try {
      parsed = JSON.parse(rawData)
    } catch {
      return null
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const record = parsed as Record<string, unknown>
    const candidateName = eventName && eventName !== 'message'
      ? eventName
      : typeof record.type === 'string'
        ? record.type
        : typeof record.event === 'string'
          ? record.event
          : ''
    const mappedName =
      candidateName === 'qa.completed' || candidateName === 'qa.error' ? 'qa.progress' : candidateName
    if (!isGoClosureEventType(mappedName)) return null

    return this.pushEvent(mappedName, record)
  }

  pushEvent(type: GoClosureEventType, rawData: Record<string, unknown>): GoRelayEvent {
    const safeData = sanitizeGoValue(rawData)
    const event: GoRelayEvent = {
      seq: ++this.seq,
      type,
      receivedAt: new Date().toISOString(),
      data: safeData,
    }
    this.buffer.push(event)
    if (this.buffer.length > MAX_RING_EVENTS) {
      this.buffer.splice(0, this.buffer.length - MAX_RING_EVENTS)
    }
    for (const listener of this.listeners) {
      try {
        listener(event)
      } catch {
        // isolate listener error
      }
    }
    return event
  }

  subscribe(listener: (event: GoRelayEvent) => void): () => void {
    this.listeners.add(listener)
    this.touch()
    return () => {
      this.listeners.delete(listener)
      this.scheduleIdleCheck()
    }
  }

  poll(sinceSeq = 0, limit = 50): { events: GoRelayEvent[]; latestSeq: number; connected: boolean } {
    this.touch()
    const clampedLimit = Math.min(200, Math.max(1, Math.floor(limit)))
    const filtered = this.buffer.filter((ev) => ev.seq > sinceSeq)
    const events = filtered.slice(0, clampedLimit)
    return {
      events,
      latestSeq: this.seq,
      connected: this.connected,
    }
  }

  createSseStream(sinceSeq = 0, signal?: AbortSignal): ReadableStream<Uint8Array> {
    const encoder = new TextEncoder()
    let unsubscribe: (() => void) | null = null
    let heartbeat: ReturnType<typeof setInterval> | null = null
    let closed = false

    return new ReadableStream<Uint8Array>({
      start: (controller) => {
        const sendEvent = (ev: GoRelayEvent) => {
          if (closed) return
          try {
            controller.enqueue(
              encoder.encode(`id: ${ev.seq}\nevent: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`),
            )
          } catch {
            cleanup()
          }
        }
        const cleanup = () => {
          if (closed) return
          closed = true
          if (heartbeat) {
            clearInterval(heartbeat)
            heartbeat = null
          }
          unsubscribe?.()
          unsubscribe = null
          try {
            controller.close()
          } catch {
            // already closed
          }
        }

        const replay = this.poll(sinceSeq, 100)
        const initialFrames = [
          `: connected seq=${this.seq}\n\n`,
          ...replay.events.map((ev) => `id: ${ev.seq}\nevent: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`),
        ].join('')
        try {
          controller.enqueue(encoder.encode(initialFrames))
        } catch {
          cleanup()
          return
        }
        unsubscribe = this.subscribe(sendEvent)
        heartbeat = setInterval(() => {
          if (closed) return
          try {
            controller.enqueue(encoder.encode(`: keepalive seq=${this.seq}\n\n`))
          } catch {
            cleanup()
          }
        }, 15_000)
        heartbeat.unref?.()
        signal?.addEventListener('abort', cleanup, { once: true })
      },
      cancel: () => {
        closed = true
        if (heartbeat) {
          clearInterval(heartbeat)
          heartbeat = null
        }
        unsubscribe?.()
        unsubscribe = null
      },
    })
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.stopUpstream()
    this.listeners.clear()
    this.buffer.length = 0
  }
}
