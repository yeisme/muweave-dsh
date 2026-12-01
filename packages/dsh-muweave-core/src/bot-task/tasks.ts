import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { findPlaintextCredential, stripHostPaths } from '@yeisme/muweave-bundle'
import { computeSubtreeBudget } from '../capabilities/settings'
import type { JobRecordV1 } from '../capability-protocol'
import { rpcFail, rpcOk } from '../protocol'
import type { RpcEnvelope } from '../protocol'
import {
  DEFAULT_STALE_TASK_MS,
  routingLabelOfTaskStatus,
  type BotRecordV1,
  type BotTaskLogger,
  type DelegationBudgetCeilingV1,
  type HandoffBriefV1,
  type HandoffRemainingBudgetV1,
  type ReconciledLinkedJobV1,
  type TaskHandoffResultV1,
  type TaskReconcileResultV1,
  type TaskRoutingLabel,
} from './protocol'
import { BotRoster } from './roster'
import { EventLog } from './events'

export const TASKS_SCHEMA = 'muweave.tasks.v1'
export type TaskStatus =
  | 'proposed'
  | 'assigned'
  | 'running'
  | 'waiting_approval'
  | 'waiting_for_human'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'orphaned'
  | 'stale'
export type TaskAttention = 'needs_assignment' | 'working' | 'waiting_approval' | 'waiting_for_human' | 'needs_reconcile' | 'none'
export interface TaskBotRef {
  botId: string
  sessionId?: string
}
export interface TaskRecordV1 {
  taskId: string
  workspaceId: string
  parentTaskRef?: string
  rootTaskId: string
  assignedBy?: TaskBotRef
  assignedTo?: TaskBotRef
  goal: string
  status: TaskStatus
  attention: TaskAttention
  routingLabel?: TaskRoutingLabel
  idempotencyKey: string
  payloadDigest: string
  traceId: string
  depth: number
  deadline?: string
  budgetCeiling?: DelegationBudgetCeilingV1
  handoffBrief?: HandoffBriefV1
  reconciledFromTaskId?: string
  reconciledFollowUpTaskId?: string
  revision: number
  createdAt: string
  updatedAt: string
}

export interface TaskRuntimeDeps {
  getJobs?: () => readonly JobRecordV1[]
  reconcileJob?: (jobId: string) => Promise<JobRecordV1>
}

export interface TaskLedgerDeps {
  pluginDataDir: string
  logger?: BotTaskLogger
  onTasksCancelled?: (taskIds: readonly string[]) => Promise<string[]>
  staleTaskMs?: number
  getJobs?: () => readonly JobRecordV1[]
  reconcileJob?: (jobId: string) => Promise<JobRecordV1>
}

interface HandoffReceiptV1 {
  digest: string
  taskId: string
  handoffBrief: HandoffBriefV1
}

interface StoredTasks {
  schema: typeof TASKS_SCHEMA
  tasks: TaskRecordV1[]
  handoffReceipts?: Record<string, HandoffReceiptV1>
}

const STATUSES = new Set<TaskStatus>([
  'proposed',
  'assigned',
  'running',
  'waiting_approval',
  'waiting_for_human',
  'succeeded',
  'failed',
  'cancelled',
  'orphaned',
  'stale',
])
const TERMINAL = new Set<TaskStatus>(['succeeded', 'failed', 'cancelled'])

function canonicalJson(value: unknown): string {
  if (value === undefined) return 'null'
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']'
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    return '{' + Object.keys(record).sort().map((key) => JSON.stringify(key) + ':' + canonicalJson(record[key])).join(',') + '}'
  }
  return JSON.stringify(value)
}

function digest(value: unknown): string {
  return 'sha256:' + createHash('sha256').update(canonicalJson(value)).digest('hex')
}

class LedgerError extends Error {
  constructor(readonly code: string, message: string) {
    super(message)
  }
}

function required(value: unknown, field: string, max = 160): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new LedgerError('muweave/invalid_payload', field + ' must be a non-empty string')
  }
  return value.trim()
}

function optional(value: unknown, field: string, max = 160): string | undefined {
  return value === undefined || value === null || value === '' ? undefined : required(value, field, max)
}

function ref(value: unknown, field: string): TaskBotRef | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value === 'string') return { botId: required(value, field + '.botId') }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new LedgerError('muweave/invalid_payload', field + ' must be an object')
  }
  const raw = value as Record<string, unknown>
  const botId = required(raw.botId, field + '.botId')
  const sessionId = optional(raw.sessionId, field + '.sessionId')
  return sessionId ? { botId, sessionId } : { botId }
}

