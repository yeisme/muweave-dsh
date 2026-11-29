import { EmptyState, SectionHead } from '@yeisme/dsh-muweave-core/client'
import type { ScriptViewProps } from './use-script-room'

export function ContextGraph({ elements, details, t, coreT }: ScriptViewProps) {
  if (elements.length === 0) return <EmptyState>{coreT('emptyElements')}</EmptyState>

  return (
    <div className="mw-stack" data-gap="lg">
      {elements.map((g) => {
        const pl = (details[g.elementId]?.payload ?? {}) as {
          nodes?: Array<{ id: string; label?: string; kind?: string }>
          edges?: Array<{ from: string; to: string; relation?: string }>
        }
        const nodeLabel = new Map((pl.nodes ?? []).map((n) => [n.id, n.label ?? n.id]))
        return (
          <section key={g.elementId} className="mw-stack" data-gap="sm">
            <SectionHead title={g.title} meta={g.subtitle} />
            <span className="mw-eyebrow">{t('nodes')}</span>
            <div className="mw-row" data-gap="xs">
              {(pl.nodes ?? []).map((n) => (
                <span key={n.id} className="mw-chip" title={n.id}>
                  {n.label ?? n.id}
                  <span className="mw-dsh-muted">{n.kind ?? 'entity'}</span>
                </span>
              ))}
            </div>
            {(pl.edges ?? []).length > 0 ? (
              <>
                <span className="mw-eyebrow">{t('edges')}</span>
                <ul className="mw-stack" data-gap="xs">
                  {(pl.edges ?? []).map((edge, idx) => (
                    <li key={idx} className="mw-row" data-gap="xs">
                      <span>{nodeLabel.get(edge.from) ?? edge.from}</span>
                      <span className="mw-chip" data-mono="true">
                        {edge.relation ?? 'relates'}
                      </span>
                      <span>{nodeLabel.get(edge.to) ?? edge.to}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </section>
        )
      })}
    </div>
  )
}
