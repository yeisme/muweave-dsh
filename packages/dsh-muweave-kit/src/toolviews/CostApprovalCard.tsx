import { useState } from 'react'
import { buildStudioDeepLink, formatLocalStageLabel, LOCAL_STAGE_LABELS, recommendedWorkshopRouteForStage, statusLabel } from '@yeisme/dsh-muweave-core/client'
import { cardStudioBaseUrl, GoCardAlignment, localizedCardText } from './DualGateCard'
import { approveJob, jobIdFrom, openStudioUrl, publishCardChange, readToolCardContext, rpcClient, text, value, withBoundary, type ToolCallOwnerProps } from './ToolCardBoundary'

function CostApprovalBody(props: ToolCallOwnerProps): JSX.Element {
  const ctx = readToolCardContext(props)
  const [busy, setBusy] = useState(false)
  const job = typeof ctx.payload.job === 'object' && ctx.payload.job !== null ? ctx.payload.job as Record<string, unknown> : ctx.payload
  const status = typeof job.status === 'string' ? job.status : typeof ctx.meta?.status === 'string' ? ctx.meta.status : undefined
  const approvalId = typeof ctx.payload.approval_id === 'string' ? ctx.payload.approval_id : undefined
  const stage = typeof ctx.payload.stage === 'string' ? ctx.payload.stage
    : status && Object.hasOwn(LOCAL_STAGE_LABELS, status) ? status : undefined
  const gateSpend = status === 'waiting_spend_approval' || stage === 'waiting_spend_approval' || ctx.payload.gate_code === 'waiting_spend_approval'
  const waiting = status === 'waiting_approval'
  const aligned = ctx.payload.projectMatch !== 'mismatch' && ctx.payload.projectMatch !== 'unbound'
  const canApprove = gateSpend ? Boolean(aligned && approvalId) : Boolean(waiting && jobIdFrom(ctx))

  const approve = async () => {
    setBusy(true)
    try {
      if (gateSpend && approvalId) {
        const res = await rpcClient().call('closure.spend.approve' as never, { approvalId }, undefined, { humanAction: true })
        if (res.ok) publishCardChange()
      } else {
        await approveJob(ctx)
      }
    } finally {
      setBusy(false)
    }
  }

  const state = gateSpend ? 'waiting_spend_approval' : status ?? stage
  const jobLabel = status === 'approved' ? '已批准' : statusLabel(status, 'zh')
  const label = props.phase === 'preparing' ? '准备估价' : props.phase === 'start' ? '处理中' : ctx.error ? '工具返回错误'
    : state ? formatLocalStageLabel(state, jobLabel !== status ? jobLabel : '状态未知') : '结果已返回'
  const title = localizedCardText(ctx.meta?.title ?? props.toolName, '费用与作业')
  const summary = localizedCardText(ctx.error ? ctx.props.block.error : (value(ctx, 'summary') ?? ctx.meta?.summary), props.phase === 'result' ? '详情已安全收起' : '等待工具结果')
  const counts = ctx.meta?.counts && typeof ctx.meta.counts === 'object' ? ctx.meta.counts as Record<string, unknown> : undefined
  const baseUrl = cardStudioBaseUrl(ctx.payload)
  let studioUrl: string | undefined
  if (baseUrl) {
    if (gateSpend && typeof ctx.payload.studioDeepLink === 'string') studioUrl = ctx.payload.studioDeepLink
    else if (gateSpend) studioUrl = buildStudioDeepLink({ baseUrl, app: 'storyboard', view: 'cost' })
    else if (stage) studioUrl = buildStudioDeepLink({ baseUrl, app: recommendedWorkshopRouteForStage(stage) })
    else if (canApprove && typeof ctx.payload.studioDeepLink === 'string') studioUrl = ctx.payload.studioDeepLink
  }

  return (
    <div className="mw-dsh-root mw-toolcard" data-mw-toolcard="cost-approval" data-density={ctx.compact ? 'compact' : undefined}>
      <div className="mw-toolcard__header">
        <span className="mw-toolcard__title">{title}</span>
        <span className="mw-toolcard__badge">{label}</span>
      </div>
      <div className={ctx.error ? 'mw-toolcard__error' : 'mw-toolcard__muted'}>{summary}</div>
      <GoCardAlignment match={ctx.payload.projectMatch} baseUrl={baseUrl} />
      {counts ? (
        <div className="mw-toolcard__row">
          {Object.entries(counts).slice(0, 3).map(([key, count]) => <span className="mw-toolcard__badge" key={key}>{localizedCardText(key)} {text(count)}</span>)}
        </div>
      ) : null}
      {canApprove || studioUrl ? (
        <div className="mw-toolcard__actions">
          {canApprove && <button type="button" className="mw-toolcard__button" data-primary="true" disabled={busy} onClick={() => void approve()}>
            {busy ? '批准中…' : '批准'}
          </button>}
          {studioUrl ? (
            <button className="mw-toolcard__button" type="button" onClick={() => openStudioUrl(studioUrl)}>
              去 Studio 查看
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export function CostApprovalCard(props: ToolCallOwnerProps): JSX.Element {
  return withBoundary('cost-approval', props, <CostApprovalBody {...props} />)
}
