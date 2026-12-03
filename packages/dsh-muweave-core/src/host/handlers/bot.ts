// @ts-nocheck
export const BOT_ACTION_PREFIXES = ['bot.', 'bot.session.', 'task.', 'event.', 'inbox.'] as const
import type { HostHandlerContext } from '../context'
import type { RpcEnvelope } from '../../protocol'
import { FleetBridge, type FleetBotStatus } from '../fleet-bridge'

function mapBotStateToFleetStatus(state?: string): FleetBotStatus {
  if (state === 'circuit_open' || state === 'paused') return 'blocked'
  if (state === 'active') return 'working'
  return 'idle'
}

export async function handleBotAction(
  ctx: HostHandlerContext,
  action: string,
  payload: Record<string, unknown>,
): Promise<RpcEnvelope<unknown> | undefined> {
  if (!ctx.botTask?.isBotTaskAction(action)) return undefined

  const runtime = ctx.capabilities?.engine
    ? {
        getJobs: () => ctx.capabilities.engine.all(),
        reconcileJob: (jobId: string) => ctx.capabilities.engine.reconcile(jobId),
      }
    : undefined

  const response = await ctx.botTask.handle(action, payload, ctx.generation, runtime)

  if (response.ok && (ctx.fleetBridge || process.env.DSH_FLEET_BRIDGE === '1')) {
    const bridge: FleetBridge = ctx.fleetBridge instanceof FleetBridge ? ctx.fleetBridge : new FleetBridge()
    if (action === 'bot.upsert') {
      const bot = (response.data as { bot?: { botId?: string; state?: string; capabilityGrants?: string[]; role?: string } })?.bot
      if (bot?.botId) {
        void bridge.registerBot({
          id: bot.botId,
          kind: bot.role ?? 'worker',
          status: mapBotStateToFleetStatus(bot.state),
          capabilities: bot.capabilityGrants ?? [],
        })
      }
    } else if (action === 'bot.pause' || action === 'bot.circuit') {
      const bot = (response.data as { bot?: { botId?: string; state?: string; lastFailureCode?: string } })?.bot
      if (bot?.botId) {
        void bridge.heartbeat({
          id: bot.botId,
          status: mapBotStateToFleetStatus(bot.state),
          ...(bot.lastFailureCode ? { summary: `state=${bot.state} (${bot.lastFailureCode})` } : { summary: `state=${bot.state}` }),
        })
      }
    } else if (action === 'task.handoff') {
      const brief = (response.data as { handoffBrief?: { toBotId?: string; summary?: string } })?.handoffBrief
      if (brief?.toBotId && brief?.summary) {
        void bridge.pushEvent({
          id: brief.toBotId,
          frame: { kind: 'text', role: 'system', text: brief.summary },
        })
      }
    }
  }

  return response
}
