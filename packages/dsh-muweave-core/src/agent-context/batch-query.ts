import { MUWEAVE_ERROR_CODES, rpcFail, rpcOk, type RpcEnvelope } from '../protocol'
import {
  BATCH_QUERY_ALLOWLIST,
  BATCH_QUERY_MAX_CALLS,
  type AgentBatchQueryInputV1,
  type AgentBatchQueryItemResultV1,
  type AgentBatchQueryResultV1,
  type BatchQueryAllowedAction,
  type BatchQueryErrorClass,
} from './types'

const ALLOWLIST_SET = new Set<string>(BATCH_QUERY_ALLOWLIST)

const TRANSIENT_CODE_RE = /(?:timeout|timed_out|etimedout|unavailable|rate_limit|too_many_requests|busy|locked|transient|ledger_persist_failed|roster_store_failed|eagain|econnreset)/i

export function isBatchQueryAllowedAction(action: unknown): action is BatchQueryAllowedAction {
  return typeof action === 'string' && ALLOWLIST_SET.has(action)
}

export function classifyBatchError(code: string, retryable?: boolean): BatchQueryErrorClass {
  if (retryable === true) return 'transient'
  if (TRANSIENT_CODE_RE.test(code)) return 'transient'
  return 'permanent'
}

export type BatchRpcDispatcher = (action: string, payload: Record<string, unknown>) => Promise<RpcEnvelope<unknown>>

export async function executeBatchQuery(
  payload: Record<string, unknown>,
  dispatchRpc: BatchRpcDispatcher,
  generation: number,
): Promise<RpcEnvelope<AgentBatchQueryResultV1>> {
  const input = payload as Partial<AgentBatchQueryInputV1>
  if (!Array.isArray(input.calls)) {
    return rpcFail(generation, 'muweave/invalid_payload', 'calls must be an array', { retryable: false })
  }
  if (input.calls.length > BATCH_QUERY_MAX_CALLS) {
    return rpcFail(
      generation,
      MUWEAVE_ERROR_CODES.batchLimitExceeded,
      `agent.batch_query accepts at most ${BATCH_QUERY_MAX_CALLS} calls per request`,
      { retryable: false },
    )
  }

  const defaultWorkspaceId =
    typeof input.workspaceId === 'string' && input.workspaceId.trim() ? input.workspaceId.trim() : undefined

  const results: AgentBatchQueryItemResultV1[] = []
  let succeededCount = 0
  let failedCount = 0

  for (let index = 0; index < input.calls.length; index += 1) {
    const rawCall = input.calls[index] as unknown
    if (!rawCall || typeof rawCall !== 'object' || Array.isArray(rawCall)) {
      failedCount += 1
      results.push({
        index,
        action: '',
        ok: false,
        error: {
          code: 'muweave/invalid_payload',
          message: `calls[${index}] must be an object`,
          errorClass: 'permanent',
          retryable: false,
        },
      })
      continue
    }

    const callObj = rawCall as Record<string, unknown>
    const id = typeof callObj.id === 'string' && callObj.id.trim() ? callObj.id.trim() : undefined
    const action = typeof callObj.action === 'string' ? callObj.action.trim() : ''

    if ('eval' in callObj || 'script' in callObj || 'code' in callObj) {
      failedCount += 1
      results.push({
        index,
        ...(id ? { id } : {}),
        action,
        ok: false,
        error: {
          code: 'muweave/batch_eval_rejected',
          message: 'Arbitrary code evaluation is prohibited in agent.batch_query',
          errorClass: 'permanent',
          retryable: false,
        },
      })
      continue
    }

    if (!isBatchQueryAllowedAction(action)) {
      failedCount += 1
      results.push({
        index,
        ...(id ? { id } : {}),
        action,
        ok: false,
        error: {
          code: 'muweave/batch_action_not_allowlisted',
          message: `Action '${action}' is not in the read-only batch_query allowlist`,
          errorClass: 'permanent',
          retryable: false,
        },
      })
      continue
    }

    if (
      callObj.payload !== undefined &&
      (typeof callObj.payload !== 'object' || callObj.payload === null || Array.isArray(callObj.payload))
    ) {
      failedCount += 1
      results.push({
        index,
        ...(id ? { id } : {}),
        action,
        ok: false,
        error: {
          code: 'muweave/invalid_payload',
          message: `calls[${index}].payload must be an object`,
          errorClass: 'permanent',
          retryable: false,
        },
      })
      continue
    }

    const callPayload: Record<string, unknown> = {
      ...(defaultWorkspaceId ? { workspaceId: defaultWorkspaceId } : {}),
      ...((callObj.payload as Record<string, unknown> | undefined) ?? {}),
    }

    const effectiveAction = action === 'guided.status' ? 'guided.projection' : action

    try {
      const env = await dispatchRpc(effectiveAction, callPayload)
      if (env.ok) {
        succeededCount += 1
        results.push({
          index,
          ...(id ? { id } : {}),
          action,
          ok: true,
          data: env.data,
        })
      } else {
        failedCount += 1
        const errorClass = classifyBatchError(env.error.code, env.error.retryable)
        results.push({
          index,
          ...(id ? { id } : {}),
          action,
          ok: false,
          error: {
            code: env.error.code,
            message: env.error.message,
            errorClass,
            ...(env.error.retryable !== undefined ? { retryable: env.error.retryable } : {}),
          },
        })
      }
    } catch (err) {
      failedCount += 1
      const msg = err instanceof Error ? err.message : 'Batch call failed'
      const code = msg === 'WORKSPACE_NOT_FOUND' ? 'WORKSPACE_NOT_FOUND' : 'muweave/batch_call_failed'
      results.push({
        index,
        ...(id ? { id } : {}),
        action,
        ok: false,
        error: {
          code,
          message: msg,
          errorClass: classifyBatchError(code),
          retryable: false,
        },
      })
    }
  }

  return rpcOk(generation, {
    schema: 'muweave.agent-batch-query.v1',
    results,
    succeededCount,
    failedCount,
  })
}
