import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { atomicWriteJson, containsHostPath, findPlaintextCredential } from '@yeisme/muweave-bundle'
import { rpcFail, rpcOk, type RpcEnvelope } from '../protocol'
import type { BotRecordV1, BotState, BotTaskLogger } from './protocol'

export interface BotRosterDeps {
  /** Absolute path of the plugin data directory. Ledgers live here, never in .muweave/. */
  pluginDataDir: string
  logger?: BotTaskLogger
}

const ref = z
  .string()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,255}$/)
  .refine((value) => !findPlaintextCredential(value) && !containsHostPath(value))
const revision = z.int().positive()
const isoTimestamp = z.string().refine((value) => {
  const ms = Date.parse(value)
  return Number.isFinite(ms) && new Date(ms).toISOString() === value
})

const BOT_STATES = ['active', 'paused', 'read_only', 'circuit_open', 'retired'] as const

const botRecord = z.object({
  botId: ref,
  role: z.enum(['manager', 'worker']),
  presetRef: ref,
  capabilityGrants: z.array(ref),
  ownerScopes: z.array(ref),
  workspaceScopes: z.array(z.union([ref, z.literal('*')])),
  budgetEnvelope: z.object({
    unit: z.enum(['none', 'usd', 'credits']),
    amount: z.number().nonnegative().optional(),
  }),
  parentBotId: ref.optional(),
  sessionRef: ref.optional(),
  state: z.enum(BOT_STATES),
  revision,
  consecutiveFailures: z.number().int().nonnegative().optional(),
  circuitOpenedAt: isoTimestamp.optional(),
  lastFailureCode: ref.optional(),
  lastFailureAt: isoTimestamp.optional(),
})

const pauseReceipt = z.object({
  digest: z.hash('sha256'),
  state: z.enum(['active', 'paused']),
  revision,
})

const upsertReceipt = z.object({
  digest: z.hash('sha256'),
  botId: ref,
  created: z.boolean(),
  revision,
})

const ledgerSchema = z.object({
  schema: z.literal('muweave.bots.v1'),
  bots: z
    .array(botRecord)
    .max(7)
    .refine(
      (bots) =>
        bots.filter((bot) => bot.role === 'manager').length === 1 &&
        bots.filter((bot) => bot.role === 'worker').length <= 6 &&
        new Set(bots.map((bot) => bot.botId)).size === bots.length,
    ),
  pauses: z.record(z.hash('sha256'), pauseReceipt).default({}),
  upserts: z.record(z.hash('sha256'), upsertReceipt).default({}),
})
type Ledger = z.infer<typeof ledgerSchema>

const manager: BotRecordV1 = {
  botId: 'muweave-manager',
  role: 'manager',
  presetRef: 'muweave-creator',
  capabilityGrants: [],
  ownerScopes: [],
  workspaceScopes: ['*'],
  budgetEnvelope: { unit: 'none' },
  state: 'active',
  revision: 1,
}

const pauseParams = z.object({
  paused: z.boolean().optional(),
  expectedRevision: revision.optional(),
  idempotencyKey: z.string().trim().min(1).optional(),
})

const upsertParams = z.object({
  botId: ref,
  role: z.enum(['manager', 'worker']),
  presetRef: ref,
  capabilityGrants: z.array(ref),
  ownerScopes: z.array(ref).default([]),
  workspaceScopes: z.array(z.union([ref, z.literal('*')])).min(1),
  budgetEnvelope: z
    .object({
      unit: z.enum(['none', 'usd', 'credits']),
      amount: z.number().finite().nonnegative().optional(),
    })
    .default({ unit: 'none' }),
  parentBotId: ref.optional(),
  sessionRef: ref.optional(),
  state: z.enum(['active', 'paused', 'read_only', 'retired']).optional(),
  expectedRevision: z.number().int().nonnegative().optional(),
  idempotencyKey: z.string().trim().min(1).optional(),
})

const circuitParams = z.object({
  botId: ref,
  action: z.enum(['record_failure', 'record_success', 'open', 'reset']).optional(),
  reset: z.boolean().optional(),
  errorCode: ref.optional(),
  threshold: z.number().int().min(1).max(100).default(3),
  expectedRevision: revision.optional(),
  targetState: z.enum(['active', 'paused', 'read_only']).default('active'),
})

const DEFAULT_CIRCUIT_THRESHOLD = 3
const FORBIDDEN_GRANTS = new Set(['job.approve', 'closure.spend.approve', '*'])

