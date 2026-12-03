import type { MuweaveAgentRefV1, MuweaveOklchToneV1 } from '@yeisme/muweave-bundle/consumer'
import type { CapabilityKind, CostUnit, JobRecordV1, ProductionAnchorV1 } from '../../capability-protocol'
import type { ShotReviewRecordV1, TimingSpanProjectionV1 } from '../../protocol'
import type { CostMetaV1 } from '../cost-meta'
import type { GuidedCta } from '../guided'
import type { DataGap, DataGapReason, Measured } from '../measured'
import type { MuweaveBundleReadModel } from '../production-index'

export const CHART_IDS = [
  'c1_color_script',
  'c2_pacing',
  'c3_readiness',
  'c4_asset_health',
  'c5_dual_timeline',
  'c6_character_share',
  'c7_take_quality',
  'c8_cost_ledger',
] as const

export type ChartId = (typeof CHART_IDS)[number]

export type ChartNavViewId = 'muweave-workbench' | 'muweave-canvas' | 'muweave-assets' | 'muweave-drama'

export interface ChartNavTarget {
  view: ChartNavViewId
  focus?: string
  segment?: string
}

export interface ChartDatumRef {
  kind: 'episode' | 'scene' | 'shot' | 'asset' | 'candidate' | 'character' | 'job'
  id: string
  label: string
  agentRef?: MuweaveAgentRefV1
  anchor?: ProductionAnchorV1
}

export interface ChartAnomaly {
  id: string
  rule: string
  severity: 'blocking' | 'warning' | 'info'
  message: string
  refs: readonly ChartDatumRef[]
}

export interface ChartEmptyState {
  reason: DataGapReason | 'no_episode' | 'no_storyboard' | 'no_jobs' | 'no_assessment'
  guidance: string
  cta?: GuidedCta
}

export interface ChartModel<D = unknown> {
  id: ChartId
  v: 1
  revision: string
  status: 'ready' | 'partial' | 'empty'
  data: D
  anomalies: readonly ChartAnomaly[]
  empty?: ChartEmptyState
  gaps: readonly DataGap[]
}

export type ChartAction =
  | { type: 'locate'; target: ChartNavTarget }
  | { type: 'stage_to_agent'; refs: readonly MuweaveAgentRefV1[]; templateId: string; context: { chart: ChartId; anomalyId?: string } }
  | { type: 'batch_estimate'; capabilityKind: CapabilityKind; anchors: readonly ProductionAnchorV1[] }

export interface ChartThresholds {
  c1DeltaEJump?: number
  c1PaletteDriftDeg?: number
  c2HookWindowMicros?: number
  c2DullShotMinMicros?: number
  c2DullShotP90Multiplier?: number
  c4CrossEpisodeThreshold?: number
  c6ProtagonistMinShare?: number
  c7LowScoreThreshold?: number
  c7LowScoreRatioThreshold?: number
  c7ReworkThreshold?: number
}

export interface ChartOptions {
  episodeRef?: string
  thresholds?: ChartThresholds
  bundle?: MuweaveBundleReadModel | null
  jobs?: readonly JobRecordV1[]
  reviews?: readonly ShotReviewRecordV1[]
  timingSpans?: readonly TimingSpanProjectionV1[]
  measuredTones?: ReadonlyMap<string, MuweaveOklchToneV1>
}

// ---------------------------------------------------------------------------
// C1: Color & Lighting Script
// ---------------------------------------------------------------------------

export interface C1ColorCell {
  shotRef: string
  episodeRef?: string
  sceneRef?: string
  order: number
  sha256?: string
  tone: MuweaveOklchToneV1 | null
  toneStatus: 'owner' | 'measured' | 'unmeasured'
  hasKeyframe: boolean
  deltaEPrev?: number
  isJump?: boolean
  ref: ChartDatumRef
}

export interface C1SceneBand {
  sceneRef: string
  episodeRef?: string
  shotCount: number
  measuredCount: number
  avgHue?: number
  paletteDeviationDeg?: number
  isDrift?: boolean
}

