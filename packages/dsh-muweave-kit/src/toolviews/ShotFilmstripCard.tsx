import { readToolCardContext, text, withBoundary, type ToolCallOwnerProps } from './ToolCardBoundary'
function shotDuration(shot: Record<string, unknown>): unknown {
  if (typeof shot.plannedDurationMs === 'number' && Number.isFinite(shot.plannedDurationMs)) return `${Math.round(shot.plannedDurationMs / 100) / 10}s`
  return shot.duration ?? shot.plannedDuration
}
function shotMissing(shot: Record<string, unknown>): unknown {
  if (Array.isArray(shot.missingRoles) && shot.missingRoles.length > 0) return shot.missingRoles.slice(0, 2).join(', ')
  return shot.missing ?? shot.missingRole
}
function ShotsBody(props: ToolCallOwnerProps): JSX.Element { const ctx = readToolCardContext(props, 'shots'); const shots = Array.isArray(ctx.payload.shots) ? ctx.payload.shots : Array.isArray(ctx.payload.items) ? ctx.payload.items : []; return <div className="mw-dsh-root mw-toolcard" data-mw-toolcard="shot-filmstrip" data-density={ctx.compact ? 'compact' : undefined}><div className="mw-toolcard__header"><span className="mw-toolcard__title">{text(ctx.meta?.title ?? '分镜胶片条')}</span><span className="mw-toolcard__badge">{shots.length} 镜</span></div>{shots.length ? <div className="mw-toolcard__filmstrip">{shots.slice(0, 8).map((item, index) => { const shot: Record<string, unknown> = typeof item === 'object' && item !== null ? item as Record<string, unknown> : { shotRef: item }; const missing = shotMissing(shot); return <div className="mw-toolcard__shot" key={index}><strong>{text(shot.shotRef ?? shot.ref ?? ('镜头 ' + (index + 1)))}</strong><span className="mw-toolcard__muted">{text(shotDuration(shot), '时长未知')}</span>{missing ? <span className="mw-toolcard__badge">缺 {text(missing)}</span> : null}</div> })}</div> : <div className="mw-toolcard__muted">{props.phase === 'result' ? '没有可展示的镜头' : '读取分镜中'}</div>}</div> }
export function ShotFilmstripCard(props: ToolCallOwnerProps): JSX.Element { return withBoundary('shot-filmstrip', props, <ShotsBody {...props} />) }
