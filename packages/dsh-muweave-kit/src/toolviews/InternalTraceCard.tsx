import { useState } from 'react'
import { buildStudioDeepLink, buildStudioDeepLinkFromPendingAction, normalizeGoSafeRef, type StudioRouteId } from '@yeisme/dsh-muweave-core/client'
import { openStudioUrl, readToolCardContext, text, withBoundary, type ToolCallOwnerProps } from './ToolCardBoundary'

interface TraceStepView {
  id: string
  subRole: string
  label: string
  tool?: string
  status: string
  durationMs?: number
  retryCount?: number
  gateCode?: string
  summary?: string
  safeRefs: string[]
}

interface PendingActionView {
  id: string
  label: string
  studioUrl?: string
  safeRef?: string
}

const ROLE_LABELS: Record<string, string> = {
  producer: '制片统筹',
  intake: '素材导入',
  grammar_lint: '语法检查',
  bible_guard: '圣经校验',
  s2_auditor: 'S2 一致性',
  exporter: '导出打包',
  agent: '协作代理',
}

const REF_APPS: Readonly<Record<string, StudioRouteId>> = {
  shot: 'storyboard', bible: 'canvas', char: 'canvas', prop: 'canvas',
  sc: 'script', scene: 'script', beat: 'analysis', clip: 'analysis',
}

function readTraceSteps(payload: Record<string, unknown>): TraceStepView[] {
  const raw = Array.isArray(payload.internal_trace)
    ? payload.internal_trace
    : Array.isArray(payload.trace)
      ? payload.trace
      : Array.isArray(payload.steps)
        ? payload.steps
        : []
  const out: TraceStepView[] = []
  raw.forEach((item, i) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return
    const rec = item as Record<string, unknown>
    const label = typeof rec.label === 'string' ? rec.label : typeof rec.title === 'string' ? rec.title : typeof rec.tool === 'string' ? rec.tool : ''
    if (!label) return
    out.push({
      id: typeof rec.id === 'string' ? rec.id : typeof rec.step_id === 'string' ? rec.step_id : `step-${i + 1}`,
      subRole: typeof rec.sub_role === 'string' ? rec.sub_role : typeof rec.role === 'string' ? rec.role : 'agent',
      label,
      ...(typeof rec.tool === 'string' && rec.tool ? { tool: rec.tool } : {}),
      status: typeof rec.status === 'string' && rec.status ? rec.status : 'done',
      ...(typeof rec.duration_ms === 'number' && Number.isFinite(rec.duration_ms) ? { durationMs: rec.duration_ms } : {}),
      ...(typeof rec.retry_count === 'number' && Number.isFinite(rec.retry_count) ? { retryCount: rec.retry_count } : {}),
      ...(typeof rec.gate_code === 'string' && rec.gate_code ? { gateCode: rec.gate_code } : {}),
      ...(typeof rec.summary === 'string' && rec.summary ? { summary: rec.summary } : {}),
      safeRefs: Array.isArray(rec.safe_refs) ? rec.safe_refs.filter((x): x is string => typeof x === 'string') : [],
    })
  })
  return out
}

function readPendingActions(payload: Record<string, unknown>): PendingActionView[] {
  const raw = Array.isArray(payload.pending_actions) ? payload.pending_actions : []
  const baseUrl = typeof payload.studioBaseUrl === 'string' ? payload.studioBaseUrl : undefined
  const out: PendingActionView[] = []
  raw.forEach((item, i) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return
    const rec = item as Record<string, unknown>
    const label = typeof rec.label === 'string' ? rec.label : typeof rec.title === 'string' ? rec.title : ''
    if (!label) return
    const studioUrl =
      (typeof rec.studioUrl === 'string' && rec.studioUrl) ||
      buildStudioDeepLinkFromPendingAction(
        {
          target_route: typeof rec.target_route === 'string' ? rec.target_route : typeof rec.route === 'string' ? rec.route : undefined,
          safe_ref: typeof rec.safe_ref === 'string' ? rec.safe_ref : undefined,
          href: typeof rec.href === 'string' ? rec.href : undefined,
        },
        baseUrl,
      )
    out.push({
      id: typeof rec.id === 'string' ? rec.id : `act-${i + 1}`,
      label,
      ...(studioUrl ? { studioUrl } : {}),
      ...(typeof rec.safe_ref === 'string' ? { safeRef: rec.safe_ref } : {}),
    })
  })
  return out
}

