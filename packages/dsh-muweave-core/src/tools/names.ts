export const MUWEAVE_TOOL_NAMES = {
  bundleSync: 'muweave_bundle_sync',
  legacyBundleSync: 'muweave_sync_bundle',
  capabilityEstimate: 'muweave_capability_estimate',
  jobRequest: 'muweave_job_request',
  jobStatus: 'muweave_job_status',
  dramaQcReport: 'muweave_drama_qc_report',
  refResolve: 'muweave_ref_resolve',
  dramaShotsList: 'muweave_drama_shots_list',
  producerAsk: 'muweave_producer_ask',
  goDoctor: 'muweave_doctor',
  goOperatorsList: 'muweave_operators_list',
  goIntakeM2: 'muweave_intake_m2',
  goIntakeM4: 'muweave_intake_m4',
  goAuditCheck: 'muweave_audit_check',
  goEnhanceLoudnorm: 'muweave_enhance_loudnorm',
  goProjectStatus: 'muweave_project_status',
  goLintShots: 'muweave_lint_shots',
  goRequestSpendApproval: 'muweave_request_spend_approval',
  goListTasteRules: 'muweave_list_taste_rules',
  goExportJianying: 'muweave_export_jianying',
} as const
export const TOOL_CARD_TARGET_KEYS = [MUWEAVE_TOOL_NAMES.capabilityEstimate, MUWEAVE_TOOL_NAMES.jobRequest, MUWEAVE_TOOL_NAMES.dramaQcReport, MUWEAVE_TOOL_NAMES.refResolve, MUWEAVE_TOOL_NAMES.dramaShotsList, MUWEAVE_TOOL_NAMES.bundleSync] as const
export const TOOL_CARD_COMPAT_KEYS = [MUWEAVE_TOOL_NAMES.jobStatus, 'muweave_job_request_or_status', MUWEAVE_TOOL_NAMES.legacyBundleSync] as const
export const GO_TOOL_CARD_KEYS = [
  MUWEAVE_TOOL_NAMES.producerAsk,
  MUWEAVE_TOOL_NAMES.goProjectStatus,
  MUWEAVE_TOOL_NAMES.goRequestSpendApproval,
  MUWEAVE_TOOL_NAMES.goListTasteRules,
  MUWEAVE_TOOL_NAMES.goAuditCheck,
  MUWEAVE_TOOL_NAMES.goLintShots,
  MUWEAVE_TOOL_NAMES.goIntakeM2,
  MUWEAVE_TOOL_NAMES.goIntakeM4,
  MUWEAVE_TOOL_NAMES.goExportJianying,
] as const
export type MuweaveToolName = typeof MUWEAVE_TOOL_NAMES[keyof typeof MUWEAVE_TOOL_NAMES]
