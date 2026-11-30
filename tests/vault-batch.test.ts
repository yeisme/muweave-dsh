import { describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { CreatorHostService, seedDemoWorkspace } from '@yeisme/dsh-muweave-core'

describe('vault batch persistence and optimistic locking', () => {
  it('applies overlay atomically, detects conflicts, and marks irreversible batches', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'muweave-vault-'))
    const workspace = path.join(root, 'workspace')
    const data = path.join(root, 'data')
    const first = new CreatorHostService({ defaultWorkspaceDir: workspace, pluginDataDir: data, workspaceRoots: [workspace] })
    const second = new CreatorHostService({ defaultWorkspaceDir: workspace, pluginDataDir: data, workspaceRoots: [workspace] })
    try {
      const applied = await first.handleRpcAction('vault.batch.apply', { projectId: 'project-a', batchId: 'batch-a', expectedRevision: '0', ops: [{ op: 'archive.set', itemIds: ['asset-a'], archived: true }] })
      expect(applied).toMatchObject({ ok: true, data: { revision: '1', batch: { undoable: true } } })
      const conflict = await second.handleRpcAction('vault.batch.apply', { projectId: 'project-a', batchId: 'batch-b', expectedRevision: '0', ops: [{ op: 'archive.set', itemIds: ['asset-b'], archived: true }] })
      expect(conflict).toMatchObject({ ok: false, error: { code: 'muweave/revision_conflict' } })
    } finally {
      first.dispose(); second.dispose()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('executes owner writes and compensates overlay plus media links in reverse order', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'muweave-vault-owner-'))
    const workspace = path.join(root, 'workspace')
    const data = path.join(root, 'data')
    await seedDemoWorkspace(workspace, { pluginDataDir: data })
    const runner = async (_bin: string, args: readonly string[]) => ({
      exitCode: args[0] === 'feedback' ? 1 : 1,
      stdout: '',
      stderr: 'owner rejected',
    })
    const service = new CreatorHostService({ defaultWorkspaceDir: workspace, pluginDataDir: data, workspaceRoots: [workspace], runner })
    try {
      const partial = await service.handleRpcAction('vault.batch.apply', {
        projectId: 'proj_rain_watch_ep01',
        batchId: 'batch-partial',
        expectedRevision: '0',
        ops: [
          { op: 'archive.set', itemIds: ['asset:scene_darkroom'], archived: true },
          { op: 'shot.media.link', link: { shotRef: 'shot_05', role: 'reference', elementId: 'asset:scene_darkroom' } },
          { op: 'candidate.review', artifactId: 'art_lin_shen_01', decision: 'accept' },
        ],
      })
      expect(partial).toMatchObject({ ok: true, data: { batch: { state: 'partial', undoable: false, inverse: [] } } })
      const overlay = await service.handleRpcAction('vault.overlay.get', { projectId: 'proj_rain_watch_ep01' })
      expect(overlay).toMatchObject({ ok: true, data: { revision: '1', archived: [] } })
      const status = await service.handleRpcAction('bundle.status', {})
      expect(status).toMatchObject({ ok: true })
      if (status.ok) expect((status.data as any).index.bindings?.shotMedia ?? []).not.toEqual(expect.arrayContaining([expect.objectContaining({ shotRef: 'shot_05', role: 'reference' })]))
    } finally {
      service.dispose()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('marks a successful candidate review irreversible and keeps normal overlay undo conflict-safe', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'muweave-vault-undo-'))
    const workspace = path.join(root, 'workspace')
    const data = path.join(root, 'data')
    await seedDemoWorkspace(workspace, { pluginDataDir: data })
    const runner = async (_bin: string, args: readonly string[]) => ({
      exitCode: args[0] === 'feedback' ? 0 : 1,
      stdout: '',
      stderr: '',
    })
    const service = new CreatorHostService({ defaultWorkspaceDir: workspace, pluginDataDir: data, workspaceRoots: [workspace], runner })
    try {
      const irreversible = await service.handleRpcAction('vault.batch.apply', {
        projectId: 'proj_rain_watch_ep01',
        batchId: 'batch-review',
        expectedRevision: '0',
        ops: [{ op: 'candidate.review', artifactId: 'art_lin_shen_01', decision: 'accept' }],
      })
      expect(irreversible).toMatchObject({ ok: true, data: { batch: { undoable: false } } })
      const rejectedUndo = await service.handleRpcAction('vault.batch.undo', { projectId: 'proj_rain_watch_ep01', batchId: 'batch-review', expectedRevision: '0' })
      expect(rejectedUndo).toMatchObject({ ok: false, error: { code: 'muweave/not_undoable' } })

      const reversible = await service.handleRpcAction('vault.batch.apply', {
        projectId: 'proj_rain_watch_ep01',
        batchId: 'batch-overlay',
        expectedRevision: '1',
        ops: [{ op: 'archive.set', itemIds: ['asset:scene_darkroom'], archived: true }],
      })
      expect(reversible).toMatchObject({ ok: true, data: { batch: { undoable: true }, revision: '2' } })
      const undo = await service.handleRpcAction('vault.batch.undo', { projectId: 'proj_rain_watch_ep01', batchId: 'batch-overlay', expectedRevision: '2' })
      expect(undo).toMatchObject({ ok: true, data: { batch: { state: 'undone' }, revision: '3' } })
      const changed = await service.handleRpcAction('vault.batch.apply', {
        projectId: 'proj_rain_watch_ep01',
        batchId: 'batch-overlay-2',
        expectedRevision: '3',
        ops: [{ op: 'archive.set', itemIds: ['asset:scene_darkroom'], archived: true }],
      })
      expect(changed).toMatchObject({ ok: true, data: { revision: '4' } })
      const conflict = await service.handleRpcAction('vault.batch.undo', { projectId: 'proj_rain_watch_ep01', batchId: 'batch-overlay', expectedRevision: '3' })
      expect(conflict).toMatchObject({ ok: false, error: { code: 'muweave/undo_conflict' } })
    } finally {
      service.dispose()
      await rm(root, { recursive: true, force: true })
    }
  })
})
