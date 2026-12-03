import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import {
  containsHostPath,
  findPlaintextCredential,
  formatAgentRefLine,
  formatAgentRefUri,
  type MuweaveAgentRefV1,
} from '@yeisme/muweave-bundle/consumer'
import { stageItemsToFloatingAgent } from './floating-agent'
import { consumePendingConversationRoute } from './view-router'

export type MuweaveViewId = 'muweave-workbench' | 'muweave-canvas' | 'muweave-assets' | 'muweave-drama'
export interface MuweaveNavTarget { view: MuweaveViewId; focus?: MuweaveFocusToken; segment?: string }
export type MuweaveFocusToken = string
export interface StageRefsOptions { header?: string; templateId?: string; mode?: 'structured' | 'uri_only' }
export type StageRefsResult =
  | { ok: true; channel: 'composer' | 'floating-agent'; count: number; truncated: number }
  | { ok: false; reason: 'empty' | 'over_budget' | 'locked' }
export interface InputActionsLike {
  captureInsertion(): unknown
  insertText(text: string, span: unknown): boolean
  setDraft?(text: string): void
  submit?(): void
}
export type DecodedFocusToken = {
  elementId?: string
  subRef?: string
  segment?: string
  chart?: string
  anomalyId?: string
  rawRef?: string
}
interface SurfaceInternals {
  inputActions?: InputActionsLike
  toast?: (message: string) => void
  resolvedFocus?: DecodedFocusToken | null
  clearResolvedFocus?: () => void
}
export type MuweaveSurface =
  | ({ kind: 'theater'; roomId: string; navigate(t: MuweaveNavTarget): void; stageRefs(refs: readonly MuweaveAgentRefV1[], o?: StageRefsOptions): StageRefsResult } & SurfaceInternals)
  | ({ kind: 'conversation'; sessionId: string; viewId: MuweaveViewId; navigate(t: MuweaveNavTarget): void; stageRefs(refs: readonly MuweaveAgentRefV1[], o?: StageRefsOptions): StageRefsResult; request: { view: string; focus: string } | null; completeRequest(): void; inspectCall?(callId: string): void } & SurfaceInternals)

const SurfaceContext = createContext<MuweaveSurface | null>(null)
const MAX_STAGE_BYTES = 32_768

export function MuweaveSurfaceProvider({ value, children }: { value: MuweaveSurface; children: ReactNode }): JSX.Element {
  return <SurfaceContext.Provider value={value}>{children}</SurfaceContext.Provider>
}

export function useMuweaveSurface(): MuweaveSurface {
  const value = useContext(SurfaceContext)
  if (!value) throw new Error('useMuweaveSurface must be used inside MuweaveSurfaceProvider')
  return value
}

export function useOptionalMuweaveSurface(): MuweaveSurface | null {
  return useContext(SurfaceContext)
}

function encodeBase64Url(value: string): string {
  const bytes = new TextEncoder().encode(value)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function decodeBase64Url(value: string): string {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4)
  const binary = atob(padded)
  return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)))
}

export function encodeFocusToken(target: Omit<MuweaveNavTarget, 'view'>): MuweaveFocusToken {
  const decoded = target.focus && !target.focus.startsWith('muweave://element/') && target.focus.startsWith('mwf1:') ? decodeFocusToken(target.focus) : null
  const raw = {
    v: 1,
    ...(target.segment ? { segment: target.segment } : {}),
    ...(decoded?.elementId ? { elementId: decoded.elementId } : {}),
    ...(decoded?.subRef ? { subRef: decoded.subRef } : {}),
    ...(decoded?.chart ? { chart: decoded.chart } : {}),
    ...(decoded?.anomalyId ? { anomalyId: decoded.anomalyId } : {}),
    ...(target.focus && !decoded ? { rawRef: target.focus } : {}),
  }
  const token = target.focus?.startsWith('muweave://element/') ? target.focus : 'mwf1:' + encodeBase64Url(JSON.stringify(raw))
  return token.length <= 2048 ? token : 'mwf1:' + encodeBase64Url(JSON.stringify({ v: 1, segment: target.segment }))
}

