import { useEffect, useState } from 'react'
import {
  EmptyState,
  MediaCard,
  NoteCard,
  Poster,
  RoomHero,
  SHOT_MEDIA_ROLE_LIST,
  SectionHead,
  ShotGenerateButton,
  ShotMedia,
  keyframeDigest,
  navigateToTheaterRoom,
  openGeneration,
  useGenerationStore,
  shotDescription,
  shotReadinessSummary,
  type LinkedMediaRef,
  type MuweaveElementSummaryV1,
  type MuweaveElementV1,
  type MuweaveRpcClient,
  type MuweaveTranslator,
  type ShotReviewRecordV1,
  type ShotReviewStatus,
} from '@yeisme/dsh-muweave-core/client'

const FLOW_STAGES = ['visual', 'storyboard', 'sound'] as const

interface FlowShotRow {
  sceneRef: string
  shotRef: string
  order: number
  plannedDurationMicros: number
  cells: Record<string, unknown>
  restrictedFields: string[]
  linkedMedia?: LinkedMediaRef[]
}

interface FlowScene {
  el: MuweaveElementSummaryV1
  sceneRef: string
  goal: string
  obstacle: string
  turn: string
}

interface FlowBoard {
  el: MuweaveElementSummaryV1
  rows: FlowShotRow[]
}

interface FlowData {
  scenes: FlowScene[]
  boards: FlowBoard[]
  reviewsByShot: Record<string, ShotReviewRecordV1>
  timelineTitle?: string
}

const FLOW_REVIEW_TONE: Record<ShotReviewStatus, 'neutral' | 'info' | 'warn' | 'ok'> = {
  draft: 'neutral',
  in_review: 'info',
  needs_revision: 'warn',
  approved: 'ok',
  locked: 'ok',
}

function flowReviewLabel(status: ShotReviewStatus, t: (k: string) => string): string {
  switch (status) {
    case 'in_review':
      return t('flowReviewInReview')
    case 'needs_revision':
      return t('flowReviewNeedsRevision')
    case 'approved':
      return t('flowReviewApproved')
    case 'locked':
      return t('flowReviewLocked')
    default:
      return t('flowReviewDraft')
  }
}

async function loadFlow(rpc: MuweaveRpcClient, signal: AbortSignal): Promise<FlowData> {
  const list = async (kind: string) => {
    const res = await rpc.call<{ elements: MuweaveElementSummaryV1[] }>('bundle.elements.list', { kind }, signal)
    return res.ok ? res.data.elements : []
  }
  const payload = async (el: MuweaveElementSummaryV1) => {
    const res = await rpc.call<{ element: MuweaveElementV1 }>('bundle.element.get', { elementId: el.elementId }, signal)
    return (res.ok ? res.data.element.payload : {}) as Record<string, unknown>
  }
  const loadReviews = async (): Promise<Record<string, ShotReviewRecordV1>> => {
    try {
      const res = await rpc.call<{ reviews?: ShotReviewRecordV1[] }>('drama.shot.review.list', {}, signal)
      if (!res?.ok || !Array.isArray(res.data?.reviews)) return {}
      const map: Record<string, ShotReviewRecordV1> = {}
      for (const rec of res.data.reviews) {
        if (rec && typeof rec.shotRef === 'string') map[rec.shotRef] = rec
      }
      return map
    } catch {
      return {}
    }
  }
  const [cards, tables, timelines, reviewsByShot] = await Promise.all([
    list('script.scene_card'),
    list('drama.storyboard_table'),
    list('script.timeline'),
    loadReviews(),
  ])
  const scenes = await Promise.all(
    cards.map(async (el): Promise<FlowScene> => {
      const pl = await payload(el)
      return { el, sceneRef: el.sceneRef ?? el.sourceRef, goal: String(pl.goal ?? ''), obstacle: String(pl.obstacle ?? ''), turn: String(pl.turn ?? '') }
    }),
  )
  scenes.sort((a, b) => a.sceneRef.localeCompare(b.sceneRef, undefined, { numeric: true }))
  const boards = await Promise.all(
    tables.map(async (el): Promise<FlowBoard> => ({ el, rows: ((await payload(el)).rows as FlowShotRow[] | undefined) ?? [] })),
  )
  return { scenes, boards, reviewsByShot, timelineTitle: timelines[0]?.title }
}

