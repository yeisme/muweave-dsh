import { MUWEAVE_TOOL_NAMES } from './names'
import { sanitizeCardText } from './card-meta'

export const TOOL_SCHEMAS = {
  [MUWEAVE_TOOL_NAMES.bundleSync]: { type: 'object', properties: { workspaceId: { type: 'string' }, includeHarness: { type: 'boolean' } }, additionalProperties: false },
  [MUWEAVE_TOOL_NAMES.capabilityEstimate]: { type: 'object', properties: { capabilityId: { type: 'string' }, input: { type: 'object' }, slots: { type: 'number' }, anchor: { type: 'object' } }, additionalProperties: false },
  [MUWEAVE_TOOL_NAMES.jobRequest]: { type: 'object', properties: { estimateId: { type: 'string' }, anchor: { type: 'object' } }, required: ['estimateId'], additionalProperties: false },
  [MUWEAVE_TOOL_NAMES.dramaQcReport]: { type: 'object', properties: { workspaceId: { type: 'string' }, episodeRef: { type: 'string' } }, additionalProperties: false },
  [MUWEAVE_TOOL_NAMES.refResolve]: { type: 'object', properties: { uris: { type: 'array', items: { type: 'string' } }, text: { type: 'string' } }, additionalProperties: false },
  [MUWEAVE_TOOL_NAMES.dramaShotsList]: { type: 'object', properties: { workspaceId: { type: 'string' }, episodeRef: { type: 'string' }, sceneRef: { type: 'string' }, reviewStatus: { type: 'string', enum: ['draft', 'in_review', 'needs_revision', 'approved', 'locked'] }, missingRole: { type: 'string', enum: ['keyframe', 'reference', 'video', 'voice', 'music', 'sfx'] }, status: { type: 'string' }, missing: { type: 'string' } }, additionalProperties: false },
  muweave_drama_review_set: { type: 'object', properties: { workspaceId: { type: 'string' }, shotRef: { type: 'string' }, sceneRef: { type: 'string' }, episodeRef: { type: 'string' }, status: { type: 'string', enum: ['draft', 'in_review', 'needs_revision', 'approved', 'locked'] }, note: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, expectedRevision: { type: 'number' } }, required: ['shotRef', 'status'], additionalProperties: false },
  muweave_drama_export: { type: 'object', properties: { workspaceId: { type: 'string' }, format: { type: 'string' }, fps: { type: 'number' }, aspectRatio: { type: 'string' }, episodeRef: { type: 'string' } }, required: ['format'], additionalProperties: false },
  muweave_project_diagnose: { type: 'object', properties: { projectId: { type: 'string' } }, additionalProperties: false },
  [MUWEAVE_TOOL_NAMES.producerAsk]: { type: 'object', properties: { message: { type: 'string' }, sessionId: { type: 'string' }, route: { type: 'string' }, selectedRefs: { type: 'array', items: { type: 'string' } }, idempotencyKey: { type: 'string' } }, required: ['message'], additionalProperties: false },
  [MUWEAVE_TOOL_NAMES.goProjectStatus]: { type: 'object', properties: { workspaceId: { type: 'string' }, project_dir: { type: 'string' } }, additionalProperties: false },
  [MUWEAVE_TOOL_NAMES.goRequestSpendApproval]: { type: 'object', properties: { workspaceId: { type: 'string' }, project_dir: { type: 'string' }, idempotency_key: { type: 'string' }, estimated_minor: { type: 'integer' }, shot_ids: { type: 'array', items: { type: 'string' } } }, required: ['idempotency_key'], additionalProperties: false },
  [MUWEAVE_TOOL_NAMES.goListTasteRules]: { type: 'object', properties: { workspaceId: { type: 'string' }, project_dir: { type: 'string' } }, additionalProperties: false },
  [MUWEAVE_TOOL_NAMES.goAuditCheck]: { type: 'object', properties: { workspaceId: { type: 'string' }, audit_path: { type: 'string' } }, required: ['audit_path'], additionalProperties: false },
  [MUWEAVE_TOOL_NAMES.goLintShots]: { type: 'object', properties: { workspaceId: { type: 'string' }, project_dir: { type: 'string' } }, additionalProperties: false },
  [MUWEAVE_TOOL_NAMES.goIntakeM2]: { type: 'object', properties: { workspaceId: { type: 'string' }, project_dir: { type: 'string' }, script: { type: 'string' }, script_path: { type: 'string' }, out_dir: { type: 'string' }, title: { type: 'string' }, reuse_bible: { type: 'boolean' } }, additionalProperties: false },
  [MUWEAVE_TOOL_NAMES.goIntakeM4]: { type: 'object', properties: { workspaceId: { type: 'string' }, video_path: { type: 'string' }, out_dir: { type: 'string' }, threshold: { type: 'number' }, extract_audio: { type: 'boolean' } }, required: ['video_path'], additionalProperties: false },
  [MUWEAVE_TOOL_NAMES.goExportJianying]: { type: 'object', properties: { workspaceId: { type: 'string' }, project_dir: { type: 'string' } }, additionalProperties: false },
} as const

