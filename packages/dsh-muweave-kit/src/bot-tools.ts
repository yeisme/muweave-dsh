import { z } from 'zod'

const RPC_PATH = '/api/muweave-dsh/rpc'

type RpcEnvelope = {
  ok: boolean
  data?: unknown
  error?: { code?: string; message?: string }
}

type ToolContext = {
  sessionRef?: string
  session_ref?: string
  session?: { ref?: string; sessionRef?: string }
  fetch?: typeof fetch
}

export type BotToolDefinition = Record<string, unknown> & {
  name: string
  execute: (args: unknown, context?: ToolContext) => Promise<unknown>
}

const rosterInput = z.object({ workspaceId: z.string().trim().min(1) }).strict()
const delegateInput = z.object({
  workspaceId: z.string().trim().min(1),
  goal: z.string().trim().min(1).max(2000),
  assignedToBotId: z.string().trim().min(1),
  parentTaskRef: z.string().trim().min(1).optional(),
  idempotencyKey: z.string().trim().min(1),
  deadline: z.string().trim().min(1).optional(),
}).strict()
const taskInput = z.object({ taskId: z.string().trim().min(1) }).strict()
const snapshotInput = z.object({
  workspaceId: z.string().trim().min(1).optional(),
  view: z.enum(['production', 'canvas', 'assets', 'drama', 'charts']),
  episodeRef: z.string().trim().min(1).optional(),
  maxChars: z.number().int().min(128).max(32000).optional(),
}).strict()
const batchQueryInput = z.object({
  workspaceId: z.string().trim().min(1).optional(),
  calls: z.array(z.object({
    id: z.string().trim().min(1).optional(),
    action: z.string().trim().min(1),
    payload: z.record(z.string(), z.unknown()).optional(),
  }).strict()).min(1),
}).strict()
const handoffInput = z.object({
  taskId: z.string().trim().min(1),
  workspaceId: z.string().trim().min(1).optional(),
  fromBotId: z.string().trim().min(1).optional(),
  toBotId: z.string().trim().min(1),
  summary: z.string().trim().min(1).max(1000),
  completedCheckpoints: z.array(z.string().trim().min(1)).max(20).optional(),
  refs: z.array(z.string().trim().min(1)).max(32).optional(),
  openQuestions: z.array(z.string().trim().min(1)).max(20).optional(),
  requiredCapabilities: z.array(z.string().trim().min(1)).max(32).optional(),
  idempotencyKey: z.string().trim().min(1).optional(),
  expectedRevision: z.number().int().nonnegative().optional(),
}).strict()
const memoryReadInput = z.object({
  scope: z.enum(['memory', 'learnings', 'both']),
  tier: z.enum(['studio_prefs', 'project_memory', 'episode_notes']).optional(),
  workspaceId: z.string().trim().min(1).optional(),
  scopeId: z.string().trim().min(1).optional(),
  episodeRef: z.string().trim().min(1).optional(),
  domain: z.string().trim().min(1).optional(),
  query: z.string().trim().min(1).optional(),
  limit: z.number().int().min(1).max(200).optional(),
}).strict()

const BATCH_ALLOWLIST = new Set([
  'agent.snapshot', 'guided.status', 'charts.projection', 'impact.preview',
  'bundle.elements.list', 'bundle.refs.resolve', 'task.list', 'bot.roster',
  'inbox.list', 'memory.list', 'learnings.list',
  'closure.status', 'closure.projects.list', 'closure.assistant.capabilities', 'go.mcp.list',
])

const jsonSchema = (properties: Record<string, unknown>, required: string[]) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})

