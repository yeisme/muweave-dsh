import { Component, type ReactNode } from 'react'
import { navigateConversationView, openTheater, publishMuweaveDataChanged, publishPendingFocusRef, getSharedMuweaveRpcClient, validateStudioBaseUrl, type MuweaveViewId } from '@yeisme/dsh-muweave-core/client'
import { MUWEAVE_TOOL_NAMES, MuweaveToolCardMetaV1Schema, sanitizeCardText } from '@yeisme/dsh-muweave-core/tools'

export type ToolViewPhase = 'preparing' | 'start' | 'result'
export interface ToolCallOwnerProps {
  phase: ToolViewPhase
  callId?: string
  toolName?: string
  sessionId?: string
  inspect?: (callId?: string) => void
  openView?: (view: string, focus: string) => void
  block: { args?: unknown; meta?: unknown; content?: unknown; isError?: boolean; error?: unknown; parentCallId?: string; [key: string]: unknown }
}
export interface ToolPayload { [key: string]: unknown }
export interface ToolCardContext { props: ToolCallOwnerProps; meta?: any; payload: ToolPayload; invalid: boolean; error: boolean; compact: boolean }

function objectValue(value: unknown): ToolPayload | undefined { return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as ToolPayload : undefined }
function readPartial(args: unknown, key: string): unknown {
  const obj = objectValue(args)
  if (!obj) return undefined
  const reader = args as { value?: (name: string) => unknown; text?: (name: string) => unknown }
  try {
    if (typeof reader.value === 'function') return reader.value(key)
    if (typeof reader.text === 'function') return reader.text(key)
  } catch {
    return undefined
  }
  const value = obj[key]
  if (value && typeof value === 'object') { const candidate = value as Record<string, unknown>; if ('value' in candidate) return candidate.value; if (typeof candidate.text === 'string') return candidate.text; if (typeof candidate.textPrefix === 'string') return candidate.textPrefix }
  return value
}
function contentText(content: unknown): string | undefined {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return undefined
  for (const item of content) { if (typeof item === 'string') return item; if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).text === 'string') return (item as Record<string, string>).text }
  return undefined
}
function parseJsonObject(value: unknown): ToolPayload | undefined { if (typeof value !== 'string' || value.length > 262144) return undefined; try { return objectValue(JSON.parse(value)) } catch { return undefined } }

export function readToolCardContext(props: ToolCallOwnerProps, expectedCard?: string): ToolCardContext {
  const parsed = MuweaveToolCardMetaV1Schema.safeParse(props.block.meta)
  const meta = parsed.success && (!expectedCard || parsed.data.card === expectedCard) ? parsed.data : undefined
  let payload = parseJsonObject(contentText(props.block.content)) ?? {}
  if (meta?.summary) payload = parseJsonObject(meta.summary) ?? payload
  const args = objectValue(props.block.args)
  const invalid = Boolean(args?.invalid || readPartial(props.block.args, 'invalid') === true)
  return { props, meta, payload, invalid, error: Boolean(props.block.isError || props.block.error), compact: Boolean(props.block.parentCallId) }
}
export function text(value: unknown, fallback = '—'): string { if (value === undefined || value === null) return fallback; const sanitized = sanitizeCardText(value).replace(/promptExcerpt/gi, '已隐藏字段').replace(/[?&]token=[^&\s]*/gi, ''); return sanitized || fallback }
export function value(ctx: ToolCardContext, key: string): unknown { return ctx.payload[key] ?? readPartial(ctx.props.block.args, key) }
export function navigateFromCard(props: ToolCallOwnerProps, view: string, focus = ''): void {
  if (props.openView) { props.openView(view, focus); return }
  if (navigateConversationView(props.sessionId, { view: view as MuweaveViewId, focus })) return
  if (focus) publishPendingFocusRef({ roomId: view, elementId: focus, rawRef: focus })
  openTheater(undefined, { roomId: view, ref: focus || undefined })
}
export function publishCardChange(): void { publishMuweaveDataChanged({ source: 'tool.call.toolview' }) }
export function rpcClient() { return getSharedMuweaveRpcClient() }
export function fallbackCard(props: ToolCallOwnerProps): JSX.Element { const state = props.block.isError ? '工具返回错误' : props.phase === 'preparing' ? '准备工具调用' : props.phase === 'start' ? '工具执行中' : '工具已完成'; return <div className="mw-dsh-root mw-toolcard" data-mw-toolcard="fallback" data-density={props.block.parentCallId ? 'compact' : undefined}><div className="mw-toolcard__title">{text(props.toolName, 'MuWeave 工具')}</div><div className={props.block.isError ? 'mw-toolcard__error' : 'mw-toolcard__muted'}>{text(state)}</div></div> }
type BoundaryProps = { children: ReactNode; fallback?: (props: ToolCallOwnerProps) => JSX.Element; card: string; props: ToolCallOwnerProps }
const BoundaryBase = (Component ?? class {}) as unknown as new (props: BoundaryProps) => Component<BoundaryProps, { failed: boolean }>
export class ToolCardBoundary extends BoundaryBase { state = { failed: false }; static getDerivedStateFromError(): { failed: boolean } { return { failed: true } }; render() { return this.state.failed ? (this.props.fallback?.(this.props.props) ?? fallbackCard(this.props.props)) : this.props.children } }
export function withBoundary(card: string, props: ToolCallOwnerProps, child: ReactNode): JSX.Element { return <ToolCardBoundary card={card} props={props}>{child}</ToolCardBoundary> }
export function jobIdFrom(ctx: ToolCardContext): string | undefined { const candidate = ctx.payload.jobId ?? (typeof ctx.payload.job === 'object' && ctx.payload.job !== null ? (ctx.payload.job as Record<string, unknown>).jobId : undefined) ?? value(ctx, 'jobId'); return typeof candidate === 'string' ? candidate : undefined }
export async function approveJob(ctx: ToolCardContext): Promise<void> { const jobId = jobIdFrom(ctx); if (!jobId) return; await rpcClient().call('job.approve' as never, { jobId, idempotencyKey: 'toolview:' + (ctx.props.callId ?? jobId) }); publishCardChange() }
export function openStudioUrl(rawUrl: string | undefined): void {
  if (!rawUrl || typeof window === 'undefined') return
  try {
    const parsed = new URL(rawUrl)
    if (!validateStudioBaseUrl(parsed.origin)) return
    window.open(parsed.toString(), '_blank', 'noopener,noreferrer')
  } catch {
    // ignore malformed URL
  }
}
export const TOOL_CARD_NAMES = MUWEAVE_TOOL_NAMES