function redact(value: string): string {
  return stripHostPaths(value)
    .replace(/(?<![A-Za-z0-9._-])\/(?:home|Users|root|var|tmp|etc|opt|private|mnt|srv|proc)\/[^\s"'<>]+/g, '[path-redacted]')
    .replace(/\b[A-Za-z]:\\[^\s"'<>]+/g, '[path-redacted]')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[credential-redacted]')
    .replace(/\b(?:anatomia-sk-|sk[-_]|ghp_|aig_live_)[A-Za-z0-9_-]{8,}/g, '[credential-redacted]')
    .replace(/\bAKIA[0-9A-Z]{12,}/g, '[credential-redacted]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*/g, '[credential-redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]{8,}=*/gi, '[credential-redacted]')
}

function sanitizeEventSummary(value: string): string {
  const clean = redact(value).replace(/^[\\/]+/, '').slice(0, 200).trim()
  if (!clean) return 'handoff'
  if (findPlaintextCredential(clean)) return 'handoff'
  return clean
}

function cleanStringList(raw: unknown, maxItems = 24, maxLen = 280): string[] {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) throw new LedgerError('muweave/invalid_payload', 'Expected an array of strings')
  const out: string[] = []
  for (const item of raw.slice(0, maxItems)) {
    if (typeof item !== 'string') throw new LedgerError('muweave/invalid_payload', 'List entries must be strings')
    const trimmed = redact(item.trim().slice(0, maxLen))
    if (trimmed) out.push(trimmed)
  }
  return out
}

function attention(status: TaskStatus): TaskAttention {
  if (status === 'proposed' || status === 'assigned') return 'needs_assignment'
  if (status === 'running') return 'working'
  if (status === 'orphaned' || status === 'stale') return 'needs_reconcile'
  if (status === 'waiting_approval') return 'waiting_approval'
  if (status === 'waiting_for_human') return 'waiting_for_human'
  return 'none'
}

function parseBudgetCeiling(value: unknown): DelegationBudgetCeilingV1 | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new LedgerError('muweave/invalid_payload', 'budgetCeiling must be an object with unit and amount')
  }
  const raw = value as Record<string, unknown>
  if (raw.unit !== 'usd' && raw.unit !== 'credits') {
    throw new LedgerError('muweave/invalid_payload', 'budgetCeiling.unit must be usd or credits')
  }
  if (typeof raw.amount !== 'number' || !Number.isFinite(raw.amount) || raw.amount < 0) {
    throw new LedgerError('muweave/invalid_payload', 'budgetCeiling.amount must be a non-negative finite number')
  }
  return { unit: raw.unit, amount: raw.amount }
}

function valid(raw: unknown): TaskRecordV1 | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const r = raw as Partial<TaskRecordV1>
  if (
    typeof r.taskId !== 'string' ||
    typeof r.workspaceId !== 'string' ||
    typeof r.rootTaskId !== 'string' ||
    typeof r.goal !== 'string' ||
    typeof r.idempotencyKey !== 'string' ||
    typeof r.payloadDigest !== 'string' ||
    typeof r.traceId !== 'string' ||
    typeof r.depth !== 'number' ||
    !Number.isInteger(r.depth) ||
    r.depth < 0 ||
    r.depth > 2 ||
    typeof r.revision !== 'number' ||
    !Number.isInteger(r.revision) ||
    r.revision < 0 ||
    typeof r.createdAt !== 'string' ||
    typeof r.updatedAt !== 'string' ||
    !STATUSES.has(r.status as TaskStatus)
  ) {
    return undefined
  }
  const status = r.status as TaskStatus
  let budgetCeiling: DelegationBudgetCeilingV1 | undefined
  try {
    budgetCeiling = parseBudgetCeiling(r.budgetCeiling)
  } catch {
    budgetCeiling = undefined
  }
  return {
    taskId: r.taskId,
    workspaceId: r.workspaceId,
    ...(typeof r.parentTaskRef === 'string' ? { parentTaskRef: r.parentTaskRef } : {}),
    rootTaskId: r.rootTaskId,
    ...(r.assignedBy && typeof r.assignedBy === 'object' ? { assignedBy: r.assignedBy as TaskBotRef } : {}),
    ...(r.assignedTo && typeof r.assignedTo === 'object' ? { assignedTo: r.assignedTo as TaskBotRef } : {}),
    goal: redact(r.goal),
    status,
    attention: attention(status),
    routingLabel: routingLabelOfTaskStatus(status),
    idempotencyKey: r.idempotencyKey,
    payloadDigest: r.payloadDigest,
    traceId: r.traceId,
    depth: r.depth,
    ...(typeof r.deadline === 'string' ? { deadline: r.deadline } : {}),
    ...(budgetCeiling ? { budgetCeiling } : {}),
    ...(r.handoffBrief && typeof r.handoffBrief === 'object' ? { handoffBrief: r.handoffBrief } : {}),
    ...(typeof r.reconciledFromTaskId === 'string' ? { reconciledFromTaskId: r.reconciledFromTaskId } : {}),
    ...(typeof r.reconciledFollowUpTaskId === 'string' ? { reconciledFollowUpTaskId: r.reconciledFollowUpTaskId } : {}),
    revision: r.revision,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }
}

export function loadTaskRecordsSync(pluginDataDir: string): TaskRecordV1[] {
  const file = path.join(pluginDataDir, 'tasks.v1.json')
  if (!existsSync(file)) return []
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<StoredTasks>
    if (!Array.isArray(parsed.tasks)) return []
    const out: TaskRecordV1[] = []
    for (const raw of parsed.tasks) {
      const task = valid(raw)
      if (task) out.push(task)
    }
    return out
  } catch {
    return []
  }
}