export interface C1ColorScriptData {
  episodeRef?: string
  cells: readonly C1ColorCell[]
  scenes: readonly C1SceneBand[]
  biblePalette: readonly { name: string; hex: string; hue: number }[]
  paletteRuleEnabled: boolean
  totalShots: number
  measuredCount: number
  unmeasuredCount: number
}

// ---------------------------------------------------------------------------
// C2: Pacing & Duration Curve
// ---------------------------------------------------------------------------

export interface C2PacingPoint {
  shotRef: string
  sceneRef?: string
  episodeRef?: string
  order: number
  startMicros: number
  endMicros: number
  durationMicros: number
  hasBeat: boolean
  hasHook: boolean
  isDull?: boolean
  ref: ChartDatumRef
}

export interface C2SceneMarker {
  sceneRef: string
  atMicros: number
  beatsCount: number
  hasHook: boolean
  turn?: string
  stakes?: string
  ref: ChartDatumRef
}

export interface C2PacingData {
  episodeRef?: string
  points: readonly C2PacingPoint[]
  markers: readonly C2SceneMarker[]
  totalDurationMicros: number
  p90DurationMicros: Measured<number>
  dullThresholdMicros: Measured<number>
  hookWindowMicros: number
  hasOpeningHook: boolean
  missingDurationCount: number
}

// ---------------------------------------------------------------------------
// C3: Shot × Media Readiness Matrix
// ---------------------------------------------------------------------------

export type C3ColumnKey = 'keyframe' | 'video' | 'voice' | 'review' | 'qc'
export type C3CellState = 'ready' | 'warning' | 'missing' | 'pending' | 'blocked' | 'unknown'

export interface C3ReadinessRow {
  shotRef: string
  sceneRef?: string
  episodeRef?: string
  order: number
  cells: Record<C3ColumnKey, { state: C3CellState; label: string }>
  anchor: ProductionAnchorV1
  ref: ChartDatumRef
}

export interface C3SceneAggregateRow {
  sceneRef: string
  episodeRef?: string
  shotCount: number
  readyCounts: Record<C3ColumnKey, number>
  issueCount: number
  ref: ChartDatumRef
}

export interface C3ReadinessData {
  episodeRef?: string
  columns: readonly C3ColumnKey[]
  rows: readonly C3ReadinessRow[]
  sceneAggregates: readonly C3SceneAggregateRow[]
  totalShots: number
  recommendSceneAggregation: boolean
  summary: {
    readyShots: number
    missingMediaShots: number
    pendingReviewShots: number
    qcIssueShots: number
  }
}

// ---------------------------------------------------------------------------
// C4: Asset 4-Axis Health Funnel + Cross-Episode Reuse
// ---------------------------------------------------------------------------

export type C4AxisKey = 'scaenaAdmission' | 'subjectFreeze' | 'productionAcceptance' | 'currentUsability'

export interface C4FunnelStage {
  axis: C4AxisKey
  label: string
  ready: number
  pending: number
  blocked: number
  unknown: number
  total: number
}

export interface C4AssetItem {
  assetRef: string
  kind: string
  locked: boolean
  archived: boolean
  fourAxes: Record<C4AxisKey, string>
  episodeCount: number
  shotCount: number
  episodeRefs: readonly string[]
  shotRefs: readonly string[]
  highRiskReuse: boolean
  unreferenced: boolean
  ref: ChartDatumRef
}

export interface C4AssetHealthData {
  funnel: readonly C4FunnelStage[]
  assets: readonly C4AssetItem[]
  totalAssets: number
  lockedCount: number
  highRiskReuseCount: number
  unreferencedCount: number
  archivedCount: number
}

// ---------------------------------------------------------------------------
// C5: Dual Timeline & Setup-Payoff Closure
// ---------------------------------------------------------------------------

export interface C5TimelineSceneNode {
  sceneRef: string
  episodeRef?: string
  title: string
  narrativeIndex: number
  storyTime?: string
  storyOrder: number | null
  anchorLabel?: string
  ref: ChartDatumRef
}

