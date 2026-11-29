import path from 'node:path'
import { MUWEAVE_MEDIA_PATH, MUWEAVE_PROTOCOL_REVISION, MUWEAVE_RPC_PATH, RETIRED_RPC_ACTIONS } from '../protocol'
import { CreatorHostService, type CreatorHostServiceOptions, type DshDisposer, type DshHostContextLike } from './service'

export interface SharedHostBusState {
  service: CreatorHostService
  routeRefCount: number
  disposeRpc?: DshDisposer
  disposeMedia?: DshDisposer
  protocolRevision: number
  servedBy: string
  staleServiceDetected: boolean
}

declare global {
  // eslint-disable-next-line no-var
  var __YEISME_MUWEAVE_DSH_HOST_BUS__: SharedHostBusState | undefined
}

export function getOrCreateSharedState(options?: CreatorHostServiceOptions): SharedHostBusState {
  const existing = globalThis.__YEISME_MUWEAVE_DSH_HOST_BUS__
  if (existing) {
    const revision = Number(existing.protocolRevision)
    if (!Number.isSafeInteger(revision) || revision < MUWEAVE_PROTOCOL_REVISION) {
      existing.staleServiceDetected = true
      existing.service.markStaleServiceDetected?.()
      const message = 'Detected stale MuWeave host service on shared bus; refusing to take over.'
      options?.logger?.('muweave').warn({ event: 'host.stale_service_detected', message })
      console.warn(message)
    }
    if (!existing.servedBy && options?.servedBy) existing.servedBy = options.servedBy
    return existing
  }
  const servedBy = options?.servedBy ?? 'muweave-core'
  globalThis.__YEISME_MUWEAVE_DSH_HOST_BUS__ = {
    service: new CreatorHostService({ ...options, servedBy }),
    routeRefCount: 0,
    protocolRevision: MUWEAVE_PROTOCOL_REVISION,
    servedBy,
    staleServiceDetected: false,
  }
  return globalThis.__YEISME_MUWEAVE_DSH_HOST_BUS__
}

export function getSharedCreatorHostService(options?: CreatorHostServiceOptions): CreatorHostService {
  return getOrCreateSharedState(options).service
}

export function mountSharedMuweaveHostRoutes(
  ctx: DshHostContextLike,
  pluginLabel: string,
  options?: CreatorHostServiceOptions,
): CreatorHostService {
  const state = getOrCreateSharedState({ ...options, servedBy: options?.servedBy ?? pluginLabel, logger: options?.logger ?? ctx.logger })
  if (state.staleServiceDetected) return state.service
  if (typeof process.env.MUWEAVE_WORKSPACE_DIR === 'string' && process.env.MUWEAVE_WORKSPACE_DIR.trim()) {
    const targetDir = path.resolve(process.env.MUWEAVE_WORKSPACE_DIR.trim())
    ctx.inject?.(['workspaceRegistry'], (sub) => {
      const reg = sub.workspaceRegistry as { create?: (p: string, title?: string) => Promise<unknown> } | undefined
      void reg?.create?.(targetDir, path.basename(targetDir))?.catch(() => undefined)
    })
  }
  if (!ctx.connection?.fetch) {
    return state.service
  }
  ctx.effect(() => {
    if (state.routeRefCount === 0 && ctx.connection?.fetch) {
      let disposeRpc: DshDisposer | undefined
      try {
        disposeRpc = ctx.connection.fetch.register({
          path: MUWEAVE_RPC_PATH,
          methods: ['POST'],
          requestBody: 'buffered',
          fetch: state.service.createRpcFetchHandler(),
        })
        state.disposeMedia = ctx.connection.fetch.register({
          path: MUWEAVE_MEDIA_PATH,
          methods: ['GET'],
          requestBody: 'buffered',
          fetch: state.service.createMediaFetchHandler(),
        })
        state.disposeRpc = disposeRpc
      } catch (err) {
        void disposeRpc?.()
        state.disposeRpc = undefined
        state.disposeMedia = undefined
        throw err
      }
    }
    state.routeRefCount += 1
    return () => {
      state.routeRefCount = Math.max(0, state.routeRefCount - 1)
      if (state.routeRefCount === 0) {
        const d1 = state.disposeRpc
        const d2 = state.disposeMedia
        state.disposeRpc = undefined
        state.disposeMedia = undefined
        void d1?.()
        void d2?.()
      }
    }
  }, `${pluginLabel}: shared muweave host routes`)

  return state.service
}