export function collectTaskSubtreeIds(tasks: readonly TaskRecordV1[], rootTaskId: string): string[] {
  const byParent = new Map<string, string[]>()
  for (const t of tasks) {
    if (!t.parentTaskRef) continue
    const list = byParent.get(t.parentTaskRef) ?? []
    list.push(t.taskId)
    byParent.set(t.parentTaskRef, list)
  }
  const visited = new Set<string>()
  const queue = [rootTaskId]
  while (queue.length > 0) {
    const id = queue.shift()!
    if (visited.has(id)) continue
    visited.add(id)
    for (const childId of byParent.get(id) ?? []) queue.push(childId)
  }
  return [...visited]
}

export function findBudgetCeilingAncestors(
  tasks: readonly TaskRecordV1[],
  taskId: string,
): Array<{ task: TaskRecordV1; budgetCeiling: DelegationBudgetCeilingV1; subtreeIds: string[] }> {
  const byId = new Map(tasks.map((t) => [t.taskId, t]))
  const out: Array<{ task: TaskRecordV1; budgetCeiling: DelegationBudgetCeilingV1; subtreeIds: string[] }> = []
  const visited = new Set<string>()
  let cursor = byId.get(taskId)
  while (cursor && !visited.has(cursor.taskId)) {
    visited.add(cursor.taskId)
    if (cursor.budgetCeiling) {
      out.push({
        task: cursor,
        budgetCeiling: cursor.budgetCeiling,
        subtreeIds: collectTaskSubtreeIds(tasks, cursor.taskId),
      })
    }
    cursor = cursor.parentTaskRef ? byId.get(cursor.parentTaskRef) : undefined
  }
  return out
}

function resolveStaleTaskMs(explicit?: number): number {
  if (typeof explicit === 'number' && Number.isFinite(explicit) && explicit > 0) return explicit
  const envVal = Number(process.env.MUWEAVE_STALE_TASK_MS)
  if (Number.isFinite(envVal) && envVal > 0) return envVal
  return DEFAULT_STALE_TASK_MS
}

export class TaskLedger {
  private readonly file: string
  private readonly roster: BotRoster
  private readonly events: EventLog
  private readonly staleTaskMs: number
  private readonly tasks = new Map<string, TaskRecordV1>()
  private readonly idempotency = new Map<string, TaskRecordV1>()
  private readonly handoffReceipts = new Map<string, HandoffReceiptV1>()
  private disposed = false

  constructor(private readonly deps: TaskLedgerDeps) {
    this.file = path.join(deps.pluginDataDir, 'tasks.v1.json')
    this.roster = new BotRoster({ pluginDataDir: deps.pluginDataDir, logger: deps.logger })
    this.events = new EventLog({ pluginDataDir: deps.pluginDataDir, logger: deps.logger })
    this.staleTaskMs = resolveStaleTaskMs(deps.staleTaskMs)
    this.load()
  }

  private log(event: string, fields: Record<string, unknown> = {}): void {
    this.deps.logger?.(event, fields)
  }

  private key(workspaceId: string, key: string): string {
    return workspaceId + ':' + key
  }

  private load(): void {
    if (!existsSync(this.file)) return
    try {
      const parsed = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<StoredTasks>
      if (!Array.isArray(parsed.tasks)) throw new Error('tasks must be an array')
      let changed = false
      for (const raw of parsed.tasks) {
        const task = valid(raw)
        if (!task) continue
        if (!TERMINAL.has(task.status) && task.status !== 'proposed' && task.status !== 'orphaned' && task.status !== 'stale') {
          task.status = 'orphaned'
          task.attention = attention(task.status)
          task.routingLabel = routingLabelOfTaskStatus(task.status)
          task.revision += 1
          task.updatedAt = new Date().toISOString()
          changed = true
        }
        this.tasks.set(task.taskId, task)
        this.idempotency.set(this.key(task.workspaceId, task.idempotencyKey), task)
      }
      if (parsed.handoffReceipts && typeof parsed.handoffReceipts === 'object') {
        for (const [k, receipt] of Object.entries(parsed.handoffReceipts)) {
          if (receipt && typeof receipt === 'object' && typeof receipt.digest === 'string' && typeof receipt.taskId === 'string') {
            this.handoffReceipts.set(k, receipt)
          }
        }
      }
      if (changed) this.persist()
    } catch {
      this.tasks.clear()
      this.idempotency.clear()
      this.handoffReceipts.clear()
      try {
        renameSync(this.file, path.join(path.dirname(this.file), 'tasks.v1.corrupt-' + Date.now() + '.json'))
      } catch {
        /* best effort */
      }
      this.log('bot_task.tasks_load_failed', { errorCode: 'TASK_LEDGER_UNREADABLE' })
    }
  }

  private persist(): void {
    mkdirSync(this.deps.pluginDataDir, { recursive: true })
    const tmp = this.file + '.tmp.' + process.pid + '.' + randomUUID()
    const body: StoredTasks = {
      schema: TASKS_SCHEMA,
      tasks: [...this.tasks.values()],
      ...(this.handoffReceipts.size > 0 ? { handoffReceipts: Object.fromEntries(this.handoffReceipts) } : {}),
    }
    writeFileSync(tmp, JSON.stringify(body, null, 2) + '\n', { mode: 0o600 })
    renameSync(tmp, this.file)
  }

