import { Callout, EmptyState, SectionHead, StatusTag } from '@yeisme/dsh-muweave-core/client'
import type { ScriptViewProps } from './use-script-room'

export function CandidateDiff({ elements, details, t, coreT }: ScriptViewProps) {
  const lang = coreT('langCode')
  if (elements.length === 0) return <EmptyState>{coreT('emptyElements')}</EmptyState>

  return (
    <div className="mw-stack" data-gap="lg">
      {elements.map((d) => {
        const pl = (details[d.elementId]?.payload ?? {}) as {
          stale?: boolean
          baseRevision?: number
          canonicalRevision?: number
          canonicalExcerpt?: string
          candidateExcerpt?: string
        }
        const isStale = Boolean(d.stale || pl.stale)
        return (
          <section key={d.elementId} className="mw-stack" data-gap="sm" data-diff-stale={isStale ? 'true' : 'false'}>
            <SectionHead
              title={d.title}
              meta={`base v${pl.baseRevision ?? 1} / canon v${pl.canonicalRevision ?? 1}`}
              actions={isStale ? <StatusTag status="stale" lang={lang} /> : undefined}
            />
            {isStale ? (
              <Callout tone="warn" role="alert">
                {t('staleBlockedWarning')}
              </Callout>
            ) : null}
            <div className="mw-split-2">
              <div className="mw-dsh-card" data-flat="true" data-diff-side="canonical">
                <span className="mw-eyebrow">{t('canonical')}</span>
                <p>{pl.canonicalExcerpt ?? '—'}</p>
              </div>
              <div className="mw-dsh-card" data-diff-side="candidate">
                <span className="mw-eyebrow">{t('candidate')}</span>
                <p>{pl.candidateExcerpt ?? '—'}</p>
              </div>
            </div>
          </section>
        )
      })}
    </div>
  )
}
