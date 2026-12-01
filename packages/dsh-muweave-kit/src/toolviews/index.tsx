import { GO_TOOL_CARD_KEYS, MUWEAVE_TOOL_NAMES, TOOL_CARD_COMPAT_KEYS, TOOL_CARD_TARGET_KEYS } from '@yeisme/dsh-muweave-core/tools'
import { CostApprovalCard } from './CostApprovalCard'
import { DualGateCard } from './DualGateCard'
import { InternalTraceCard } from './InternalTraceCard'
import { QcTrafficLightCard } from './QcTrafficLightCard'
import { RefCapsuleCard } from './RefCapsuleCard'
import { ShotFilmstripCard } from './ShotFilmstripCard'
import { SyncStatusBar } from './SyncStatusBar'
import { TasteRuleCard } from './TasteRuleCard'
import type { ToolCallOwnerProps } from './ToolCardBoundary'
export { CostApprovalCard, DualGateCard, InternalTraceCard, QcTrafficLightCard, RefCapsuleCard, ShotFilmstripCard, SyncStatusBar, TasteRuleCard }
export { ToolCardBoundary, type ToolCallOwnerProps } from './ToolCardBoundary'
export const TOOL_CARD_KEYS = [...TOOL_CARD_TARGET_KEYS, ...TOOL_CARD_COMPAT_KEYS, ...GO_TOOL_CARD_KEYS] as const
export const TOOL_CARD_COMPONENTS: Record<string, (props: ToolCallOwnerProps) => JSX.Element> = {
  [MUWEAVE_TOOL_NAMES.capabilityEstimate]: CostApprovalCard,
  [MUWEAVE_TOOL_NAMES.jobRequest]: CostApprovalCard,
  [MUWEAVE_TOOL_NAMES.jobStatus]: CostApprovalCard,
  muweave_job_request_or_status: CostApprovalCard,
  [MUWEAVE_TOOL_NAMES.dramaQcReport]: QcTrafficLightCard,
  [MUWEAVE_TOOL_NAMES.refResolve]: RefCapsuleCard,
  [MUWEAVE_TOOL_NAMES.dramaShotsList]: ShotFilmstripCard,
  [MUWEAVE_TOOL_NAMES.bundleSync]: SyncStatusBar,
  [MUWEAVE_TOOL_NAMES.legacyBundleSync]: SyncStatusBar,
  [MUWEAVE_TOOL_NAMES.producerAsk]: InternalTraceCard,
  [MUWEAVE_TOOL_NAMES.goProjectStatus]: DualGateCard,
  [MUWEAVE_TOOL_NAMES.goRequestSpendApproval]: DualGateCard,
  [MUWEAVE_TOOL_NAMES.goListTasteRules]: TasteRuleCard,
  [MUWEAVE_TOOL_NAMES.goAuditCheck]: QcTrafficLightCard,
  [MUWEAVE_TOOL_NAMES.goLintShots]: QcTrafficLightCard,
  [MUWEAVE_TOOL_NAMES.goIntakeM2]: DualGateCard,
  [MUWEAVE_TOOL_NAMES.goIntakeM4]: DualGateCard,
  [MUWEAVE_TOOL_NAMES.goExportJianying]: SyncStatusBar,
}
