import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import { formatAgentRefLine, formatAgentRefUri, formatAgentRefsClipboard, type MuweaveAgentRefV1 } from '@yeisme/muweave-bundle/consumer'
import { stageItemsToFloatingAgent } from './floating-agent'
import { consumePendingConversationRoute } from './view-router'

export type MuweaveViewId = 'muweave-workbench' | 'muweave-canvas' | 'muweave-assets' | 'muweave-drama'
export interface MuweaveNavTarget { view: MuweaveViewId; focus?: MuweaveFocusToken; segment?: string }
export type MuweaveFocusToken = string
export interface StageRefsOptions { header?: string; templateId?: string; mode?: 'structured' | 'uri_only' }
export type StageRefsResult = { ok: true; channel: 'composer' | 'floating-agent'; count: number; truncated: number } | { ok: false; reason: 'empty' | 'over_budget' | 'locked' }
export interface InputActionsLike { captureInsertion(): unknown; insertText(text: string, span: unknown): boolean; setDraft?(text: string): void; submit?(): void }
interface SurfaceInternals { inputActions?: InputActionsLike; toast?: (message: string) => void }
export type MuweaveSurface =
  | ({ kind: 'theater'; roomId: string; navigate(t: MuweaveNavTarget): void; stageRefs(refs: readonly MuweaveAgentRefV1[], o?: StageRefsOptions): StageRefsResult } & SurfaceInternals)
  | ({ kind: 'conversation'; sessionId: string; viewId: MuweaveViewId; navigate(t: MuweaveNavTarget): void; stageRefs(refs: readonly MuweaveAgentRefV1[], o?: StageRefsOptions): StageRefsResult; request: { view: string; focus: string } | null; completeRequest(): void; inspectCall?(callId: string): void } & SurfaceInternals)
