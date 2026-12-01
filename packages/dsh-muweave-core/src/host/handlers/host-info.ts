// @ts-nocheck
import { MUWEAVE_PROTOCOL_REVISION, RETIRED_RPC_ACTIONS, type HostInfoResultV1 } from '../../protocol'
import type { HostHandlerContext } from '../context'
import { rpcOk, type RpcEnvelope } from '../../protocol'

export function createHostInfoResult(
  servedBy: string,
  staleServiceDetected: boolean,
  goKernel?: HostInfoResultV1['goKernel'],
): HostInfoResultV1 {
  return {
    protocolRevision: MUWEAVE_PROTOCOL_REVISION,
    servedBy,
    staleServiceDetected,
    retired: RETIRED_RPC_ACTIONS,
    ...(goKernel ? { goKernel } : {}),
  }
}

export async function handleHostInfoAction(ctx: HostHandlerContext, action: string): Promise<RpcEnvelope<HostInfoResultV1> | undefined> {
  if (action !== 'host.info') return undefined
  const goKernel = typeof ctx.getHostGoKernelInfo === 'function' ? await ctx.getHostGoKernelInfo() : undefined
  return rpcOk(ctx.generation, createHostInfoResult(ctx.servedBy, ctx.staleServiceDetected, goKernel))
}
