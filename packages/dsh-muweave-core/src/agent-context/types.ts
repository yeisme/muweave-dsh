/**
 * Shared types and constants for MuWeave Wave A2 Agent Context:
 * - Semantic Snapshot (`agent.snapshot`)
 * - Declarative Read-Only Batch Query (`agent.batch_query`)
 * - Self-Versioned Skill Guide (`agent.skill.guide`)
 * - 3-Tier Creator Memory (`memory.*`)
 * - User-Confirmed Distilled Learnings (`learnings.*`)
 *
 * Zero Node.js imports — safe to re-export from `protocol.ts` into browser bundles.
 */

export const SNAPSHOT_VIEWS = ['production', 'canvas', 'assets', 'drama', 'charts'] as const
export type SnapshotView = (typeof SNAPSHOT_VIEWS)[number]

export const DEFAULT_SNAPSHOT_MAX_CHARS = 4000 as const

export type SnapshotRefKind =
  | 'element'
  | 'scene'
  | 'shot'
  | 'asset'
  | 'candidate'
  | 'canvas_node'
  | 'episode'
  | 'chart'

export interface SnapshotRefTargetV1 {
  ref: string
  kind: SnapshotRefKind
  label: string
  uri?: string
  elementId?: string
  episodeRef?: string
  sceneRef?: string
  shotRef?: string
  assetRef?: string
  artifactId?: string
  /** Emitted only when uniqueness within the snapshot is guaranteed; omitted otherwise. */
  stableLocator?: string
}

export interface AgentSnapshotInputV1 {
  workspaceId?: string
  view?: SnapshotView
  episodeRef?: string
  maxChars?: number
}

export interface AgentSnapshotResultV1 {
  schema: 'muweave.agent-snapshot.v1'
  view: SnapshotView
  workspaceId: string
  episodeRef?: string
  revision: string
  bound: boolean
  outline: string
  truncated: boolean
  charCount: number
  maxChars: number
  refs: Record<string, SnapshotRefTargetV1>
  counts: Record<string, number>
  generatedAt: string
}

export const BATCH_QUERY_MAX_CALLS = 8 as const

export const BATCH_QUERY_ALLOWLIST = [
  'agent.snapshot',
  'guided.status',
  'charts.projection',
  'impact.preview',
  'bundle.elements.list',
  'bundle.refs.resolve',
  'task.list',
  'bot.roster',
  'inbox.list',
  'memory.list',
  'learnings.list',
  'closure.status',
  'closure.projects.list',
  'closure.assistant.capabilities',
  'go.mcp.list',
] as const

export type BatchQueryAllowedAction = (typeof BATCH_QUERY_ALLOWLIST)[number]
export type BatchQueryErrorClass = 'transient' | 'permanent'

export interface AgentBatchQueryCallV1 {
  id?: string
  action: string
  payload?: Record<string, unknown>
}

export interface AgentBatchQueryInputV1 {
  workspaceId?: string
  calls: AgentBatchQueryCallV1[]
}

export interface AgentBatchQueryItemResultV1 {
  index: number
  id?: string
  action: string
  ok: boolean
  data?: unknown
  error?: {
    code: string
    message: string
    errorClass: BatchQueryErrorClass
    retryable?: boolean
  }
}

export interface AgentBatchQueryResultV1 {
  schema: 'muweave.agent-batch-query.v1'
  results: AgentBatchQueryItemResultV1[]
  succeededCount: number
  failedCount: number
}

export interface SkillGuideSkillEntryV1 {
  skillName: string
  zhLabel: string
  zhKeywords: string
  description: string
}

export interface AgentSkillGuideResultV1 {
  schema: 'muweave.skill-guide.v1'
  header: string
  pkgVersion: string
  protocolRevision: number
  markdown: string
  rpcActions: readonly string[]
  chartIds: readonly string[]
  skills: readonly SkillGuideSkillEntryV1[]
}

export const MEMORY_TIERS = ['studio_prefs', 'project_memory', 'episode_notes'] as const
export type MemoryTier = (typeof MEMORY_TIERS)[number]
export const MEMORY_MAX_ENTRY_BYTES = 1024 as const
export const MEMORY_MAX_ENTRIES = 200 as const

export interface MemoryEntryV1 {
  memoryId: string
  tier: MemoryTier
  scopeId: string
  workspaceId?: string
  episodeRef?: string
  key: string
  content: string
  tags: string[]
  revision: number
  createdAt: string
  updatedAt: string
}

export interface MemoryListInputV1 {
  tier?: MemoryTier
  workspaceId?: string
  scopeId?: string
  episodeRef?: string
  query?: string
  limit?: number
}

export interface MemoryListResultV1 {
  schema: 'muweave.memory.v1'
  revision: number
  entries: MemoryEntryV1[]
  count: number
  maxEntries: number
}

export interface MemoryUpsertInputV1 {
  memoryId?: string
  tier: MemoryTier
  workspaceId?: string
  scopeId?: string
  episodeRef?: string
  key: string
  content: string
  tags?: string[]
  expectedRevision?: number
}

export interface MemoryUpsertResultV1 {
  entry: MemoryEntryV1
  revision: number
  created: boolean
}

export interface MemoryDeleteInputV1 {
  memoryId?: string
  tier?: MemoryTier
  workspaceId?: string
  scopeId?: string
  key?: string
  expectedRevision?: number
}

export interface MemoryDeleteResultV1 {
  deleted: boolean
  memoryId?: string
  revision: number
}

export interface LearningEntryV1 {
  learningId: string
  title: string
  domain: string
  triggerCondition: string
  recommendedPlaybookId?: string
  checklistSteps: string[]
  verifiedCount: number
  lastVerifiedAt: string
  userConfirmed: true
  revision: number
  createdAt: string
  updatedAt: string
}

export interface LearningsListInputV1 {
  domain?: string
  query?: string
  limit?: number
}

export interface LearningsListResultV1 {
  schema: 'muweave.learnings.v1'
  revision: number
  learnings: LearningEntryV1[]
  count: number
}

export interface LearningsRecordInputV1 {
  learningId?: string
  title: string
  domain: string
  triggerCondition: string
  recommendedPlaybookId?: string
  checklistSteps: string[]
  userConfirmed?: boolean
  expectedRevision?: number
}

export interface LearningsRecordResultV1 {
  learning: LearningEntryV1
  revision: number
  created: boolean
}

export interface LearningsDeleteInputV1 {
  learningId: string
  expectedRevision?: number
}

export interface LearningsDeleteResultV1 {
  deleted: boolean
  learningId?: string
  revision: number
}

export const AGENT_CONTEXT_RPC_ACTIONS = [
  'agent.snapshot',
  'agent.batch_query',
  'agent.skill.guide',
  'memory.list',
  'memory.upsert',
  'memory.delete',
  'learnings.list',
  'learnings.record',
  'learnings.delete',
] as const