const SurfaceContext = createContext<MuweaveSurface | null>(null)
export function MuweaveSurfaceProvider({ value, children }: { value: MuweaveSurface; children: ReactNode }): JSX.Element { return <SurfaceContext.Provider value={value}>{children}</SurfaceContext.Provider> }
export function useMuweaveSurface(): MuweaveSurface { const value = useContext(SurfaceContext); if (!value) throw new Error('useMuweaveSurface must be used inside MuweaveSurfaceProvider'); return value }
export function useOptionalMuweaveSurface(): MuweaveSurface | null { return useContext(SurfaceContext) }
function encodeBase64Url(value: string): string { const bytes = new TextEncoder().encode(value); let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte); return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '') }
function decodeBase64Url(value: string): string { const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4); const binary = atob(padded); return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0))) }
export function encodeFocusToken(target: Omit<MuweaveNavTarget, 'view'>): MuweaveFocusToken {
  const decoded = target.focus && !target.focus.startsWith('muweave://element/') && target.focus.startsWith('mwf1:') ? decodeFocusToken(target.focus) : null
  const raw = { v: 1, ...(target.segment ? { segment: target.segment } : {}), ...(decoded?.elementId ? { elementId: decoded.elementId } : {}), ...(decoded?.subRef ? { subRef: decoded.subRef } : {}), ...(decoded?.chart ? { chart: decoded.chart } : {}), ...(decoded?.anomalyId ? { anomalyId: decoded.anomalyId } : {}), ...(target.focus && !decoded ? { rawRef: target.focus } : {}) }
  const token = target.focus?.startsWith('muweave://element/') ? target.focus : 'mwf1:' + encodeBase64Url(JSON.stringify(raw))
  return token.length <= 2048 ? token : 'mwf1:' + encodeBase64Url(JSON.stringify({ v: 1, segment: target.segment }))
}
export function decodeFocusToken(token: string): { elementId?: string; subRef?: string; segment?: string; chart?: string; anomalyId?: string; rawRef?: string } | null {
  try {
    if (token.startsWith('muweave://element/')) { const url = new URL(token); const get = (key: string) => url.searchParams.get(key) ?? undefined; return { elementId: decodeURIComponent(url.pathname.slice('/element/'.length)), subRef: get('artifact') ?? get('shot') ?? get('asset'), chart: get('chart'), anomalyId: get('anomalyId'), rawRef: token } }
    if (!token.startsWith('mwf1:')) return null
    const parsed = JSON.parse(decodeBase64Url(token.slice(5))) as Record<string, unknown>
    const nestedFocus = typeof parsed.focus === 'string' && parsed.focus.startsWith('muweave://element/') ? decodeFocusToken(parsed.focus) : null
    return { ...(typeof parsed.elementId === 'string' ? { elementId: parsed.elementId } : nestedFocus?.elementId ? { elementId: nestedFocus.elementId } : {}), ...(typeof parsed.subRef === 'string' ? { subRef: parsed.subRef } : nestedFocus?.subRef ? { subRef: nestedFocus.subRef } : {}), ...(typeof parsed.segment === 'string' ? { segment: parsed.segment } : {}), ...(typeof parsed.chart === 'string' ? { chart: parsed.chart } : {}), ...(typeof parsed.anomalyId === 'string' ? { anomalyId: parsed.anomalyId } : {}), ...(typeof parsed.rawRef === 'string' ? { rawRef: parsed.rawRef } : nestedFocus?.rawRef ? { rawRef: nestedFocus.rawRef } : {}) }
  } catch { return null }
}
function stageItems(refs: readonly MuweaveAgentRefV1[]) { return refs.flatMap((ref) => { try { return [{ kind: 'element' as const, ref: formatAgentRefUri(ref), label: ref.title || ref.elementId, serializedLine: formatAgentRefLine(ref) }] } catch { return [] } }) }
function fallbackStage(surface: MuweaveSurface, refs: readonly MuweaveAgentRefV1[], options: StageRefsOptions, truncated = 0): StageRefsResult { const result = stageItemsToFloatingAgent(stageItems(refs), { groupLabel: options.header, maxBytes: 32768 }); surface.toast?.(truncated > 0 || result.truncatedCount > 0 ? '已截断引用并注入悬浮 Agent' : '已注入悬浮 Agent'); return { ok: true, channel: 'floating-agent', count: result.stagedCount, truncated: truncated + result.truncatedCount } }
export function stageRefsForSurface(surface: MuweaveSurface, refs: readonly MuweaveAgentRefV1[], options: StageRefsOptions = {}): StageRefsResult {
  if (refs.length === 0) return { ok: false, reason: 'empty' }
  if (surface.kind === 'theater' || !surface.inputActions) return fallbackStage(surface, refs, options)
  const formatted = formatAgentRefsClipboard(refs, { mode: options.mode, maxBytes: 32768 })
  const omitted = formatted.ok ? formatted.truncatedCount + Math.max(0, refs.length - formatted.includedCount) : 0
  if (!formatted.ok || !formatted.text) return fallbackStage(surface, refs, options, omitted)
  let span = surface.inputActions.captureInsertion()
  if (surface.inputActions.insertText(formatted.text, span)) return { ok: true, channel: 'composer', count: formatted.includedCount, truncated: omitted }
  span = surface.inputActions.captureInsertion()
  if (surface.inputActions.insertText(formatted.text, span)) return { ok: true, channel: 'composer', count: formatted.includedCount, truncated: omitted }
  return fallbackStage(surface, refs, options, omitted)
}
export function useConversationFocus(props: { viewRequest?: { view: string; focus: string } | null; completeViewRequest?: () => void }, viewId: MuweaveViewId, onFocus?: (focus: ReturnType<typeof decodeFocusToken>) => void): ReturnType<typeof decodeFocusToken> {
  const focus = props.viewRequest?.view === viewId ? decodeFocusToken(props.viewRequest.focus) : null
  const completed = useRef<string | null>(null)
  useEffect(() => { const request = props.viewRequest; if (!request || request.view !== viewId || completed.current === request.focus) return; completed.current = request.focus; onFocus?.(decodeFocusToken(request.focus)); props.completeViewRequest?.() }, [props, viewId, onFocus])
  return focus
}
export function consumeConversationFocus(sessionId: string, viewId: MuweaveViewId) { return consumePendingConversationRoute(sessionId, viewId) }
