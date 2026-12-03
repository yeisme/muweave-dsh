import { useState } from 'react'
import { buildStudioDeepLink, formatLocalStageLabel, LOCAL_STAGE_LABELS, recommendedWorkshopRouteForStage, statusLabel, validateStudioBaseUrl } from '@yeisme/dsh-muweave-core/client'
import { openStudioUrl, publishCardChange, readToolCardContext, rpcClient, text, withBoundary, type ToolCallOwnerProps } from './ToolCardBoundary'

function formatYuan(minor: unknown): string {
  const num = typeof minor === 'number' && Number.isFinite(minor) ? minor : 0
  return `¥${(num / 100).toFixed(2)}`
}

function isObj(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v))
}

// Tool metadata and gate errors can contain the same wire keys as the stage badge.
export function localizedCardText(value: unknown, fallback?: string): string {
  return text(value, fallback).replace(/\b[a-z][a-z0-9_]*\b/g, (word) =>
    Object.hasOwn(LOCAL_STAGE_LABELS, word) || word.startsWith('waiting_')
      ? formatLocalStageLabel(word, statusLabel(word, 'zh'))
      : word)
}

export function cardStudioBaseUrl(payload: Record<string, unknown>): string | undefined {
  if (typeof payload.studioBaseUrl === 'string') return validateStudioBaseUrl(payload.studioBaseUrl)
  // Go MCP supplies a tool-specific deep link on the configured Studio origin.
  if (typeof payload.studioDeepLink === 'string') {
    try {
      const url = new URL(payload.studioDeepLink)
      return url.username || url.password ? undefined : validateStudioBaseUrl(url.origin)
    } catch {
      return undefined
    }
  }
  return validateStudioBaseUrl()
}

export function GoCardAlignment({ match, baseUrl }: { match: unknown; baseUrl?: string }) {
  if (match !== 'mismatch' && match !== 'unbound') return null
  const url = baseUrl && buildStudioDeepLink({ baseUrl, app: 'projects' })
  return <div className="mw-toolcard__error" data-gate-mismatch={match === 'mismatch' || undefined}>
    {match === 'unbound' ? '当前工作区尚未绑定 Go 项目。' : '当前工作区与 Go 活跃项目不一致。'}
    请打开对应工作区，或在 Studio 选择与工作区一致的项目。
    {url && <a href={url} target="_blank" rel="noopener noreferrer">Studio 项目中心</a>}
  </div>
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

  const stage = typeof p.stage === 'string' ? p.stage : typeof projectObj?.stage === 'string' ? projectObj.stage : undefined
  const bibleObj = isObj(p.bible) ? p.bible : undefined
  const bibleLocked = Number(p.bible_locked ?? bibleObj?.locked ?? 0)
  const bibleTotal = Number(p.bible_total ?? bibleObj?.total ?? 0)
  const needsBibleGate =
    gateCode === 'waiting_bible_lock' ||
    stage === 'waiting_bible_lock' ||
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
    stage === 'waiting_spend_approval' ||
    pendingApprovalsCount > 0 ||
    (Boolean(approvalId) && approvalStatus === 'pending')

  const costObj = isObj(p.ledger) ? p.ledger : isObj(p.cost) ? p.cost : p
  const hasCost =
    typeof costObj.estimated_minor === 'number' ||
    typeof costObj.confirmed_minor === 'number' ||
    typeof costObj.remaining_minor === 'number'

  const shotCount = typeof p.shot_count === 'number' && Number.isFinite(p.shot_count) ? p.shot_count : undefined
  const tasteRulesActive = typeof p.taste_rules_active === 'number' && Number.isFinite(p.taste_rules_active) ? p.taste_rules_active : undefined
  const aligned = p.projectMatch !== 'mismatch' && p.projectMatch !== 'unbound'
  const waitingStage = needsBibleGate ? 'waiting_bible_lock' : needsSpendGate ? 'waiting_spend_approval' : undefined
  const displayStage = stage ?? gateCode ?? waitingStage ?? approvalStatus ?? ctx.meta?.status ?? 'ready'
  const statusFallback = statusLabel(displayStage, 'zh')
  const baseUrl = cardStudioBaseUrl(p)
  const bibleLink = baseUrl && buildStudioDeepLink({ baseUrl, app: 'canvas', view: 'bible' })
  let studioLink: string | undefined
  if (baseUrl) {
    if (needsSpendGate) {
      studioLink = typeof details?.studioUrl === 'string' ? details.studioUrl : buildStudioDeepLink({ baseUrl, app: 'storyboard', view: 'cost' })
    } else if (!stage && !p.status && !ctx.meta?.status && typeof p.studioDeepLink === 'string') {
      studioLink = p.studioDeepLink
    } else {
      studioLink = buildStudioDeepLink({ baseUrl, app: recommendedWorkshopRouteForStage(displayStage) })
    }
  }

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

  return (
    <div className="mw-dsh-root mw-toolcard" data-mw-toolcard="dual-gate" data-density={ctx.compact ? 'compact' : undefined}>
      <div className="mw-toolcard__header">
        <span className="mw-toolcard__title">
          {localizedCardText(p.title ?? projectObj?.title ?? ctx.meta?.title ?? props.toolName, 'Go 闭环状态与双硬闸')}
        </span>
        <span className="mw-toolcard__badge" data-tone={needsBibleGate || needsSpendGate ? 'bad' : 'ok'}>
          {formatLocalStageLabel(displayStage, statusFallback !== displayStage ? statusFallback : undefined)}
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

      <GoCardAlignment match={p.projectMatch} baseUrl={baseUrl} />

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
        <div className="mw-toolcard__error">{localizedCardText(errMsg ?? p.message ?? ctx.props.block.error)}</div>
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
        {studioLink ? (
          <button
            type="button"
            className="mw-toolcard__button"
            data-primary={!needsBibleGate ? 'true' : undefined}
            data-gate-action={needsSpendGate ? 'open-studio-cost' : 'open-studio-workshop'}
            onClick={() => openStudioUrl(studioLink)}
          >
            {needsSpendGate ? '去 Studio 批复费用' : '打开推荐工坊'}
          </button>
        ) : null}
        {aligned && needsSpendGate && approvalId ? (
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
