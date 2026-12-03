import type { TriageCountsV1 } from '@yeisme/dsh-muweave-core/projections'

const slices = [
  { id: 'pendingReview', zh: '待审阅', en: 'Pending Review' },
  { id: 'unfrozenHighRisk', zh: '未冻结高风险', en: 'Unfrozen High Risk' },
  { id: 'unreferenced', zh: '未引用', en: 'Unreferenced' },
  { id: 'shotsMissingMedia', zh: '缺媒体镜头', en: 'Shots Missing Media' },
  { id: 'lockedMasters', zh: '已锁母版', en: 'Locked Masters' },
  { id: 'highScore85', zh: '高分 ≥85', en: 'Score ≥85' },
  { id: 'specAnomaly', zh: '规格异常', en: 'Spec Anomaly' },
  { id: 'crossEpisode2', zh: '跨集 ≥2', en: 'Cross-Ep ≥2' },
] as const

interface TriageSlicesProps {
  counts: TriageCountsV1
  onSelect?: (slice: string) => void
  activeSlice?: string | null
  lang?: 'zh' | 'en'
}

export function TriageSlices({ counts, onSelect, activeSlice, lang = 'zh' }: TriageSlicesProps) {
  const totals = { ...counts, ...counts.slices }
  return (
    <aside className="mw-vault-triage" data-mw-triage="true">
      {slices.map((slice) => (
        <button key={slice.id} type="button" data-mw-smart-slice={slice.id}
          aria-pressed={activeSlice === slice.id} onClick={() => onSelect?.(slice.id)}>
          <span>{slice[lang]}</span><b>{totals[slice.id]}</b>
        </button>
      ))}
    </aside>
  )
}
