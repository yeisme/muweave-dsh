import { isBotTaskAction } from './protocol'
import { rpcFail } from '../protocol'
import { BotRoster } from './roster'
import { TaskLedger, type TaskRuntimeDeps } from './tasks'
import { EventLog } from './events'
import { BotSessions } from './sessions'
import { InboxService } from './inbox'
import type { BotTaskLogger } from './protocol'
import type { RpcEnvelope } from '../protocol'
import type { JobRecordV1 } from '../capability-protocol'
import type { GoClosureSnapshot } from '../go-kernel/types'

/**
 * Dispatch for the bot/task/event/inbox RPC families.
 *
 * Mirrors CapabilityService: the host keeps one short-circuit line in dispatchRpcAction and this
 * class owns the routing. Keeping it here is what lets roster, task and event land in parallel
 * worktrees — each owns its own file and only this file is shared (trivial to rebase).
 */
export interface BotTaskServiceDeps {
  /** Absolute path of the plugin data directory; ledgers live under it, never in .muweave/. */
  pluginDataDir: string
  logger?: BotTaskLogger
  onTasksCancelled?: (taskIds: readonly string[]) => Promise<string[]>
  staleTaskMs?: number
  getJobs?: () => readonly JobRecordV1[]
  reconcileJob?: (jobId: string) => Promise<JobRecordV1>
  getGoClosureSnapshot?: (workspaceId?: string) => Promise<GoClosureSnapshot | null>
}

export class BotTaskService {
  readonly roster: BotRoster
  readonly tasks: TaskLedger
  readonly events: EventLog
  readonly sessions: BotSessions
  readonly inbox: InboxService

  constructor(private readonly deps: BotTaskServiceDeps) {
    this.roster = new BotRoster({ pluginDataDir: deps.pluginDataDir, logger: deps.logger })
    this.tasks = new TaskLedger({
      pluginDataDir: deps.pluginDataDir,
      logger: deps.logger,
      onTasksCancelled: deps.onTasksCancelled,
      staleTaskMs: deps.staleTaskMs,
      getJobs: deps.getJobs,
      reconcileJob: deps.reconcileJob,
    })
    this.events = new EventLog({ pluginDataDir: deps.pluginDataDir, logger: deps.logger })
    this.sessions = new BotSessions({ pluginDataDir: deps.pluginDataDir, logger: deps.logger })
    this.inbox = new InboxService({
      pluginDataDir: deps.pluginDataDir,
      roster: this.roster,
      tasks: this.tasks,
      logger: deps.logger,
      getJobs: deps.getJobs,
      getGoClosureSnapshot: deps.getGoClosureSnapshot,
    })
  }

  isBotTaskAction(action: string): boolean {
    return isBotTaskAction(action)
  }

  async handle(
    action: string,
    payload: Record<string, unknown>,
    generation = 0,
    runtime?: TaskRuntimeDeps,
  ): Promise<RpcEnvelope<unknown>> {
    if (action.startsWith('bot.session.')) return this.sessions.handle(action, payload, generation)
    if (action.startsWith('bot.')) {
      const response = await this.roster.handle(action, payload, generation)
      if (response.ok && action === 'bot.circuit') {
        const data = response.data as { bot?: { botId?: string; state?: string }; opened?: boolean; reset?: boolean }
        if (data.opened && data.bot?.botId) {
          await this.events
            .append({
              event: 'bot.circuit_opened',
              botId: data.bot.botId,
              ...(typeof payload.workspaceId === 'string' ? { workspaceId: payload.workspaceId } : {}),
              status: 'circuit_open',
            })
            .catch(() => undefined)
        } else if (data.reset && data.bot?.botId) {
          await this.events
            .append({
              event: 'bot.circuit_reset',
              botId: data.bot.botId,
              ...(typeof payload.workspaceId === 'string' ? { workspaceId: payload.workspaceId } : {}),
              status: data.bot.state,
            })
            .catch(() => undefined)
        }
      }
      return response
    }
    if (action.startsWith('task.')) return this.tasks.handle(action, payload, generation, runtime)
    if (action.startsWith('event.')) return this.events.handle(action, payload, generation)
    if (action.startsWith('inbox.')) return this.inbox.handle(action, payload, generation, runtime)
    return rpcFail(generation, 'muweave/unknown_action', `${action} is not a bot/task/event/inbox action`)
  }

  dispose(): void {
    this.roster.dispose()
    this.tasks.dispose()
    this.events.dispose()
    this.sessions.dispose()
    this.inbox.dispose()
  }
}