export function decodeFocusToken(token: string): DecodedFocusToken | null {
  try {
    if (token.startsWith('muweave://element/')) {
      const url = new URL(token)
      const get = (key: string) => url.searchParams.get(key) ?? undefined
      return {
        elementId: decodeURIComponent(url.pathname.slice('/element/'.length)),
        subRef: get('artifact') ?? get('shot') ?? get('asset'),
        chart: get('chart'),
        anomalyId: get('anomalyId'),
        rawRef: token,
      }
    }
    if (!token.startsWith('mwf1:')) return null
    const parsed = JSON.parse(decodeBase64Url(token.slice(5))) as Record<string, unknown>
    const nestedFocus = typeof parsed.focus === 'string' && parsed.focus.startsWith('muweave://element/') ? decodeFocusToken(parsed.focus) : null
    return {
      ...(typeof parsed.elementId === 'string' ? { elementId: parsed.elementId } : nestedFocus?.elementId ? { elementId: nestedFocus.elementId } : {}),
      ...(typeof parsed.subRef === 'string' ? { subRef: parsed.subRef } : nestedFocus?.subRef ? { subRef: nestedFocus.subRef } : {}),
      ...(typeof parsed.segment === 'string' ? { segment: parsed.segment } : {}),
      ...(typeof parsed.chart === 'string' ? { chart: parsed.chart } : {}),
      ...(typeof parsed.anomalyId === 'string' ? { anomalyId: parsed.anomalyId } : {}),
      ...(typeof parsed.rawRef === 'string' ? { rawRef: parsed.rawRef } : nestedFocus?.rawRef ? { rawRef: nestedFocus.rawRef } : {}),
    }
  } catch {
    return null
  }
}

function hasUnsafeMediaToken(value: string): boolean {
  return /(?:\/api\/muweave-dsh\/media|[?&]token=)/i.test(value)
}

function isSafeText(value: string): boolean {
  return !findPlaintextCredential(value) && !containsHostPath(value) && !hasUnsafeMediaToken(value)
}

function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).byteLength
}

function safeEntries(refs: readonly MuweaveAgentRefV1[], mode: 'structured' | 'uri_only') {
  const entries: Array<{ uri: string; label: string; line: string }> = []
  for (const ref of refs) {
    try {
      const uri = formatAgentRefUri(ref)
      const structured = formatAgentRefLine(ref)
      const formatted = mode === 'uri_only' ? uri : structured
      if (!isSafeText(uri) || !isSafeText(formatted)) continue
      entries.push({ uri, label: ref.title || ref.elementId, line: formatted })
    } catch {
      // Fail-closed: drop entries failing agent-ref redaction.
    }
  }
  return entries
}

