import { useEffect, useRef, type CSSProperties } from 'react'
import { openStudioUrl, publishCardChange, readToolCardContext, text, withBoundary, type ToolCallOwnerProps } from './ToolCardBoundary'
function SyncBody(props: ToolCallOwnerProps): JSX.Element {
  const ctx = readToolCardContext(props, 'sync')
  const published = useRef(false)
  useEffect(() => { if (props.phase === 'result' && !ctx.error && !published.current) { published.current = true; publishCardChange() } }, [ctx.error, props.phase])
  const raw = ctx.payload.progress
  const progress = typeof raw === 'number' ? Math.max(0, Math.min(100, raw)) : undefined
  const studioDeepLink = typeof ctx.payload.studioDeepLink === 'string' ? ctx.payload.studioDeepLink : undefined
  return (
    <div className="mw-dsh-root mw-toolcard" data-mw-toolcard="sync-status" data-density={ctx.compact ? 'compact' : undefined}>
      <div className="mw-toolcard__header">
        <span className="mw-toolcard__title">{text(ctx.meta?.title ?? props.toolName ?? '同步 .muweave')}</span>
        <span className="mw-toolcard__badge">{text(ctx.meta?.status ?? (props.phase === 'result' ? '已完成' : props.phase === 'start' ? '同步中' : '准备同步'))}</span>
      </div>
      {progress !== undefined ? <div className="mw-toolcard__progress" aria-label={String(progress) + '%'}><span style={{ '--mw-toolcard-progress': String(progress) + '%' } as CSSProperties} /></div> : null}
      <div className="mw-toolcard__muted">{text(ctx.payload.revision ?? ctx.meta?.revision ?? ctx.meta?.summary, '状态已安全收起')}</div>
      {studioDeepLink ? (
        <div className="mw-toolcard__actions">
          <button type="button" className="mw-toolcard__button" onClick={() => openStudioUrl(studioDeepLink)}>去 Studio 查看</button>
        </div>
      ) : null}
    </div>
  )
}
export function SyncStatusBar(props: ToolCallOwnerProps): JSX.Element { return withBoundary('sync-status', props, <SyncBody {...props} />) }
