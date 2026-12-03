import { useEffect, useState } from 'react'
import { MUWEAVE_PROTOCOL_REVISION, type HostInfoResultV1 } from '../protocol'
import type { MuweaveRpcClient } from './rpc-client'

export const STALE_HOST_MESSAGE = '检测到旧版 MuWeave 插件仍在服务宿主总线，请运行部署脚本清理旧包后重启。'

function isStaleHostInfo(result: { ok: true; data: HostInfoResultV1 } | { ok: false; error: { code: string } }): boolean {
  if (!result.ok) return result.error.code === 'muweave/unknown_action'
  return result.data?.staleServiceDetected === true || (
    typeof result.data?.protocolRevision === 'number' &&
    result.data.protocolRevision < MUWEAVE_PROTOCOL_REVISION
  )
}

export function useStaleHost(rpc: MuweaveRpcClient): boolean {
  const [stale, setStale] = useState(false)
  useEffect(() => {
    let active = true
    void rpc.call<HostInfoResultV1>('host.info').then((result) => {
      if (active) setStale(isStaleHostInfo(result as Parameters<typeof isStaleHostInfo>[0]))
    }).catch(() => undefined)
    return () => { active = false }
  }, [rpc])
  return stale
}

export function StaleHostBanner({ rpc }: { rpc: MuweaveRpcClient }) {
  const stale = useStaleHost(rpc)
  if (!stale) return null
  return (
    <div className="mw-stale-host-banner" role="alert" data-muweave-stale-host="true">
      {STALE_HOST_MESSAGE}
    </div>
  )
}
