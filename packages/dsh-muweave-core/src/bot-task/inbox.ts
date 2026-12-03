import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { atomicWriteJson, containsHostPath, findPlaintextCredential, stripHostPaths } from '@yeisme/muweave-bundle'
import type { JobRecordV1 } from '../capability-protocol'
import type { GoClosureSnapshot } from '../go-kernel/types'
import { rpcFail, rpcOk, type RpcEnvelope } from '../protocol'
import { buildStudioDeepLink } from '../studio-link'
import type {
  BotRecordV1,
  BotTaskLogger,
  InboxCategory,
  InboxItemV1,
  InboxListResultV1,
  TaskRoutingLabel,
} from './protocol'
import type { BotRoster } from './roster'
import type { TaskLedger, TaskRuntimeDeps } from './tasks'

export interface InboxServiceDeps {
  pluginDataDir: string
  roster: BotRoster
  tasks: TaskLedger
  logger?: BotTaskLogger
  getJobs?: () => readonly JobRecordV1[]
  getGoClosureSnapshot?: (workspaceId?: string) => Promise<GoClosureSnapshot | null>
}

const SNOOZE_SCHEMA = 'muweave.inbox-snoozes.v1'
const VALID_LABELS = new Set<string>(['needs_approval', 'needs_info', 'needs_reconcile', 'auto_working', 'done', 'circuit_open'])
const VALID_CATEGORIES = new Set<string>(['approval', 'info', 'reconcile', 'circuit'])

interface StoredSnoozes {
  schema: typeof SNOOZE_SCHEMA
  snoozes: Record<string, string>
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

function parseIsoMs(raw: unknown): number | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined
  const ms = Date.parse(raw)
  return Number.isFinite(ms) ? ms : undefined
}

export class InboxService {
  private readonly snoozeFile: string
  private readonly snoozes = new Map<string, string>()

  constructor(private readonly deps: InboxServiceDeps) {
    this.snoozeFile = path.join(deps.pluginDataDir, 'inbox-snoozes.v1.json')
    this.loadSnoozes()
  }

  private loadSnoozes(): void {
    if (!existsSync(this.snoozeFile)) return
    try {
      const parsed = JSON.parse(readFileSync(this.snoozeFile, 'utf8')) as Partial<StoredSnoozes>
      if (parsed.schema !== SNOOZE_SCHEMA || !parsed.snoozes || typeof parsed.snoozes !== 'object') return
      for (const [itemId, until] of Object.entries(parsed.snoozes)) {
        if (typeof until === 'string' && parseIsoMs(until) !== undefined && !containsHostPath(itemId) && !findPlaintextCredential(itemId)) {
          this.snoozes.set(itemId, until)
        }
      }
    } catch {
      this.deps.logger?.('bot_task.inbox_snoozes_unreadable', { errorCode: 'INBOX_SNOOZES_UNREADABLE' })
    }
  }