  private readJobsFromDisk(): JobRecordV1[] {
    const jobsFile = path.join(this.deps.pluginDataDir, 'jobs.v1.json')
    if (!existsSync(jobsFile)) return []
    try {
      const parsed = JSON.parse(readFileSync(jobsFile, 'utf8')) as { jobs?: JobRecordV1[] }
      return Array.isArray(parsed.jobs) ? parsed.jobs : []
    } catch {
      return []
    }
  }

  private resolveJobs(runtime?: TaskRuntimeDeps): readonly JobRecordV1[] {
    return runtime?.getJobs?.() ?? this.deps.getJobs?.() ?? this.readJobsFromDisk()
  }

  sweepStaleTasks(nowMs = Date.now()): TaskRecordV1[] {
    const staled: TaskRecordV1[] = []
    const nowIso = new Date(nowMs).toISOString()
    for (const task of this.tasks.values()) {
      if (task.status !== 'running') continue
      const refMs = Date.parse(task.updatedAt) || Date.parse(task.createdAt)
      if (!Number.isFinite(refMs) || nowMs - refMs <= this.staleTaskMs) continue
      task.status = 'stale'
      task.attention = attention('stale')
      task.routingLabel = routingLabelOfTaskStatus('stale')
      task.revision += 1
      task.updatedAt = nowIso
      staled.push(task)
    }
    if (staled.length > 0) {
      this.persist()
      this.log('bot_task.stale_detected', { count: staled.length })
    }
    return staled
  }

  snapshotTasks(workspaceId?: string): TaskRecordV1[] {
    this.sweepStaleTasks()
    return [...this.tasks.values()]
      .filter((task) => !workspaceId || task.workspaceId === workspaceId)
      .map((task) => ({ ...task }))
  }

  private get(value: unknown): TaskRecordV1 {
    const task = this.tasks.get(required(value, 'taskId'))
    if (!task) throw new LedgerError('TASK_NOT_FOUND', 'Task does not exist')
    return task
  }

  private children(id: string): TaskRecordV1[] {
    return [...this.tasks.values()].filter((task) => task.parentTaskRef === id)
  }

  private create(payload: Record<string, unknown>): { task: TaskRecordV1 } {
    const workspaceId = required(payload.workspaceId, 'workspaceId')
    const idempotencyKey = required(payload.idempotencyKey, 'idempotencyKey')
    const goal = redact(required(payload.goal, 'goal', 2000))
    const parentTaskRef = optional(payload.parentTaskRef, 'parentTaskRef')
    const parent = parentTaskRef ? this.tasks.get(parentTaskRef) : undefined
    if (parentTaskRef && !parent) throw new LedgerError('TASK_NOT_FOUND', 'Parent task does not exist')
    const assignedBy = ref(payload.assignedBy ?? payload.managerBotId ?? payload.callerBotId ?? payload.fromBotId ?? 'muweave-manager', 'assignedBy')
    const assignedTo = ref(payload.assignedTo, 'assignedTo')
    const depth = parent ? parent.depth + 1 : 0
    if (payload.depth !== undefined && (typeof payload.depth !== 'number' || !Number.isInteger(payload.depth) || payload.depth !== depth)) {
      throw new LedgerError('BOT_DEPTH_EXCEEDED', 'Task delegation depth cannot exceed 2')
    }
    if (depth > 2) throw new LedgerError('BOT_DEPTH_EXCEEDED', 'Task delegation depth cannot exceed 2')
    if (parent && this.children(parent.taskId).length >= 4) throw new LedgerError('BOT_FANOUT_EXCEEDED', 'A task cannot have more than 4 child tasks')
    const traceId = optional(payload.traceId, 'traceId') || 'trace_' + randomUUID().replaceAll('-', '')
    const deadline = optional(payload.deadline, 'deadline', 80)
    const budgetCeiling = parseBudgetCeiling(payload.budgetCeiling)
    const reconciledFromTaskId = optional(payload.reconciledFromTaskId, 'reconciledFromTaskId')
    const payloadDigest = digest({
      workspaceId,
      parentTaskRef: parentTaskRef || null,
      assignedBy: assignedBy || null,
      assignedTo: assignedTo || null,
      goal,
      traceId,
      depth,
      deadline: deadline || null,
      ...(budgetCeiling ? { budgetCeiling } : {}),
      ...(reconciledFromTaskId ? { reconciledFromTaskId } : {}),
    })
    const prior = this.idempotency.get(this.key(workspaceId, idempotencyKey))
    if (prior) {
      if (prior.payloadDigest !== payloadDigest) {
        throw new LedgerError('TASK_IDEMPOTENCY_CONFLICT', 'Same idempotencyKey was used for a different task')
      }
      return { task: prior }
    }
    const now = new Date().toISOString()
    const status: TaskStatus = assignedTo ? 'assigned' : 'proposed'
    const task: TaskRecordV1 = {
      taskId: 'task_' + randomUUID().replaceAll('-', '').slice(0, 20),
      workspaceId,
      ...(parentTaskRef ? { parentTaskRef } : {}),
      rootTaskId: '',
      ...(assignedBy ? { assignedBy } : {}),
      ...(assignedTo ? { assignedTo } : {}),
      goal,
      status,
      attention: attention(status),
      routingLabel: routingLabelOfTaskStatus(status),
      idempotencyKey,
      payloadDigest,
      traceId,
      depth,
      ...(deadline ? { deadline } : {}),
      ...(budgetCeiling ? { budgetCeiling } : {}),
      ...(reconciledFromTaskId ? { reconciledFromTaskId } : {}),
      revision: 0,
      createdAt: now,
      updatedAt: now,
    }
    task.rootTaskId = parent?.rootTaskId || task.taskId
    this.tasks.set(task.taskId, task)
    this.idempotency.set(this.key(workspaceId, idempotencyKey), task)
    this.persist()
    this.log('bot_task.created', { taskRef: task.taskId, workspaceId: task.workspaceId, traceId: task.traceId, depth: task.depth })
    return { task }
  }

