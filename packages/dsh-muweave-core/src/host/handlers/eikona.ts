// @ts-nocheck
import type { HostHandlerContext } from '../context'
import type { RpcEnvelope } from '../../protocol'
import { rpcFail, rpcOk } from '../../protocol'
import * as common from '../handler-common'

export async function handleEikonaAction(ctx: HostHandlerContext, action: string, payload: Record<string, unknown>): Promise<RpcEnvelope<unknown> | undefined> {
  switch (action) {
      case 'eikona.spec.validate': {
        const check = common.validateEikonaGenerationSpec({
          model: String(payload.model ?? 'openai/gpt-image-2.5-sunburst'),
          size: String(payload.size ?? '1152x2048'),
          quality: typeof payload.quality === 'string' ? payload.quality : 'high',
          aspect: typeof payload.aspect === 'string' ? payload.aspect : '9:16',
          channel: typeof payload.channel === 'string' ? payload.channel : 'noemi',
        })
        if (!check.ok) {
          return common.rpcFail(ctx.generation, check.code, check.message, { retryable: false })
        }
        return common.rpcOk(ctx.generation, { valid: true, normalized: check.normalized })
      }


      case 'eikona.feedback.decide': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        const runId = String(payload.runId ?? '').trim()
        const artifactId = String(payload.artifactId ?? '').trim()
        if (payload.decision !== 'accept' && payload.decision !== 'reject') {
          return common.rpcFail(ctx.generation, 'eikona/invalid_decision', "decision must be 'accept' or 'reject'")
        }
        const decision = payload.decision
        const reason = String(payload.reason ?? 'composition').trim()
        const idempotencyKey = String(payload.idempotencyKey ?? '')
        if (!runId || !artifactId) {
          return common.rpcFail(ctx.generation, 'eikona/missing_target', 'runId and artifactId are required')
        }
        return ctx.executeControlledMutation({
          workspace: ws,
          action: `eikona.feedback.${decision}`,
          owner: 'eikona',
          idempotencyKey,
          canonicalPayload: { runId, artifactId, decision, reason },
          invoke: async () => {
            const res = await ctx.runner(
              'eikona',
              ['feedback', decision, runId, '--artifact', artifactId, '--reason', reason, '--json'],
              { cwd: ws.dir },
            )
            if (common.isTimedOut(res)) {
              return { status: 'unknown', errorCode: 'TIMEOUT_AMBIGUOUS' }
            }
            if (res.exitCode !== 0) {
              return { status: 'failed', errorCode: 'EIKONA_FEEDBACK_FAILED' }
            }
            await common.syncBundle({ workspaceDir: ws.dir, runner: ctx.runner })
            return { status: 'completed', receipt: { runId, artifactId, decision } }
          },
        })
      }


      case 'eikona.asset.bind': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        const handle = String(payload.handle ?? '').trim()
        const role = String(payload.role ?? 'character').trim()
        const idempotencyKey = String(payload.idempotencyKey ?? '')
        if (!handle) return common.rpcFail(ctx.generation, 'eikona/missing_handle', 'handle is required')
        return ctx.executeControlledMutation({
          workspace: ws,
          action: 'eikona.asset.bind',
          owner: 'eikona',
          idempotencyKey,
          canonicalPayload: { handle, role },
          invoke: async () => {
            const res = await ctx.runner('eikona', ['assets', 'bind', handle, '--role', role, '--json'], { cwd: ws.dir })
            if (common.isTimedOut(res)) return { status: 'unknown' }
            if (res.exitCode !== 0) return { status: 'failed', errorCode: 'EIKONA_BIND_FAILED' }
            await common.bindBundleRef(ws.dir, 'eikona-handle', handle)
            await common.syncBundle({ workspaceDir: ws.dir, runner: ctx.runner })
            return { status: 'completed', receipt: { handle, role } }
          },
        })
      }


      case 'eikona.asset.handoff': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        const handle = String(payload.handle ?? '').trim()
        const idempotencyKey = String(payload.idempotencyKey ?? '')
        if (!handle) return common.rpcFail(ctx.generation, 'eikona/missing_handle', 'handle is required')
        return ctx.executeControlledMutation({
          workspace: ws,
          action: 'eikona.asset.handoff',
          owner: 'eikona',
          idempotencyKey,
          canonicalPayload: { handle },
          invoke: async () => {
            const res = await ctx.runner('eikona', ['assets', 'handoff', handle, '--json'], { cwd: ws.dir })
            if (common.isTimedOut(res)) return { status: 'unknown' }
            if (res.exitCode !== 0) return { status: 'failed', errorCode: 'EIKONA_HANDOFF_FAILED' }
            await common.bindBundleRef(ws.dir, 'eikona-handle', handle)
            await common.syncBundle({ workspaceDir: ws.dir, runner: ctx.runner })
            return { status: 'completed', receipt: { handle, handedOff: true } }
          },
        })
      }
    }
  return undefined
}
