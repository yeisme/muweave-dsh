// @ts-nocheck
import type { HostHandlerContext } from '../context'
import type { RpcEnvelope } from '../../protocol'
import { rpcFail, rpcOk } from '../../protocol'
import * as common from '../handler-common'

export async function handleBundleAction(ctx: HostHandlerContext, action: string, payload: Record<string, unknown>): Promise<RpcEnvelope<unknown> | undefined> {
  switch (action) {
      case 'workspace.list': {
        const items = Array.from(ctx.workspaces.keys()).map((id) => ctx.describeWorkspace(id)!)
        return common.rpcOk(ctx.generation, { workspaces: items })
      }


      case 'workspace.register': {
        const requested = typeof payload.workspaceDir === 'string' ? payload.workspaceDir.trim() : ''
        if (!requested) return common.rpcFail(ctx.generation, 'muweave/workspace_path_rejected', 'workspaceDir is required', { retryable: false })
        const label = typeof payload.label === 'string' ? payload.label.trim() : ''
        const workspace = ctx.registerWorkspaceInternal(ctx.assertRegisterableWorkspace(requested), label || undefined)
        return common.rpcOk(ctx.generation, { workspace })
      }


      case 'bundle.status': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        const desc = ctx.describeWorkspace(ws.id)!
        if (!desc.hasBundle) {
          return common.rpcOk(ctx.generation, { initialized: false, workspace: desc })
        }
        await common.readBundleManifestFromDisk(ws.dir)
        const index = await common.readBundleIndexFromDisk(ws.dir)
        return common.rpcOk(ctx.generation, { initialized: true, workspace: desc, index })
      }


      case 'bundle.bind': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        const target = typeof payload.target === 'string' ? payload.target : ''
        const ref = typeof payload.ref === 'string' ? payload.ref.trim() : ''
        if (!common.isBindingTarget(target) || !ref) {
          return common.rpcFail(ctx.generation, 'muweave/invalid_binding_target', 'Binding target is not allowlisted', { retryable: false })
        }
        const manifest = await common.bindBundleRef(ws.dir, target, ref)
        ctx.bumpGeneration()
        return common.rpcOk(ctx.generation, { manifest })
      }


      case 'bundle.sync': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        const index = await common.syncBundle({
          workspaceDir: ws.dir,
          runner: ctx.runner,
          includeHarness: payload.includeHarness === true,
        })
        ctx.bumpGeneration()
        return common.rpcOk(ctx.generation, { index })
      }



      case 'bundle.elements.list': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        await common.readBundleManifestFromDisk(ws.dir)
        const index = await common.readBundleIndexFromDisk(ws.dir)
        const elements = payload.includeHarness === true ? index.elements : index.elements.filter((element) => element.domain !== 'harness')
        const filtered = common.filterElements(elements, {
          domain: typeof payload.domain === 'string' ? (payload.domain as common.MuweaveDomain) : undefined,
          kind: typeof payload.kind === 'string' ? (payload.kind as common.MuweaveElementKind) : undefined,
          sourceOwner: typeof payload.sourceOwner === 'string' ? (payload.sourceOwner as common.MuweaveSourceOwner) : undefined,
          episodeRef: typeof payload.episodeRef === 'string' ? payload.episodeRef : undefined,
          sceneRef: typeof payload.sceneRef === 'string' ? payload.sceneRef : undefined,
          characterRef: typeof payload.characterRef === 'string' ? payload.characterRef : undefined,
          query: typeof payload.query === 'string' ? payload.query : undefined,
        })
        return common.rpcOk(ctx.generation, {
          projectId: index.projectId,
          title: index.title,
          revision: index.revision,
          ownerStates: index.ownerStates,
          elements: filtered,
        })
      }


      case 'bundle.element.get': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        const elementId = String(payload.elementId ?? '')
        if (!elementId) return common.rpcFail(ctx.generation, 'muweave/missing_element_id', 'elementId is required')
        const element = await common.readElementFromDisk(ws.dir, elementId)
        return common.rpcOk(ctx.generation, { element })
      }


      case 'bundle.refs.resolve': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        if (payload.uris !== undefined && (!Array.isArray(payload.uris) || payload.uris.some((u) => typeof u !== 'string'))) {
          return common.rpcFail(ctx.generation, 'muweave/invalid_payload', 'uris must be an array of strings', { retryable: false })
        }
        if (payload.text !== undefined && typeof payload.text !== 'string') {
          return common.rpcFail(ctx.generation, 'muweave/invalid_payload', 'text must be a string', { retryable: false })
        }
        const rawUris = (payload.uris as string[] | undefined) ?? []
        const rawText = (payload.text as string | undefined) ?? ''

        const unresolved: common.UnresolvedAgentRefV1[] = []
        const seenRawUris = new Set<string>()
        const orderedItems: Array<
          | { kind: 'invalid'; entry: common.UnresolvedAgentRefV1 }
          | { kind: 'parsed'; parsed: ReturnType<typeof common.parseAgentRefUris>[number] }
        > = []

        for (const item of rawUris) {
          const parsedList = common.parseAgentRefUris(item)
          if (parsedList.length === 0) {
            orderedItems.push({ kind: 'invalid', entry: { rawUri: common.sanitizeUnresolvedUri(item), reason: 'invalid_or_unsafe_uri' } })
            continue
          }
          for (const parsed of parsedList) {
            if (!seenRawUris.has(parsed.rawUri)) {
              seenRawUris.add(parsed.rawUri)
              orderedItems.push({ kind: 'parsed', parsed })
            }
          }
        }
        if (rawText) {
          for (const parsed of common.parseAgentRefUris(rawText)) {
            if (!seenRawUris.has(parsed.rawUri)) {
              seenRawUris.add(parsed.rawUri)
              orderedItems.push({ kind: 'parsed', parsed })
            }
          }
        }

        if (orderedItems.length > common.REFS_RESOLVE_MAX_ITEMS) {
          return common.rpcFail(
            ctx.generation,
            'muweave/batch_limit_exceeded',
            `bundle.refs.resolve accepts at most ${common.REFS_RESOLVE_MAX_ITEMS} references per request`,
            { retryable: false },
          )
        }

        const resolved: common.ResolvedAgentRefV1[] = []
        const hasAnyParsed = orderedItems.some((item) => item.kind === 'parsed')
        if (!hasAnyParsed) {
          for (const item of orderedItems) {
            if (item.kind === 'invalid') unresolved.push(item.entry)
          }
          const result: common.BundleRefsResolveResultV1 = { resolved, unresolved }
          return common.rpcOk(ctx.generation, result)
        }

        let shotMedia: Array<{ shotRef: string; sha256?: string; elementId?: string; artifactId?: string }> = []
        try {
          const manifest = await common.readBundleManifestFromDisk(ws.dir)
          shotMedia = manifest.bindings.shotMedia ?? []
        } catch (err) {
          if (err instanceof common.BundleValidationError && err.code === 'bundle_not_initialized') {
            for (const item of orderedItems) {
              if (item.kind === 'invalid') unresolved.push(item.entry)
              else unresolved.push({ rawUri: item.parsed.rawUri, reason: 'bundle_not_initialized' })
            }
            const result: common.BundleRefsResolveResultV1 = { resolved, unresolved }
            return common.rpcOk(ctx.generation, result)
          }
          throw err
        }

        const elementCache = new Map<string, MuweaveElementV1 | null>()
        const loadElement = async (elementId: string): Promise<MuweaveElementV1 | null> => {
          if (elementCache.has(elementId)) return elementCache.get(elementId)!
          try {
            const el = await common.readElementFromDisk(ws.dir, elementId)
            elementCache.set(elementId, el)
            return el
          } catch {
            elementCache.set(elementId, null)
            return null
          }
        }

        for (const item of orderedItems) {
          if (item.kind === 'invalid') {
            unresolved.push(item.entry)
            continue
          }
          const parsed = item.parsed
          const el = await loadElement(parsed.elementId)
          if (!el) {
            unresolved.push({ rawUri: parsed.rawUri, reason: 'element_not_found' })
            continue
          }

          let subItem: common.ResolvedAgentRefSubItemV1 | undefined
          let fourAxes: common.ResolvedAgentRefV1['fourAxes']
          const linkedShotSet = new Set<string>()
          const elPayload = (el.payload ?? {}) as Record<string, unknown>
          let missingSubItem = false

          if (el.kind === 'eikona.candidate_group') {
            const candidates = Array.isArray(elPayload.candidates) ? (elPayload.candidates as Array<Record<string, unknown>>) : []
            const hasSubSelector = Boolean(parsed.artifactId || parsed.handle || parsed.sha256)
            if (hasSubSelector) {
              const matched = candidates.find((c) => {
                if (parsed.artifactId && String(c.artifactId ?? '') !== parsed.artifactId) return false
                if (parsed.handle && String(c.handle ?? '') !== parsed.handle) return false
                if (parsed.sha256 && !common.matchesSha256Prefix(typeof c.sha256 === 'string' ? c.sha256 : undefined, parsed.sha256)) return false
                return true
              })
              if (matched) {
                const w = typeof matched.width === 'number' && Number.isFinite(matched.width) && matched.width > 0 ? matched.width : undefined
                const h = typeof matched.height === 'number' && Number.isFinite(matched.height) && matched.height > 0 ? matched.height : undefined
                const ratio = w && h ? Math.round(Math.min(10, Math.max(0.1, w / h)) * 10_000) / 10_000 : undefined
                const candSha = typeof matched.sha256 === 'string' && common.isSha256Digest(matched.sha256) ? matched.sha256 : undefined
                const candArtifactId = typeof matched.artifactId === 'string' && matched.artifactId ? matched.artifactId : undefined
                subItem = {
                  kind: 'eikona_candidate',
                  ...(candArtifactId ? { artifactId: candArtifactId } : {}),
                  ...(typeof elPayload.runId === 'string' && elPayload.runId ? { runId: elPayload.runId } : parsed.runId ? { runId: parsed.runId } : {}),
                  ...(typeof matched.handle === 'string' && matched.handle ? { handle: matched.handle } : {}),
                  ...(typeof matched.role === 'string' && matched.role ? { role: matched.role } : {}),
                  ...(candSha ? { sha256: candSha } : {}),
                  ...(w ? { width: w } : {}),
                  ...(h ? { height: h } : {}),
                  ...(ratio !== undefined ? { aspectRatio: ratio } : {}),
                  ...(typeof matched.overallScore === 'number' && Number.isFinite(matched.overallScore) ? { overallScore: matched.overallScore } : {}),
                  ...(typeof matched.modelRef === 'string' && matched.modelRef ? { modelRef: matched.modelRef } : {}),
                }
                for (const m of shotMedia) {
                  if (
                    (candSha && m.sha256 === candSha) ||
                    (m.elementId === el.elementId && (!m.artifactId || !candArtifactId || m.artifactId === candArtifactId))
                  ) {
                    linkedShotSet.add(m.shotRef)
                  }
                }
              } else if (parsed.artifactId || parsed.handle || !common.matchesSha256Prefix(el.digest, parsed.sha256)) {
                missingSubItem = true
              }
            }
            if (!subItem && !missingSubItem) {
              for (const m of shotMedia) {
                if (m.elementId === el.elementId || (m.sha256 && (el.mediaBlobs ?? []).some((b) => b.blobDigest === m.sha256))) {
                  linkedShotSet.add(m.shotRef)
                }
              }
            }
          } else if (el.kind === 'eikona.handoff') {
            const hdl = typeof elPayload.handle === 'string' && elPayload.handle ? elPayload.handle : undefined
            const artId = typeof elPayload.artifactId === 'string' && elPayload.artifactId ? elPayload.artifactId : undefined
            if (parsed.handle && hdl && parsed.handle !== hdl) {
              missingSubItem = true
            } else if (parsed.artifactId && artId && parsed.artifactId !== artId) {
              missingSubItem = true
            } else if (hdl || artId) {
              const sha = el.mediaBlobs?.[0]?.blobDigest
              subItem = {
                kind: 'eikona_handoff',
                ...(artId ? { artifactId: artId } : {}),
                ...(typeof elPayload.runId === 'string' && elPayload.runId ? { runId: elPayload.runId } : {}),
                ...(hdl ? { handle: hdl } : {}),
                ...(el.role ? { role: el.role } : {}),
                ...(typeof elPayload.replacementStatus === 'string' ? { status: elPayload.replacementStatus } : {}),
                ...(sha ? { sha256: sha } : {}),
              }
            }
            for (const m of shotMedia) {
              if (m.elementId === el.elementId || (m.sha256 && (el.mediaBlobs ?? []).some((b) => b.blobDigest === m.sha256))) {
                linkedShotSet.add(m.shotRef)
              }
            }
          } else if (el.kind === 'drama.asset_readiness') {
            const assets = Array.isArray(elPayload.assets) ? (elPayload.assets as Array<Record<string, unknown>>) : []
            if (parsed.assetRef) {
              const matched = assets.find((a) => String(a.assetRef ?? '') === parsed.assetRef)
              if (!matched) {
                missingSubItem = true
              } else {
                const axes = (matched.axes ?? {}) as Record<string, unknown>
                fourAxes = {
                  scaenaAdmission: String(axes.scaenaAdmission ?? 'pending'),
                  subjectFreeze: String(axes.subjectFreeze ?? 'unfrozen'),
                  productionAcceptance: String(axes.productionAcceptance ?? 'pending'),
                  currentUsability: String(axes.currentUsability ?? 'blocked'),
                }
                subItem = {
                  kind: 'drama_asset',
                  assetRef: String(matched.assetRef),
                  ...(typeof matched.role === 'string' && matched.role ? { role: matched.role } : {}),
                  ...(typeof matched.status === 'string' && matched.status ? { status: matched.status } : {}),
                  ...(typeof matched.versionRef === 'string' && matched.versionRef ? { versionRef: matched.versionRef } : {}),
                  ...(typeof matched.parsedVersion === 'number' && Number.isFinite(matched.parsedVersion) ? { parsedVersion: matched.parsedVersion } : {}),
                }
                for (const m of shotMedia) {
                  if (m.elementId === el.elementId && (!m.artifactId || m.artifactId === parsed.assetRef)) {
                    linkedShotSet.add(m.shotRef)
                  }
                }
              }
            }
          } else if (el.kind === 'drama.storyboard_table') {
            const rows = Array.isArray(elPayload.rows) ? (elPayload.rows as Array<Record<string, unknown>>) : []
            if (parsed.shotRef) {
              const matched = rows.find((r) => {
                if (String(r.shotRef ?? '') !== parsed.shotRef) return false
                if (parsed.sceneRef && String(r.sceneRef ?? '') !== parsed.sceneRef) return false
                return true
              })
              if (!matched) {
                missingSubItem = true
              } else {
                const sRef = String(matched.shotRef)
                subItem = {
                  kind: 'drama_shot',
                  shotRef: sRef,
                  ...(typeof matched.sceneRef === 'string' && matched.sceneRef ? { sceneRef: matched.sceneRef } : {}),
                  status: el.status,
                }
                linkedShotSet.add(sRef)
              }
            } else if (parsed.sceneRef) {
              const sceneRows = rows.filter((r) => String(r.sceneRef ?? '') === parsed.sceneRef)
              if (sceneRows.length === 0) {
                missingSubItem = true
              } else {
                subItem = { kind: 'element', sceneRef: parsed.sceneRef }
                for (const r of sceneRows) {
                  if (typeof r.shotRef === 'string' && r.shotRef) linkedShotSet.add(r.shotRef)
                }
              }
            } else {
              for (const sRef of el.shotRefs ?? []) linkedShotSet.add(sRef)
            }
          } else {
            for (const sRef of el.shotRefs ?? []) linkedShotSet.add(sRef)
            for (const m of shotMedia) {
              if (m.elementId === el.elementId || (m.sha256 && (el.mediaBlobs ?? []).some((b) => b.blobDigest === m.sha256))) {
                linkedShotSet.add(m.shotRef)
              }
            }
          }

          if (missingSubItem) {
            unresolved.push({ rawUri: parsed.rawUri, reason: 'sub_item_not_found' })
            continue
          }

          const linkedShots = [...linkedShotSet]
          const cleanMediaBlobs = common.sanitizeMediaBlobsForRef(el.mediaBlobs)
          const rawResolved: common.ResolvedAgentRefV1 = {
            rawUri: parsed.rawUri,
            elementId: el.elementId,
            domain: el.domain,
            kind: el.kind,
            title: el.title,
            ...(el.subtitle ? { subtitle: el.subtitle } : {}),
            owner: el.sourceOwner,
            sourceRef: el.sourceRef,
            ...(el.sourceRevision ? { sourceRevision: el.sourceRevision } : {}),
            status: el.status,
            ...(el.stale ? { stale: true } : {}),
            digest: el.digest,
            ...(cleanMediaBlobs ? { mediaBlobs: cleanMediaBlobs } : {}),
            ...(subItem ? { subItem } : {}),
            ...(linkedShots.length > 0 ? { linkedShots } : {}),
            ...(fourAxes ? { fourAxes } : {}),
            ...(() => {
              const note = typeof elPayload.continuityNotes === 'string'
                ? elPayload.continuityNotes
                : typeof ctx.continuityBibles?.get === 'function'
                  ? ctx.continuityBibles.get(ws.id)?.complianceDisclosure
                  : undefined
              const safe = typeof note === 'string' ? common.stripHostPaths(note).slice(0, 2048) : ''
              return safe ? { continuityNotes: safe } : {}
            })(),
          }

          const stripped = common.stripHostPaths(rawResolved)
          if (common.findPlaintextCredential(stripped)) {
            unresolved.push({ rawUri: '[redacted-uri]', reason: 'redacted_unsafe_payload' })
            continue
          }
          resolved.push(stripped)
        }

        const result: common.BundleRefsResolveResultV1 = { resolved, unresolved }
        return common.rpcOk(ctx.generation, result)
      }


      case 'media.token.issue': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        const blobDigest = String(payload.blobDigest ?? '')
        const mimeType = typeof payload.mimeType === 'string' ? payload.mimeType : 'image/png'
        if (!common.MEDIA_MIME_TYPES.has(mimeType)) return common.rpcFail(ctx.generation, 'muweave/unsupported_media_type', 'Media MIME type is not allowlisted')
        if (!common.isSha256Digest(blobDigest)) {
          return common.rpcFail(ctx.generation, 'muweave/invalid_digest', 'blobDigest must be a valid 64-hex sha256:<hex> digest')
        }
        if (!common.fsExistsSync(common.casBlobPath(common.muweaveRoot(ws.dir), blobDigest))) {
          return common.rpcFail(ctx.generation, 'muweave/media_not_found', 'CAS blob does not exist in workspace .muweave/')
        }
        const token = ctx.issueMediaToken(ws.id, blobDigest, mimeType)
        return common.rpcOk(ctx.generation, {
          token,
          url: `${common.MUWEAVE_MEDIA_PATH}?token=${encodeURIComponent(token)}`,
          expiresInMs: ctx.mediaTtlMs,
        })
      }


      case 'media.token.issue_batch': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        if (!Array.isArray(payload.items)) {
          return common.rpcFail(ctx.generation, 'muweave/invalid_payload', 'items must be an array', { retryable: false })
        }
        if (payload.items.length > common.MEDIA_BATCH_MAX_ITEMS) {
          return common.rpcFail(
            ctx.generation,
            'muweave/batch_limit_exceeded',
            `media.token.issue_batch accepts at most ${common.MEDIA_BATCH_MAX_ITEMS} items per request`,
            { retryable: false },
          )
        }
        const grants: Record<string, common.MediaTokenGrantV1> = {}
        const missingSet = new Set<string>()
        const root = common.muweaveRoot(ws.dir)

        for (const rawItem of payload.items) {
          if (typeof rawItem !== 'object' || rawItem === null || Array.isArray(rawItem)) {
            return common.rpcFail(ctx.generation, 'muweave/invalid_payload', 'Each batch item must be an object with blobDigest', { retryable: false })
          }
          const rec = rawItem as Record<string, unknown>
          const blobDigest = typeof rec.blobDigest === 'string' ? rec.blobDigest : ''
          const mimeType = typeof rec.mimeType === 'string' ? rec.mimeType : 'image/png'
          if (!common.MEDIA_MIME_TYPES.has(mimeType)) {
            return common.rpcFail(ctx.generation, 'muweave/unsupported_media_type', 'Media MIME type is not allowlisted', { retryable: false })
          }
          if (!common.isSha256Digest(blobDigest)) {
            return common.rpcFail(ctx.generation, 'muweave/invalid_digest', 'blobDigest must be a valid 64-hex sha256:<hex> digest', { retryable: false })
          }
          if (grants[blobDigest] || missingSet.has(blobDigest)) continue
          if (!common.fsExistsSync(common.casBlobPath(root, blobDigest))) {
            missingSet.add(blobDigest)
            continue
          }
          const token = ctx.issueMediaToken(ws.id, blobDigest, mimeType)
          grants[blobDigest] = {
            token,
            url: `${common.MUWEAVE_MEDIA_PATH}?token=${encodeURIComponent(token)}`,
            expiresInMs: ctx.mediaTtlMs,
          }
        }
        const result: common.MediaTokenBatchResultV1 = { grants, missing: [...missingSet] }
        return common.rpcOk(ctx.generation, result)
      }


      case 'workspace.tabs.get': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        return common.rpcOk(ctx.generation, { config: ctx.workspaceTabs.get(ws.id) })
      }


      case 'workspace.tabs.save': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        const config = ctx.workspaceTabs.save(ws.id, payload as common.WorkspaceTabsSaveInputV1)
        ctx.bumpGeneration()
        return common.rpcOk<common.WorkspaceTabsResultV1>(ctx.generation, {
          config,
          ...(common.isLegacyVisualPreset(payload.presetId) ? { deprecation: common.LEGACY_PRESET_DEPRECATION } : {}),
        })
      }


      case 'workspace.tabs.reset': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        const config = ctx.workspaceTabs.reset(ws.id)
        ctx.bumpGeneration()
        return common.rpcOk(ctx.generation, { config })
      }
    }
  return undefined
}
