/**
 * Bot roster, task ledger, inbox and event trace wire contract (P1–P3).
 * Zero Node.js imports — shared between host half, client half and the kit agent tools.
 *
 * Kept out of protocol.ts / capability-protocol.ts so roster, task and event work can land in
 * separate files without every change touching the host's dispatch switch.
 */

export const BOT_RPC_ACTIONS = [
  'bot.roster',
  'bot.get',
  'bot.pause',
  'bot.upsert',
  'bot.circuit',
  'bot.session.get',
  'bot.session.bind',
] as const

export const TASK_RPC_ACTIONS = [
  'task.create',
  'task.delegate',
  'task.list',
  'task.get',
  'task.cancel',
  'task.trace',
  'task.reconcile',
  'task.handoff',
] as const

export const EVENT_RPC_ACTIONS = ['event.list'] as const
export const INBOX_RPC_ACTIONS = ['inbox.list'] as const

export const DEFAULT_STALE_TASK_MS = 2 * 60 * 60 * 1000

export type BotRole = 'manager' | 'worker'
export type BotState = 'active' | 'paused' | 'read_only' | 'circuit_open' | 'retired'
export type BudgetUnit = 'none' | 'usd' | 'credits'

export interface BotBudgetEnvelopeV1 {
  unit: BudgetUnit
  amount?: number
}

export interface BotRecordV1 {
  botId: string
  role: BotRole
  presetRef: string
  capabilityGrants: string[]
  ownerScopes: string[]
  workspaceScopes: string[]
  budgetEnvelope: BotBudgetEnvelopeV1
  parentBotId?: string
  sessionRef?: string
  state: BotState
  revision: number
  consecutiveFailures?: number
  circuitOpenedAt?: string
  lastFailureCode?: string
  lastFailureAt?: string
}

export interface BotUpsertInputV1 {
  workspaceId?: string
  botId: string
  role: BotRole
  presetRef: string
  capabilityGrants: string[]
  ownerScopes?: string[]
  workspaceScopes: string[]
  budgetEnvelope?: BotBudgetEnvelopeV1
  parentBotId?: string
  sessionRef?: string
  state?: Exclude<BotState, 'circuit_open'>
  expectedRevision?: number
  idempotencyKey?: string
}

export interface BotUpsertResultV1 {
  bot: BotRecordV1
  created: boolean
}

export interface BotCircuitInputV1 {
  workspaceId?: string
  botId: string
  action: 'record_failure' | 'record_success' | 'open' | 'reset'
  errorCode?: string
  threshold?: number
  expectedRevision?: number
  targetState?: 'active' | 'paused' | 'read_only'
}

export interface BotCircuitResultV1 {
  bot: BotRecordV1
  opened: boolean
  reset: boolean
}

export interface DelegationBudgetCeilingV1 {
  unit: 'usd' | 'credits'
  amount: number
}

export interface DelegationRuleV1 {
  fromBotId: string
  toBotId: string
  workspaceId: string
  capabilityIds?: string[]
  maxDepth: number
  maxChildren: number
  requiresUserApproval: boolean
  budgetCeiling?: DelegationBudgetCeilingV1
}

export type TaskRoutingLabel = 'needs_approval' | 'needs_info' | 'needs_reconcile' | 'auto_working' | 'done'

export interface HandoffRemainingBudgetV1 {
  unit: 'usd' | 'credits'
  ceiling: number
  committed: number
  spent: number
  remaining: number
}

export interface HandoffBriefV1 {
  schema: 'muweave.handoff-brief.v1'
  taskId: string
  workspaceId: string
  fromBotId: string
  toBotId: string
  summary: string
  completedCheckpoints: string[]
  refs: string[]
  openQuestions: string[]
  remainingBudget?: HandoffRemainingBudgetV1
  createdAt: string
}

export interface TaskReconcileInputV1 {
  taskId: string
  workspaceId?: string
  confirmFollowUp?: boolean
  idempotencyKey?: string
  followUpGoal?: string
  expectedRevision?: number
}

export interface ReconciledLinkedJobV1 {
  jobId: string
  previousStatus: string
  currentStatus: string
  reconciled: boolean
}

export interface TaskReconcileResultV1<TTask = unknown> {
  task: TTask
  linkedJobs: ReconciledLinkedJobV1[]
  hasUnresolvedJobs: boolean
  followUpTask?: TTask
}

