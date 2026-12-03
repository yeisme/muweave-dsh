// @ts-nocheck
import { isSafeGoIdentifier } from '../../go-kernel/types'
import { buildStudioDeepLink } from '../../studio-link'
import { rpcFail, rpcOk, type RpcEnvelope } from '../../protocol'
import type { HostHandlerContext } from '../context'

export interface RpcCallSecurityContext {
  isSameOriginBrowser?: boolean
  hasHumanIntentHeader?: boolean
}

function asTrimmedString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

export async function handleClosureAction(
  ctx: HostHandlerContext,
  action: string,
  payload: Record<string, unknown>,
  callCtx: RpcCallSecurityContext = {},
): Promise<RpcEnvelope<unknown> | undefined> {
  if (!action.startsWith('closure.') && !action.startsWith('go.mcp.')) {
    return undefined
  }

  switch (action) {
    case 'closure.status': {
      const workspaceId = asTrimmedString(payload.workspaceId)
      const snapshot = await ctx.getClosureSnapshotForWorkspace(workspaceId)
      return rpcOk(ctx.generation, snapshot)
    }

    case 'closure.projects.list': {
      if (payload.workspaceId !== undefined && !isSafeGoIdentifier(payload.workspaceId)) {
        return rpcFail(ctx.generation, 'muweave/invalid_workspace', 'Invalid workspace identifier', { retryable: false })
      }
      const result = await ctx.goKernel.listProjects()
      const workspaceProjectId = ctx.readWorkspaceProjectId(asTrimmedString(payload.workspaceId))
      const projectMatch = result.active_project_id
        ? (!workspaceProjectId ? 'unbound' : workspaceProjectId === result.active_project_id ? 'matched' : 'mismatch')
        : undefined
      return rpcOk(ctx.generation, { ...result, ...(workspaceProjectId && { workspaceProjectId }), ...(projectMatch && { projectMatch }) })
    }

    case 'closure.events.poll': {
      const sinceSeq = typeof payload.sinceSeq === 'number' && Number.isFinite(payload.sinceSeq)
        ? Math.max(0, Math.floor(payload.sinceSeq))
        : 0
      const limit = typeof payload.limit === 'number' && Number.isFinite(payload.limit)
        ? Math.max(1, Math.min(200, Math.floor(payload.limit)))
        : 50
      return rpcOk(ctx.generation, ctx.goEventRelay.poll(sinceSeq, limit))
    }

    case 'closure.assistant.capabilities': {
      const res = await ctx.goKernel.getAssistantCapabilities()
      if (!res.ok) {
        return rpcFail(ctx.generation, `muweave/go_${res.status}`, res.message, { retryable: res.status === 'offline' })
      }
      return rpcOk(ctx.generation, res.data)
    }

    case 'closure.assistant.sessions.list': {
      const res = await ctx.goKernel.listAssistantSessions()
      if (!res.ok) {
        return rpcFail(ctx.generation, `muweave/go_${res.status}`, res.message, { retryable: res.status === 'offline' })
      }
      return rpcOk(ctx.generation, { sessions: res.sessions })
    }

    case 'closure.assistant.sessions.create': {
      const title = asTrimmedString(payload.title)
      const route = asTrimmedString(payload.route)
      const projectId = asTrimmedString(payload.project_id) ?? asTrimmedString(payload.projectId)
      const res = await ctx.goKernel.createAssistantSession({
        ...(title ? { title } : {}),
        ...(route ? { route } : {}),
        ...(projectId ? { project_id: projectId } : {}),
      })
      if (!res.ok) {
        return rpcFail(ctx.generation, `muweave/go_${res.status}`, res.message, { retryable: res.status === 'offline' })
      }
      return rpcOk(ctx.generation, { session: res.session })
    }

    case 'closure.assistant.sessions.get': {
      const sessionId = asTrimmedString(payload.sessionId) ?? asTrimmedString(payload.session_id)
      if (!sessionId) {
        return rpcFail(ctx.generation, 'muweave/invalid_payload', 'sessionId is required', { retryable: false })
      }
      const res = await ctx.goKernel.getAssistantSession(sessionId)
      if (!res.ok) {
        return rpcFail(ctx.generation, `muweave/go_${res.status}`, res.message, { retryable: res.status === 'offline' })
      }
      return rpcOk(ctx.generation, { session: res.session })
    }

    case 'closure.assistant.turn': {
      const message = asTrimmedString(payload.message) ?? asTrimmedString(payload.prompt)
      if (!message) {
        return rpcFail(ctx.generation, 'muweave/invalid_payload', 'message is required', { retryable: false })
      }
      let sessionId = asTrimmedString(payload.sessionId) ?? asTrimmedString(payload.session_id)
      const route = asTrimmedString(payload.route)
      const projectId = asTrimmedString(payload.project_id) ?? asTrimmedString(payload.projectId)
      if (!sessionId) {
        const created = await ctx.goKernel.createAssistantSession({
          title: 'DSH 对话协作',
          ...(route ? { route } : {}),
          ...(projectId ? { project_id: projectId } : {}),
        })
        if (!created.ok) {
          return rpcFail(ctx.generation, `muweave/go_${created.status}`, created.message, { retryable: created.status === 'offline' })
        }
        sessionId = created.session.id
      }
      const selectedRefsRaw = Array.isArray(payload.selected_refs)
        ? payload.selected_refs
        : Array.isArray(payload.selectedRefs)
          ? payload.selectedRefs
          : Array.isArray(payload.selection)
            ? payload.selection
            : []
      const selectedRefs = selectedRefsRaw.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      const idempotencyKey = asTrimmedString(payload.idempotency_key) ?? asTrimmedString(payload.idempotencyKey)

      const res = await ctx.goKernel.sendAssistantTurn(sessionId, {
        message,
        ...(route ? { route } : {}),
        ...(projectId ? { project_id: projectId } : {}),
        ...(selectedRefs.length > 0 ? { selected_refs: selectedRefs } : {}),
        ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
      })
      if (!res.ok) {
        const studioUrl = res.gateCode
          ? buildStudioDeepLink({
              baseUrl: ctx.goKernel.studioBaseUrl,
              app: res.gateCode === 'waiting_bible_lock' ? 'canvas' : 'storyboard',
              view: res.gateCode === 'waiting_spend_approval' ? 'cost' : 'bible',
            })
          : undefined
        return rpcFail(
          ctx.generation,
          res.gateCode ? `muweave/gate_${res.gateCode.replace(/^waiting_/, '')}` : `muweave/go_${res.status}`,
          res.message,
          {
            retryable: res.status === 'offline',
            ...(res.gateCode || studioUrl ? { details: { ...(res.gateCode ? { gateCode: res.gateCode } : {}), ...(studioUrl ? { studioUrl } : {}), httpStatus: res.httpStatus } } : {}),
          },
        )
      }
      return rpcOk(ctx.generation, {
        sessionId,
        turn: res.turn,
        studioBaseUrl: ctx.goKernel.studioBaseUrl,
      })
    }

    case 'closure.taste_rule.toggle': {
      const id = asTrimmedString(payload.id) ?? asTrimmedString(payload.ruleId)
      if (!id) {
        return rpcFail(ctx.generation, 'muweave/invalid_payload', 'rule id is required', { retryable: false })
      }
      const status = payload.status === 'dismissed' ? 'dismissed' : 'active'
      const res = await ctx.goKernel.toggleTasteRule(id, status)
      if (!res.ok) {
        return rpcFail(ctx.generation, `muweave/${res.code}`, res.message, { retryable: false })
      }
      ctx.bumpGeneration()
      return rpcOk(ctx.generation, { rule: res.rule })
    }

    case 'closure.spend.approve': {
      if (!callCtx.isSameOriginBrowser || !callCtx.hasHumanIntentHeader) {
        return rpcFail(
          ctx.generation,
          'APPROVAL_REQUIRED',
          'Spend approval requires explicit human action from the same-origin browser UI',
          { retryable: false },
        )
      }
      const approvalId = asTrimmedString(payload.approvalId) ?? asTrimmedString(payload.approval_id)
      if (!approvalId) {
        return rpcFail(ctx.generation, 'muweave/invalid_payload', 'approvalId is required', { retryable: false })
      }
      const res = await ctx.goKernel.approveSpend(approvalId)
      if (!res.ok) {
        const studioUrl = res.gateCode
          ? buildStudioDeepLink({
              baseUrl: ctx.goKernel.studioBaseUrl,
              app: res.gateCode === 'waiting_bible_lock' ? 'canvas' : 'storyboard',
            })
          : undefined
        return rpcFail(
          ctx.generation,
          res.httpStatus === 403 ? 'APPROVAL_REQUIRED' : res.gateCode ? `muweave/gate_${res.gateCode.replace(/^waiting_/, '')}` : `muweave/${res.code}`,
          res.message,
          {
            retryable: false,
            ...(res.gateCode || studioUrl ? { details: { ...(res.gateCode ? { gateCode: res.gateCode } : {}), ...(studioUrl ? { studioUrl } : {}), httpStatus: res.httpStatus } } : {}),
          },
        )
      }
      ctx.bumpGeneration()
      return rpcOk(ctx.generation, { approval: res.approval })
    }

    case 'go.mcp.list': {
      const res = await ctx.goMcpBridge.listTools()
      if (!res.ok) {
        return rpcFail(ctx.generation, res.code, res.message, { retryable: false })
      }
      return rpcOk(ctx.generation, { source: res.source, tools: res.tools })
    }

    case 'go.mcp.call': {
      const name = asTrimmedString(payload.name) ?? asTrimmedString(payload.toolName)
      if (!name) {
        return rpcFail(ctx.generation, 'muweave/invalid_payload', 'MCP tool name is required', { retryable: false })
      }
      const args =
        payload.arguments && typeof payload.arguments === 'object' && !Array.isArray(payload.arguments)
          ? (payload.arguments as Record<string, unknown>)
          : {}
      const res = await ctx.goMcpBridge.callTool(name, args, {
        allowedRoots: ctx.getAllowedRoots(),
        resolveWorkspaceDir: (wsId) => ctx.resolveWorkspaceDirStrict(wsId),
        studioBaseUrl: ctx.goKernel.studioBaseUrl,
      })
      if (!res.ok) {
        return rpcFail(ctx.generation, res.code, res.message, { retryable: false })
      }
      let outData = res.data
      if (name === 'muweave_project_status' && outData && typeof outData === 'object' && !Array.isArray(outData)) {
        const rec = outData as Record<string, unknown>
        const proj = rec.project && typeof rec.project === 'object' ? (rec.project as { project_id?: unknown }) : undefined
        const goProjId = typeof proj?.project_id === 'string' ? proj.project_id.trim() : undefined
        const wsId = asTrimmedString(args.workspaceId) ?? asTrimmedString(payload.workspaceId)
        const wsProjId = typeof ctx.readWorkspaceProjectId === 'function' ? ctx.readWorkspaceProjectId(wsId) : undefined
        const projectMatch = goProjId ? (!wsProjId ? 'unbound' : wsProjId === goProjId ? 'matched' : 'mismatch') : undefined
        if (projectMatch) {
          outData = { ...rec, ...(wsProjId ? { workspaceProjectId: wsProjId } : {}), projectMatch }
        }
      }
      return rpcOk(ctx.generation, {
        toolName: res.toolName,
        data: outData,
        isError: res.isError,
        ...(res.studioDeepLink ? { studioDeepLink: res.studioDeepLink } : {}),
      })
    }

    default:
      return undefined
  }
}