function pathSafe(value: string): string {
  return value
    .replace(/(?<![A-Za-z0-9._-])\/(?:home|Users|root|var|tmp|etc|opt|private|mnt|srv|proc)\/[^\s"'<>]+/g, '[path-redacted]')
    .replace(/\b[A-Za-z]:\\[^\s"'<>]+/g, '[path-redacted]')
}

function safeString(value: unknown): string {
  return pathSafe(typeof value === 'string' ? value : JSON.stringify(value) ?? '')
    .replace(/\b(?:sk|ghp|aig_live)_[A-Za-z0-9_-]{8,}/g, '[credential-redacted]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, '[credential-redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]{8,}=*/gi, '[credential-redacted]')
}

function redactDeep(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[depth-truncated]'
  if (typeof value === 'string') return safeString(value)
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value
  if (Array.isArray(value)) return value.map((item) => redactDeep(item, depth + 1))
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const lower = k.toLowerCase()
      if (lower === 'promptexcerpt' || lower === 'prompt_excerpt' || lower === 'rawprompt' || lower === 'raw_prompt') continue
      out[k] = redactDeep(v, depth + 1)
    }
    return out
  }
  return undefined
}

function ref(value: unknown, fallback = 'unknown'): string {
  return typeof value === 'string' && value.length > 0 ? safeString(value) : fallback
}

function failure(response: RpcEnvelope, fallback = 'RPC request failed'): Record<string, unknown> {
  return { ok: false, code: response.error?.code ?? 'MUWEAVE_RPC_FAILED', summary: safeString(response.error?.message ?? fallback), counts: {} }
}

async function rpc(action: string, payload: Record<string, unknown>, context?: ToolContext): Promise<RpcEnvelope> {
  const fetcher = context?.fetch ?? globalThis.fetch
  if (typeof fetcher !== 'function') return { ok: false, error: { code: 'MUWEAVE_RPC_UNAVAILABLE', message: 'RPC transport is unavailable' } }
  try {
    const response = await fetcher(RPC_PATH, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, payload }),
    })
    return await response.json() as RpcEnvelope
  } catch {
    return { ok: false, error: { code: 'MUWEAVE_RPC_UNAVAILABLE', message: 'RPC transport is unavailable' } }
  }
}

function sessionRef(context?: ToolContext): string | undefined {
  return context?.sessionRef ?? context?.session_ref ?? context?.session?.sessionRef ?? context?.session?.ref
}

function taskProjection(data: unknown): Record<string, unknown> {
  const task = (data && typeof data === 'object' && 'task' in data ? (data as { task?: unknown }).task : data)
  const record = task && typeof task === 'object' ? task as Record<string, unknown> : {}
  return {
    taskRef: ref(record.taskId ?? record.taskRef),
    status: ref(record.status, 'unknown'),
    summary: safeString(record.summary ?? record.attention ?? ''),
    counts: {
      depth: typeof record.depth === 'number' ? record.depth : 0,
      revision: typeof record.revision === 'number' ? record.revision : 0,
    },
  }
}

function traceProjection(data: unknown): Record<string, unknown> {
  const record = data && typeof data === 'object' ? data as Record<string, unknown> : {}
  const taskProjectionValue = taskProjection({ task: record.task })
  const jobs = Array.isArray(record.jobs) ? record.jobs : []
  const events = Array.isArray(record.events) ? record.events : []
  return {
    ...taskProjectionValue,
    summary: safeString(record.summary ?? taskProjectionValue.summary),
    counts: { jobs: jobs.length, events: events.length },
  }
}