  private async delegate(payload: Record<string, unknown>): Promise<{ task: TaskRecordV1 }> {
    const workspaceId = required(payload.workspaceId, 'workspaceId')
    const targetBotId = required(payload.assignedToBotId, 'assignedToBotId')
    const assignedBy = ref(payload.assignedBy, 'assignedBy')
    if (!assignedBy) throw new LedgerError('BOT_DELEGATION_FORBIDDEN', 'A manager bot is required to delegate a task')

    const rosterResponse = await this.roster.handle('bot.roster', { workspaceId })
    if (!rosterResponse.ok) throw new LedgerError('BOT_DELEGATION_FORBIDDEN', 'The bot roster is unavailable')
    const bots = (rosterResponse.data as { bots?: BotRecordV1[] }).bots ?? []
    const manager = bots.find((bot) => bot.botId === assignedBy.botId)
    if (!manager || manager.role !== 'manager' || manager.state !== 'active') {
      throw new LedgerError('BOT_DELEGATION_FORBIDDEN', 'Only an active manager bot can delegate tasks')
    }
    const worker = bots.find((bot) => bot.botId === targetBotId)
    if (!worker || worker.state !== 'active') {
      throw new LedgerError('BOT_TARGET_UNAVAILABLE', 'The target worker bot is unavailable')
    }
    if (worker.role !== 'worker' || worker.botId === manager.botId) {
      throw new LedgerError('BOT_DELEGATION_FORBIDDEN', 'Tasks can only be delegated from a manager to a worker')
    }
    if (
      worker.capabilityGrants.length === 0 ||
      worker.capabilityGrants.includes('job.approve') ||
      worker.capabilityGrants.includes('closure.spend.approve') ||
      worker.capabilityGrants.some((grant) => !manager.capabilityGrants.includes(grant)) ||
      !(worker.workspaceScopes.includes('*') || worker.workspaceScopes.includes(workspaceId))
    ) {
      throw new LedgerError('BOT_CAPABILITY_NOT_GRANTED', 'The worker lacks the required capability or workspace grant')
    }

    // Preserve the first generated trace id across retries so an omitted traceId remains idempotent.
    const idempotencyKey = required(payload.idempotencyKey, 'idempotencyKey')
    const prior = this.idempotency.get(this.key(workspaceId, idempotencyKey))
    const taskPayload = {
      ...payload,
      workspaceId,
      assignedBy,
      assignedTo: { botId: worker.botId },
      idempotencyKey,
      ...(prior ? { traceId: prior.traceId } : {}),
    }
    const result = this.create(taskPayload)
    if (result.task === prior) return result
    await this.events.append({
      event: 'task.delegated',
      taskId: result.task.taskId,
      botId: worker.botId,
      workspaceId: result.task.workspaceId,
      traceId: result.task.traceId,
      ref: result.task.taskId,
      status: result.task.status,
    })
    return result
  }

  private list(payload: Record<string, unknown>): {
    tasks: TaskRecordV1[]
    orphanedCount: number
    staleCount: number
  } {
    this.sweepStaleTasks()
    const workspaceId = optional(payload.workspaceId, 'workspaceId')
    const rootTaskId = optional(payload.rootTaskId, 'rootTaskId')
    const botId = optional(payload.botId, 'botId')
    const status = payload.status === undefined ? undefined : required(payload.status, 'status')
    if (status && !STATUSES.has(status as TaskStatus)) throw new LedgerError('muweave/invalid_payload', 'Unknown task status')
    const inWorkspace = [...this.tasks.values()].filter((task) => !workspaceId || task.workspaceId === workspaceId)
    const orphanedCount = inWorkspace.filter((task) => task.status === 'orphaned').length
    const staleCount = inWorkspace.filter((task) => task.status === 'stale').length
    return {
      tasks: inWorkspace
        .filter((task) => !rootTaskId || task.rootTaskId === rootTaskId)
        .filter((task) => !botId || task.assignedBy?.botId === botId || task.assignedTo?.botId === botId)
        .filter((task) => !status || task.status === status)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      orphanedCount,
      staleCount,
    }
  }

