// @ts-nocheck
import type { HostHandlerContext } from '../context'
import type { RpcEnvelope } from '../../protocol'
import { rpcFail, rpcOk } from '../../protocol'
import * as common from '../handler-common'

export async function handleProjectAction(ctx: HostHandlerContext, action: string, payload: Record<string, unknown>): Promise<RpcEnvelope<unknown> | undefined> {
  switch (action) {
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


      case 'project.list': {
        return common.rpcOk(ctx.generation, ctx.projects.list(payload.includeArchived === true))
      }


      case 'project.migration.report': {
        const legacyScheduleCount = ctx.schedule.list().entries.filter((entry) => entry.legacy === true).length
        const claimedWorkspaces = new Set<string>()
        for (const project of ctx.projects.list(false).projects) {
          for (const wsId of project.workspaceRefs) claimedWorkspaces.add(wsId)
        }
        let unclaimedBundleCount = 0
        for (const ws of ctx.workspaces.values()) {
          if (claimedWorkspaces.has(ws.id)) continue
          if (common.fsExistsSync(common.path.join(common.muweaveRoot(ws.dir), 'bundle.v1.json'))) {
            unclaimedBundleCount += 1
          }
        }
        return common.rpcOk(ctx.generation, ctx.projects.migrationReport({ legacyScheduleCount, unclaimedBundleCount }))
      }


      case 'project.diagnose': {
        try {
          if (payload.projectId !== undefined && typeof payload.projectId !== 'string') {
            throw new common.ProjectInputError('muweave/invalid_project_id', 'projectId must be a string')
          }
          return common.rpcOk(ctx.generation, await ctx.diagnoseProjects(typeof payload.projectId === 'string' ? payload.projectId : undefined))
        } catch (err) {
          if (err instanceof common.ProjectInputError) return common.rpcFail(ctx.generation, err.code, err.message, { retryable: false, ...(err.details ? { details: err.details } : {}) })
          throw err
        }
      }


      case 'project.create': {
        try {
          const project = ctx.projects.create({
            title: typeof payload.title === 'string' ? payload.title : '',
            status: typeof payload.status === 'string' ? (payload.status as never) : undefined,
            workspaceIds: common.projectCreateWorkspaceIds(payload),
          })
          ctx.bumpGeneration()
          // `{ project }` keeps create symmetric with archive/restore/activate and with clone.
          return common.rpcOk(ctx.generation, { project })
        } catch (err) {
          if (err instanceof common.ProjectInputError) return common.rpcFail(ctx.generation, err.code, err.message, { retryable: false })
          throw err
        }
      }


      case 'project.clone': {
        try {
          const result = ctx.projects.clone({
            sourceProjectId: typeof payload.sourceProjectId === 'string' ? payload.sourceProjectId : '',
            title: typeof payload.title === 'string' ? payload.title : '',
            workspaceIds: Array.isArray(payload.workspaceIds) ? (payload.workspaceIds as string[]) : undefined,
          })
          ctx.bumpGeneration()
          return common.rpcOk(ctx.generation, result)
        } catch (err) {
          if (err instanceof common.ProjectInputError) return common.rpcFail(ctx.generation, err.code, err.message, { retryable: false })
          throw err
        }
      }


      case 'project.update':

      case 'project.archive':

      case 'project.restore':

      case 'project.activate': {
        try {
          const projectId = typeof payload.projectId === 'string' ? payload.projectId : ''
          if (action === 'project.update') {
            const registry = ctx.projects.update(projectId, {
              title: typeof payload.title === 'string' ? payload.title : undefined,
              status: typeof payload.status === 'string' ? (payload.status as never) : undefined,
              coverRef: typeof payload.coverRef === 'string' ? payload.coverRef : undefined,
            })
            ctx.bumpGeneration()
            return common.rpcOk(ctx.generation, registry)
          }
          if (action === 'project.archive') {
            const project = ctx.projects.archive(projectId, typeof payload.expectedUpdatedAt === 'string' ? payload.expectedUpdatedAt : undefined)
            ctx.bumpGeneration()
            return common.rpcOk(ctx.generation, { project })
          }
          if (action === 'project.restore') {
            const project = ctx.projects.restore(projectId)
            ctx.bumpGeneration()
            return common.rpcOk(ctx.generation, { project })
          }
          const project = ctx.projects.activate(projectId)
          ctx.bumpGeneration()
          return common.rpcOk(ctx.generation, { project })
        } catch (err) {
          if (err instanceof common.ProjectInputError) return common.rpcFail(ctx.generation, err.code, err.message, { retryable: false })
          throw err
        }
      }


      case 'project.claim': {
        try {
          const workspaceId = typeof payload.workspaceId === 'string' ? payload.workspaceId.trim() : ''
          const projectId = typeof payload.projectId === 'string' ? payload.projectId.trim() : ''
          const title = typeof payload.title === 'string' ? payload.title : ''
          const status = typeof payload.status === 'string' ? (payload.status as never) : undefined
          const idempotencyKey = typeof payload.idempotencyKey === 'string' ? payload.idempotencyKey : ''
          if (!workspaceId || !ctx.workspaces.has(workspaceId)) {
            throw new common.ProjectInputError('muweave/workspace_unknown', 'Workspace is not registered')
          }
          const ws = ctx.workspaces.get(workspaceId)!
          const manifest = await common.readBundleManifestFromDisk(ws.dir)
          if (!projectId || projectId !== manifest.projectId) {
            throw new common.ProjectInputError(
              'muweave/project_id_conflict',
              'Claim projectId must match the bundle projectId',
              { bundleProjectId: manifest.projectId },
            )
          }
          const result = ctx.projects.claim({
            workspaceId,
            projectId,
            title,
            status,
            idempotencyKey,
            workspaceRegistered: true,
          })
          ctx.bumpGeneration()
          return common.rpcOk(ctx.generation, result)
        } catch (err) {
          if (err instanceof common.ProjectInputError) return common.rpcFail(ctx.generation, err.code, err.message, {
            retryable: false,
            ...(err.details ? { details: err.details } : {}),
          })
          throw err
        }
      }


      case 'project.bind':

      case 'project.unbind': {
        try {
          const projectId = typeof payload.projectId === 'string' ? payload.projectId : ''
          const workspaceId = typeof payload.workspaceId === 'string' ? payload.workspaceId : ''
          const owner = (typeof payload.owner === 'string' ? payload.owner : '') as never
          const refs = Array.isArray(payload.refs) ? (payload.refs as string[]) : undefined
          const registry =
            action === 'project.bind'
              ? ctx.projects.bind({
                  projectId,
                  workspaceId,
                  owner,
                  refs: refs ?? [],
                  expectedRevision: typeof payload.expectedRevision === 'string'
                    ? payload.expectedRevision
                    : undefined,
                  workspaceRegistered: ctx.workspaces.has(workspaceId),
                })
              : ctx.projects.unbind({ projectId, workspaceId, owner, refs })
          ctx.bumpGeneration()
          return common.rpcOk(ctx.generation, registry)
        } catch (err) {
          if (err instanceof common.ProjectInputError) return common.rpcFail(ctx.generation, err.code, err.message, {
            retryable: false,
            ...(err.details ? { details: err.details } : {}),
          })
          throw err
        }
      }
    }
  return undefined
}
