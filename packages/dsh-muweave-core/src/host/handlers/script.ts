// @ts-nocheck
import type { HostHandlerContext } from '../context'
import type { RpcEnvelope } from '../../protocol'
import { rpcFail, rpcOk } from '../../protocol'
import * as common from '../handler-common'

export async function handleScriptAction(ctx: HostHandlerContext, action: string, payload: Record<string, unknown>): Promise<RpcEnvelope<unknown> | undefined> {
  switch (action) {
      case 'auctra.scene_card.save': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        if (!common.fsExistsSync(common.path.join(ws.dir, '.auctra'))) {
          return common.rpcFail(ctx.generation, 'UNINITIALIZED_OWNER', 'Workspace lacks .auctra/ marker; refusing write')
        }
        const sceneRef = String(payload.sceneRef ?? '').trim()
        const expectedRevision = String(payload.expectedRevision ?? '').trim()
        const idempotencyKey = String(payload.idempotencyKey ?? '')
        const cardDraft = (payload.card ?? {}) as Record<string, unknown>
        if (!sceneRef || !expectedRevision) {
          return common.rpcFail(ctx.generation, 'auctra/missing_revision_or_ref', 'sceneRef and expectedRevision are required')
        }
        return ctx.executeControlledMutation({
          workspace: ws,
          action: 'auctra.scene_card.save',
          owner: 'auctra',
          idempotencyKey,
          expectedRevision,
          canonicalPayload: { sceneRef, expectedRevision, cardDraft },
          invoke: async () => {
            const tmpReqDir = common.path.join(ctx.pluginDataDir, 'tmp-requests')
            await common.mkdir(tmpReqDir, { recursive: true })
            const reqFile = common.path.join(tmpReqDir, `scene-card-${common.randomUUID().slice(0, 8)}.json`)
            await common.writeFile(reqFile, JSON.stringify(cardDraft), { mode: 0o600 })
            const res = await ctx.runner(
              'auctra',
              [
                'screenplay',
                'room',
                'scene-card',
                'save',
                sceneRef,
                '--project',
                ws.dir,
                '--request-file',
                reqFile,
                '--expected-revision',
                expectedRevision,
                '--idempotency-key',
                idempotencyKey,
                '--json',
              ],
              { cwd: ws.dir },
            )
            if (common.isTimedOut(res)) return { status: 'unknown' }
            if (res.stdout.includes('version_conflict') || res.exitCode === 409) {
              return { status: 'failed', errorCode: 'REVISION_CONFLICT' }
            }
            if (res.exitCode !== 0) return { status: 'failed', errorCode: 'AUCTRA_SAVE_FAILED' }
            await common.bindBundleRef(ws.dir, 'auctra-scene', sceneRef)
            await common.syncBundle({ workspaceDir: ws.dir, runner: ctx.runner })
            return { status: 'completed', receipt: { sceneRef, previousRevision: expectedRevision } }
          },
        })
      }


      case 'auctra.scene_card.submit': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        if (!common.fsExistsSync(common.path.join(ws.dir, '.auctra'))) {
          return common.rpcFail(ctx.generation, 'UNINITIALIZED_OWNER', 'Workspace lacks .auctra/ marker; refusing submit')
        }
        const sceneRef = String(payload.sceneRef ?? '').trim()
        const expectedRevision = String(payload.expectedRevision ?? '').trim()
        const idempotencyKey = String(payload.idempotencyKey ?? '')
        if (!sceneRef || !expectedRevision) {
          return common.rpcFail(ctx.generation, 'auctra/missing_revision_or_ref', 'sceneRef and expectedRevision are required')
        }
        return ctx.executeControlledMutation({
          workspace: ws,
          action: 'auctra.scene_card.submit',
          owner: 'auctra',
          idempotencyKey,
          expectedRevision,
          canonicalPayload: { sceneRef, expectedRevision },
          invoke: async () => {
            const res = await ctx.runner(
              'auctra',
              [
                'screenplay',
                'room',
                'scene-card',
                'submit',
                sceneRef,
                '--project',
                ws.dir,
                '--expected-revision',
                expectedRevision,
                '--idempotency-key',
                idempotencyKey,
                '--json',
              ],
              { cwd: ws.dir },
            )
            if (common.isTimedOut(res)) return { status: 'unknown' }
            if (res.exitCode !== 0) return { status: 'failed', errorCode: 'AUCTRA_SUBMIT_FAILED' }
            await common.syncBundle({ workspaceDir: ws.dir, runner: ctx.runner })
            return { status: 'completed', receipt: { sceneRef, submittedRevision: expectedRevision } }
          },
        })
      }
    }
  return undefined
}
