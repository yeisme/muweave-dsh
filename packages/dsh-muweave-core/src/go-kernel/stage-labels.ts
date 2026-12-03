import type { StudioRouteId, StudioStandaloneAppId } from '../studio-link'

export type LocalStageLocale = 'zh' | 'en'

// Chinese label, English label and zero-based production step. Index 6 means complete.
const labels = {
  intake: ['立项拆解', 'Intake', 0],
  script_breakdown: ['剧本拆镜', 'Breakdown', 0],
  breakdown: ['剧本拆镜', 'Breakdown', 0],
  bible_lock: ['圣经锁定', 'Bible Lock', 0],
  waiting_bible_lock: ['待圣经锁定', 'Needs Bible Lock', 0],
  spend_approval: ['预算批复', 'Spend Approval', 1],
  waiting_spend_approval: ['待预算批复', 'Needs Spend Approval', 1],
  camera_video: ['分镜成片', 'Shot Generation', 2],
  generation: ['分镜成片', 'Shot Generation', 2],
  frames_qa: ['抽帧审计', 'Frame QA', 2],
  review: ['逐镜审片', 'Shot Review', 3],
  animatic: ['动态预演', 'Animatic', 4],
  export: ['交付导出', 'Export', 5],
  exported: ['已导出', 'Exported', 6],
  completed: ['已完成', 'Completed', 6],
  ready: ['就绪', 'Ready', 2],
} as const

function localizedLabels(index: 0 | 1): Readonly<Record<string, string>> {
  return Object.fromEntries(Object.entries(labels).map(([key, names]) => [key, names[index]]))
}

export const LOCAL_STAGE_LABELS = localizedLabels(0)
export const LOCAL_STAGE_LABELS_EN = localizedLabels(1)

export interface LocalProductionStep {
  readonly id: 'bible_lock' | 'spend_approval' | 'camera_video' | 'review' | 'animatic' | 'export'
  readonly label: string
  readonly labelEn: string
  readonly studioApp: StudioRouteId
  readonly studioView?: string
  readonly href: string
}

function step(id: LocalProductionStep['id'], studioApp: LocalProductionStep['studioApp'], studioView?: string): LocalProductionStep {
  const [label, labelEn] = labels[id]
  const href = studioApp === 'storyboard' ? '#/app/storyboard' : '#/' + studioApp
  return { id, label, labelEn, studioApp, href, ...(studioView && { studioView }) }
}

export const LOCAL_PRODUCTION_STEPS: readonly LocalProductionStep[] = [
  step('bible_lock', 'assets'),
  step('spend_approval', 'storyboard', 'cost'),
  step('camera_video', 'storyboard'),
  step('review', 'storyboard'),
  step('animatic', 'reviews'),
  step('export', 'reviews'),
]

function stageKey(stage: string | null | undefined): string {
  return stage?.trim().toLowerCase() ?? ''
}

export function formatLocalStageLabel(stage: string | null | undefined, fallback?: string, lang: LocalStageLocale = 'zh'): string {
  const key = stageKey(stage)
  const table = lang === 'en' ? LOCAL_STAGE_LABELS_EN : LOCAL_STAGE_LABELS
  if (Object.hasOwn(table, key)) return table[key]
  if (fallback?.trim() && !fallback.includes('_')) return fallback
  return lang === 'en' ? 'In production' : '制作中'
}

export function resolveProductionStepIndex(stage: string | null | undefined): number {
  const key = stageKey(stage) as keyof typeof labels
  return Object.hasOwn(labels, key) ? labels[key][2] : 2
}

export function recommendedWorkshopRouteForStage(stage: string | null | undefined): StudioStandaloneAppId {
  const key = stageKey(stage)
  if (key === 'intake') return 'analysis'
  if (key === 'breakdown' || key === 'script_breakdown') return 'script'
  return 'storyboard'
}

export function formatProductionStepCount(stage: string | null | undefined): string {
  const total = LOCAL_PRODUCTION_STEPS.length
  return Math.min(resolveProductionStepIndex(stage) + 1, total) + '/' + total
}
