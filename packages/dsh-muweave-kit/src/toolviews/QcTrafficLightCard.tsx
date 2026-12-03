import { openStudioUrl, readToolCardContext, text, value, withBoundary, type ToolCallOwnerProps } from './ToolCardBoundary'

function qcCountsOf(p: Record<string, unknown>) {
  const counts = typeof p.counts === 'object' && p.counts !== null ? (p.counts as Record<string, unknown>) : undefined
  return {
    errorCount: Number(p.error_count ?? p.blocker_count ?? counts?.blocker ?? 0),
    warnCount: Number(p.warning_count ?? counts?.warning ?? 0),
    passCount: Number(counts?.pass ?? 0),
  }
}

function qcToneOf(ctx: ReturnType<typeof readToolCardContext>): string {
  const p = ctx.payload
  const direct = p.tone ?? p.status ?? ctx.meta?.status
  if (typeof direct === 'string' && direct) return direct
  const { errorCount, warnCount, passCount } = qcCountsOf(p)
  if (errorCount > 0 || p.passed === false || p.pass === false || p.valid === false) return 'red'
  if (warnCount > 0) return 'yellow'
  if (p.passed === true || p.pass === true || p.valid === true || passCount > 0) return 'green'
  return ''
}

function formatIssue(item: unknown): string {
  if (typeof item === 'object' && item !== null) {
    const rec = item as Record<string, unknown>
    const ref = typeof rec.shot_id === 'string' ? `${rec.shot_id} · ` : typeof rec.code === 'string' ? `${rec.code} · ` : ''
    return `${ref}${text(rec.title ?? rec.message ?? rec.summary)}`
  }
  return text(item)
}

function QcBody(props: ToolCallOwnerProps): JSX.Element {
  const ctx = readToolCardContext(props, 'qc')
  const p = ctx.payload
  const blockers = Array.isArray(p.blockers)
    ? p.blockers
    : Array.isArray(p.findings)
      ? p.findings
      : Array.isArray(p.issues)
        ? p.issues
        : Array.isArray(p.errors)
          ? p.errors
          : Array.isArray(p.items)
            ? p.items
            : []
  const tone = qcToneOf(ctx)
  const { errorCount, warnCount } = qcCountsOf(p)
  const smartSummary =
    typeof p.shot_count === 'number'
      ? `${p.passed === false ? '分镜语法未通过' : '分镜语法通过'} · ${p.shot_count} 镜 · 错误 ${errorCount} · 警告 ${warnCount}`
      : typeof p.overall_score === 'number'
        ? `S2 一致性评分 ${p.overall_score} · 阻塞 ${Number(p.blocker_count ?? 0)}`
        : undefined
  const studioDeepLink = typeof p.studioDeepLink === 'string' ? p.studioDeepLink : undefined
  return (
    <div className="mw-dsh-root mw-toolcard" data-mw-toolcard="qc-traffic-light" data-density={ctx.compact ? 'compact' : undefined}>
      <div className="mw-toolcard__header">
        <span className="mw-toolcard__title">{text(ctx.meta?.title ?? props.toolName ?? 'Drama QC')}</span>
        <div className="mw-toolcard__lights" aria-label="QC 状态">
          <span className="mw-toolcard__light" data-tone={tone === 'red' || tone === 'bad' ? 'bad' : undefined} />
          <span className="mw-toolcard__light" data-tone={tone === 'yellow' || tone === 'warn' ? 'warn' : undefined} />
          <span className="mw-toolcard__light" data-tone={tone === 'green' || tone === 'ok' || tone === 'pass' ? 'ok' : undefined} />
        </div>
      </div>
      <div className="mw-toolcard__muted">{text(value(ctx, 'summary') ?? smartSummary ?? ctx.meta?.summary, props.phase === 'result' ? '质检结果已更新' : '质检处理中')}</div>
      {blockers.length ? <ul className="mw-toolcard__list">{blockers.slice(0, 3).map((item, index) => <li key={index} className="mw-toolcard__error">{formatIssue(item)}</li>)}</ul> : null}
      {studioDeepLink ? (
        <div className="mw-toolcard__actions">
          <button type="button" className="mw-toolcard__button" data-qc-studio-link="true" onClick={() => openStudioUrl(studioDeepLink)}>
            去 Studio 核对
          </button>
        </div>
      ) : null}
    </div>
  )
}
export function QcTrafficLightCard(props: ToolCallOwnerProps): JSX.Element { return withBoundary('qc-traffic-light', props, <QcBody {...props} />) }
