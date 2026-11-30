import { MUWEAVE_TOOL_NAMES, TOOL_CARD_COMPAT_KEYS, TOOL_CARD_TARGET_KEYS } from '@yeisme/dsh-muweave-core/tools'
import { CostApprovalCard } from './CostApprovalCard'
import { QcTrafficLightCard } from './QcTrafficLightCard'
import { RefCapsuleCard } from './RefCapsuleCard'
import { ShotFilmstripCard } from './ShotFilmstripCard'
import { SyncStatusBar } from './SyncStatusBar'
import type { ToolCallOwnerProps } from './ToolCardBoundary'
export { CostApprovalCard, QcTrafficLightCard, RefCapsuleCard, ShotFilmstripCard, SyncStatusBar }
export { ToolCardBoundary, type ToolCallOwnerProps } from './ToolCardBoundary'
export const TOOL_CARD_KEYS = [...TOOL_CARD_TARGET_KEYS, ...TOOL_CARD_COMPAT_KEYS] as const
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
}
