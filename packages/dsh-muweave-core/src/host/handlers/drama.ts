// @ts-nocheck
import type { HostHandlerContext } from '../context'
import type { RpcEnvelope } from '../../protocol'
import { rpcFail, rpcOk } from '../../protocol'
import * as common from '../handler-common'

export async function handleDramaAction(ctx: HostHandlerContext, action: string, payload: Record<string, unknown>): Promise<RpcEnvelope<unknown> | undefined> {
  switch (action) {
      case 'drama.shot.review.list': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        const sceneRef = typeof payload.sceneRef === 'string' && payload.sceneRef.trim() ? payload.sceneRef.trim() : undefined
        if (payload.status !== undefined) {
          if (!common.isValidShotReviewStatus(payload.status)) {
            return common.rpcFail(ctx.generation, 'muweave/invalid_review_input', 'Invalid shot review status', { retryable: false })
          }
          return common.rpcOk(ctx.generation, ctx.dramaReviews.list({ workspaceId: ws.id, ...(sceneRef ? { sceneRef } : {}), status: payload.status }))
        }
        return common.rpcOk(ctx.generation, ctx.dramaReviews.list({ workspaceId: ws.id, ...(sceneRef ? { sceneRef } : {}) }))
      }


      case 'drama.shot.review.set': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        try {
          const review = ctx.dramaReviews.set(ws.id, {
            shotRef: typeof payload.shotRef === 'string' ? payload.shotRef : '',
            sceneRef: typeof payload.sceneRef === 'string' ? payload.sceneRef : undefined,
            episodeRef: typeof payload.episodeRef === 'string' ? payload.episodeRef : undefined,
            status: payload.status as never,
            note: payload.note as never,
            tags: payload.tags as never,
            expectedRevision: payload.expectedRevision as never,
          })
          ctx.bumpGeneration()
          return common.rpcOk(ctx.generation, { review })
        } catch (err) {
          if (err instanceof common.DramaReviewInputError) {
            return common.rpcFail(ctx.generation, err.code, err.message, {
              retryable: false,
              ...(err.details ? { details: err.details } : {}),
            })
          }
          throw err
        }
      }


      case 'drama.shot.review.batch': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        try {
          const result = ctx.dramaReviews.setBatch(ws.id, payload.items as never)
          if (result.succeededCount > 0) ctx.bumpGeneration()
          return common.rpcOk(ctx.generation, result)
        } catch (err) {
          if (err instanceof common.DramaReviewInputError) {
            return common.rpcFail(ctx.generation, err.code, err.message, {
              retryable: false,
              ...(err.details ? { details: err.details } : {}),
            })
          }
          throw err
        }
      }


      case 'drama.export.manifest': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        const manifest = await common.readBundleManifestFromDisk(ws.dir)
        const index = await common.readBundleIndexFromDisk(ws.dir)
        const storyboards = index.elements.filter((el) => el.kind === 'drama.storyboard_table')
        const timelines = index.elements.filter((el) => el.kind === 'drama.edit_timeline')

        let timelineFps: number | undefined
        let timelineAspectRatio: string | undefined
        const clipBounds = new Map<string, { inMs: number; outMs: number }>()
        for (const tlSummary of timelines) {
          const tlEl = await common.readElementFromDisk(ws.dir, tlSummary.elementId)
          const tlPayload = (tlEl.payload ?? {}) as {
            fps?: unknown
            aspectRatio?: unknown
            clips?: Array<{ clip_ref?: unknown; shot_ref?: unknown; in_ms?: unknown; out_ms?: unknown }>
          }
          if (typeof tlPayload.fps === 'number' && timelineFps === undefined) timelineFps = tlPayload.fps
          if (typeof tlPayload.aspectRatio === 'string' && !timelineAspectRatio) timelineAspectRatio = tlPayload.aspectRatio
          for (const clip of tlPayload.clips ?? []) {
            const ref = typeof clip.shot_ref === 'string' ? clip.shot_ref : typeof clip.clip_ref === 'string' ? clip.clip_ref : undefined
            if (ref && typeof clip.in_ms === 'number' && typeof clip.out_ms === 'number') {
              clipBounds.set(ref, { inMs: clip.in_ms, outMs: clip.out_ms })
            }
          }
        }

        const manifestMediaByShot = new Map<string, common.DramaExportShotMediaInput[]>()
        for (const entry of manifest.bindings.shotMedia ?? []) {
          const list = manifestMediaByShot.get(entry.shotRef) ?? []
          list.push({
            role: entry.role,
            ...(entry.sha256 ? { sha256: entry.sha256 } : {}),
            ...(entry.elementId ? { elementId: entry.elementId } : {}),
            ...(entry.mime ? { mime: entry.mime } : {}),
          })
          manifestMediaByShot.set(entry.shotRef, list)
        }

        const shots: common.DramaExportShotInput[] = []
        for (const sbSummary of storyboards) {
          const sbEl = await common.readElementFromDisk(ws.dir, sbSummary.elementId)
          const sbPayload = (sbEl.payload ?? {}) as {
            rows?: Array<{
              sceneRef?: string
              shotRef?: string
              order?: number
              plannedDurationMicros?: number
              cells?: Record<string, unknown>
              linkedMedia?: common.DramaExportShotMediaInput[]
            }>
          }
          for (const row of sbPayload.rows ?? []) {
            if (!row.shotRef) continue
            const bounds = clipBounds.get(row.shotRef)
            const combinedMedia: common.DramaExportShotMediaInput[] = [
              ...(Array.isArray(row.linkedMedia) ? row.linkedMedia : []),
              ...(manifestMediaByShot.get(row.shotRef) ?? []),
            ]
            shots.push({
              order: typeof row.order === 'number' ? row.order : shots.length + 1,
              sceneRef: row.sceneRef ?? '',
              shotRef: row.shotRef,
              ...(sbSummary.episodeRef ? { episodeRef: sbSummary.episodeRef } : {}),
              plannedDurationMicros: typeof row.plannedDurationMicros === 'number' ? row.plannedDurationMicros : 0,
              ...(row.cells ? { cells: row.cells } : {}),
              ...(bounds ? { inMs: bounds.inMs, outMs: bounds.outMs } : {}),
              ...(combinedMedia.length ? { linkedMedia: combinedMedia } : {}),
            })
          }
        }

        const episodeRef = typeof payload.episodeRef === 'string' && payload.episodeRef.trim() ? payload.episodeRef.trim() : undefined
        const distinctEpisodes = [...new Set(shots.map((s) => s.episodeRef).filter((e): e is string => Boolean(e)))]
        const effectiveEpisodeRef = episodeRef ?? (distinctEpisodes.length === 1 ? distinctEpisodes[0] : undefined)
        const cutOverride = effectiveEpisodeRef ? ctx.dramaCuts.get(ws.id, effectiveEpisodeRef) : undefined
        const bible = ctx.continuityBibles.get(ws.id)

        const reviews = ctx.dramaReviews.list({ workspaceId: ws.id }).reviews
        try {
          const result = common.buildDramaExportPackage({
            format: (payload.format ?? 'cut_manifest_v1') as never,
            projectId: index.projectId,
            title: index.title,
            fps: typeof payload.fps === 'number' ? payload.fps : timelineFps,
            aspectRatio: typeof payload.aspectRatio === 'string' ? payload.aspectRatio : timelineAspectRatio,
            ...(episodeRef ? { episodeRef } : {}),
            ...(cutOverride ? { cutOverride } : {}),
            ...(bible.complianceDisclosure ? { complianceDisclosure: bible.complianceDisclosure } : {}),
            shots,
            reviews,
          })
          return common.rpcOk(ctx.generation, result)
        } catch (err) {
          if (err instanceof common.DramaExportInputError) {
            return common.rpcFail(ctx.generation, err.code, err.message, { retryable: false })
          }
          throw err
        }
      }


      case 'drama.cut.get': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        const episodeRef = typeof payload.episodeRef === 'string' && payload.episodeRef.trim() ? payload.episodeRef.trim() : undefined
        if (!episodeRef) {
          return common.rpcOk(ctx.generation, { cuts: ctx.dramaCuts.list(ws.id) })
        }
        return common.rpcOk(ctx.generation, { cut: ctx.dramaCuts.get(ws.id, episodeRef) ?? null })
      }


      case 'drama.cut.set': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        const cut = ctx.dramaCuts.set(ws.id, {
          episodeRef: typeof payload.episodeRef === 'string' ? payload.episodeRef : '',
          shotOrder: payload.shotOrder as never,
          omittedShotRefs: payload.omittedShotRefs as never,
          durationOverridesMicros: payload.durationOverridesMicros as never,
          transitions: payload.transitions as never,
          expectedRevision: payload.expectedRevision as never,
        })
        ctx.bumpGeneration()
        return common.rpcOk(ctx.generation, { cut })
      }


      case 'drama.cut.reset': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        const episodeRef = typeof payload.episodeRef === 'string' ? payload.episodeRef : ''
        const reset = ctx.dramaCuts.reset(ws.id, episodeRef)
        if (reset) ctx.bumpGeneration()
        return common.rpcOk(ctx.generation, { reset })
      }


      case 'project.bible.get': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        return common.rpcOk(ctx.generation, { bible: ctx.continuityBibles.get(ws.id) })
      }


      case 'project.bible.set': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        const bible = ctx.continuityBibles.set(ws.id, payload as never)
        ctx.bumpGeneration()
        return common.rpcOk(ctx.generation, { bible })
      }


      case 'drama.shot.review.import': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        try {
          const result = ctx.dramaReviews.importFeedback(ws.id, payload.items as never, {
            allowLocked: payload.allowLocked === true,
          })
          if (result.importedCount > 0) ctx.bumpGeneration()
          return common.rpcOk(ctx.generation, result)
        } catch (err) {
          if (err instanceof common.DramaReviewInputError) {
            return common.rpcFail(ctx.generation, err.code, err.message, { retryable: false })
          }
          throw err
        }
      }


      case 'drama.qc.report': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        const manifest = await common.readBundleManifestFromDisk(ws.dir)
        const index = await common.readBundleIndexFromDisk(ws.dir)
        const storyboards = index.elements.filter((el) => el.kind === 'drama.storyboard_table')
        const assetTables = index.elements.filter((el) => el.kind === 'drama.asset_readiness')

        const manifestMediaByShot = new Map<string, common.DramaExportShotMediaInput[]>()
        for (const entry of manifest.bindings.shotMedia ?? []) {
          const list = manifestMediaByShot.get(entry.shotRef) ?? []
          list.push({
            role: entry.role,
            ...(entry.sha256 ? { sha256: entry.sha256 } : {}),
            ...(entry.elementId ? { elementId: entry.elementId } : {}),
            ...(entry.mime ? { mime: entry.mime } : {}),
          })
          manifestMediaByShot.set(entry.shotRef, list)
        }

        const shots: common.DramaExportShotInput[] = []
        for (const sbSummary of storyboards) {
          const sbEl = await common.readElementFromDisk(ws.dir, sbSummary.elementId)
          const sbPayload = (sbEl.payload ?? {}) as {
            rows?: Array<{
              sceneRef?: string
              shotRef?: string
              order?: number
              plannedDurationMicros?: number
              linkedMedia?: common.DramaExportShotMediaInput[]
            }>
          }
          for (const row of sbPayload.rows ?? []) {
            if (!row.shotRef) continue
            const combinedMedia: common.DramaExportShotMediaInput[] = [
              ...(Array.isArray(row.linkedMedia) ? row.linkedMedia : []),
              ...(manifestMediaByShot.get(row.shotRef) ?? []),
            ]
            shots.push({
              order: typeof row.order === 'number' ? row.order : shots.length + 1,
              sceneRef: row.sceneRef ?? '',
              shotRef: row.shotRef,
              ...(sbSummary.episodeRef ? { episodeRef: sbSummary.episodeRef } : {}),
              plannedDurationMicros: typeof row.plannedDurationMicros === 'number' ? row.plannedDurationMicros : 0,
              ...(combinedMedia.length ? { linkedMedia: combinedMedia } : {}),
            })
          }
        }

        const assets: common.EpisodeQcAssetInput[] = []
        for (const atSummary of assetTables) {
          const atEl = await common.readElementFromDisk(ws.dir, atSummary.elementId)
          const atPayload = (atEl.payload ?? {}) as { assets?: common.EpisodeQcAssetInput[] }
          if (Array.isArray(atPayload.assets)) assets.push(...atPayload.assets)
        }

        const episodeRef = typeof payload.episodeRef === 'string' && payload.episodeRef.trim() ? payload.episodeRef.trim() : undefined
        const distinctEpisodes = [...new Set(shots.map((s) => s.episodeRef).filter((e): e is string => Boolean(e)))]
        const effectiveEpisodeRef = episodeRef ?? (distinctEpisodes.length === 1 ? distinctEpisodes[0] : undefined)
        const cutOverride = effectiveEpisodeRef ? ctx.dramaCuts.get(ws.id, effectiveEpisodeRef) : undefined
        const reviews = ctx.dramaReviews.list({ workspaceId: ws.id }).reviews
        const bible = ctx.continuityBibles.get(ws.id)
        const root = common.muweaveRoot(ws.dir)

        const report = common.runEpisodeQc({
          ...(episodeRef ? { episodeRef } : {}),
          shots,
          cutOverride,
          reviews,
          assets,
          bible,
          hasCasBlob: (sha) => common.fsExistsSync(common.casBlobPath(root, sha)),
        })
        return common.rpcOk(ctx.generation, report)
      }
    }
  return undefined
}