export interface TaskHandoffInputV1 {
  taskId: string
  workspaceId?: string
  fromBotId?: string
  toBotId: string
  summary: string
  completedCheckpoints?: string[]
  refs?: string[]
  openQuestions?: string[]
  requiredCapabilities?: string[]
  idempotencyKey?: string
  expectedRevision?: number
}

export interface TaskHandoffResultV1<TTask = unknown> {
  task: TTask
  handoffBrief: HandoffBriefV1
}

export type InboxItemKind =
  | 'job_approval'
  | 'task_info'
  | 'task_reconcile'
  | 'job_reconcile'
  | 'bot_circuit'
  | 'go_gate_bible'
  | 'go_gate_spend'
  | 'go_taste_candidate'
export type InboxCategory = 'approval' | 'info' | 'reconcile' | 'circuit'

export interface InboxItemV1 {
  itemId: string
  priority: 1 | 2 | 3 | 4
  category: InboxCategory
  label: TaskRoutingLabel
  kind: InboxItemKind
  workspaceId: string
  title: string
  summary: string
  createdAt: string
  updatedAt: string
  snoozeUntil?: string
  jobId?: string
  taskId?: string
  botId?: string
  capabilityId?: string
  traceId?: string
  revision?: number
  status: string
  nextAction: 'approve' | 'answer' | 'reconcile' | 'reset_circuit' | 'open_studio' | 'toggle_taste'
  source?: 'dsh' | 'go-kernel'
  gateCode?: 'waiting_bible_lock' | 'waiting_spend_approval'
  approvalId?: string
  tasteRuleId?: string
  estimatedMinor?: number
  shotCount?: number
  sourceTag?: string
  studioUrl?: string
}

export interface InboxListInputV1 {
  workspaceId?: string
  label?: TaskRoutingLabel | 'circuit_open'
  category?: InboxCategory
  includeSnoozed?: boolean
  itemId?: string
  snoozeUntil?: string | null
  snoozeItem?: {
    itemId: string
    snoozeUntil: string | null
  }
  now?: string
}

export interface InboxListResultV1 {
  schema: 'muweave.inbox.v1'
  items: InboxItemV1[]
  counts: {
    total: number
    approval: number
    info: number
    reconcile: number
    circuit: number
    snoozed: number
  }
  goKernel?: {
    status: 'ready' | 'offline' | 'unavailable'
    studioBaseUrl: string
    projectId?: string
    workspaceProjectId?: string
    projectMatch?: 'matched' | 'mismatch' | 'unbound'
    stage?: string
    projectTitle?: string
    bibleLocked?: number
    bibleTotal?: number
    activeTasteRuleCount?: number
    candidateTasteRuleCount?: number
    estimatedMinor?: number
    confirmedMinor?: number
    remainingMinor?: number
    currency?: string
    reason?: string
  }
}

export const BOT_TASK_RPC_ACTIONS = [
  ...BOT_RPC_ACTIONS,
  ...TASK_RPC_ACTIONS,
  ...EVENT_RPC_ACTIONS,
  ...INBOX_RPC_ACTIONS,
] as const

export type BotRpcAction = (typeof BOT_RPC_ACTIONS)[number]
export type TaskRpcAction = (typeof TASK_RPC_ACTIONS)[number]
export type EventRpcAction = (typeof EVENT_RPC_ACTIONS)[number]
export type InboxRpcAction = (typeof INBOX_RPC_ACTIONS)[number]
export type BotTaskRpcAction = (typeof BOT_TASK_RPC_ACTIONS)[number]

export function isBotTaskAction(action: string): action is BotTaskRpcAction {
  return (BOT_TASK_RPC_ACTIONS as readonly string[]).includes(action)
}

export function routingLabelOfTaskStatus(status: string): TaskRoutingLabel {
  if (status === 'waiting_approval') return 'needs_approval'
  if (status === 'waiting_for_human') return 'needs_info'
  if (status === 'orphaned' || status === 'stale' || status === 'reconcile_required') return 'needs_reconcile'
  if (status === 'succeeded' || status === 'failed' || status === 'cancelled' || status === 'completed') return 'done'
  return 'auto_working'
}

/** Structured logger supplied by the host, same shape the capability layer and JobEngine use. */
export type BotTaskLogger = (event: string, fields: Record<string, unknown>) => void
