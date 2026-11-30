import { readToolCardContext, text, value, withBoundary, type ToolCallOwnerProps } from './ToolCardBoundary'
function qcToneOf(ctx: ReturnType<typeof readToolCardContext>): string {
  const direct = ctx.payload.tone ?? ctx.payload.status ?? ctx.meta?.status
  if (typeof direct === 'string' && direct) return direct
  const counts = typeof ctx.payload.counts === 'object' && ctx.payload.counts !== null ? ctx.payload.counts as Record<string, unknown> : undefined
  if (Number(counts?.blocker ?? 0) > 0) return 'red'
  if (Number(counts?.warning ?? 0) > 0) return 'yellow'
  if (Number(counts?.pass ?? 0) > 0) return 'green'
  return ''
}
function QcBody(props: ToolCallOwnerProps): JSX.Element { const ctx = readToolCardContext(props, 'qc'); const blockers = Array.isArray(ctx.payload.blockers) ? ctx.payload.blockers : Array.isArray(ctx.payload.findings) ? ctx.payload.findings : Array.isArray(ctx.payload.issues) ? ctx.payload.issues : Array.isArray(ctx.payload.items) ? ctx.payload.items : []; const tone = qcToneOf(ctx); return <div className="mw-dsh-root mw-toolcard" data-mw-toolcard="qc-traffic-light" data-density={ctx.compact ? 'compact' : undefined}><div className="mw-toolcard__header"><span className="mw-toolcard__title">{text(ctx.meta?.title ?? 'Drama QC')}</span><div className="mw-toolcard__lights" aria-label="QC 状态"><span className="mw-toolcard__light" data-tone={tone === 'red' || tone === 'bad' ? 'bad' : undefined} /><span className="mw-toolcard__light" data-tone={tone === 'yellow' || tone === 'warn' ? 'warn' : undefined} /><span className="mw-toolcard__light" data-tone={tone === 'green' || tone === 'ok' || tone === 'pass' ? 'ok' : undefined} /></div></div><div className="mw-toolcard__muted">{text(value(ctx, 'summary') ?? ctx.meta?.summary, props.phase === 'result' ? '质检结果已更新' : '质检处理中')}</div>{blockers.length ? <ul className="mw-toolcard__list">{blockers.slice(0, 3).map((item, index) => <li key={index} className="mw-toolcard__error">{text(typeof item === 'object' && item !== null ? (item as Record<string, unknown>).title ?? (item as Record<string, unknown>).message : item)}</li>)}</ul> : null}</div> }
export function QcTrafficLightCard(props: ToolCallOwnerProps): JSX.Element { return withBoundary('qc-traffic-light', props, <QcBody {...props} />) }