export function CanvasFlowLegacyView({
  rpc,
  t,
  coreT,
  lastSync,
}: {
  rpc: MuweaveRpcClient
  t: (k: string) => string
  coreT: MuweaveTranslator
  lastSync: { count: number; nonce: number; mediaRevision?: number }
}) {
  const [data, setData] = useState<FlowData>({ scenes: [], boards: [], reviewsByShot: {} })
  const { mediaRevision, nonce } = useGenerationStore()
  const syncRequired = Boolean(mediaRevision && (nonce !== lastSync.nonce || mediaRevision !== lastSync.mediaRevision))

  useEffect(() => {
    const controller = new AbortController()
    void loadFlow(rpc, controller.signal).then((next) => {
      if (!controller.signal.aborted) setData(next)
    })
    return () => controller.abort()
  }, [rpc, lastSync.count])

  const first = data.boards[0]
  const allRows = data.boards.flatMap((b) => b.rows)
  const imaged = allRows.filter((r) => keyframeDigest(r.linkedMedia)).length
  const episodeRef = first?.el.sourceRef

  const reading = (
    <div className="mw-stack" data-gap="sm" data-muweave-canvas-flow-reading="true">
      <SectionHead title={t('flowReading')} />
      {data.scenes.length === 0 ? (
        <EmptyState>{t('flowNoScenes')}</EmptyState>
      ) : (
        data.scenes.map((sc) => (
          <NoteCard key={sc.el.elementId} eyebrow={sc.sceneRef} title={sc.el.title} data-muweave-scene-card={sc.sceneRef}>
            <div className="mw-script-scene">
              {([['flowGoal', sc.goal], ['flowObstacle', sc.obstacle], ['flowTurn', sc.turn]] as const).map(([k, v]) =>
                v ? (
                  <p key={k}>
                    <b>{t(k)}</b> {v}
                  </p>
                ) : null,
              )}
              <div className="mw-row">
                <button
                  type="button"
                  className="mw-dsh-btn"
                  data-variant="quiet"
                  data-size="sm"
                  data-muweave-scene-voice={sc.sceneRef}
                  onClick={() =>
                    openGeneration({
                      capabilityId: 'sonora.voice.tts',
                      input: { text: sc.goal },
                      anchor: { ...(episodeRef ? { episodeRef } : {}), sceneRef: sc.sceneRef },
                      stage: FLOW_STAGES,
                    })
                  }
                >
                  {coreT('genVoiceScene')}
                </button>
              </div>
            </div>
          </NoteCard>
        ))
      )}
    </div>
  )

  const board = (
    <div className="mw-stack" data-gap="lg" data-muweave-canvas-flow-board="true">
      {data.boards.length === 0 || allRows.length === 0 ? <EmptyState>{t('flowNoShots')}</EmptyState> : null}
      {data.boards.map((b) => (
        <section key={b.el.elementId} className="mw-stack" data-gap="sm">
          <SectionHead title={b.el.title || t('flowBoard')} meta={b.el.subtitle} />
          <div className="mw-board">
            {b.rows.map((row) => {
              const n = String(row.order).padStart(2, '0')
              const reviewStatus: ShotReviewStatus = data.reviewsByShot[row.shotRef]?.status ?? 'draft'
              const readiness = shotReadinessSummary(row.linkedMedia)
              return (
                <MediaCard
                  key={row.shotRef}
                  ratio="16 / 10"
                  data-muweave-shot-card={row.shotRef}
                  media={
                    <ShotMedia rpc={rpc} linked={row.linkedMedia} alt={`${n} ${row.shotRef}`} poster={<Poster title={n} meta={row.sceneRef} />} />
                  }
                  title={`${n} · ${(row.plannedDurationMicros / 1_000_000).toFixed(1)} ${t('flowSeconds')}`}
                  meta={
                    <span className="mw-row" data-gap="xs">
                      <span className="mw-dsh-code">{row.shotRef}</span>
                      <span
                        className="mw-status"
                        data-tone={FLOW_REVIEW_TONE[reviewStatus]}
                        data-flow-review-status={reviewStatus}
                      >
                        <span className="mw-dot" />
                        {flowReviewLabel(reviewStatus, t)}
                      </span>
                    </span>
                  }
                >
                  <div className="mw-row" data-gap="xs" data-flow-readiness={row.shotRef}>
                    <span className="dr-role-dots mw-row" data-gap="xs" data-role-readiness={`${readiness.filledCount}/6`}>
                      {SHOT_MEDIA_ROLE_LIST.map((role) => (
                        <span
                          key={role}
                          className="dr-role-dot"
                          data-role={role}
                          data-filled={readiness.rolesPresent.has(role) ? 'true' : 'false'}
                          title={role}
                        />
                      ))}
                    </span>
                    <span className="mw-dsh-muted">{`${readiness.filledCount}/6`}</span>
                  </div>
                  <ShotGenerateButton
                    t={coreT}
                    shotRef={row.shotRef}
                    prompt={shotDescription(row.cells, row.restrictedFields)}
                    anchor={{ ...(b.el.sourceRef ? { episodeRef: b.el.sourceRef } : {}), sceneRef: row.sceneRef }}
                  />
                </MediaCard>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )

  return (
    <section className="mw-stack" data-gap="md" aria-label={t('flowPanelTitle')} data-muweave-canvas-flow="true">
      <RoomHero
        eyebrow={t('flowEyebrow')}
        title={first?.el.title ?? data.timelineTitle ?? t('flowEmptyTitle')}
        lede={t('flowLede')}
        stats={[
          { icon: 'edit', value: data.scenes.length, label: t('flowScenes') },
          { icon: 'image', value: allRows.length, label: t('flowShots') },
          { icon: 'check', value: imaged, label: t('flowImaged') },
        ]}
        actions={
          <button
            type="button"
            className="mw-dsh-btn"
            data-variant="quiet"
            data-size="sm"
            data-flow-open-drama="true"
            onClick={() => navigateToTheaterRoom('muweave-drama')}
          >
            {t('flowOpenDrama')}
          </button>
        }
      />
      {syncRequired ? (
        <div className="mw-dsh-notice" data-tone="info" role="status" data-muweave-flow-sync-required="true">
          <span className="mw-dot" />
          <p>{t('flowSyncRequired')}</p>
        </div>
      ) : null}
      <div className="mw-draft-layout">
        {reading}
        {board}
      </div>
    </section>
  )
}