  private async cancel(payload: Record<string, unknown>): Promise<{ task: TaskRecordV1; cancelledTaskIds: string[]; cancelledJobIds: string[] }> {
    const root = this.get(payload.taskId)
    const queue = [root.taskId]
    const cancelledTaskIds: string[] = []
    const now = new Date().toISOString()
    while (queue.length) {
      const id = queue.shift() as string
      const task = this.tasks.get(id)
      if (!task) continue
      queue.push(...this.children(id).map((child) => child.taskId))
      if (TERMINAL.has(task.status)) continue
      task.status = 'cancelled'
      task.attention = attention(task.status)
      task.routingLabel = routingLabelOfTaskStatus(task.status)
      task.revision += 1
      task.updatedAt = now
      cancelledTaskIds.push(id)
    }
    if (cancelledTaskIds.length) this.persist()
    let cancelledJobIds: string[] = []
    if (cancelledTaskIds.length && this.deps.onTasksCancelled) {
      try {
        cancelledJobIds = await this.deps.onTasksCancelled(cancelledTaskIds)
      } catch {
        this.log('bot_task.cancel_jobs_failed', { taskRef: root.taskId })
      }
    }
    this.log('bot_task.cancelled', { taskRef: root.taskId, count: cancelledTaskIds.length, cancelledJobs: cancelledJobIds.length })
    return { task: root, cancelledTaskIds, cancelledJobIds }
  }

  private async reconcile(payload: Record<string, unknown>, runtime?: TaskRuntimeDeps): Promise<TaskReconcileResultV1<TaskRecordV1>> {
    this.sweepStaleTasks()
    const task = this.get(payload.taskId)
    const workspaceId = optional(payload.workspaceId, 'workspaceId')
    if (workspaceId && task.workspaceId !== workspaceId) {
      throw new LedgerError('TASK_NOT_FOUND', 'Task does not exist in this workspace')
    }
    if (payload.expectedRevision !== undefined && payload.expectedRevision !== task.revision) {
      throw new LedgerError('muweave/revision_conflict', 'Task revision changed')
    }

    const confirmFollowUp = payload.confirmFollowUp === true
    const followUpGoal = optional(payload.followUpGoal, 'followUpGoal', 2000)
    const idempotencyKey = confirmFollowUp ? required(payload.idempotencyKey, 'idempotencyKey') : optional(payload.idempotencyKey, 'idempotencyKey')

    if (confirmFollowUp && idempotencyKey) {
      const prior = this.idempotency.get(this.key(task.workspaceId, idempotencyKey))
      if (prior) {
        if (prior.reconciledFromTaskId !== task.taskId || prior.goal !== redact(followUpGoal ?? task.goal)) {
          throw new LedgerError('TASK_IDEMPOTENCY_CONFLICT', 'Same idempotencyKey was used for a different task')
        }
        return { task, linkedJobs: [], hasUnresolvedJobs: false, followUpTask: prior }
      }
    }

    if (task.status !== 'orphaned' && task.status !== 'stale') {
      throw new LedgerError('TASK_NOT_RECONCILABLE', 'Only orphaned or stale tasks can be reconciled')
    }

    const jobs = this.resolveJobs(runtime)
    const linked = jobs.filter((job) => job.requester?.taskId === task.taskId || job.traceId === task.traceId)
    const reconciler = runtime?.reconcileJob ?? this.deps.reconcileJob
    const linkedJobs: ReconciledLinkedJobV1[] = []

    for (const job of linked) {
      const previousStatus = job.status
      let currentStatus = job.status
      let reconciled = false
      if (job.status === 'reconcile_required' && reconciler) {
        try {
          const updated = await reconciler(job.jobId)
          currentStatus = updated.status
          reconciled = true
        } catch {
          currentStatus = job.status
        }
      }
      linkedJobs.push({ jobId: job.jobId, previousStatus, currentStatus, reconciled })
    }

    const hasUnresolvedJobs = linkedJobs.some(
      (j) =>
        j.currentStatus === 'waiting_approval' ||
        j.currentStatus === 'queued' ||
        j.currentStatus === 'running' ||
        j.currentStatus === 'reconcile_required',
    )

    if (!confirmFollowUp) {
      await this.events
        .append({
          event: 'task.reconciled',
          taskId: task.taskId,
          workspaceId: task.workspaceId,
          traceId: task.traceId,
          ref: task.taskId,
          status: task.status,
          count: linkedJobs.length,
        })
        .catch(() => undefined)
      return { task, linkedJobs, hasUnresolvedJobs }
    }

    if (hasUnresolvedJobs) {
      throw new LedgerError('RECONCILE_JOBS_UNRESOLVED', 'Linked jobs must be settled before confirming a follow-up task')
    }

    const { task: followUpTask } = this.create({
      workspaceId: task.workspaceId,
      ...(task.parentTaskRef ? { parentTaskRef: task.parentTaskRef } : {}),
      ...(task.assignedBy ? { assignedBy: task.assignedBy } : {}),
      ...(task.assignedTo ? { assignedTo: task.assignedTo } : {}),
      goal: followUpGoal ?? task.goal,
      ...(task.budgetCeiling ? { budgetCeiling: task.budgetCeiling } : {}),
      idempotencyKey: idempotencyKey!,
      reconciledFromTaskId: task.taskId,
    })

    task.status = 'cancelled'
    task.attention = attention('cancelled')
    task.routingLabel = routingLabelOfTaskStatus('cancelled')
    task.reconciledFollowUpTaskId = followUpTask.taskId
    task.revision += 1
    task.updatedAt = new Date().toISOString()
    this.persist()

    await this.events
      .append({
        event: 'task.reconciled',
        taskId: task.taskId,
        workspaceId: task.workspaceId,
        traceId: task.traceId,
        ref: followUpTask.taskId,
        status: task.status,
        count: linkedJobs.length,
      })
      .catch(() => undefined)

    return { task, linkedJobs, hasUnresolvedJobs, followUpTask }
  }

