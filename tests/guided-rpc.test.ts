import { describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { CreatorHostService, seedDemoWorkspace } from '@yeisme/dsh-muweave-core'

describe('guided and impact host RPCs', () => {
  it('returns eligibility, projection cache hits, checkup and impact without paths', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'muweave-guided-'))
    const workspace = path.join(root, 'workspace')
    const data = path.join(root, 'data')
    await seedDemoWorkspace(workspace, { pluginDataDir: data })
    const service = new CreatorHostService({ defaultWorkspaceDir: workspace, pluginDataDir: data, workspaceRoots: [workspace] })
    try {
      const eligibility = await service.handleRpcAction('guided.eligibility', { cwd: workspace })
      expect(eligibility).toMatchObject({ ok: true, data: { bound: true } })
      const projection = await service.handleRpcAction('guided.projection', {})
      expect(projection.ok).toBe(true)
      if (!projection.ok) return
      const revision = (projection.data as { revision: string }).revision
      const unchanged = await service.handleRpcAction('guided.projection', { sinceRevision: revision })
      expect(unchanged).toMatchObject({ ok: true, data: { unchanged: true, revision } })
      const checkup = await service.handleRpcAction('guided.checkup', {})
      expect(checkup).toMatchObject({ ok: true, data: { qc: { red: expect.any(Number), yellow: expect.any(Number) } } })
      const impact = await service.handleRpcAction('impact.preview', { target: { kind: 'master_asset', assetRef: 'missing:asset' } })
      expect(impact).toMatchObject({ ok: false, error: { code: 'muweave/ref_not_found' } })
      expect(JSON.stringify(eligibility)).not.toContain(workspace)
    } finally {
      service.dispose()
      await rm(root, { recursive: true, force: true })
    }
  })
})