  private async saveSnoozes(): Promise<void> {
    const body: StoredSnoozes = {
      schema: SNOOZE_SCHEMA,
      snoozes: Object.fromEntries(this.snoozes),
    }
    await atomicWriteJson(this.snoozeFile, body)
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

  async handle(action: string, payload: Record<string, unknown>, generation = 0, runtime?: TaskRuntimeDeps): Promise<RpcEnvelope<unknown>> {
    if (action !== 'inbox.list') {
      return rpcFail(generation, 'muweave/unknown_action', `${action} is not an inbox action`)
    }

    const workspaceId = typeof payload.workspaceId === 'string' && payload.workspaceId.trim() ? payload.workspaceId.trim() : undefined
    if (workspaceId && (containsHostPath(workspaceId) || findPlaintextCredential(workspaceId))) {
      return rpcFail(generation, 'muweave/invalid_workspace', 'Expected a valid workspace identifier')
    }

    const label = typeof payload.label === 'string' ? payload.label : undefined
    if (label !== undefined && !VALID_LABELS.has(label)) {
      return rpcFail(generation, 'muweave/invalid_payload', 'Unknown inbox label filter')
    }

    const category = typeof payload.category === 'string' ? payload.category : undefined
    if (category !== undefined && !VALID_CATEGORIES.has(category)) {
      return rpcFail(generation, 'muweave/invalid_payload', 'Unknown inbox category filter')
    }

    const nowMs = parseIsoMs(payload.now) ?? Date.now()

    const snoozeSpec =
      payload.snoozeItem && typeof payload.snoozeItem === 'object' && !Array.isArray(payload.snoozeItem)
        ? (payload.snoozeItem as { itemId?: unknown; snoozeUntil?: unknown })
        : typeof payload.itemId === 'string' && payload.snoozeUntil !== undefined
          ? { itemId: payload.itemId, snoozeUntil: payload.snoozeUntil }
          : undefined

    if (snoozeSpec) {
      if (
        typeof snoozeSpec.itemId !== 'string' ||
        !snoozeSpec.itemId.trim() ||
        containsHostPath(snoozeSpec.itemId) ||
        findPlaintextCredential(snoozeSpec.itemId)
      ) {
        return rpcFail(generation, 'muweave/invalid_payload', 'Invalid snooze itemId')
      }
      const itemId = snoozeSpec.itemId.trim()
      if (snoozeSpec.snoozeUntil === null || snoozeSpec.snoozeUntil === '') {
        this.snoozes.delete(itemId)
        await this.saveSnoozes()
      } else {
        const untilMs = parseIsoMs(snoozeSpec.snoozeUntil)
        if (untilMs === undefined) {
          return rpcFail(generation, 'muweave/invalid_payload', 'snoozeUntil must be an ISO timestamp or null')
        }
        this.snoozes.set(itemId, new Date(untilMs).toISOString())
        await this.saveSnoozes()
      }
    }

    // Sweep stale tasks using the same reference clock before aggregating.
    this.deps.tasks.sweepStaleTasks(nowMs)
    const tasks = this.deps.tasks.snapshotTasks(workspaceId)
    const jobs = (runtime?.getJobs?.() ?? this.deps.getJobs?.() ?? this.readJobsFromDisk()).filter(
      (job) => !workspaceId || job.workspaceId === workspaceId,
    )

    const rosterRes = await this.deps.roster.handle('bot.roster', workspaceId ? { workspaceId } : {}, generation)
    const bots: BotRecordV1[] = rosterRes.ok ? ((rosterRes.data as { bots?: BotRecordV1[] }).bots ?? []) : []

    const rawItems: InboxItemV1[] = []
    const reconcileTaskIds = new Set<string>()

    // P1: waiting_approval jobs
    for (const job of jobs) {
      if (job.status !== 'waiting_approval') continue
      const amountLabel = job.estimate.amount !== undefined ? ` ${job.estimate.amount}` : ''
      rawItems.push({
        itemId: `job:${job.jobId}`,
        priority: 1,
        category: 'approval',
        label: 'needs_approval',
        kind: 'job_approval',
        workspaceId: job.workspaceId,
        title: redact(job.title || job.capabilityId),
        summary: redact(`${job.capabilityId} (${job.estimate.unit}${amountLabel})`),
        createdAt: job.createdAt,
        updatedAt: job.updatedAt,
        jobId: job.jobId,
        ...(job.requester?.taskId ? { taskId: job.requester.taskId } : {}),
        ...(job.requester?.botId ? { botId: job.requester.botId } : {}),
        capabilityId: job.capabilityId,
        ...(job.traceId ? { traceId: job.traceId } : {}),
        status: job.status,
        nextAction: 'approve',
      })
    }

    // P2: waiting_for_human tasks
    for (const task of tasks) {
      if (task.status !== 'waiting_for_human') continue
      rawItems.push({
        itemId: `task:${task.taskId}`,
        priority: 2,
        category: 'info',
        label: 'needs_info',
        kind: 'task_info',
        workspaceId: task.workspaceId,
        title: redact(task.goal),
        summary: redact(task.handoffBrief?.openQuestions?.[0] ?? task.goal),
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
        taskId: task.taskId,
        ...(task.assignedTo?.botId ? { botId: task.assignedTo.botId } : {}),
        traceId: task.traceId,
        revision: task.revision,
        status: task.status,
        nextAction: 'answer',
      })
    }

    // P3: orphaned/stale tasks + orphan reconcile_required jobs
    for (const task of tasks) {
      if (task.status !== 'orphaned' && task.status !== 'stale') continue
      reconcileTaskIds.add(task.taskId)
      rawItems.push({
        itemId: `task:${task.taskId}`,
        priority: 3,
        category: 'reconcile',
        label: 'needs_reconcile',
        kind: 'task_reconcile',
        workspaceId: task.workspaceId,
        title: redact(task.goal),
        summary: task.status === 'stale' ? 'Stale running task requires reconcile' : 'Orphaned task requires reconcile',
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
        taskId: task.taskId,
        ...(task.assignedTo?.botId ? { botId: task.assignedTo.botId } : {}),
        traceId: task.traceId,
        revision: task.revision,
        status: task.status,
        nextAction: 'reconcile',
      })
    }

    for (const job of jobs) {
      if (job.status !== 'reconcile_required') continue
      if (job.requester?.taskId && reconcileTaskIds.has(job.requester.taskId)) continue
      rawItems.push({
        itemId: `job:${job.jobId}`,
        priority: 3,
        category: 'reconcile',
        label: 'needs_reconcile',
        kind: 'job_reconcile',
        workspaceId: job.workspaceId,
        title: redact(job.title || job.capabilityId),
        summary: redact(`${job.capabilityId} requires owner status reconcile`),
        createdAt: job.createdAt,
        updatedAt: job.updatedAt,
        jobId: job.jobId,
        ...(job.requester?.taskId ? { taskId: job.requester.taskId } : {}),
        ...(job.requester?.botId ? { botId: job.requester.botId } : {}),
        capabilityId: job.capabilityId,
        ...(job.traceId ? { traceId: job.traceId } : {}),
        status: job.status,
        nextAction: 'reconcile',
      })
    }

    // P4: circuit_open bots
    for (const bot of bots) {
      if (bot.state !== 'circuit_open') continue
      const ts = bot.circuitOpenedAt ?? bot.lastFailureAt ?? new Date(nowMs).toISOString()
      rawItems.push({
        itemId: `bot:${bot.botId}`,
        priority: 4,
        category: 'circuit',
        label: 'needs_reconcile',
        kind: 'bot_circuit',
        workspaceId: workspaceId ?? bot.workspaceScopes[0] ?? '*',
        title: bot.botId,
        summary: bot.lastFailureCode ? `Circuit open (${bot.lastFailureCode})` : 'Circuit open after repeated failures',
        createdAt: ts,
        updatedAt: ts,
        botId: bot.botId,
        revision: bot.revision,
        status: bot.state,
        nextAction: 'reset_circuit',
      })
    }

    // Read-only live Go kernel gates (Gate 1 bible lock, Gate 2 spend approval, Taste candidates)
    let goSnapshot: GoClosureSnapshot | null = null
    if (this.deps.getGoClosureSnapshot) {
      try {
        goSnapshot = await this.deps.getGoClosureSnapshot(workspaceId)
      } catch {
        goSnapshot = null
      }
    }
    const nowIso = new Date(nowMs).toISOString()
    if (goSnapshot?.available && goSnapshot.project) {
      const wsScope = workspaceId ?? goSnapshot.project.project_id
      if (goSnapshot.activeGates.includes('waiting_bible_lock')) {
        const studioUrl = buildStudioDeepLink({
          baseUrl: goSnapshot.studioBaseUrl,
          app: 'canvas',
          focus: goSnapshot.unlockedBibleRefs.slice(0, 5),
          view: 'bible',
        })
        rawItems.push({
          itemId: 'go:gate:bible',
          priority: 1,
          category: 'approval',
          label: 'needs_approval',
          kind: 'go_gate_bible',
          workspaceId: wsScope,
          title: redact(`硬闸 1 · 锁定剧集圣经 (${goSnapshot.bibleLocked}/${goSnapshot.bibleTotal})`),
          summary: redact(`《${goSnapshot.project.title}》需先锁定全部剧集圣经条目后才能推进生成`),
          createdAt: goSnapshot.project.updated_at ?? nowIso,
          updatedAt: goSnapshot.project.updated_at ?? nowIso,
          status: 'waiting_bible_lock',
          nextAction: 'open_studio',
          source: 'go-kernel',
          gateCode: 'waiting_bible_lock',
          ...(studioUrl ? { studioUrl } : {}),
        })
      }

      for (const approval of goSnapshot.pendingApprovals) {
        const amountYuan = (approval.estimated_minor / 100).toFixed(2)
        const currency = goSnapshot.spendLedger?.currency ?? 'CNY'
        const studioUrl = buildStudioDeepLink({
          baseUrl: goSnapshot.studioBaseUrl,
          app: 'storyboard',
          focus: approval.shot_ids.slice(0, 5),
          view: 'cost',
        })
        rawItems.push({
          itemId: `go:spend:${approval.approval_id}`,
          priority: 1,
          category: 'approval',
          label: 'needs_approval',
          kind: 'go_gate_spend',
          workspaceId: wsScope,
          title: redact(`硬闸 2 · 批复费用 (${amountYuan} ${currency})`),
          summary: redact(`第 ${approval.episode_number ?? 1} 集 · 涉及 ${approval.shot_ids.length} 个镜头`),
          createdAt: approval.created_at ?? nowIso,
          updatedAt: approval.created_at ?? nowIso,
          status: 'waiting_spend_approval',
          nextAction: 'approve',
          source: 'go-kernel',
          gateCode: 'waiting_spend_approval',
          approvalId: approval.approval_id,
          estimatedMinor: approval.estimated_minor,
          shotCount: approval.shot_ids.length,
          ...(studioUrl ? { studioUrl } : {}),
        })
      }

      for (const rule of goSnapshot.candidateTasteRules) {
        const studioUrl = buildStudioDeepLink({
          baseUrl: goSnapshot.studioBaseUrl,
          app: 'storyboard',
        })
        rawItems.push({
          itemId: `go:taste:${rule.id}`,
          priority: 2,
          category: 'info',
          label: 'needs_info',
          kind: 'go_taste_candidate',
          workspaceId: wsScope,
          title: redact(`候选品味规则 · ${rule.domain}`),
          summary: redact(rule.summary),
          createdAt: rule.created_at ?? nowIso,
          updatedAt: rule.created_at ?? nowIso,
          status: 'candidate',
          nextAction: 'toggle_taste',
          source: 'go-kernel',
          tasteRuleId: rule.id,
          ...(rule.source_tag ? { sourceTag: redact(rule.source_tag) } : {}),
          ...(studioUrl ? { studioUrl } : {}),
        })
      }
    }

    const includeSnoozed = payload.includeSnoozed === true
    let snoozedCount = 0
    const activeItems: InboxItemV1[] = []

    for (const item of rawItems) {
      const snoozeUntil = this.snoozes.get(item.itemId)
      const enriched: InboxItemV1 = snoozeUntil ? { ...item, snoozeUntil } : item
      const isSnoozed = snoozeUntil !== undefined && (parseIsoMs(snoozeUntil) ?? 0) > nowMs
      if (isSnoozed) {
        snoozedCount += 1
        if (!includeSnoozed) continue
      }
      activeItems.push(enriched)
    }

    const counts = {
      total: activeItems.length,
      approval: activeItems.filter((item) => item.category === 'approval').length,
      info: activeItems.filter((item) => item.category === 'info').length,
      reconcile: activeItems.filter((item) => item.category === 'reconcile').length,
      circuit: activeItems.filter((item) => item.category === 'circuit').length,
      snoozed: snoozedCount,
    }

    const filtered = activeItems
      .filter((item) => {
        if (label === 'circuit_open') return item.category === 'circuit'
        if (label !== undefined) return item.label === (label as TaskRoutingLabel)
        return true
      })
      .filter((item) => category === undefined || item.category === (category as InboxCategory))
      .sort((a, b) => a.priority - b.priority || b.updatedAt.localeCompare(a.updatedAt) || a.itemId.localeCompare(b.itemId))

    const result: InboxListResultV1 = {
      schema: 'muweave.inbox.v1',
      items: filtered,
      counts,
      ...(goSnapshot
        ? {
            goKernel: {
              status: goSnapshot.status,
              studioBaseUrl: goSnapshot.studioBaseUrl,
              ...(goSnapshot.workspaceProjectId ? { workspaceProjectId: goSnapshot.workspaceProjectId } : {}),
              ...(goSnapshot.projectMatch ? { projectMatch: goSnapshot.projectMatch } : {}),
              ...(goSnapshot.project
                ? {
                    projectId: goSnapshot.project.project_id,
                    stage: goSnapshot.project.stage,
                    projectTitle: redact(goSnapshot.project.title),
                    bibleLocked: goSnapshot.bibleLocked,
                    bibleTotal: goSnapshot.bibleTotal,
                    activeTasteRuleCount: goSnapshot.activeTasteRules.length,
                    candidateTasteRuleCount: goSnapshot.candidateTasteRules.length,
                  }
                : {}),
              ...(goSnapshot.spendLedger
                ? {
                    estimatedMinor: goSnapshot.spendLedger.estimated_minor,
                    confirmedMinor: goSnapshot.spendLedger.confirmed_minor,
                    remainingMinor: goSnapshot.spendLedger.remaining_minor,
                    currency: goSnapshot.spendLedger.currency,
                  }
                : {}),
              ...(goSnapshot.reason ? { reason: redact(goSnapshot.reason) } : {}),
            },
          }
        : {}),
    }
    return rpcOk(generation, result)
  }

  dispose(): void {}
}