  private async handoff(payload: Record<string, unknown>, runtime?: TaskRuntimeDeps): Promise<TaskHandoffResultV1<TaskRecordV1>> {
    this.sweepStaleTasks()
    const task = this.get(payload.taskId)
    const workspaceId = optional(payload.workspaceId, 'workspaceId')
    if (workspaceId && task.workspaceId !== workspaceId) {
      throw new LedgerError('TASK_NOT_FOUND', 'Task does not exist in this workspace')
    }
    if (TERMINAL.has(task.status)) {
      throw new LedgerError('TASK_TERMINAL', 'Cannot hand off a terminal task')
    }
    if (payload.expectedRevision !== undefined && payload.expectedRevision !== task.revision) {
      throw new LedgerError('muweave/revision_conflict', 'Task revision changed')
    }

    const toBotId = required(payload.toBotId, 'toBotId')
    const fromBotId = optional(payload.fromBotId, 'fromBotId') ?? task.assignedTo?.botId ?? task.assignedBy?.botId ?? 'muweave-manager'
    if (fromBotId === toBotId) {
      throw new LedgerError('muweave/invalid_payload', 'Cannot hand off a task to the same bot')
    }

    const summary = redact(required(payload.summary, 'summary', 2000))
    const completedCheckpoints = cleanStringList(payload.completedCheckpoints)
    const refs = cleanStringList(payload.refs)
    const openQuestions = cleanStringList(payload.openQuestions)
    const requiredCapabilities = cleanStringList(payload.requiredCapabilities, 32, 256)
    const idempotencyKey = optional(payload.idempotencyKey, 'idempotencyKey')

    const handoffDigest = digest({
      taskId: task.taskId,
      fromBotId,
      toBotId,
      summary,
      completedCheckpoints,
      refs,
      openQuestions,
      requiredCapabilities,
    })
    if (idempotencyKey) {
      const receipt = this.handoffReceipts.get(this.key(task.workspaceId, idempotencyKey))
      if (receipt) {
        if (receipt.digest !== handoffDigest || receipt.taskId !== task.taskId) {
          throw new LedgerError('TASK_IDEMPOTENCY_CONFLICT', 'Same idempotencyKey was used for a different handoff')
        }
        return { task, handoffBrief: receipt.handoffBrief }
      }
    }

    const rosterResponse = await this.roster.handle('bot.roster', { workspaceId: task.workspaceId })
    if (!rosterResponse.ok) throw new LedgerError('BOT_DELEGATION_FORBIDDEN', 'The bot roster is unavailable')
    const bots = (rosterResponse.data as { bots?: BotRecordV1[] }).bots ?? []

    const toBot = bots.find((bot) => bot.botId === toBotId)
    if (!toBot || toBot.state !== 'active') {
      throw new LedgerError('BOT_TARGET_UNAVAILABLE', 'Target bot is unavailable for handoff')
    }
    if (!(toBot.workspaceScopes.includes('*') || toBot.workspaceScopes.includes(task.workspaceId))) {
      throw new LedgerError('BOT_CAPABILITY_NOT_GRANTED', 'Target bot lacks workspace scope for handoff')
    }
    if (toBot.capabilityGrants.includes('job.approve') || toBot.capabilityGrants.includes('closure.spend.approve')) {
      throw new LedgerError('BOT_CAPABILITY_FORBIDDEN', 'Bots cannot hold approve grant')
    }
    if (toBot.capabilityGrants.length === 0) {
      throw new LedgerError('BOT_CAPABILITY_NOT_GRANTED', 'Target bot has no capability grants')
    }

    const fromBot = bots.find((bot) => bot.botId === fromBotId)
    if (fromBot && fromBot.capabilityGrants.length > 0) {
      const intersection = toBot.capabilityGrants.filter((grant) => fromBot.capabilityGrants.includes(grant))
      if (intersection.length === 0) {
        throw new LedgerError('BOT_CAPABILITY_NOT_GRANTED', 'Target bot shares no capability grants with source bot')
      }
    }
    for (const cap of requiredCapabilities) {
      if (!toBot.capabilityGrants.includes(cap) || (fromBot && fromBot.capabilityGrants.length > 0 && !fromBot.capabilityGrants.includes(cap))) {
        throw new LedgerError('BOT_CAPABILITY_NOT_GRANTED', `Capability ${cap} is not in permission intersection`)
      }
    }

    let remainingBudget: HandoffRemainingBudgetV1 | undefined
    const ancestors = findBudgetCeilingAncestors([...this.tasks.values()], task.taskId)
    if (ancestors.length > 0) {
      const nearest = ancestors[0]!
      const jobs = this.resolveJobs(runtime)
      const subtreeBudget = computeSubtreeBudget(jobs, nearest.subtreeIds)
      const line = subtreeBudget.lines.find((l) => l.unit === nearest.budgetCeiling.unit)
      const committed = line?.committed ?? 0
      const spent = line?.spent ?? 0
      const pending = line?.pending ?? 0
      remainingBudget = {
        unit: nearest.budgetCeiling.unit,
        ceiling: nearest.budgetCeiling.amount,
        committed,
        spent,
        remaining: Math.max(0, Number((nearest.budgetCeiling.amount - (committed + spent + pending)).toFixed(6))),
      }
    }

    const now = new Date().toISOString()
    const handoffBrief: HandoffBriefV1 = {
      schema: 'muweave.handoff-brief.v1',
      taskId: task.taskId,
      workspaceId: task.workspaceId,
      fromBotId,
      toBotId: toBot.botId,
      summary,
      completedCheckpoints,
      refs,
      openQuestions,
      ...(remainingBudget ? { remainingBudget } : {}),
      createdAt: now,
    }

    task.assignedBy = { botId: fromBotId }
    task.assignedTo = { botId: toBot.botId }
    if (task.status === 'proposed') task.status = 'assigned'
    task.attention = attention(task.status)
    task.routingLabel = routingLabelOfTaskStatus(task.status)
    task.handoffBrief = handoffBrief
    task.revision += 1
    task.updatedAt = now
    if (idempotencyKey) {
      this.handoffReceipts.set(this.key(task.workspaceId, idempotencyKey), {
        digest: handoffDigest,
        taskId: task.taskId,
        handoffBrief,
      })
    }
    this.persist()

    await this.events.append({
      event: 'task.handed_off',
      taskId: task.taskId,
      botId: toBot.botId,
      workspaceId: task.workspaceId,
      traceId: task.traceId,
      ref: toBot.botId,
      status: task.status,
      summary: sanitizeEventSummary(handoffBrief.summary),
    })

    return { task, handoffBrief }
  }

