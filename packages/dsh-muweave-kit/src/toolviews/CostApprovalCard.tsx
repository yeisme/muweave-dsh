import { useState } from 'react'
import { buildStudioDeepLink } from '@yeisme/dsh-muweave-core/client'
import { approveJob, jobIdFrom, openStudioUrl, publishCardChange, readToolCardContext, rpcClient, text, value, withBoundary, type ToolCallOwnerProps } from './ToolCardBoundary'

function CostApprovalBody(props: ToolCallOwnerProps): JSX.Element {
  const ctx = readToolCardContext(props)
  const [busy, setBusy] = useState(false)
  const job = typeof ctx.payload.job === 'object' && ctx.payload.job !== null ? ctx.payload.job as Record<string, unknown> : ctx.payload
  const status = typeof job.status === 'string' ? job.status : typeof ctx.meta?.status === 'string' ? ctx.meta.status : undefined
  const approvalId = typeof ctx.payload.approval_id === 'string' ? ctx.payload.approval_id : undefined
  const gateSpend = status === 'waiting_spend_approval' || (ctx.payload.gate_code === 'waiting_spend_approval' && Boolean(approvalId))
  const waiting = status === 'waiting_approval'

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

  const label = props.phase === 'preparing' ? '准备估价' : props.phase === 'start' ? '处理中' : ctx.error ? '工具返回错误' : status ? text(status) : '结果已返回'
  const title = text(ctx.meta?.title ?? props.toolName, '费用与作业')
  const summary = text(ctx.error ? ctx.props.block.error : (value(ctx, 'summary') ?? ctx.meta?.summary), props.phase === 'result' ? '详情已安全收起' : '等待工具结果')
  const counts = ctx.meta?.counts && typeof ctx.meta.counts === 'object' ? ctx.meta.counts as Record<string, unknown> : undefined
  const studioUrl = typeof ctx.payload.studioDeepLink === 'string'
    ? ctx.payload.studioDeepLink
    : gateSpend
      ? buildStudioDeepLink({ app: 'storyboard', view: 'cost' })
      : undefined

  return (
    <div className="mw-dsh-root mw-toolcard" data-mw-toolcard="cost-approval" data-density={ctx.compact ? 'compact' : undefined}>
      <div className="mw-toolcard__header">
        <span className="mw-toolcard__title">{title}</span>
        <span className="mw-toolcard__badge">{label}</span>
      </div>
      <div className={ctx.error ? 'mw-toolcard__error' : 'mw-toolcard__muted'}>{summary}</div>
      {counts ? (
        <div className="mw-toolcard__row">
          {Object.entries(counts).slice(0, 3).map(([key, count]) => <span className="mw-toolcard__badge" key={key}>{text(key)} {text(count)}</span>)}
        </div>
      ) : null}
      {(waiting && jobIdFrom(ctx)) || (gateSpend && approvalId) ? (
        <div className="mw-toolcard__actions">
          <button className="mw-toolcard__button" data-primary="true" disabled={busy} onClick={() => void approve()}>
            {busy ? '批准中…' : '批准'}
          </button>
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
