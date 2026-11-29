// @ts-nocheck
import type { HostHandlerContext } from '../context'
import type { RpcEnvelope } from '../../protocol'
import { rpcFail, rpcOk } from '../../protocol'
import * as common from '../handler-common'

export async function handleTabsAction(ctx: HostHandlerContext, action: string, payload: Record<string, unknown>): Promise<RpcEnvelope<unknown> | undefined> {
  switch (action) {
      case 'workspace.tabs.get': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        return common.rpcOk(ctx.generation, { config: ctx.workspaceTabs.get(ws.id) })
      }


      case 'workspace.tabs.save': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        const config = ctx.workspaceTabs.save(ws.id, payload as common.WorkspaceTabsSaveInputV1)
        ctx.bumpGeneration()
        return common.rpcOk<common.WorkspaceTabsResultV1>(ctx.generation, {
          config,
          ...(common.isLegacyVisualPreset(payload.presetId) ? { deprecation: common.LEGACY_PRESET_DEPRECATION } : {}),
        })
      }


      case 'workspace.tabs.reset': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        const config = ctx.workspaceTabs.reset(ws.id)
        ctx.bumpGeneration()
        return common.rpcOk(ctx.generation, { config })
      }
    }
  return undefined
}