export interface C5SetupPayoffArc {
  arcId: string
  label: string
  setupSceneRef: string
  payoffSceneRef?: string
  status: 'closed' | 'open' | 'unknown'
  refs: readonly ChartDatumRef[]
}

export interface C5DualTimelineData {
  episodeRef?: string
  scenes: readonly C5TimelineSceneNode[]
  arcs: readonly C5SetupPayoffArc[]
  openArcCount: number
  closedArcCount: number
  hasChronologyShift: boolean
}

// ---------------------------------------------------------------------------
// C6: Character Screen-Time & Co-Occurrence
// ---------------------------------------------------------------------------

export interface C6CharacterSlice {
  characterRef: string
  label: string
  role: 'protagonist' | 'supporting' | 'unknown'
  shotCount: number
  durationMicros: Measured<number>
  shareRatio: Measured<number>
  ref: ChartDatumRef
}

export interface C6CooccurrenceEdge {
  from: string
  to: string
  sharedShotCount: number
  relation?: string
}

export interface C6CharacterShareData {
  episodeRef?: string
  characters: readonly C6CharacterSlice[]
  cooccurrences: readonly C6CooccurrenceEdge[]
  totalMeasuredDurationMicros: number
  unknownDurationShots: number
}

// ---------------------------------------------------------------------------
// C7: Take Quality Distribution & Rework Hotspots
// ---------------------------------------------------------------------------

export interface C7ScoreBucket {
  label: string
  min: number
  max: number
  count: number
}

export interface C7CandidatePoint {
  artifactId: string
  shotRef?: string
  capabilityId?: string
  round: number
  score: Measured<number>
  rawScore?: number
  scoreSource: 'overallScore' | 'assessment_card_normalized' | 'assessment_card_unscaled' | 'absent'
  review: string
  accepted: boolean
  ref: ChartDatumRef
}

export interface C7ReworkHotspot {
  shotRef: string
  capabilityId: string
  jobCount: number
  repeatedJobCount: number
  basisLabel: string
  jobIds: readonly string[]
  lineageChains: readonly (readonly string[])[]
  ref: ChartDatumRef
}

export interface C7TakeQualityData {
  episodeRef?: string
  candidates: readonly C7CandidatePoint[]
  buckets: readonly C7ScoreBucket[]
  reworkHotspots: readonly C7ReworkHotspot[]
  scoredCount: number
  lowScoreCount: number
  lowScoreRatio: Measured<number>
  unscaledAssessmentCount: number
}

// ---------------------------------------------------------------------------
// C8: Episode Cost & Elapsed Time Ledger
// ---------------------------------------------------------------------------

export interface C8CurrencySummary {
  unit: CostUnit
  confirmed: Measured<number>
  estimated: Measured<number>
  confirmedJobCount: number
  estimatedJobCount: number
}

export interface C8JobRow {
  jobId: string
  capabilityId: string
  status: string
  shotRef?: string
  cost: CostMetaV1
  elapsedMs: Measured<number>
  elapsedSource: 'timing_projection' | 'approved_to_updated' | 'unknown'
  elapsedNote?: string
  createdAt: string
  ref: ChartDatumRef
}

export interface C8CostLedgerData {
  episodeRef?: string
  windowLimit: number
  windowNotice: string
  totalJobsInWindow: number
  byUnit: readonly C8CurrencySummary[]
  unknownCostCount: number
  unknownCostAmount: Measured<number>
  unknownCostNotice?: string
  jobs: readonly C8JobRow[]
}

export interface ChartDataMap {
  c1_color_script: C1ColorScriptData
  c2_pacing: C2PacingData
  c3_readiness: C3ReadinessData
  c4_asset_health: C4AssetHealthData
  c5_dual_timeline: C5DualTimelineData
  c6_character_share: C6CharacterShareData
  c7_take_quality: C7TakeQualityData
  c8_cost_ledger: C8CostLedgerData
}