function formatStagedComposerPayload(
  refs: readonly MuweaveAgentRefV1[],
  options: StageRefsOptions,
): { ok: true; text: string; count: number; truncated: number } | { ok: false } {
  const mode = options.mode === 'uri_only' ? 'uri_only' : 'structured'
  const entries = safeEntries(refs, mode)
  if (entries.length === 0) return { ok: false }

  const rawHeader = typeof options.header === 'string' ? options.header.replace(/[\r\n\t]/g, ' ').trim() : ''
  if (rawHeader && !isSafeText(rawHeader)) return { ok: false }

  const grouped = entries.length > 8
  const headerLine = grouped ? `# ${rawHeader || `MuWeave 画布选区（${entries.length} 项）`}` : ''
  const lines = entries.map((entry) => (grouped ? `- ${entry.line}` : entry.line))

  const render = (kept: readonly string[], omitted: number): string => {
    const parts: string[] = []
    if (grouped && headerLine) parts.push(headerLine)
    parts.push(...kept)
    if (omitted > 0) parts.push(`- ... (${omitted} more omitted to stay within ${MAX_STAGE_BYTES}B budget)`)
    return parts.join('\n')
  }

  const kept: string[] = []
  for (let i = 0; i < lines.length; i += 1) {
    const remaining = lines.length - (i + 1)
    const candidate = render([...kept, lines[i]!], remaining)
    if (utf8Bytes(candidate) <= MAX_STAGE_BYTES) kept.push(lines[i]!)
    else break
  }

  let omitted = lines.length - kept.length
  let text = render(kept, omitted)
  if (utf8Bytes(text) > MAX_STAGE_BYTES) {
    text = kept.join('\n')
    if (utf8Bytes(text) > MAX_STAGE_BYTES) {
      kept.length = 0
      omitted = lines.length
      text = ''
    }
  }
  if (!text && entries.length === 1 && mode === 'structured') {
    const uri = entries[0]!.uri
    if (utf8Bytes(uri) <= MAX_STAGE_BYTES && isSafeText(uri)) {
      return { ok: true, text: uri, count: 1, truncated: refs.length - 1 }
    }
  }
  if (!text || !isSafeText(text)) return { ok: false }
  return { ok: true, text, count: kept.length, truncated: refs.length - kept.length }
}

function stageItems(refs: readonly MuweaveAgentRefV1[]) {
  return safeEntries(refs, 'structured').map((entry) => ({
    kind: 'element' as const,
    ref: entry.uri,
    label: entry.label,
    serializedLine: entry.line,
  }))
}

function fallbackStage(surface: MuweaveSurface, refs: readonly MuweaveAgentRefV1[], options: StageRefsOptions, truncated = 0): StageRefsResult {
  const rawHeader = typeof options.header === 'string' && isSafeText(options.header) ? options.header : undefined
  const result = stageItemsToFloatingAgent(stageItems(refs), { groupLabel: rawHeader, maxBytes: MAX_STAGE_BYTES })
  surface.toast?.(truncated > 0 || result.truncatedCount > 0 ? '已截断引用并注入悬浮 Agent' : '已注入悬浮 Agent')
  return { ok: true, channel: 'floating-agent', count: result.stagedCount, truncated: truncated + result.truncatedCount }
}

export function stageRefsForSurface(surface: MuweaveSurface, refs: readonly MuweaveAgentRefV1[], options: StageRefsOptions = {}): StageRefsResult {
  if (refs.length === 0) return { ok: false, reason: 'empty' }
  if (surface.kind === 'theater' || !surface.inputActions) return fallbackStage(surface, refs, options)
  const payload = formatStagedComposerPayload(refs, options)
  if (!payload.ok) return fallbackStage(surface, refs, options, 0)
  let span = surface.inputActions.captureInsertion()
  if (surface.inputActions.insertText(payload.text, span)) {
    return { ok: true, channel: 'composer', count: payload.count, truncated: payload.truncated }
  }
  span = surface.inputActions.captureInsertion()
  if (surface.inputActions.insertText(payload.text, span)) {
    return { ok: true, channel: 'composer', count: payload.count, truncated: payload.truncated }
  }
  return fallbackStage(surface, refs, options, payload.truncated)
}

export function useConversationFocus(
  props: { viewRequest?: { view: string; focus: string } | null; completeViewRequest?: () => void },
  viewId: MuweaveViewId,
  onFocus?: (focus: DecodedFocusToken | null) => void,
): DecodedFocusToken | null {
  const focus = props.viewRequest?.view === viewId ? decodeFocusToken(props.viewRequest.focus) : null
  const completed = useRef<string | null>(null)
  useEffect(() => {
    const request = props.viewRequest
    if (!request || request.view !== viewId || completed.current === request.focus) return
    completed.current = request.focus
    onFocus?.(decodeFocusToken(request.focus))
    props.completeViewRequest?.()
  }, [props, viewId, onFocus])
  return focus
}

export function consumeConversationFocus(sessionId: string, viewId: MuweaveViewId) {
  return consumePendingConversationRoute(sessionId, viewId)
}
