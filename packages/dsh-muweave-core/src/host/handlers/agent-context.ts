// @ts-nocheck
import {
  AgentContextInputError,
  buildAgentSnapshot,
  buildSkillGuide,
  executeBatchQuery,
} from '../../agent-context'
import { rpcFail, rpcOk, type RpcEnvelope } from '../../protocol'
import type { HostHandlerContext } from '../context'

export async function handleAgentContextAction(
  ctx: HostHandlerContext,
  action: string,
  payload: Record<string, unknown>,
): Promise<RpcEnvelope<unknown> | undefined> {
  try {
    switch (action) {
      case 'agent.snapshot': {
        const result = await buildAgentSnapshot(ctx, payload as never)
        return rpcOk(ctx.generation, result)
      }
      case 'agent.batch_query': {
        return await executeBatchQuery(
          payload,
          (subAction, subPayload) => ctx.handleRpcAction(subAction, subPayload),
          ctx.generation,
        )
      }
      case 'agent.skill.guide': {
        return rpcOk(ctx.generation, buildSkillGuide())
      }
      case 'memory.list': {
        const result = ctx.agentContext.memory.list(payload as never)
        return rpcOk(ctx.generation, result)
      }
      case 'memory.upsert': {
        const result = ctx.agentContext.memory.upsert(payload as never)
        ctx.bumpGeneration()
        return rpcOk(ctx.generation, result)
      }
      case 'memory.delete': {
        const result = ctx.agentContext.memory.delete(payload as never)
        if (result.deleted) ctx.bumpGeneration()
        return rpcOk(ctx.generation, result)
      }
      case 'learnings.list': {
        const result = ctx.agentContext.learnings.list(payload as never)
        return rpcOk(ctx.generation, result)
      }
      case 'learnings.record': {
        const result = ctx.agentContext.learnings.record(payload as never)
        ctx.bumpGeneration()
        return rpcOk(ctx.generation, result)
      }
      case 'learnings.delete': {
        const result = ctx.agentContext.learnings.delete(payload as never)
        if (result.deleted) ctx.bumpGeneration()
        return rpcOk(ctx.generation, result)
      }
      default:
        return undefined
    }
  } catch (err) {
    if (err instanceof AgentContextInputError) {
      return rpcFail(ctx.generation, err.code, err.message, {
        retryable: false,
        ...(err.details ? { details: err.details } : {}),
      })
    }
    throw err
  }
}
