import { useState } from 'react'
import { buildStudioDeepLink } from '@yeisme/dsh-muweave-core/client'
import { openStudioUrl, publishCardChange, readToolCardContext, rpcClient, text, withBoundary, type ToolCallOwnerProps } from './ToolCardBoundary'

function formatYuan(minor: unknown): string {
  const num = typeof minor === 'number' && Number.isFinite(minor) ? minor : 0
  return `¥${(num / 100).toFixed(2)}`
}

function isObj(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v))
}

function DualGateBody(props: ToolCallOwnerProps): JSX.Element {
  const ctx = readToolCardContext(props, 'gate')
  const [busy, setBusy] = useState(false)
  const [receipt, setReceipt] = useState<string | undefined>()
  const [errMsg, setErrMsg] = useState<string | undefined>()

  const p = ctx.payload
  const projectObj = isObj(p.project) ? p.project : undefined
  const details = isObj(p.details) ? p.details : undefined
  const gateCode =
    typeof p.gate_code === 'string'
      ? p.gate_code
      : typeof details?.gateCode === 'string'
        ? details.gateCode
        : typeof p.status === 'string' && p.status.startsWith('waiting_')
          ? p.status
          : undefined

  const bibleObj = isObj(p.bible) ? p.bible : undefined
  const bibleLocked = Number(p.bible_locked ?? bibleObj?.locked ?? 0)
  const bibleTotal = Number(p.bible_total ?? bibleObj?.total ?? 0)
  const needsBibleGate =
    gateCode === 'waiting_bible_lock' ||
    p.all_bible_locked === false ||
    (bibleTotal > 0 && bibleLocked < bibleTotal)

  const pendingApprovalsList = Array.isArray(p.pending_approvals) ? p.pending_approvals : []
  const pendingApprovalsCount =
    typeof p.pending_approvals === 'number' && Number.isFinite(p.pending_approvals)
      ? Math.max(0, Math.floor(p.pending_approvals))
      : pendingApprovalsList.length
  const firstPending = pendingApprovalsList.find((a): a is Record<string, unknown> => isObj(a))
  const approvalId =
    typeof p.approval_id === 'string'
      ? p.approval_id
      : typeof firstPending?.approval_id === 'string'
        ? firstPending.approval_id
        : undefined
  const approvalStatus = typeof p.status === 'string' ? p.status : typeof firstPending?.status === 'string' ? firstPending.status : undefined
  const needsSpendGate =
    gateCode === 'waiting_spend_approval' ||
    pendingApprovalsCount > 0 ||
    (Boolean(approvalId) && approvalStatus === 'pending')

  const costObj = isObj(p.ledger) ? p.ledger : isObj(p.cost) ? p.cost : p
  const hasCost =
    typeof costObj.estimated_minor === 'number' ||
    typeof costObj.confirmed_minor === 'number' ||
    typeof costObj.remaining_minor === 'number'

  const shotCount = typeof p.shot_count === 'number' && Number.isFinite(p.shot_count) ? p.shot_count : undefined
  const tasteRulesActive = typeof p.taste_rules_active === 'number' && Number.isFinite(p.taste_rules_active) ? p.taste_rules_active : undefined
  const projectMismatch = p.projectMatch === 'mismatch'

  const baseUrl = typeof p.studioBaseUrl === 'string' ? p.studioBaseUrl : undefined
  const bibleLink =
    (typeof p.studioDeepLink === 'string' && needsBibleGate ? p.studioDeepLink : undefined) ??
    buildStudioDeepLink({ baseUrl, app: 'canvas', view: 'bible' })
  const spendLink =
    (typeof details?.studioUrl === 'string' ? details.studioUrl : undefined) ??
    (typeof p.studioDeepLink === 'string' ? p.studioDeepLink : undefined) ??
    buildStudioDeepLink({ baseUrl, app: 'storyboard', view: 'cost' })

  const handleApproveSpend = async () => {
    if (!approvalId) return
    setBusy(true)
    setErrMsg(undefined)
    try {
      const res = await rpcClient().call<{ approval?: { status?: string } }>(
        'closure.spend.approve' as never,
        { approvalId },
        undefined,
        { humanAction: true },
      )
      if (!res.ok) {
        setErrMsg(res.error?.message || res.error?.code || '审批失败')
      } else {
        setReceipt('已批复费用（同源人类确认）')
        publishCardChange()
      }
    } finally {
      setBusy(false)
    }
  }

  const stageLabel =
    typeof p.stage === 'string'
      ? p.stage
      : typeof projectObj?.stage === 'string'
        ? projectObj.stage
        : needsBibleGate
          ? 'waiting_bible_lock'
          : needsSpendGate
            ? 'waiting_spend_approval'
            : ctx.meta?.status ?? 'ready'

  return (
    <div className="mw-dsh-root mw-toolcard" data-mw-toolcard="dual-gate" data-density={ctx.compact ? 'compact' : undefined}>
      <div className="mw-toolcard__header">
        <span className="mw-toolcard__title">
          {text(p.title ?? projectObj?.title ?? ctx.meta?.title ?? props.toolName, 'Go 闭环状态与双硬闸')}
        </span>
        <span className="mw-toolcard__badge" data-tone={needsBibleGate || needsSpendGate ? 'bad' : 'ok'}>
          {text(stageLabel)}
        </span>
      </div>

      {hasCost || shotCount !== undefined || tasteRulesActive !== undefined ? (
        <div className="mw-toolcard__row">
          {hasCost ? (
            <>
              <span className="mw-toolcard__badge">预估 {formatYuan(costObj.estimated_minor)}</span>
              <span className="mw-toolcard__badge">已确认 {formatYuan(costObj.confirmed_minor)}</span>
              <span className="mw-toolcard__badge">余额 {formatYuan(costObj.remaining_minor)}</span>
            </>
          ) : null}
          {shotCount !== undefined ? <span className="mw-toolcard__badge">{`${shotCount} 镜`}</span> : null}
          {tasteRulesActive !== undefined ? <span className="mw-toolcard__badge">{`品味规则 ${tasteRulesActive}`}</span> : null}
        </div>
      ) : null}

      {projectMismatch ? (
        <div className="mw-toolcard__error" data-gate-mismatch="true">当前工作区与本机 :4196 闭环项目不一致</div>
      ) : null}

      {bibleTotal > 0 ? (
        <div className="mw-toolcard__muted">
          圣经锁定进度：{bibleLocked}/{bibleTotal} {needsBibleGate ? '（硬闸 1 阻塞中：需人工锁定全部圣经）' : '（已全锁）'}
        </div>
      ) : null}

      {needsSpendGate ? (
        <div className="mw-toolcard__muted">
          {approvalId
            ? `硬闸 2 待批复：${text(approvalId)}${typeof p.estimated_minor === 'number' ? ` · ${formatYuan(p.estimated_minor)}` : ''}`
            : `硬闸 2 待批复：${pendingApprovalsCount || 1} 项（请在 Studio 或控制中心确认）`}
        </div>
      ) : null}

      {ctx.error || errMsg ? (
        <div className="mw-toolcard__error">{text(errMsg ?? p.message ?? ctx.props.block.error)}</div>
      ) : receipt ? (
        <div className="mw-toolcard__muted">{text(receipt)}</div>
      ) : null}

      <div className="mw-toolcard__actions">
        {needsBibleGate && bibleLink ? (
          <button
            type="button"
            className="mw-toolcard__button"
            data-primary="true"
            data-gate-action="open-studio-bible"
            onClick={() => openStudioUrl(bibleLink)}
          >
            去 Studio 锁定圣经
          </button>
        ) : null}
        {spendLink ? (
          <button
            type="button"
            className="mw-toolcard__button"
            data-primary={!needsBibleGate ? 'true' : undefined}
            data-gate-action="open-studio-cost"
            onClick={() => openStudioUrl(spendLink)}
          >
            {needsSpendGate ? '去 Studio 批复费用' : '在 Studio 查看分镜'}
          </button>
        ) : null}
        {needsSpendGate && approvalId ? (
          <button
            type="button"
            className="mw-toolcard__button"
            disabled={busy}
            data-gate-action="approve-spend-human"
            onClick={() => void handleApproveSpend()}
          >
            {busy ? '批复中…' : '确认批复费用'}
          </button>
        ) : null}
      </div>
    </div>
  )
}

export function DualGateCard(props: ToolCallOwnerProps): JSX.Element {
  return withBoundary('dual-gate', props, <DualGateBody {...props} />)
}
