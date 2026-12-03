import type { MuweaveFocusToken, MuweaveNavTarget, MuweaveViewId } from './surface'

export type OpenView = (view: string, focus: string) => void
export interface PendingConversationRoute {
  sessionId: string
  view: MuweaveViewId
  focus?: MuweaveFocusToken
  expiresAt: number
}
interface PendingState {
  pending?: PendingConversationRoute
  timer?: ReturnType<typeof setTimeout>
}
declare global {
  // eslint-disable-next-line no-var
  var __YEISME_MUWEAVE_VIEW_ROUTER__: Map<string, OpenView> | undefined
  // eslint-disable-next-line no-var
  var __YEISME_MUWEAVE_PENDING_CONVERSATION_ROUTE__: PendingState | undefined
}
function views(): Map<string, OpenView> {
  if (!globalThis.__YEISME_MUWEAVE_VIEW_ROUTER__) globalThis.__YEISME_MUWEAVE_VIEW_ROUTER__ = new Map()
  return globalThis.__YEISME_MUWEAVE_VIEW_ROUTER__
}
function pendingState(): PendingState {
  if (!globalThis.__YEISME_MUWEAVE_PENDING_CONVERSATION_ROUTE__) globalThis.__YEISME_MUWEAVE_PENDING_CONVERSATION_ROUTE__ = {}
  return globalThis.__YEISME_MUWEAVE_PENDING_CONVERSATION_ROUTE__
}
export function registerConversationOpenView(sessionId: string, openView: OpenView): () => void {
  const map = views()
  map.set(sessionId, openView)
  return () => { if (map.get(sessionId) === openView) map.delete(sessionId) }
}
export function getConversationOpenView(sessionId: string | undefined): OpenView | undefined { return sessionId ? views().get(sessionId) : undefined }
export function publishPendingConversationRoute(route: Omit<PendingConversationRoute, 'expiresAt'> & { expiresAt?: number }): PendingConversationRoute {
  const s = pendingState()
  const next: PendingConversationRoute = { ...route, expiresAt: route.expiresAt ?? Date.now() + 30_000 }
  clearTimeout(s.timer)
  s.pending = next
  s.timer = setTimeout(() => { if (pendingState().pending === next) pendingState().pending = undefined }, Math.max(0, next.expiresAt - Date.now()))
  return next
}
export function consumePendingConversationRoute(sessionId: string, view?: MuweaveViewId): PendingConversationRoute | undefined {
  const s = pendingState()
  const pending = s.pending
  if (!pending || pending.expiresAt <= Date.now() || pending.sessionId !== sessionId || (view && pending.view !== view)) return undefined
  s.pending = undefined
  clearTimeout(s.timer)
  return pending
}
export function navigateConversationView(sessionId: string | undefined, target: MuweaveNavTarget): boolean {
  const openView = getConversationOpenView(sessionId)
  if (!openView) return false
  openView(target.view, target.focus ?? '')
  return true
}