function InternalTraceBody(props: ToolCallOwnerProps): JSX.Element {
  const ctx = readToolCardContext(props, 'trace')
  const [expanded, setExpanded] = useState(false)
  const steps = readTraceSteps(ctx.payload)
  const baseUrl = typeof ctx.payload.studioBaseUrl === 'string' ? ctx.payload.studioBaseUrl : undefined
  const actions = readPendingActions(ctx.payload)
  const reply = typeof ctx.payload.reply === 'string' ? ctx.payload.reply : typeof ctx.payload.content === 'string' ? ctx.payload.content : ctx.meta?.summary
  const totalMs = steps.reduce((sum, s) => sum + (s.durationMs ?? 0), 0)
  const hasRetry = steps.some((s) => (s.retryCount ?? 0) > 0)
  const gateHit = steps.find((s) => s.gateCode && s.gateCode !== 'PASS')?.gateCode

  const phaseBadge = props.phase === 'preparing' ? '准备调度' : props.phase === 'start' ? '执行中' : ctx.error ? '执行异常' : `已完成 (${steps.length} 步)`

  return (
    <div className="mw-dsh-root mw-toolcard" data-mw-toolcard="internal-trace" data-density={ctx.compact ? 'compact' : undefined}>
      <div className="mw-toolcard__header">
        <span className="mw-toolcard__title">Producer Agent · 内部协作轨迹</span>
        <span className="mw-toolcard__badge">{phaseBadge}</span>
      </div>

      <div className={ctx.error ? 'mw-toolcard__error' : 'mw-toolcard__muted'}>
        {text(ctx.error ? (ctx.props.block.error ?? ctx.payload.message) : reply, props.phase === 'result' ? '协作结果已返回' : '正在调用 Go 核双层助手…')}
      </div>

      {steps.length > 0 ? (
        <div className="mw-toolcard__trace-wrap">
          <div className="mw-toolcard__row">
            <button
              type="button"
              className="mw-toolcard__button"
              aria-expanded={expanded}
              data-trace-toggle="true"
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? '收起轨迹' : `展开轨迹 (${steps.length} 步 · ${Math.round(totalMs)}ms)`}
            </button>
            {hasRetry ? <span className="mw-toolcard__badge" data-tone="warn">含 S2 定向重抽</span> : null}
            {gateHit ? <span className="mw-toolcard__badge" data-tone="bad">{text(gateHit)}</span> : null}
          </div>

          {expanded ? (
            <ol className="mw-toolcard__list" aria-label="脱敏内部执行轨迹">
              {steps.map((step) => (
                <li key={step.id} className="mw-toolcard__capsule" data-trace-step={step.id} data-status={step.status}>
                  <div className="mw-toolcard__trace-step-body">
                    <div className="mw-toolcard__row">
                      <span className="mw-toolcard__badge">{text(ROLE_LABELS[step.subRole] ?? step.subRole)}</span>
                      <span className="mw-toolcard__title">{text(step.label)}</span>
                      {step.tool ? <span className="mw-toolcard__badge">{text(step.tool)}</span> : null}
                      {step.durationMs !== undefined ? <span className="mw-toolcard__muted">{Math.round(step.durationMs)}ms</span> : null}
                      {(step.retryCount ?? 0) > 0 ? <span className="mw-toolcard__badge" data-tone="warn">重抽 ×{step.retryCount}</span> : null}
                    </div>
                    {step.summary ? <div className="mw-toolcard__muted">{text(step.summary)}</div> : null}
                    {step.safeRefs.length > 0 ? (
                      <div className="mw-toolcard__row">
                        {[...new Set(step.safeRefs)].map((ref) => {
                          const focus = normalizeGoSafeRef(ref, 'home')
                          if (!focus) return null
                          const app = REF_APPS[focus.split(':')[0]] ?? 'storyboard'
                          const url = buildStudioDeepLink({ baseUrl, app, focus: [focus] })
                          return (
                            <button key={ref} type="button" className="mw-toolcard__button" data-trace-saferef={ref} disabled={!url} onClick={() => openStudioUrl(url)}>
                              {text(ref)}
                            </button>
                          )
                        })}
                      </div>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          ) : null}
        </div>
      ) : null}

      {actions.length > 0 ? (
        <div className="mw-toolcard__actions" role="group" aria-label="Studio 跳转动作">
          {actions.map((act) => (
            <button
              key={act.id}
              type="button"
              className="mw-toolcard__button"
              data-primary="true"
              data-studio-deeplink={act.studioUrl}
              disabled={!act.studioUrl}
              onClick={() => openStudioUrl(act.studioUrl)}
            >
              {text(act.label)}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export function InternalTraceCard(props: ToolCallOwnerProps): JSX.Element {
  return withBoundary('internal-trace', props, <InternalTraceBody {...props} />)
}
