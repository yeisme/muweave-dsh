import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  CreatorHostService,
  RETIRED_RPC_ACTIONS,
  isMuweaveRpcAction,
} from '@yeisme/dsh-muweave-core'

const retiredActions = [
  'stage3d.scene.get',
  'stage3d.scene.save',
  'stage3d.scene.reset',
  'stage3d.snapshot.save',
  'audio.mix.get',
  'audio.mix.save',
  'audio.mix.reset',
] as const

describe('v11 retired RPC actions', () => {
  it('returns retirement errors over HTTP and leaves legacy state files intact', async () => {
    expect(RETIRED_RPC_ACTIONS).toEqual(retiredActions)
    const workspace = await mkdtemp(path.join(tmpdir(), 'muweave-retired-'))
    const pluginDataDir = path.join(workspace, 'plugin-data')
    const legacyFiles = ['audio-mix.v1.json', 'stage3d-scenes.v1.json']
    // Unparseable fixtures would be renamed by the legacy stores on load.
    const legacyContents = '{legacy fixture\n'
    let host: CreatorHostService | undefined
    try {
      await mkdir(pluginDataDir)
      for (const file of legacyFiles) {
        await writeFile(path.join(pluginDataDir, file), legacyContents)
      }
      host = new CreatorHostService({ defaultWorkspaceDir: workspace, pluginDataDir })
      const request = host.createRpcFetchHandler()

      for (const action of retiredActions) {
        expect(isMuweaveRpcAction(action)).toBe(false)
        const response = await request({
          method: 'POST',
          text: async () => JSON.stringify({ action }),
        })
        expect(response.status).toBe(200)
        expect(await response.json()).toMatchObject({
          ok: false,
          error: { code: 'muweave/action_retired', retryable: false, details: { retiredIn: 'v11', action } },
        })
      }

      expect((await readdir(pluginDataDir)).sort()).toEqual(legacyFiles)
      for (const file of legacyFiles) {
        expect(await readFile(path.join(pluginDataDir, file), 'utf8')).toBe(legacyContents)
      }
    } finally {
      host?.dispose()
      await rm(workspace, { recursive: true, force: true })
    }
  })
})