export function createBotToolDefinitions(): BotToolDefinition[] {
  return [
    {
      name: 'muweave_bot_roster',
      description: 'List the bots available in a workspace with compact capability summaries.',
      parameters: jsonSchema({ workspaceId: { type: 'string' } }, ['workspaceId']),
      inputSchema: rosterInput,
      output: {
        schema: {
          type: 'object',
          properties: {
            ok: { type: 'boolean' },
            bots: { type: 'array' },
            counts: { type: 'object' },
          },
          required: ['ok', 'bots', 'counts'],
          additionalProperties: false,
        },
        render(value: unknown) { return JSON.stringify(value) },
      },
      isConcurrencySafe() { return true },
      async execute(rawArgs: unknown, context?: ToolContext) {
        const args = rosterInput.parse(rawArgs)
        const response = await rpc('bot.roster', args, context)
        if (!response.ok) return failure(response)
        const bots = response.data && typeof response.data === 'object' && Array.isArray((response.data as { bots?: unknown[] }).bots)
          ? (response.data as { bots: unknown[] }).bots : []
        return {
          ok: true,
          bots: bots.map((raw) => {
            const bot = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
            const grants = Array.isArray(bot.capabilityGrants) ? bot.capabilityGrants.filter((item): item is string => typeof item === 'string').map(safeString) : []
            return { botId: ref(bot.botId), role: ref(bot.role, 'unknown'), state: ref(bot.state, 'unknown'), capabilities: grants.slice(0, 32), capabilityCount: grants.length }
          }),
          counts: { bots: bots.length },
        }
      },
    },
    {
      name: 'muweave_task_delegate',
      description: 'Delegate one bounded task from the currently bound manager bot to a worker bot.',
      parameters: jsonSchema({
        workspaceId: { type: 'string' }, goal: { type: 'string' }, assignedToBotId: { type: 'string' },
        parentTaskRef: { type: 'string' }, idempotencyKey: { type: 'string' }, deadline: { type: 'string' },
      }, ['workspaceId', 'goal', 'assignedToBotId', 'idempotencyKey']),
      inputSchema: delegateInput,
      output: {
        schema: {
          type: 'object',
          properties: {
            ok: { type: 'boolean' }, taskRef: { type: 'string' }, status: { type: 'string' },
            summary: { type: 'string' }, counts: { type: 'object' }, code: { type: 'string' },
          },
          required: ['ok', 'counts'],
          additionalProperties: false,
        },
        render(value: unknown) { return JSON.stringify(value) },
      },
      async execute(rawArgs: unknown, context?: ToolContext) {
        const args = delegateInput.parse(rawArgs)
        const boundSession = sessionRef(context)
        if (!boundSession) return { ok: false, code: 'BOT_DELEGATION_FORBIDDEN', summary: 'A bound manager session is required', counts: {} }
        const session = await rpc('bot.session.get', { sessionRef: boundSession, workspaceId: args.workspaceId }, context)
        const sessionData = session.data && typeof session.data === 'object' ? session.data as Record<string, unknown> : {}
        const bot = sessionData.bot ?? (sessionData.session && typeof sessionData.session === 'object' ? (sessionData.session as Record<string, unknown>).bot : undefined) ?? sessionData
        const identity = bot && typeof bot === 'object' ? bot as Record<string, unknown> : {}
        if (!session.ok || identity.role !== 'manager' || identity.state === 'paused' || identity.state === 'retired' || typeof identity.botId !== 'string') {
          return { ok: false, code: 'BOT_DELEGATION_FORBIDDEN', summary: 'Only an active manager session can delegate', counts: {} }
        }
        const response = await rpc('task.delegate', {
          ...args, assignedBy: { botId: identity.botId, sessionId: boundSession },
        }, context)
        if (!response.ok) return failure(response)
        return { ok: true, ...taskProjection(response.data) }
      },
    },
    {
      name: 'muweave_task_status',
      description: 'Read one task status and its compact, redacted summary.',
      parameters: jsonSchema({ taskId: { type: 'string' } }, ['taskId']),
      inputSchema: taskInput,
      output: {
        schema: {
          type: 'object',
          properties: {
            ok: { type: 'boolean' }, taskRef: { type: 'string' }, status: { type: 'string' },
            summary: { type: 'string' }, counts: { type: 'object' }, code: { type: 'string' },
          },
          required: ['ok', 'counts'],
          additionalProperties: false,
        },
        render(value: unknown) { return JSON.stringify(value) },
      },
      isConcurrencySafe() { return true },
      async execute(rawArgs: unknown, context?: ToolContext) {
        const args = taskInput.parse(rawArgs)
        const response = await rpc('task.get', args, context)
        if (!response.ok) return failure(response)
        return { ok: true, ...taskProjection(response.data) }
      },
    },
    {
      name: 'muweave_task_trace',
      description: 'Read a task to job to event trace as redacted references and counts.',
      parameters: jsonSchema({ taskId: { type: 'string' } }, ['taskId']),
      inputSchema: taskInput,
      output: {
        schema: {
          type: 'object',
          properties: {
            ok: { type: 'boolean' }, taskRef: { type: 'string' }, status: { type: 'string' },
            summary: { type: 'string' }, counts: { type: 'object' }, code: { type: 'string' },
          },
          required: ['ok', 'counts'],
          additionalProperties: false,
        },
        render(value: unknown) { return JSON.stringify(value) },
      },
      isConcurrencySafe() { return true },
      async execute(rawArgs: unknown, context?: ToolContext) {
        const args = taskInput.parse(rawArgs)
        const response = await rpc('task.trace', args, context)
        if (!response.ok) return failure(response)
        return { ok: true, ...traceProjection(response.data) }
      },
    },
    {
      name: 'muweave_workspace_snapshot',
      description: 'Read a compact semantic workspace snapshot with deterministic @1..@N references (zero writes).',
      parameters: jsonSchema({
        workspaceId: { type: 'string' },
        view: { type: 'string', enum: ['production', 'canvas', 'assets', 'drama', 'charts'] },
        episodeRef: { type: 'string' },
        maxChars: { type: 'integer' },
      }, ['view']),
      inputSchema: snapshotInput,
      output: {
        schema: {
          type: 'object',
          properties: {
            ok: { type: 'boolean' }, view: { type: 'string' }, outline: { type: 'string' },
            refs: { type: 'object' }, counts: { type: 'object' }, truncated: { type: 'boolean' },
            code: { type: 'string' }, summary: { type: 'string' },
          },
          required: ['ok', 'counts'],
          additionalProperties: false,
        },
        render(value: unknown) { return JSON.stringify(value) },
      },
      isConcurrencySafe() { return true },
      async execute(rawArgs: unknown, context?: ToolContext) {
        const args = snapshotInput.parse(rawArgs)
        const response = await rpc('agent.snapshot', args, context)
        if (!response.ok) return failure(response)
        const data = (response.data && typeof response.data === 'object' ? response.data : {}) as Record<string, unknown>
        const refsObj = (data.refs && typeof data.refs === 'object' ? redactDeep(data.refs) : {}) as Record<string, unknown>
        const countsObj = (data.counts && typeof data.counts === 'object' ? redactDeep(data.counts) : {}) as Record<string, unknown>
        return {
          ok: true,
          view: ref(data.view, args.view),
          outline: safeString(data.outline ?? ''),
          refs: refsObj,
          counts: countsObj,
          truncated: Boolean(data.truncated),
        }
      },
    },
    {
      name: 'muweave_batch_query',
      description: 'Run up to 8 allowlisted read-only RPC queries declaratively (zero JS eval).',
      parameters: jsonSchema({
        workspaceId: { type: 'string' },
        calls: {
          type: 'array',
          items: {
            type: 'object',
            properties: { id: { type: 'string' }, action: { type: 'string' }, payload: { type: 'object' } },
            required: ['action'],
          },
        },
      }, ['calls']),
      inputSchema: batchQueryInput,
      output: {
        schema: {
          type: 'object',
          properties: {
            ok: { type: 'boolean' }, results: { type: 'array' },
            counts: { type: 'object' }, code: { type: 'string' }, summary: { type: 'string' },
          },
          required: ['ok', 'counts'],
          additionalProperties: false,
        },
        render(value: unknown) { return JSON.stringify(value) },
      },
      isConcurrencySafe() { return true },
      async execute(rawArgs: unknown, context?: ToolContext) {
        const args = batchQueryInput.parse(rawArgs)
        if (args.calls.length > 8) {
          return { ok: false, code: 'muweave/batch_limit_exceeded', summary: 'At most 8 batch calls are allowed', counts: {} }
        }
        for (const call of args.calls) {
          if (!BATCH_ALLOWLIST.has(call.action)) {
            return { ok: false, code: 'muweave/batch_action_not_allowlisted', summary: `Disallowed batch action: ${safeString(call.action)}`, counts: {} }
          }
        }
        const response = await rpc('agent.batch_query', args, context)
        if (!response.ok) return failure(response)
        const data = (response.data && typeof response.data === 'object' ? response.data : {}) as Record<string, unknown>
        const results = Array.isArray(data.results) ? (redactDeep(data.results) as unknown[]) : []
        return {
          ok: true,
          results,
          counts: {
            succeeded: typeof data.succeededCount === 'number' ? data.succeededCount : results.length,
            failed: typeof data.failedCount === 'number' ? data.failedCount : 0,
          },
        }
      },
    },
    {
      name: 'muweave_task_handoff',
      description: 'Hand off an orchestration task to another bot with a structured, redacted HandoffBriefV1.',
      parameters: jsonSchema({
        taskId: { type: 'string' }, workspaceId: { type: 'string' }, fromBotId: { type: 'string' },
        toBotId: { type: 'string' }, summary: { type: 'string' },
        completedCheckpoints: { type: 'array', items: { type: 'string' } },
        refs: { type: 'array', items: { type: 'string' } },
        openQuestions: { type: 'array', items: { type: 'string' } },
        requiredCapabilities: { type: 'array', items: { type: 'string' } },
        idempotencyKey: { type: 'string' }, expectedRevision: { type: 'integer' },
      }, ['taskId', 'toBotId', 'summary']),
      inputSchema: handoffInput,
      output: {
        schema: {
          type: 'object',
          properties: {
            ok: { type: 'boolean' }, taskRef: { type: 'string' }, status: { type: 'string' },
            handoffBrief: { type: 'object' }, summary: { type: 'string' },
            counts: { type: 'object' }, code: { type: 'string' },
          },
          required: ['ok', 'counts'],
          additionalProperties: false,
        },
        render(value: unknown) { return JSON.stringify(value) },
      },
      async execute(rawArgs: unknown, context?: ToolContext) {
        const args = handoffInput.parse(rawArgs)
        const response = await rpc('task.handoff', args, context)
        if (!response.ok) return failure(response)
        const data = (response.data && typeof response.data === 'object' ? response.data : {}) as Record<string, unknown>
        const brief = data.handoffBrief && typeof data.handoffBrief === 'object' ? redactDeep(data.handoffBrief) as Record<string, unknown> : undefined
        const taskProj = taskProjection(data)
        return {
          ok: true,
          ...taskProj,
          ...(brief ? { handoffBrief: brief } : {}),
        }
      },
    },
    {
      name: 'muweave_memory_read',
      description: 'Read sanitized 3-tier creator memory and/or user-confirmed distilled workflow learnings.',
      parameters: jsonSchema({
        scope: { type: 'string', enum: ['memory', 'learnings', 'both'] },
        tier: { type: 'string', enum: ['studio_prefs', 'project_memory', 'episode_notes'] },
        workspaceId: { type: 'string' }, scopeId: { type: 'string' }, episodeRef: { type: 'string' },
        domain: { type: 'string' }, query: { type: 'string' }, limit: { type: 'integer' },
      }, ['scope']),
      inputSchema: memoryReadInput,
      output: {
        schema: {
          type: 'object',
          properties: {
            ok: { type: 'boolean' }, entries: { type: 'array' }, learnings: { type: 'array' },
            counts: { type: 'object' }, code: { type: 'string' }, summary: { type: 'string' },
          },
          required: ['ok', 'counts'],
          additionalProperties: false,
        },
        render(value: unknown) { return JSON.stringify(value) },
      },
      isConcurrencySafe() { return true },
      async execute(rawArgs: unknown, context?: ToolContext) {
        const args = memoryReadInput.parse(rawArgs)
        let entries: unknown[] = []
        let learnings: unknown[] = []
        if (args.scope === 'memory' || args.scope === 'both') {
          const memRes = await rpc('memory.list', args, context)
          if (!memRes.ok) return failure(memRes)
          const raw = memRes.data && typeof memRes.data === 'object' ? (memRes.data as { entries?: unknown[] }).entries : []
          entries = Array.isArray(raw) ? (redactDeep(raw) as unknown[]) : []
        }
        if (args.scope === 'learnings' || args.scope === 'both') {
          const learnRes = await rpc('learnings.list', args, context)
          if (!learnRes.ok) return failure(learnRes)
          const raw = learnRes.data && typeof learnRes.data === 'object' ? (learnRes.data as { learnings?: unknown[] }).learnings : []
          learnings = Array.isArray(raw) ? (redactDeep(raw) as unknown[]) : []
        }
        return {
          ok: true,
          ...(args.scope !== 'learnings' ? { entries } : {}),
          ...(args.scope !== 'memory' ? { learnings } : {}),
          counts: { entries: entries.length, learnings: learnings.length },
        }
      },
    },
  ]
}

export function registerBotTools(
  toolsSvc: { register(def: Record<string, unknown>): () => void },
  effect?: (fn: () => () => void, label?: string) => void,
): void {
  for (const tool of createBotToolDefinitions()) {
    const dispose = toolsSvc.register(tool)
    effect?.(() => dispose, `muweave-kit: tool ${tool.name}`)
  }
}
