// @ts-nocheck
export const BOT_ACTION_PREFIXES = ['bot.', 'bot.session.', 'task.', 'event.'] as const
import type { HostHandlerContext } from '../context'
import type { RpcEnvelope } from '../../protocol'

export async function handleBotAction(ctx: HostHandlerContext, action: string, payload: Record<string, unknown>): Promise<RpcEnvelope<unknown> | undefined> {
  if (!ctx.botTask?.isBotTaskAction(action)) return undefined
  return ctx.botTask.handle(action, payload, ctx.generation)
}
