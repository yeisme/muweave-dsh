// @ts-nocheck
import type { HostHandlerContext } from '../context'
import type { RpcEnvelope } from '../../protocol'
import { rpcFail, rpcOk } from '../../protocol'
import * as common from '../handler-common'

export async function handleScheduleAction(ctx: HostHandlerContext, action: string, payload: Record<string, unknown>): Promise<RpcEnvelope<unknown> | undefined> {
  switch (action) {
      case 'schedule.list': {
        return common.rpcOk(ctx.generation, ctx.schedule.list())
      }


      case 'schedule.plan': {
        try {
          const board = ctx.schedule.plan({
            ref: typeof payload.ref === 'string' ? payload.ref : '',
            date: typeof payload.date === 'string' ? payload.date : '',
            label: typeof payload.label === 'string' ? payload.label : undefined,
            kind: typeof payload.kind === 'string' ? payload.kind : undefined,
            note: typeof payload.note === 'string' ? payload.note : undefined,
            projectId: payload.projectId,
          })
          ctx.bumpGeneration()
          return common.rpcOk(ctx.generation, board)
        } catch (err) {
          if (err instanceof common.ScheduleInputError) {
            return common.rpcFail(ctx.generation, err.code, err.message, { retryable: false })
          }
          throw err
        }
      }


      case 'schedule.clear': {
        const board = ctx.schedule.clear(typeof payload.ref === 'string' ? payload.ref : '')
        ctx.bumpGeneration()
        return common.rpcOk(ctx.generation, board)
      }
    }
  return undefined
}
