import { EmptyState, SectionHead, StatusTag, type MuweaveElementSummaryV1 } from '@yeisme/dsh-muweave-core/client'
import { estimateReadingSeconds, type ScriptViewProps } from './use-script-room'

export function DualTimeline({ elements, details, t, coreT, sceneCardByRef, episodeBySceneRef, selectedEpisode, onSelectScene }: ScriptViewProps & {
  sceneCardByRef: ReadonlyMap<string, MuweaveElementSummaryV1>
  episodeBySceneRef: ReadonlyMap<string, string>
  selectedEpisode: string
  onSelectScene: (elementId?: string) => void
}) {
  const lang = coreT('langCode')
  if (elements.length === 0) return <EmptyState>{coreT('emptyElements')}</EmptyState>

  return (
    <div className="mw-stack" data-gap="lg">
      {elements.map((tl) => {
        const pl = (details[tl.elementId]?.payload ?? {}) as {
          scenes?: Array<{ scene_ref?: string; episode_ref?: string; order?: number; title?: string }>
          storyTimeAnchors?: Array<{ scene_ref?: string; episode_ref?: string; label?: string }>
        }
        const matchesEpisode = (entry: { scene_ref?: string; episode_ref?: string }) =>
          selectedEpisode === 'all' ||
          (entry.episode_ref ?? episodeBySceneRef.get(entry.scene_ref ?? '') ?? tl.episodeRef) === selectedEpisode
        return (
          <section key={tl.elementId} className="mw-stack" data-gap="sm">
            <SectionHead title={tl.title} meta={tl.subtitle} />
            <div className="sc-track">
              <span className="mw-eyebrow">{t('trackNarrative')}</span>
              <ol className="sc-lane">
                {(pl.scenes ?? []).filter(matchesEpisode).map((s, idx) => {
                  const matchedCard = s.scene_ref ? sceneCardByRef.get(s.scene_ref) : undefined
                  const cardPayload = matchedCard
                    ? ((details[matchedCard.elementId]?.payload ?? {}) as Record<string, unknown>)
                    : undefined
                  const snippet = [cardPayload?.goal, cardPayload?.turn]
                    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
                    .join(' · ')
                  const estSec = estimateReadingSeconds(cardPayload, s.title ?? matchedCard?.title)
                  return (
                    <li key={s.scene_ref ?? idx} className="sc-block" title={s.scene_ref}>
                      <button
                        type="button"
                        className="sc-timeline-card mw-stack"
                        data-gap="xs"
                        data-script-timeline-card={s.scene_ref ?? String(idx)}
                        data-est-duration={String(estSec)}
                        onClick={() => onSelectScene(matchedCard?.elementId)}
                      >
                        <span className="mw-spread">
                          <span className="mw-row" data-gap="xs">
                            <span className="mw-kbd">#{s.order ?? idx + 1}</span>
                            <span className="mw-title">{s.title ?? s.scene_ref}</span>
                          </span>
                          <span className="mw-row" data-gap="xs">
                            <span className="mw-chip">{t('estDurationSec').replace('{sec}', String(estSec))}</span>
                            {matchedCard ? (
                              <StatusTag status={matchedCard.stale ? 'stale' : matchedCard.status} lang={lang} />
                            ) : null}
                          </span>
                        </span>
                        {snippet ? (
                          <span className="mw-dsh-muted mw-clamp-2">{snippet}</span>
                        ) : null}
                      </button>
                    </li>
                  )
                })}
              </ol>
            </div>
            <div className="sc-track">
              <span className="mw-eyebrow">{t('trackStory')}</span>
              <ol className="sc-lane">
                {(pl.storyTimeAnchors ?? []).filter(matchesEpisode).map((a, idx) => (
                  <li key={a.scene_ref ?? idx} className="sc-block" title={a.scene_ref}>
                    <span>{a.label ?? '—'}</span>
                    <span className="mw-dsh-muted mw-dsh-code">{a.scene_ref}</span>
                  </li>
                ))}
              </ol>
            </div>
          </section>
        )
      })}
    </div>
  )
}
