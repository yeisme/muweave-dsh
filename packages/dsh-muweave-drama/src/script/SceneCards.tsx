import { Fragment, type ReactNode } from 'react'
import {
  EmptyState,
  IconButton,
  Segmented,
  StatusTag,
  stageItemToFloatingAgent,
} from '@yeisme/dsh-muweave-core/client'
import { estimateReadingSeconds, sceneCardRevision, type SceneViewMode, type ScriptViewProps, type useScriptRoom } from './use-script-room'

const fields = [
  ['goal', 'goalPlaceholder'],
  ['obstacle', 'obstaclePlaceholder'],
  ['turn', 'turnPlaceholder'],
] as const

export function SceneCards({ elements, details, t, coreT, room, onPinCompare }: ScriptViewProps & {
  room: ReturnType<typeof useScriptRoom>
  onPinCompare: (node: ReactNode) => void
}) {
  const { sceneViewMode, setSceneViewMode, draft, busy, focusedSceneId } = room
  const lang = coreT('langCode')
  if (elements.length === 0) return <EmptyState>{coreT('emptyElements')}</EmptyState>

  const cards = elements.map((element) => {
    const payload = details[element.elementId]?.payload
    return { element, payload, duration: estimateReadingSeconds(payload, element.title) }
  })
  const total = cards.reduce((sum, card) => sum + card.duration, 0)
  const reader = sceneViewMode === 'reader'
  const reading = (
    <article
      className={reader ? 'sc-reader mw-dsh-card mw-read mw-stack' : 'mw-dsh-card mw-read'}
      data-gap={reader ? 'md' : undefined}
      data-script-reader={reader ? 'true' : undefined}
      aria-label={t('readingTitle')}
    >
      <div className="mw-spread">
        <p className="mw-eyebrow">{t('readingTitle')}</p>
        {reader ? <span className="mw-chip">{t('estEpisodeTotal')} · {total} {t('seconds')}</span> : null}
      </div>
      {cards.map(({ element, payload, duration }) => (
        <section
          key={element.elementId}
          className={reader ? 'mw-stack' : undefined}
          data-gap={reader ? 'xs' : undefined}
          data-reader-scene={reader ? element.elementId : undefined}
        >
          <div className="mw-spread">
            <h4>{element.title}</h4>
            {reader ? (
              <span className="mw-row" data-gap="xs">
                <span className="mw-chip">{t('estDurationSec').replace('{sec}', String(duration))}</span>
                <StatusTag status={element.stale ? 'stale' : element.status} lang={lang} />
              </span>
            ) : null}
          </div>
          {fields.map(([field]) => {
            const value = payload?.[field]
            return value == null || String(value) === '' ? null : (
              <p key={field}><span className="mw-read-beat">{t(field)}</span> {String(value)}</p>
            )
          })}
        </section>
      ))}
    </article>
  )

  return (
    <div className="mw-stack" data-gap="md">
      <div className="mw-spread" data-script-scene-toolbar="true">
        <Segmented<SceneViewMode>
          label={t('sceneViewModeLabel')}
          value={sceneViewMode}
          options={[
            { value: 'cards', label: t('viewCardsEdit') },
            { value: 'reader', label: t('viewLinearRead') },
          ]}
          onChange={setSceneViewMode}
        />
        <span className="mw-dsh-muted" data-script-total-duration={String(total)}>
          {t('estEpisodeTotal')} · <b>{total} {t('seconds')}</b>
        </span>
      </div>
      {reader ? reading : (
        <div className="mw-split-2" data-script-reading="true">
          {reading}
          <div className="mw-stack">
            {cards.map(({ element, payload, duration }) => {
              const sceneRef = String(payload?.sceneRef || element.sceneRef || element.sourceRef)
              const editing = draft?.elementId === element.elementId ? draft : undefined
              const revision = editing?.revision ?? sceneCardRevision(element, payload)
              const mutationDisabled = busy || Boolean(element.stale)
              return (
                <article
                  key={element.elementId}
                  className="mw-dsh-card"
                  data-scene-card-item={sceneRef}
                  data-selected={editing || focusedSceneId === element.elementId ? 'true' : undefined}
                >
                  <div className="mw-spread">
                    <span className="mw-title">{element.title}</span>
                    <span className="mw-row" data-gap="xs">
                      <span className="mw-chip">{t('estDurationSec').replace('{sec}', String(duration))}</span>
                      <span className="mw-kbd">v{revision}</span>
                      <StatusTag status={element.stale ? 'stale' : element.status} lang={lang} />
                    </span>
                  </div>
                  {editing ? (
                    <form className="mw-stack" data-gap="sm" onSubmit={(event) => {
                      event.preventDefault()
                      if (!mutationDisabled) void room.mutateDraft('save')
                    }}>
                      {fields.map(([field, placeholder]) => (
                        <label key={field} className="mw-field">
                          <span>{t(field)}</span>
                          <input
                            className="mw-input"
                            type="text"
                            value={editing.fields[field]}
                            disabled={busy}
                            onChange={(event) => room.updateDraft(field, event.target.value)}
                            placeholder={t(placeholder)}
                          />
                        </label>
                      ))}
                      <div className="mw-row">
                        <button type="submit" className="mw-dsh-btn" disabled={mutationDisabled}>{t('saveDraft')}</button>
                        <button
                          type="button"
                          className="mw-dsh-btn"
                          data-variant="primary"
                          disabled={mutationDisabled}
                          onClick={() => void room.mutateDraft('submit')}
                        >
                          {t('submitReview')}
                        </button>
                        <span className="mw-spacer" />
                        <button type="button" className="mw-dsh-btn" data-variant="ghost" onClick={room.cancelEdit}>
                          {t('cancelEdit')}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <dl className="mw-dl">
                        {fields.map(([field]) => (
                          <Fragment key={field}>
                            <dt>{t(field)}</dt>
                            <dd>{String(payload?.[field] ?? '—')}</dd>
                          </Fragment>
                        ))}
                      </dl>
                      <div className="mw-row">
                        <button type="button" className="mw-dsh-btn" data-size="sm" onClick={() => room.startEdit(element)}>
                          {t('editCard')}
                        </button>
                        <span className="mw-spacer" />
                        <IconButton
                          icon="pin"
                          size="sm"
                          label={coreT('openCompareB')}
                          onClick={() => onPinCompare(
                            <div className="mw-stack" data-gap="xs">
                              <span className="mw-title">{element.title}</span>
                              <p>{String(payload?.goal ?? '')}</p>
                            </div>,
                          )}
                        />
                        <IconButton
                          icon="at"
                          size="sm"
                          label={coreT('insertRefChip')}
                          onClick={() => stageItemToFloatingAgent({
                            kind: 'element',
                            ref: element.elementId,
                            label: element.title,
                            serializedLine: '[AuctraSceneCard ref=' + sceneRef + ' rev=' + revision + ']',
                          })}
                        />
                      </div>
                    </>
                  )}
                </article>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