export interface SharedToolDefinition { name: string; description: string; parameters: Record<string, unknown>; output: { schema: Record<string, unknown>; render(value: unknown): string; presentationMeta(args: unknown, value: unknown): Record<string, unknown> } }
const meta = (card: string, args: unknown, value: unknown): Record<string, unknown> => {
  const result: Record<string, unknown> = { v: 1, card, summary: sanitizeCardText(JSON.stringify(value)).slice(0, 4096) }
  if (args) result.title = sanitizeCardText(JSON.stringify(args)).slice(0, 2048)
  while (JSON.stringify(result).length > 8192) {
    const key = typeof result.summary === 'string' && result.summary.length >= (typeof result.title === 'string' ? result.title.length : 0) ? 'summary' : 'title'
    if (typeof result[key] !== 'string' || result[key].length === 0) break
    result[key] = result[key].slice(0, Math.max(0, result[key].length - 256))
  }
  return result
}
export const TOOL_DEFINITIONS: readonly SharedToolDefinition[] = [
  { name: MUWEAVE_TOOL_NAMES.bundleSync, description: 'Synchronize the .muweave materialized bundle.', parameters: TOOL_SCHEMAS[MUWEAVE_TOOL_NAMES.bundleSync], output: { schema: { type: 'object' }, render: (v) => sanitizeCardText(v), presentationMeta: (a, v) => meta('sync', a, v) } },
  { name: MUWEAVE_TOOL_NAMES.capabilityEstimate, description: 'Run a zero-cost capability estimate.', parameters: TOOL_SCHEMAS[MUWEAVE_TOOL_NAMES.capabilityEstimate], output: { schema: { type: 'object' }, render: (v) => sanitizeCardText(v), presentationMeta: (a, v) => meta('estimate', a, v) } },
  { name: MUWEAVE_TOOL_NAMES.jobRequest, description: 'Request a generation job pending human approval.', parameters: TOOL_SCHEMAS[MUWEAVE_TOOL_NAMES.jobRequest], output: { schema: { type: 'object' }, render: (v) => sanitizeCardText(v), presentationMeta: (a, v) => meta('job', a, v) } },
  { name: MUWEAVE_TOOL_NAMES.dramaQcReport, description: 'Run the read-only drama QC report.', parameters: TOOL_SCHEMAS[MUWEAVE_TOOL_NAMES.dramaQcReport], output: { schema: { type: 'object' }, render: (v) => sanitizeCardText(v), presentationMeta: (a, v) => meta('qc', a, v) } },
  { name: MUWEAVE_TOOL_NAMES.refResolve, description: 'Resolve sanitized MuWeave references.', parameters: TOOL_SCHEMAS[MUWEAVE_TOOL_NAMES.refResolve], output: { schema: { type: 'object' }, render: (v) => sanitizeCardText(v), presentationMeta: (a, v) => meta('refs', a, v) } },
  { name: MUWEAVE_TOOL_NAMES.dramaShotsList, description: 'List storyboard shots.', parameters: TOOL_SCHEMAS[MUWEAVE_TOOL_NAMES.dramaShotsList], output: { schema: { type: 'object' }, render: (v) => sanitizeCardText(v), presentationMeta: (a, v) => meta('shots', a, v) } },
  { name: 'muweave_drama_qc_report', description: 'Run the read-only drama QC report.', parameters: TOOL_SCHEMAS.muweave_drama_qc_report, output: { schema: { type: 'object' }, render: (v) => sanitizeCardText(v), presentationMeta: (a, v) => meta('qc', a, v) } },
  { name: 'muweave_drama_review_set', description: 'Update one storyboard review.', parameters: TOOL_SCHEMAS.muweave_drama_review_set, output: { schema: { type: 'object' }, render: (v) => sanitizeCardText(v), presentationMeta: (a, v) => meta('qc', a, v) } },
  { name: 'muweave_drama_export', description: 'Export a sanitized rough cut.', parameters: TOOL_SCHEMAS.muweave_drama_export, output: { schema: { type: 'object' }, render: (v) => sanitizeCardText(v), presentationMeta: (a, v) => meta('shots', a, v) } },
  { name: 'muweave_project_diagnose', description: 'Run read-only project diagnosis.', parameters: TOOL_SCHEMAS.muweave_project_diagnose, output: { schema: { type: 'object' }, render: (v) => sanitizeCardText(v), presentationMeta: (a, v) => meta('qc', a, v) } },
  { name: MUWEAVE_TOOL_NAMES.producerAsk, description: 'Ask the Go hybrid local Producer Agent and capture sanitized internal trace steps.', parameters: TOOL_SCHEMAS[MUWEAVE_TOOL_NAMES.producerAsk], output: { schema: { type: 'object' }, render: (v) => sanitizeCardText(v), presentationMeta: (a, v) => meta('trace', a, v) } },
  { name: MUWEAVE_TOOL_NAMES.goProjectStatus, description: 'Inspect Go .muweave/ project status, bible lock progress, gates, and spend ledger.', parameters: TOOL_SCHEMAS[MUWEAVE_TOOL_NAMES.goProjectStatus], output: { schema: { type: 'object' }, render: (v) => sanitizeCardText(v), presentationMeta: (a, v) => meta('gate', a, v) } },
  { name: MUWEAVE_TOOL_NAMES.goRequestSpendApproval, description: 'Create a pending Gate 2 spend approval ticket (human confirmation required).', parameters: TOOL_SCHEMAS[MUWEAVE_TOOL_NAMES.goRequestSpendApproval], output: { schema: { type: 'object' }, render: (v) => sanitizeCardText(v), presentationMeta: (a, v) => meta('gate', a, v) } },
  { name: MUWEAVE_TOOL_NAMES.goListTasteRules, description: 'List cross-episode candidate, active, and dismissed taste rules.', parameters: TOOL_SCHEMAS[MUWEAVE_TOOL_NAMES.goListTasteRules], output: { schema: { type: 'object' }, render: (v) => sanitizeCardText(v), presentationMeta: (a, v) => meta('taste', a, v) } },
  { name: MUWEAVE_TOOL_NAMES.goAuditCheck, description: 'Validate S2 consistency audit report invariants.', parameters: TOOL_SCHEMAS[MUWEAVE_TOOL_NAMES.goAuditCheck], output: { schema: { type: 'object' }, render: (v) => sanitizeCardText(v), presentationMeta: (a, v) => meta('qc', a, v) } },
  { name: MUWEAVE_TOOL_NAMES.goLintShots, description: 'Run deterministic Go shot_grammar lint on the local project.', parameters: TOOL_SCHEMAS[MUWEAVE_TOOL_NAMES.goLintShots], output: { schema: { type: 'object' }, render: (v) => sanitizeCardText(v), presentationMeta: (a, v) => meta('qc', a, v) } },
  { name: MUWEAVE_TOOL_NAMES.goIntakeM2, description: 'Run Go M2 screenplay intake or preflight.', parameters: TOOL_SCHEMAS[MUWEAVE_TOOL_NAMES.goIntakeM2], output: { schema: { type: 'object' }, render: (v) => sanitizeCardText(v), presentationMeta: (a, v) => meta('sync', a, v) } },
  { name: MUWEAVE_TOOL_NAMES.goIntakeM4, description: 'Run Go M4 deterministic video prep.', parameters: TOOL_SCHEMAS[MUWEAVE_TOOL_NAMES.goIntakeM4], output: { schema: { type: 'object' }, render: (v) => sanitizeCardText(v), presentationMeta: (a, v) => meta('sync', a, v) } },
  { name: MUWEAVE_TOOL_NAMES.goExportJianying, description: 'Export JianYing draft, FCPXML, review deck, and cost ledger.', parameters: TOOL_SCHEMAS[MUWEAVE_TOOL_NAMES.goExportJianying], output: { schema: { type: 'object' }, render: (v) => sanitizeCardText(v), presentationMeta: (a, v) => meta('sync', a, v) } },
]
export const TOOL_DEFINITION_MAP = new Map(TOOL_DEFINITIONS.map((definition) => [definition.name, definition]))
