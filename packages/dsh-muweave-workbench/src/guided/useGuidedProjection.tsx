import { useCallback, useEffect, useRef, useState } from 'react'
import type { GuidedProjectionV1 } from '@yeisme/dsh-muweave-core/protocol'
import type { MuweaveRpcClient } from '@yeisme/dsh-muweave-core/client'
import { subscribeMuweaveDataChanged } from '@yeisme/dsh-muweave-core/client'

export interface GuidedEligibility { bound: boolean; projectTitle?: string; bundleRevision?: string }
export interface GuidedProjectionState { projection?: GuidedProjectionV1; eligibility?: GuidedEligibility; loading: boolean; error?: string }

export function useGuidedProjection(rpc: MuweaveRpcClient, workspaceId?: string): GuidedProjectionState {
  const [state, setState] = useState<GuidedProjectionState>({ loading: true })
  const revision = useRef<string | undefined>(undefined)
  const load = useCallback(async (force = false) => {
    const eligibility = workspaceId ? await rpc.call<GuidedEligibility>('guided.eligibility', { workspaceId }) : { ok: true as const, data: { bound: true } }
    if (!eligibility.ok) { setState({ loading: false, error: eligibility.error.message }); return }
    if (!eligibility.data.bound) { setState({ loading: false, eligibility: eligibility.data }); return }
    const payload = { ...(workspaceId ? { workspaceId } : {}), ...(force || !revision.current ? {} : { sinceRevision: revision.current }) }
    const result = await rpc.call<GuidedProjectionV1 & { unchanged?: boolean }>('guided.projection', payload)
    if (!result.ok) { setState({ loading: false, eligibility: eligibility.data, error: result.error.message }); return }
    if (result.data.unchanged) { setState((current) => ({ ...current, loading: false, eligibility: eligibility.data })); return }
    revision.current = result.data.revision
    setState({ loading: false, eligibility: eligibility.data, projection: result.data })
  }, [rpc, workspaceId])
  useEffect(() => {
    void load()
    const onVisible = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', onVisible)
    const unsubscribe = subscribeMuweaveDataChanged((detail) => { if (!detail.workspaceId || detail.workspaceId === workspaceId) void load() })
    return () => { document.removeEventListener('visibilitychange', onVisible); unsubscribe() }
  }, [load, workspaceId])
  return state
}
