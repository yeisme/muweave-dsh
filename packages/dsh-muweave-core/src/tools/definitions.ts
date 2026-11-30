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
]
export const TOOL_DEFINITION_MAP = new Map(TOOL_DEFINITIONS.map((definition) => [definition.name, definition]))
