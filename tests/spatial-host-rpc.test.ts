import { describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  containsHostPath,
  findPlaintextCredential,
  formatAgentRefUri,
  formatAgentRefsClipboard,
  type MuweaveAgentRefV1,
} from '@yeisme/muweave-bundle/consumer'
import { initBundle, putCasBlob, sha256Digest } from '@yeisme/muweave-bundle'
import {
  CreatorHostService,
  MUWEAVE_MEDIA_PATH,
  seedDemoWorkspace,
  type BundleRefsResolveResultV1,
  type MediaTokenBatchResultV1,
} from '@yeisme/dsh-muweave-core'

describe('Spatial Reference Canvas host RPCs (media.token.issue_batch & bundle.refs.resolve)', () => {
  it('issues batched short-TTL media tokens, isolates missing digests, enforces 64-item cap, MIME allowlist, and cross-site guard', async () => {
    const ws = await mkdtemp(path.join(tmpdir(), 'muweave-spatial-media-batch-'))
    try {
      await initBundle(ws)
      const b1 = await putCasBlob(ws, Buffer.from('payload-one-0123456789'), 'image/png')
      const b2 = await putCasBlob(ws, Buffer.from('payload-two-ABCDEFGHIJ'), 'image/webp')
      const missingSha = sha256Digest('not-in-cas-blob')

      const svc = new CreatorHostService({ defaultWorkspaceDir: ws, pluginDataDir: path.join(ws, 'data') })
      const rpc = svc.createRpcFetchHandler()
      const media = svc.createMediaFetchHandler()

      // Cross-site request blocked with HTTP 403
      const crossRes = await rpc({
        method: 'POST',
        headers: { get: (k) => (k === 'sec-fetch-site' ? 'cross-site' : null) },
        text: async () => JSON.stringify({ action: 'media.token.issue_batch', payload: { items: [{ blobDigest: b1.blobDigest }] } }),
      })
      expect(crossRes.status).toBe(403)

      // Mixed present + missing batch succeeds with missing isolated
      const batchRes = await svc.handleRpcAction('media.token.issue_batch', {
        items: [
          { blobDigest: b1.blobDigest, mimeType: 'image/png' },
          { blobDigest: missingSha, mimeType: 'image/png' },
          { blobDigest: b2.blobDigest, mimeType: 'image/webp' },
        ],
      })
      expect(batchRes.ok).toBe(true)
      if (batchRes.ok) {
        const data = batchRes.data as MediaTokenBatchResultV1
        expect(Object.keys(data.grants).sort()).toEqual([b1.blobDigest, b2.blobDigest].sort())
        expect(data.missing).toEqual([missingSha])
        expect(data.grants[b1.blobDigest]!.url).toContain(`${MUWEAVE_MEDIA_PATH}?token=`)
        expect(data.grants[b1.blobDigest]!.expiresInMs).toBeGreaterThan(0)

        // Issued token serves full and HTTP 206 Range via existing media handler
        const rangeRes = await media({
          method: 'GET',
          url: `http://127.0.0.1${data.grants[b1.blobDigest]!.url}`,
          headers: { get: (k) => (k === 'range' ? 'bytes=0-6' : null) },
          text: async () => '',
        })
        expect(rangeRes.status).toBe(206)
        expect(Buffer.from(await rangeRes.arrayBuffer()).toString()).toBe('payload')
      }

      // Exact 64-item cap allowed; 65 items fails closed with muweave/batch_limit_exceeded
      const exactly64 = Array.from({ length: 64 }, (_, i) => ({ blobDigest: sha256Digest(`cap-${i}`), mimeType: 'image/png' }))
      const cap64Res = await svc.handleRpcAction('media.token.issue_batch', { items: exactly64 })
      expect(cap64Res.ok).toBe(true)

      const over65 = [...exactly64, { blobDigest: sha256Digest('cap-64'), mimeType: 'image/png' }]
      const cap65Res = await svc.handleRpcAction('media.token.issue_batch', { items: over65 })
      expect(cap65Res.ok).toBe(false)
      if (!cap65Res.ok) expect(cap65Res.error.code).toBe('muweave/batch_limit_exceeded')

      // Disallowed MIME rejected
      const badMime = await svc.handleRpcAction('media.token.issue_batch', {
        items: [{ blobDigest: b1.blobDigest, mimeType: 'image/svg+xml' }],
      })
      expect(badMime.ok).toBe(false)
      if (!badMime.ok) expect(badMime.error.code).toBe('muweave/unsupported_media_type')

      // Invalid sha256 rejected
      const badDigest = await svc.handleRpcAction('media.token.issue_batch', {
        items: [{ blobDigest: 'sha256:short' }],
      })
      expect(badDigest.ok).toBe(false)
      if (!badDigest.ok) expect(badDigest.error.code).toBe('muweave/invalid_digest')

      svc.dispose()
    } finally {
      await rm(ws, { recursive: true, force: true })
    }
  })

  it('resolves muweave://element/... references with sub-items, linkedShots, and fourAxes while stripping promptExcerpt and never touching owner SQLite', async () => {
    const ws = await mkdtemp(path.join(tmpdir(), 'muweave-spatial-refs-'))
    const dataDir = path.join(ws, 'plugin-data')
    try {
      await seedDemoWorkspace(ws, { pluginDataDir: dataDir })
      const svc = new CreatorHostService({ defaultWorkspaceDir: ws, pluginDataDir: dataDir })

      const eikonaRef: MuweaveAgentRefV1 = {
        elementId: 'eikona-candidates-run_rain_watch_01',
        owner: 'eikona',
        sourceRef: 'eikona://runs/run_rain_watch_01',
        artifactId: 'art_lin_shen_01',
        runId: 'run_rain_watch_01',
        role: 'keyframe',
        width: 1152,
        height: 2048,
        title: '林深雨夜定妆',
      }
      const assetRef: MuweaveAgentRefV1 = {
        elementId: 'drama-assets-readiness',
        owner: 'scaena',
        sourceRef: 'owner:scaena:assets',
        assetRef: 'asset:scene_darkroom',
        role: 'scene',
        title: '暗室场景资产',
      }
      const shotRef: MuweaveAgentRefV1 = {
        elementId: 'drama-storyboard-bd_ep01',
        owner: 'scaena',
        sourceRef: 'bd_ep01',
        shotRef: 'shot_01',
        sceneRef: 'scene_01',
        title: '开场第一镜',
      }

      const clip = formatAgentRefsClipboard([eikonaRef, assetRef, shotRef], { projectId: 'proj_rain_watch_ep01', revision: 1 })
      expect(clip.ok).toBe(true)
      if (!clip.ok) throw new Error('clipboard formatting failed')

      const res = await svc.handleRpcAction('bundle.refs.resolve', { text: clip.text })
      expect(res.ok).toBe(true)
      if (res.ok) {
        const data = res.data as BundleRefsResolveResultV1
        expect(data.unresolved).toEqual([])
        expect(data.resolved).toHaveLength(3)

        const serialized = JSON.stringify(data)
        // Must NEVER leak raw promptExcerpt, host paths, or credentials
        expect(serialized).not.toContain('promptExcerpt')
        expect(serialized).not.toContain('风衣侦探林深掌心紧握停摆的铜壳怀表')
        expect(containsHostPath(serialized)).toBe(false)
        expect(findPlaintextCredential(serialized)).toBeUndefined()

        const [resolvedEikona, resolvedAsset, resolvedShot] = data.resolved
        expect(resolvedEikona).toMatchObject({
          elementId: 'eikona-candidates-run_rain_watch_01',
          owner: 'eikona',
          subItem: {
            kind: 'eikona_candidate',
            artifactId: 'art_lin_shen_01',
            handle: 'char_lin_shen_rain_v1',
            width: 1152,
            height: 2048,
            aspectRatio: 0.5625,
            overallScore: 0.92,
          },
        })
        expect(resolvedEikona!.linkedShots).toEqual(expect.arrayContaining(['shot_01', 'shot_04']))

        expect(resolvedAsset).toMatchObject({
          elementId: 'drama-assets-readiness',
          owner: 'scaena',
          subItem: {
            kind: 'drama_asset',
            assetRef: 'asset:scene_darkroom',
            role: 'scene',
            versionRef: 'scene_darkroom:v1',
          },
          fourAxes: {
            scaenaAdmission: 'pending',
            subjectFreeze: 'unfrozen',
            productionAcceptance: 'pending',
            currentUsability: 'blocked',
          },
        })

        expect(resolvedShot).toMatchObject({
          elementId: 'drama-storyboard-bd_ep01',
          subItem: {
            kind: 'drama_shot',
            shotRef: 'shot_01',
            sceneRef: 'scene_01',
          },
          linkedShots: ['shot_01'],
        })
      }

      // Unresolved isolation (missing element, missing sub-item, unsafe URI / token / media URL)
      const mixed = await svc.handleRpcAction('bundle.refs.resolve', {
        uris: [
          formatAgentRefUri(eikonaRef),
          'muweave://element/nonexistent-element',
          'muweave://element/eikona-candidates-run_rain_watch_01?artifact=art_missing',
          'muweave://element/bad?token=secret12345678',
          '/api/muweave-dsh/media?token=mediatoken999999',
          'muweave://element/bad?handle=/Users/alice/secret.png',
        ],
      })
      expect(mixed.ok).toBe(true)
      if (mixed.ok) {
        const data = mixed.data as BundleRefsResolveResultV1
        expect(data.resolved).toHaveLength(1)
        expect(data.unresolved).toHaveLength(5)
        expect(data.unresolved.map((u) => u.reason)).toEqual([
          'element_not_found',
          'sub_item_not_found',
          'invalid_or_unsafe_uri',
          'invalid_or_unsafe_uri',
          'invalid_or_unsafe_uri',
        ])
        const serializedMixed = JSON.stringify(data)
        expect(serializedMixed).not.toContain('secret12345678')
        expect(serializedMixed).not.toContain('mediatoken999999')
        expect(serializedMixed).not.toContain('/api/muweave-dsh/media')
        expect(containsHostPath(serializedMixed)).toBe(false)
        expect(findPlaintextCredential(serializedMixed)).toBeUndefined()
      }

      // Cap > 64 URIs fails cleanly
      const tooMany = Array.from({ length: 65 }, (_, i) => `muweave://element/el-${i}`)
      const limitRes = await svc.handleRpcAction('bundle.refs.resolve', { uris: tooMany })
      expect(limitRes.ok).toBe(false)
      if (!limitRes.ok) expect(limitRes.error.code).toBe('muweave/batch_limit_exceeded')

      // Confirm zero owner directories were implicitly created
      expect(existsSync(path.join(ws, '.eikona'))).toBe(false)
      expect(existsSync(path.join(ws, '.auctra'))).toBe(false)
      expect(existsSync(path.join(ws, '.scaena'))).toBe(false)

      svc.dispose()
    } finally {
      await rm(ws, { recursive: true, force: true })
    }
  })
})
