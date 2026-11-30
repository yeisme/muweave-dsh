import type { TriageCountsV1 } from '@yeisme/dsh-muweave-core/projections'
export function TriageSlices({ counts, onSelect }: { counts: TriageCountsV1; onSelect?: (slice: string) => void }) {
  const rows = [['pendingReview', counts.pendingReview], ['unfrozenHighRisk', counts.unfrozenHighRisk], ['unreferenced', counts.unreferenced], ['shotsMissingMedia', counts.shotsMissingMedia], ['lockedMasters', counts.slices.lockedMasters], ['highScore85', counts.slices.highScore85], ['specAnomaly', counts.slices.specAnomaly], ['crossEpisode2', counts.slices.crossEpisode2]] as const
  return <aside className="mw-vault-triage" data-mw-triage="true">{rows.map(([id, count]) => <button key={id} type="button" data-mw-smart-slice={id} onClick={() => onSelect?.(id)}><span>{id}</span><b>{count}</b></button>)}</aside>
}
