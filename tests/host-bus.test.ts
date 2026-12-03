import { describe, expect, it } from 'vitest'
import { CreatorHostService, MUWEAVE_PROTOCOL_REVISION, mountSharedMuweaveHostRoutes } from '@yeisme/dsh-muweave-core'
describe('v11 shared host bus', () => {
  it('does not take over a stale service', () => {
    const old = new CreatorHostService()
    const prior = globalThis.__YEISME_MUWEAVE_DSH_HOST_BUS__
    globalThis.__YEISME_MUWEAVE_DSH_HOST_BUS__ = { service: old, routeRefCount: 0 } as never
    try { const next = mountSharedMuweaveHostRoutes({ effect(fn) { fn() } }, 'v11'); expect(next).toBe(old); expect((globalThis as any).__YEISME_MUWEAVE_DSH_HOST_BUS__?.staleServiceDetected).toBe(true) } finally { old.dispose(); globalThis.__YEISME_MUWEAVE_DSH_HOST_BUS__ = prior }
  })
  it('creates a v11 state and supports idempotent dispose', () => {
    const prior = globalThis.__YEISME_MUWEAVE_DSH_HOST_BUS__; delete globalThis.__YEISME_MUWEAVE_DSH_HOST_BUS__
    try { const service = mountSharedMuweaveHostRoutes({ effect(fn) { fn() } }, 'test-plugin'); expect((globalThis as any).__YEISME_MUWEAVE_DSH_HOST_BUS__?.protocolRevision).toBe(MUWEAVE_PROTOCOL_REVISION); service.dispose(); service.dispose() } finally { globalThis.__YEISME_MUWEAVE_DSH_HOST_BUS__ = prior }
  })
})
