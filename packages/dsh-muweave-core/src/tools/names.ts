export const MUWEAVE_TOOL_NAMES = {
  bundleSync: 'muweave_bundle_sync',
  legacyBundleSync: 'muweave_sync_bundle',
  capabilityEstimate: 'muweave_capability_estimate',
  jobRequest: 'muweave_job_request',
  jobStatus: 'muweave_job_status',
  dramaQcReport: 'muweave_drama_qc_report',
  refResolve: 'muweave_ref_resolve',
  dramaShotsList: 'muweave_drama_shots_list',
} as const
export const TOOL_CARD_TARGET_KEYS = [MUWEAVE_TOOL_NAMES.capabilityEstimate, MUWEAVE_TOOL_NAMES.jobRequest, MUWEAVE_TOOL_NAMES.dramaQcReport, MUWEAVE_TOOL_NAMES.refResolve, MUWEAVE_TOOL_NAMES.dramaShotsList, MUWEAVE_TOOL_NAMES.bundleSync] as const
export const TOOL_CARD_COMPAT_KEYS = [MUWEAVE_TOOL_NAMES.jobStatus, 'muweave_job_request_or_status', MUWEAVE_TOOL_NAMES.legacyBundleSync] as const
export type MuweaveToolName = typeof MUWEAVE_TOOL_NAMES[keyof typeof MUWEAVE_TOOL_NAMES]
