// @ts-nocheck
import type { HostHandlerContext } from '../context'
import type { RpcEnvelope } from '../../protocol'
import { rpcFail, rpcOk } from '../../protocol'
import * as common from '../handler-common'

export async function handleCanvasAction(ctx: HostHandlerContext, action: string, payload: Record<string, unknown>): Promise<RpcEnvelope<unknown> | undefined> {
  switch (action) {
      case 'canvas.board.get': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        return common.rpcOk(ctx.generation, { board: ctx.canvasBoards.get(ws.id) })
      }


      case 'canvas.board.save': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        const board = ctx.canvasBoards.save(ws.id, payload as never)
        ctx.bumpGeneration()
        return common.rpcOk(ctx.generation, { board })
      }


      case 'canvas.board.reset': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        const board = ctx.canvasBoards.reset(ws.id)
        ctx.bumpGeneration()
        return common.rpcOk(ctx.generation, { board })
      }
    }
  return undefined
}