  private async trace(payload: Record<string, unknown>, runtime?: TaskRuntimeDeps): Promise<Record<string, unknown>> {
    this.sweepStaleTasks()
    const task = this.get(payload.taskId)
    const jobs: unknown[] = []
    for (const job of this.resolveJobs(runtime)) {
      if (job.requester?.taskId !== task.taskId && job.traceId !== task.traceId) continue
      jobs.push({
        jobId: job.jobId,
        capabilityId: job.capabilityId,
        status: job.status,
        ...(job.payloadDigest ? { payloadDigest: job.payloadDigest } : {}),
        ...(job.traceId ? { traceId: job.traceId } : {}),
        ...(job.errorCode ? { code: job.errorCode } : {}),
        slotCount: Array.isArray(job.slots) ? job.slots.length : 0,
      })
    }
    let events: unknown[] = []
    try {
      const evRes = await this.events.handle('event.list', { taskId: task.taskId, limit: 200 })
      if (evRes.ok) events = evRes.data.events
    } catch {
      events = []
    }
    return {
      task: {
        taskId: task.taskId,
        workspaceId: task.workspaceId,
        ...(task.parentTaskRef ? { parentTaskRef: task.parentTaskRef } : {}),
        rootTaskId: task.rootTaskId,
        status: task.status,
        attention: task.attention,
        routingLabel: task.routingLabel ?? routingLabelOfTaskStatus(task.status),
        payloadDigest: task.payloadDigest,
        traceId: task.traceId,
        depth: task.depth,
        revision: task.revision,
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
      },
      jobs,
      events,
    }
  }

  async handle(action: string, payload: Record<string, unknown>, generation = 0, runtime?: TaskRuntimeDeps): Promise<RpcEnvelope<unknown>> {
    if (this.disposed) return rpcFail(generation, 'muweave/disposed', 'Task ledger is disposed')
    try {
      switch (action) {
        case 'task.create':
          return rpcOk(generation, this.create(payload))
        case 'task.delegate':
          return rpcOk(generation, await this.delegate(payload))
        case 'task.list':
          return rpcOk(generation, this.list(payload))
        case 'task.get':
          this.sweepStaleTasks()
          return rpcOk(generation, { task: this.get(payload.taskId) })
        case 'task.cancel':
          return rpcOk(generation, await this.cancel(payload))
        case 'task.trace':
          return rpcOk(generation, await this.trace(payload, runtime))
        case 'task.reconcile':
          return rpcOk(generation, await this.reconcile(payload, runtime))
        case 'task.handoff':
          return rpcOk(generation, await this.handoff(payload, runtime))
        default:
          return rpcFail(generation, 'muweave/unknown_action', action + ' is not a task action')
      }
    } catch (error) {
      if (error instanceof LedgerError) return rpcFail(generation, error.code, error.message)
      this.log('bot_task.tasks_failed', { action, errorCode: 'TASK_LEDGER_FAILURE' })
      return rpcFail(generation, 'muweave/internal_error', 'Task ledger operation failed')
    }
  }

  dispose(): void {
    this.disposed = true
  }
}