function digest(values: unknown[]): string {
  return createHash('sha256').update(JSON.stringify(values)).digest('hex')
}

function dedupe(items: readonly string[]): string[] {
  return [...new Set(items)]
}

function clearCircuitFields(bot: BotRecordV1): void {
  delete bot.consecutiveFailures
  delete bot.circuitOpenedAt
  delete bot.lastFailureCode
  delete bot.lastFailureAt
}

// Host services sharing a data directory must check revisions and publish their writes in order.
const transactions = new Map<string, Promise<RpcEnvelope<unknown>>>()

export class BotRoster {
  private readonly file: string

  constructor(private readonly deps: BotRosterDeps) {
    this.file = path.resolve(deps.pluginDataDir, 'bots.v1.json')
  }

  private async load(): Promise<Ledger> {
    const empty: Ledger = { schema: 'muweave.bots.v1', bots: [], pauses: {}, upserts: {} }
    try {
      return ledgerSchema.parse(JSON.parse(await readFile(this.file, 'utf8')))
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        const initial: Ledger = { ...empty, bots: [manager] }
        try {
          await atomicWriteJson(this.file, initial)
          return initial
        } catch {
          this.deps.logger?.('bot_task.roster_load_failed', { errorCode: 'BOOTSTRAP_FAILED' })
        }
      } else {
        this.deps.logger?.('bot_task.roster_load_failed', { errorCode: 'ROSTER_UNREADABLE' })
      }
      return empty
    }
  }

  async handle(action: string, payload: Record<string, unknown>, generation = 0): Promise<RpcEnvelope<unknown>> {
    const previous = transactions.get(this.file) ?? Promise.resolve()
    const run = previous
      .then(() => this.dispatch(action, payload, generation))
      .catch(() => rpcFail(generation, 'muweave/roster_store_failed', 'Could not access the bot roster', { retryable: true }))
    transactions.set(this.file, run)
    try {
      return await run
    } finally {
      if (transactions.get(this.file) === run) transactions.delete(this.file)
    }
  }

  private async dispatch(action: string, payload: Record<string, unknown>, generation: number): Promise<RpcEnvelope<unknown>> {
    if (
      action !== 'bot.roster' &&
      action !== 'bot.get' &&
      action !== 'bot.pause' &&
      action !== 'bot.upsert' &&
      action !== 'bot.circuit'
    ) {
      return rpcFail(generation, 'muweave/unknown_action', 'Unknown bot action')
    }
    const workspace = ref.optional().safeParse(payload.workspaceId)
    if (!workspace.success) return rpcFail(generation, 'muweave/invalid_workspace', 'Expected a workspace identifier')

    const ledger = await this.load()
    // Without a workspace ID only globally scoped bots can be addressed.
    const bots = ledger.bots.filter(
      (bot) => bot.workspaceScopes.includes('*') || (workspace.data !== undefined && bot.workspaceScopes.includes(workspace.data)),
    )
    if (action === 'bot.roster') {
      const includeRetired = payload.includeRetired === true
      return rpcOk(generation, { bots: includeRetired ? bots : bots.filter((bot) => bot.state !== 'retired') })
    }

    if (action === 'bot.upsert') {
      return this.handleUpsert(ledger, workspace.data, payload, generation)
    }

    if (!ref.safeParse(payload.botId).success) return rpcFail(generation, 'muweave/invalid_bot', 'Expected a bot identifier')
    const bot = bots.find((item) => item.botId === payload.botId)
    if (!bot) return rpcFail(generation, 'BOT_NOT_FOUND', 'Bot not found in this workspace')
    if (action === 'bot.get') return rpcOk(generation, { bot })
    if (action === 'bot.circuit') return this.handleCircuit(ledger, bot, payload, generation)

    const params = pauseParams.safeParse(payload)
    if (!params.success) return rpcFail(generation, 'muweave/invalid_pause', 'Invalid pause request')
    const { paused, expectedRevision, idempotencyKey } = params.data
    const key = idempotencyKey && digest([workspace.data, idempotencyKey])
    const requestDigest = digest([bot.botId, paused, expectedRevision])
    if (key && ledger.pauses[key]) {
      const receipt = ledger.pauses[key]
      if (receipt.digest !== requestDigest) return rpcFail(generation, 'IDEMPOTENCY_CONFLICT', 'Key already used for another request')
      return rpcOk(generation, { bot: { ...bot, state: receipt.state, revision: receipt.revision } })
    }
    if (expectedRevision !== undefined && bot.revision !== expectedRevision) {
      return rpcFail(generation, 'muweave/revision_conflict', 'Bot revision changed', { details: { currentRevision: bot.revision } })
    }
    if (bot.state === 'retired') return rpcFail(generation, 'BOT_RETIRED', 'A retired bot cannot be paused or resumed')
    if (bot.state === 'circuit_open') {
      return rpcFail(generation, 'BOT_CIRCUIT_OPEN', 'Circuit is open; reset with bot.circuit and expectedRevision first')
    }

    const shouldPause = paused ?? (bot.state === 'active' || bot.state === 'read_only')
    const state: 'active' | 'paused' = shouldPause ? 'paused' : 'active'
    if (state === bot.state && !key) return rpcOk(generation, { bot })
    if (state !== bot.state) {
      if (!Number.isSafeInteger(bot.revision + 1)) return rpcFail(generation, 'muweave/revision_exhausted', 'Revision limit reached')
      bot.state = state
      bot.revision += 1
    }
    if (key) ledger.pauses[key] = { digest: requestDigest, state, revision: bot.revision }
    await atomicWriteJson(this.file, ledger)
    return rpcOk(generation, { bot })
  }

  private async handleUpsert(
    ledger: Ledger,
    workspaceId: string | undefined,
    payload: Record<string, unknown>,
    generation: number,
  ): Promise<RpcEnvelope<unknown>> {
    if (ledger.bots.length === 0) {
      return rpcFail(generation, 'muweave/roster_store_failed', 'Bot roster is unreadable or uninitialized')
    }
    const rawGrants = Array.isArray(payload.capabilityGrants) ? payload.capabilityGrants : undefined
    if (rawGrants?.some((grant) => typeof grant === 'string' && FORBIDDEN_GRANTS.has(grant.trim()))) {
      return rpcFail(generation, 'BOT_CAPABILITY_FORBIDDEN', 'Bots cannot be granted job.approve or wildcard privileges')
    }
    const candidatePayload = {
      ...payload,
      ...(payload.workspaceScopes === undefined && workspaceId !== undefined ? { workspaceScopes: [workspaceId] } : {}),
    }
    const parsed = upsertParams.safeParse(candidatePayload)
    if (!parsed.success) {
      return rpcFail(generation, 'muweave/invalid_bot_upsert', 'Invalid bot upsert parameters')
    }
    const input = parsed.data
    const grants = dedupe(input.capabilityGrants)
    const ownerScopes = dedupe(input.ownerScopes)
    const workspaceScopes = dedupe(input.workspaceScopes)
    if (input.role === 'worker' && grants.length === 0) {
      return rpcFail(generation, 'muweave/invalid_grants', 'Worker bots must declare at least one capability grant')
    }
    if (input.budgetEnvelope.unit === 'none' && input.budgetEnvelope.amount !== undefined) {
      return rpcFail(generation, 'muweave/invalid_budget_envelope', 'budgetEnvelope.amount is only valid for usd or credits')
    }
    if (input.budgetEnvelope.unit !== 'none' && input.budgetEnvelope.amount === undefined) {
      return rpcFail(generation, 'muweave/invalid_budget_envelope', 'budgetEnvelope.amount is required for usd or credits')
    }
    if (input.parentBotId !== undefined) {
      if (input.parentBotId === input.botId) {
        return rpcFail(generation, 'muweave/invalid_bot_upsert', 'A bot cannot be its own parent')
      }
      if (!ledger.bots.some((item) => item.botId === input.parentBotId && item.state !== 'retired')) {
        return rpcFail(generation, 'BOT_NOT_FOUND', 'Parent bot not found')
      }
    }

    const key = input.idempotencyKey && digest([workspaceId, input.idempotencyKey])
    const requestDigest = digest([
      input.botId,
      input.role,
      input.presetRef,
      grants,
      ownerScopes,
      workspaceScopes,
      input.budgetEnvelope,
      input.parentBotId ?? null,
      input.sessionRef ?? null,
      input.state ?? null,
      input.expectedRevision ?? null,
    ])
    if (key && ledger.upserts[key]) {
      const receipt = ledger.upserts[key]
      if (receipt.digest !== requestDigest) {
        return rpcFail(generation, 'IDEMPOTENCY_CONFLICT', 'Key already used for another upsert request')
      }
      const existingByReceipt = ledger.bots.find((item) => item.botId === receipt.botId)
      if (existingByReceipt) {
        return rpcOk(generation, { bot: existingByReceipt, created: receipt.created })
      }
    }

    const existing = ledger.bots.find((item) => item.botId === input.botId)
    if (existing) {
      if (workspaceId !== undefined && !existing.workspaceScopes.includes('*') && !existing.workspaceScopes.includes(workspaceId)) {
        return rpcFail(generation, 'BOT_NOT_FOUND', 'Bot not found in this workspace')
      }
      if (existing.state === 'retired') {
        return rpcFail(generation, 'BOT_RETIRED', 'A retired bot cannot be modified')
      }
      if (existing.role !== input.role) {
        return rpcFail(generation, 'BOT_ROSTER_LIMIT', 'Bot role cannot be changed once registered')
      }
      if (existing.role === 'manager' && input.state === 'retired') {
        return rpcFail(generation, 'BOT_ROSTER_LIMIT', 'The sole manager bot cannot be retired')
      }
      if (input.expectedRevision !== undefined && existing.revision !== input.expectedRevision) {
        return rpcFail(generation, 'muweave/revision_conflict', 'Bot revision changed', { details: { currentRevision: existing.revision } })
      }
      if (!Number.isSafeInteger(existing.revision + 1)) {
        return rpcFail(generation, 'muweave/revision_exhausted', 'Revision limit reached')
      }
      existing.presetRef = input.presetRef
      existing.capabilityGrants = grants
      existing.ownerScopes = ownerScopes
      existing.workspaceScopes = workspaceScopes
      existing.budgetEnvelope =
        input.budgetEnvelope.unit === 'none'
          ? { unit: 'none' }
          : { unit: input.budgetEnvelope.unit, amount: input.budgetEnvelope.amount }
      if (input.parentBotId !== undefined) existing.parentBotId = input.parentBotId
      if (input.sessionRef !== undefined) existing.sessionRef = input.sessionRef
      if (input.state !== undefined) {
        if (existing.state === 'circuit_open' && input.state !== 'retired') {
          return rpcFail(generation, 'BOT_CIRCUIT_OPEN', 'Use bot.circuit reset with expectedRevision to leave circuit_open')
        }
        existing.state = input.state
      }
      existing.revision += 1
      if (key) ledger.upserts[key] = { digest: requestDigest, botId: existing.botId, created: false, revision: existing.revision }
      await atomicWriteJson(this.file, ledger)
      this.deps.logger?.('bot_task.bot_upserted', { botId: existing.botId, role: existing.role, created: false, revision: existing.revision })
      return rpcOk(generation, { bot: existing, created: false })
    }

    if (input.expectedRevision !== undefined && input.expectedRevision !== 0) {
      return rpcFail(generation, 'muweave/revision_conflict', 'Bot does not exist for expectedRevision')
    }
    if (input.role === 'manager') {
      return rpcFail(generation, 'BOT_ROSTER_LIMIT', 'Roster must contain exactly one manager bot')
    }
    if (ledger.bots.length >= 7 || ledger.bots.filter((item) => item.role === 'worker').length >= 6) {
      return rpcFail(generation, 'BOT_ROSTER_LIMIT', 'Roster cannot exceed 6 workers and 7 bots total')
    }

    const createdBot: BotRecordV1 = {
      botId: input.botId,
      role: input.role,
      presetRef: input.presetRef,
      capabilityGrants: grants,
      ownerScopes,
      workspaceScopes,
      budgetEnvelope:
        input.budgetEnvelope.unit === 'none'
          ? { unit: 'none' }
          : { unit: input.budgetEnvelope.unit, amount: input.budgetEnvelope.amount },
      ...(input.parentBotId ? { parentBotId: input.parentBotId } : {}),
      ...(input.sessionRef ? { sessionRef: input.sessionRef } : {}),
      state: input.state ?? 'active',
      revision: 1,
    }
    ledger.bots.push(createdBot)
    if (key) ledger.upserts[key] = { digest: requestDigest, botId: createdBot.botId, created: true, revision: createdBot.revision }
    await atomicWriteJson(this.file, ledger)
    this.deps.logger?.('bot_task.bot_upserted', { botId: createdBot.botId, role: createdBot.role, created: true, revision: createdBot.revision })
    return rpcOk(generation, { bot: createdBot, created: true })
  }

  private async handleCircuit(
    ledger: Ledger,
    bot: BotRecordV1,
    payload: Record<string, unknown>,
    generation: number,
  ): Promise<RpcEnvelope<unknown>> {
    const parsed = circuitParams.safeParse(payload)
    if (!parsed.success) {
      return rpcFail(generation, 'muweave/invalid_circuit', 'Invalid bot.circuit request')
    }
    const { errorCode, threshold, expectedRevision, targetState } = parsed.data
    const op = parsed.data.action ?? (parsed.data.reset ? 'reset' : undefined)
    if (!op) {
      return rpcFail(generation, 'muweave/invalid_circuit', 'Expected circuit action')
    }
    if (bot.state === 'retired') {
      return rpcFail(generation, 'BOT_RETIRED', 'A retired bot cannot change circuit state')
    }
    const now = new Date().toISOString()

    if (op === 'record_failure') {
      if (!Number.isSafeInteger(bot.revision + 1)) {
        return rpcFail(generation, 'muweave/revision_exhausted', 'Revision limit reached')
      }
      const nextFailures = (bot.consecutiveFailures ?? 0) + 1
      bot.consecutiveFailures = nextFailures
      bot.lastFailureAt = now
      if (errorCode) bot.lastFailureCode = errorCode
      const effectiveThreshold = threshold || DEFAULT_CIRCUIT_THRESHOLD
      let opened = false
      if (nextFailures >= effectiveThreshold && bot.state !== 'circuit_open') {
        bot.state = 'circuit_open'
        bot.circuitOpenedAt = now
        opened = true
      }
      bot.revision += 1
      await atomicWriteJson(this.file, ledger)
      this.deps.logger?.('bot_task.circuit_failure', {
        botId: bot.botId,
        consecutiveFailures: nextFailures,
        opened,
        revision: bot.revision,
      })
      return rpcOk(generation, { bot, opened, reset: false })
    }

    if (op === 'record_success') {
      if (bot.state === 'circuit_open') {
        return rpcFail(generation, 'BOT_CIRCUIT_OPEN', 'Circuit is open; reset explicitly with expectedRevision')
      }
      const hadFailureState =
        (bot.consecutiveFailures ?? 0) > 0 ||
        bot.lastFailureCode !== undefined ||
        bot.lastFailureAt !== undefined
      if (hadFailureState) {
        if (!Number.isSafeInteger(bot.revision + 1)) {
          return rpcFail(generation, 'muweave/revision_exhausted', 'Revision limit reached')
        }
        clearCircuitFields(bot)
        bot.revision += 1
        await atomicWriteJson(this.file, ledger)
      }
      return rpcOk(generation, { bot, opened: false, reset: false })
    }

    if (op === 'open') {
      if (expectedRevision !== undefined && bot.revision !== expectedRevision) {
        return rpcFail(generation, 'muweave/revision_conflict', 'Bot revision changed', { details: { currentRevision: bot.revision } })
      }
      if (!Number.isSafeInteger(bot.revision + 1)) {
        return rpcFail(generation, 'muweave/revision_exhausted', 'Revision limit reached')
      }
      const opened = bot.state !== 'circuit_open'
      bot.state = 'circuit_open'
      bot.circuitOpenedAt = bot.circuitOpenedAt ?? now
      bot.lastFailureAt = now
      if (errorCode) bot.lastFailureCode = errorCode
      bot.revision += 1
      await atomicWriteJson(this.file, ledger)
      this.deps.logger?.('bot_task.circuit_opened', { botId: bot.botId, revision: bot.revision })
      return rpcOk(generation, { bot, opened, reset: false })
    }

    // reset
    if (expectedRevision === undefined) {
      return rpcFail(generation, 'muweave/invalid_circuit', 'expectedRevision is required to reset circuit')
    }
    if (bot.revision !== expectedRevision) {
      return rpcFail(generation, 'muweave/revision_conflict', 'Bot revision changed', { details: { currentRevision: bot.revision } })
    }
    if (!Number.isSafeInteger(bot.revision + 1)) {
      return rpcFail(generation, 'muweave/revision_exhausted', 'Revision limit reached')
    }
    const wasOpen = bot.state === 'circuit_open'
    const nextState: BotState = targetState
    bot.state = nextState
    clearCircuitFields(bot)
    bot.revision += 1
    await atomicWriteJson(this.file, ledger)
    this.deps.logger?.('bot_task.circuit_reset', { botId: bot.botId, state: bot.state, revision: bot.revision })
    return rpcOk(generation, { bot, opened: false, reset: wasOpen })
  }

  dispose(): void {}
}
