import { createPortal } from 'react-dom'
import { useState } from 'react'
import type { GuidedCta, GuidedMilestoneId, ProductionAnchorV1 } from '@yeisme/dsh-muweave-core/protocol'
import type { MuweaveRpcClient } from '@yeisme/dsh-muweave-core/client'
import { getConversationOpenView, openGeneration, openTheater, publishPendingFocusRef, type InputActionsLike } from '@yeisme/dsh-muweave-core/client'
import { useGuidedProjection, type GuidedEligibility } from './useGuidedProjection'
export const GUIDED_STATE_EVENT = 'muweave:guided-state'
export const STORAGE_KEY = 'muweave.guided.dock.v1'
const LABELS: Record<GuidedMilestoneId, string> = { project_bible: '项目建档', script_pacing: '剧本定场', masters: '视觉定妆与母版冻结', storyboard: '分镜完片与质检', generation_qc: '导出移交', handoff: '发布排期' }
export interface GuidedDockProps { rpc: MuweaveRpcClient; sessionId?: string; workspaceId?: string; projectionValues?: { agentPreset?: string }; guidedEligibility?: GuidedEligibility; inputActions?: InputActionsLike; openView?: (view: string, focus: string) => void; openTheater?: (roomId?: string, ref?: string) => void; openGeneration?: (request: { capabilityId?: string; anchors?: readonly ProductionAnchorV1[] }) => void }
function readCollapsed(): boolean { try { return typeof localStorage !== 'undefined' && JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')?.collapsed === true } catch { return false } }
function writeCollapsed(collapsed: boolean): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, collapsed })) } catch { /* private browsing */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(GUIDED_STATE_EVENT))
}
export function GuidedDock(props: GuidedDockProps) {
  const state = useGuidedProjection(props.rpc, props.workspaceId)
  const eligible = props.projectionValues?.agentPreset === 'muweave-creator' || props.guidedEligibility?.bound === true || state.eligibility?.bound === true
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const [details, setDetails] = useState<GuidedMilestoneId | undefined>()
  const projection = state.projection
  if (!eligible || !projection) return null
  const current = projection.milestones.find((m) => m.id === projection.current) ?? projection.milestones[0]
  const action = projection.nextAction
  const invoke = (cta: GuidedCta | undefined) => {
    if (!cta) return
    if (cta.kind === 'agent_prompt' || cta.kind === 'sync' || cta.kind === 'bind') {
      const text = cta.kind === 'sync' ? '请同步当前 .muweave 工作区后继续。' : cta.kind === 'bind' ? '请先绑定当前项目工作区。' : '请继续处理：' + (action?.title ?? '')
      const span = props.inputActions?.captureInsertion?.()
      if (!props.inputActions?.insertText(text, span)) props.inputActions?.setDraft?.(text)
    } else if (cta.kind === 'open_view') {
      const open = props.openView ?? getConversationOpenView(props.sessionId)
      if (open) open(cta.target.roomId, cta.target.focus ?? '')
      else { publishPendingFocusRef({ roomId: cta.target.roomId, elementId: cta.target.focus ?? '', rawRef: cta.target.focus ?? '' }); (props.openTheater ?? ((room) => openTheater(undefined, { roomId: room })))(cta.target.roomId, cta.target.focus) }
    } else if (cta.kind === 'estimate_batch') {
      ;(props.openGeneration ?? openGeneration)({ anchors: cta.anchors })
    }
  }
  const portal = details && typeof document !== 'undefined' ? createPortal(<div className="mw-dsh-root mw-portal" data-mw-portal="dock"><div role="dialog" aria-label={LABELS[details]}><h2>{LABELS[details]}</h2><p>{projection.milestones.find((m) => m.id === details)?.blockers.map((b) => b.rule).join('、') || '当前阶段暂无阻塞。'}</p><button type="button" className="mw-dsh-btn" onClick={() => setDetails(undefined)}>关闭</button></div></div>, document.body) : null
  const primary = action?.cta.kind === 'estimate_batch' || (action?.cta.kind === 'agent_prompt' && action.severity === 'blocking' && /master|freeze|母版|冻结/i.test(action.title + action.detail))
  return <><div className="mw-guided-dock" data-collapsed={collapsed ? 'true' : 'false'} role="region" aria-label="制片推进"><div className="mw-guided-dock-points">{projection.milestones.map((m) => <button key={m.id} type="button" className="mw-guided-point" data-status={m.status} aria-label={LABELS[m.id]} onClick={() => setDetails(m.id)}><span>{m.status === 'done' ? '✓' : '·'}</span></button>)}</div>{!collapsed ? <><span className="mw-guided-dock-label">{current ? LABELS[current.id] : '制片推进'}</span><button type="button" className="mw-dsh-btn" data-variant={primary ? 'primary' : 'quiet'} aria-describedby="mw-guided-dock-detail" onClick={() => invoke(action?.cta)}>{action?.title ?? '继续下一步'}</button><span id="mw-guided-dock-detail" className="mw-sr-only">{action?.detail ?? ''}</span></> : null}<button type="button" className="mw-dsh-btn" data-size="sm" onClick={() => { const next = !collapsed; setCollapsed(next); writeCollapsed(next) }}>{collapsed ? '展开' : '折叠'}</button></div>{portal}</>
}
