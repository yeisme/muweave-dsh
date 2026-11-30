import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMuweaveRpcClient, clearSharedMediaCache } from '@yeisme/dsh-muweave-core/client'

const digest = `sha256:${'a'.repeat(64)}`

function mockFetch(actions: string[]) {
  return async (_url: string | URL, init?: RequestInit): Promise<Response> => {
    const body = JSON.parse(String(init?.body ?? '{}')) as { action: string; payload?: { items?: Array<{ blobDigest: string }> } }
    actions.push(body.action)
    if (body.action === 'media.token.issue') {
      return Response.json({ ok: true, generation: 1, data: { token: 'single', url: `/api/muweave-dsh/media?token=single`, expiresInMs: 60_000 } })
    }
    const grants: Record<string, { token: string; url: string; expiresInMs: number }> = {}
    for (const item of body.payload?.items ?? []) grants[item.blobDigest] = { token: 'batch', url: `/api/muweave-dsh/media?token=batch-${item.blobDigest.slice(-4)}`, expiresInMs: 60_000 }
    return Response.json({ ok: true, generation: 1, data: { grants, missing: [] } })
  }
}

describe('shared in-memory media URL cache', () => {
  afterEach(() => { clearSharedMediaCache(); vi.restoreAllMocks() })

  it('shares one single-token issue across independent clients and never writes localStorage', async () => {
    const actions: string[] = []
    const setItem = typeof Storage !== 'undefined' ? vi.spyOn(Storage.prototype, 'setItem') : undefined
    const fetchImpl = mockFetch(actions)
    const first = createMuweaveRpcClient(fetchImpl)
    const second = createMuweaveRpcClient(fetchImpl)
    const [a, b] = await Promise.all([first.resolveMediaUrl(digest), second.resolveMediaUrl(digest)])
    expect(a).toBe(b)
    expect(actions.filter((action) => action === 'media.token.issue')).toHaveLength(1)
    expect(setItem?.mock.calls ?? []).toHaveLength(0)
  })

  it('shares batch grants and refreshes after explicit clear', async () => {
    const actions: string[] = []
    const fetchImpl = mockFetch(actions)
    const first = createMuweaveRpcClient(fetchImpl)
    const second = createMuweaveRpcClient(fetchImpl)
    const items = [{ blobDigest: digest, mimeType: 'image/png' }]
    await Promise.all([first.resolveMediaUrlBatch!(items), second.resolveMediaUrlBatch!(items)])
    expect(actions.filter((action) => action === 'media.token.issue_batch')).toHaveLength(1)
    clearSharedMediaCache()
    await first.resolveMediaUrlBatch!(items)
    expect(actions.filter((action) => action === 'media.token.issue_batch')).toHaveLength(2)
  })
})
