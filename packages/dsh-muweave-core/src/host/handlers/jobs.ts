// @ts-nocheck
import type { HostHandlerContext } from '../context'
import type { RpcEnvelope } from '../../protocol'
import { rpcFail, rpcOk } from '../../protocol'
import * as common from '../handler-common'

export async function handleJobsAction(ctx: HostHandlerContext, action: string, payload: Record<string, unknown>): Promise<RpcEnvelope<unknown> | undefined> {
  switch (action) {
      case 'adapter.custom.list': {
        return common.rpcOk(ctx.generation, {
          adapters: ctx.customAdapters.list(),
          presets: common.CUSTOM_ADAPTER_PRESETS,
        })
      }


      case 'adapter.custom.save': {
        const adapter = ctx.customAdapters.save(payload.adapter ?? payload)
        ctx.bumpGeneration()
        return common.rpcOk(ctx.generation, { adapter })
      }


      case 'adapter.custom.remove': {
        const adapterId = typeof payload.adapterId === 'string' ? payload.adapterId : ''
        const removed = ctx.customAdapters.remove(adapterId)
        if (removed) ctx.bumpGeneration()
        return common.rpcOk(ctx.generation, { removed })
      }


      case 'adapter.custom.test': {
        const adapterId = typeof payload.adapterId === 'string' ? payload.adapterId.trim() : ''
        const cfg = adapterId ? ctx.customAdapters.get(adapterId) : undefined
        if (!cfg) {
          return common.rpcFail(ctx.generation, 'muweave/adapter_not_found', `Custom adapter not found: ${adapterId}`, { retryable: false })
        }
        const report = await common.testCustomAdapter(cfg, ctx.runner, ctx.fetchImpl)
        return common.rpcOk(ctx.generation, report)
      }


      case 'cli.catalog': {
        return common.rpcOk(ctx.generation, { operations: common.ALLOWLISTED_CLI_CARDS })
      }


      case 'cli.run_allowlisted': {
        const ws = ctx.resolveWorkspace(payload.workspaceId)
        const operationId = String(payload.operationId ?? '')
        const card = common.ALLOWLISTED_CLI_CARDS.find((c) => c.operationId === operationId)
        if (!card) {
          return common.rpcFail(ctx.generation, 'untrusted_execution_rejected', `Operation not in fixed allowlist: ${operationId}`)
        }
        if (card.requiresMarker === 'auctra' && !common.fsExistsSync(common.path.join(ws.dir, '.auctra'))) {
          return common.rpcFail(ctx.generation, 'uninitialized_owner', 'Workspace does not contain .auctra/ marker')
        }
        if (card.requiresMarker === 'scaena' && !common.fsExistsSync(common.path.join(ws.dir, '.scaena', 'project.json'))) {
          return common.rpcFail(ctx.generation, 'uninitialized_owner', 'Workspace does not contain .scaena/project.json marker')
        }
        if (operationId === 'bundle.doctor') {
          return common.rpcOk(ctx.generation, {
            operationId,
            exitCode: 0,
            summary: ctx.describeWorkspace(ws.id),
          })
        }
        if (operationId === 'bundle.validate') {
          const report = await common.validateBundleOnDisk(ws.dir)
          return common.rpcOk(ctx.generation, { operationId, exitCode: report.ok ? 0 : 1, summary: report })
        }
        let cmdBin = 'eikona'
        let cmdArgs: string[] = ['doctor', '--agent']
        if (operationId === 'eikona.models.recommend') {
          cmdBin = 'eikona'
          cmdArgs = ['models', 'recommend', '--agent']
        } else if (operationId === 'auctra.room.describe') {
          cmdBin = 'auctra'
          cmdArgs = ['screenplay', 'room', 'describe', '--project', ws.dir, '--json']
        } else if (operationId === 'scaena.production.doctor') {
          cmdBin = 'scaena'
          cmdArgs = ['production', 'doctor', '--project', ws.dir, '--agent', '--no-remote']
        }
        const execRes = await ctx.runner(cmdBin, cmdArgs, { cwd: ws.dir, timeoutMs: 10_000 })
        return common.rpcOk(ctx.generation, {
          operationId,
          exitCode: execRes.exitCode,
          outputExcerpt: common.stripHostPaths(execRes.stdout.slice(0, 2000)),
        })
      }


      case 'templates.list': {
        const category = typeof payload.category === 'string' ? payload.category : undefined
        const query = typeof payload.query === 'string' ? payload.query.trim().toLowerCase() : ''
        let items: common.TemplateCatalogEntryV1[] = [...BUILTIN_CREATOR_TEMPLATES]

        if (ctx.templateRegistryUrl && ctx.fetchImpl) {
          try {
            const url = new URL('/v1/template-catalog?kind=prompt&limit=60', ctx.templateRegistryUrl)
            if (query) url.searchParams.set('q', query)
            const resp = await ctx.fetchImpl(url, {
              method: 'GET',
              headers: { accept: 'application/json' },
              signal: AbortSignal.timeout(2500),
            })
            if (resp.ok) {
              const body = (await resp.json()) as { items?: Array<Record<string, unknown>> }
              if (Array.isArray(body.items)) {
                for (const r of body.items) {
                  const preview = (r.preview ?? {}) as Record<string, unknown>
                  const rawSlots = Array.isArray(preview.slots) ? preview.slots : []
                  items.push({
                    templateRef: String(r.ref ?? `promptrepo://registry/${String(r.release_id ?? 'rel')}`),
                    releaseId: String(r.release_id ?? 'rel'),
                    title: String(r.title ?? r.ref ?? 'Template'),
                    category: 'drama',
                    version: String(r.version ?? '1.0.0'),
                    digest: String(r.digest ?? common.sha256Digest(String(r.ref ?? ''))),
                    summary: String(r.summary ?? '来自 Template Registry 的已发布模板'),
                    slots: rawSlots.map((s) => {
                      const sl = (s ?? {}) as Record<string, unknown>
                      return {
                        name: String(sl.name ?? 'input'),
                        label: String(sl.label ?? sl.name ?? '输入'),
                        inputType: sl.input_type === 'enum' ? 'enum' : 'text',
                        required: Boolean(sl.required),
                        ...(Array.isArray(sl.options) ? { options: sl.options.map(String) } : {}),
                      }
                    }),
                  })
                }
              }
            }
          } catch {
            // Offline / unreachable Template Registry degrades gracefully to local reviewed builtin catalog
          }
        }

        if (category) items = items.filter((t) => t.category === category)
        if (query) {
          items = items.filter((t) => `${t.title} ${t.summary} ${t.templateRef}`.toLowerCase().includes(query))
        }
        return common.rpcOk(ctx.generation, { templates: items })
      }


      case 'templates.render_preview': {
        const templateRef = String(payload.templateRef ?? '')
        const values = (payload.values ?? {}) as Record<string, unknown>
        const tpl = common.BUILTIN_CREATOR_TEMPLATES.find((t) => t.templateRef === templateRef)
        if (!tpl) {
          return common.rpcFail(ctx.generation, 'template/not_found', `Unknown templateRef: ${templateRef}`)
        }
        for (const slot of tpl.slots) {
          const val = String(values[slot.name] ?? '').trim()
          if (slot.required && !val) {
            return common.rpcFail(ctx.generation, 'template/missing_required_slot', `缺少必填插槽：${slot.label}`)
          }
        }
        const slotSummary = tpl.slots
          .map((s) => {
            const val = String(values[s.name] ?? '').trim()
            return val ? `- ${s.label}: ${val}` : undefined
          })
          .filter(Boolean)
          .join('\n')
        const structuredInstruction = [`[TemplateRef: ${tpl.templateRef}]`, `任务：${tpl.title}`, slotSummary]
          .filter(Boolean)
          .join('\n')
        return common.rpcOk(ctx.generation, {
          templateRef: tpl.templateRef,
          digest: tpl.digest,
          structuredInstruction,
        })
      }


      case 'timing.projection': {
        const nowMs = Date.now()
        const spans: common.TimingSpanProjectionV1[] = Array.from(ctx.operations.values()).map((op) => {
          const startedMs = Date.parse(op.createdAt) || nowMs
          const endMs =
            op.status === 'completed' || op.status === 'failed' || op.status === 'cancelled'
              ? Date.parse(op.updatedAt) || nowMs
              : nowMs
          return {
            spanId: `span_${op.operationRef}`,
            operationRef: op.operationRef,
            owner: op.owner,
            stageLabel: op.action,
            status: op.status,
            startedAt: op.createdAt,
            updatedAt: op.updatedAt,
            elapsedMs: Math.max(0, endMs - startedMs),
            idempotencyKey: op.idempotencyKey,
            ...(op.errorCode ? { blockerReason: op.errorCode } : {}),
            nextAction: common.operationNextAction(op.status),
          }
        })
        for (const job of ctx.capabilities.engine.list()) {
          const startedMs = Date.parse(job.createdAt) || nowMs
          const endMs = ['completed', 'failed', 'cancelled'].includes(job.status) ? Date.parse(job.updatedAt) || nowMs : nowMs
          spans.push({
            spanId: `span_job_${job.jobId}`,
            operationRef: job.jobId,
            owner: 'dsh',
            stageLabel: job.capabilityId,
            status: job.status,
            startedAt: job.createdAt,
            updatedAt: job.updatedAt,
            elapsedMs: Math.max(0, endMs - startedMs),
            idempotencyKey: job.idempotencyKey,
            ...(job.errorCode ? { blockerReason: job.errorCode } : {}),
            nextAction: job.nextAction === 'review' ? 'human_review' : job.nextAction === 'reconcile' ? 'reconcile_original' : job.nextAction === 'wait' ? 'inspect' : job.nextAction,
            jobRef: job.jobId,
            ...(job.requester?.taskId ? { taskRef: job.requester.taskId } : {}),
            ...(job.traceId ? { traceId: job.traceId } : {}),
          })
        }
        const snapshot: common.TimingProjectionSnapshotV1 = {
          capturedAt: new Date(nowMs).toISOString(),
          activeCount: spans.filter((s) => s.status === 'running' || s.status === 'queued').length,
          waitingHumanCount: spans.filter((s) => s.status === 'waiting_approval' || s.status === 'waiting_for_human').length,
          reconcileRequiredCount: spans.filter((s) => s.status === 'reconcile_required' || s.status === 'unknown').length,
          spans,
        }
        return common.rpcOk(ctx.generation, snapshot)
      }


      case 'operation.reconcile': {
        const operationRef = String(payload.operationRef ?? '').trim()
        const existing = ctx.operations.get(operationRef)
        if (!existing) {
          return common.rpcFail(ctx.generation, 'NOT_FOUND', `Unknown operationRef: ${operationRef}`)
        }
        if (existing.status !== 'reconcile_required' && existing.status !== 'unknown') {
          return common.rpcOk(ctx.generation, { operation: existing })
        }
        const ws = ctx.resolveWorkspace(existing.workspaceId)
        if (existing.owner === 'auctra' && common.fsExistsSync(common.path.join(ws.dir, '.auctra'))) {
          const recRes = await ctx.runner(
            'auctra',
            [
              'screenplay',
              'room',
              'receipt',
              'reconcile',
              '--operation',
              existing.action.replace('auctra.', 'screenplay.room.'),
              '--idempotency-key',
              existing.idempotencyKey,
              '--project',
              ws.dir,
              '--json',
            ],
            { cwd: ws.dir },
          )
          const outcome = common.reconcileOutcome(recRes.stdout, recRes.exitCode, {
            operationRef: existing.operationRef,
            idempotencyKey: existing.idempotencyKey,
            workspaceId: existing.workspaceId,
          })
          if (outcome === 'completed') {
            const settled: common.OperationRecordView = { ...existing, status: outcome, updatedAt: new Date().toISOString() }
            ctx.operations.set(operationRef, settled)
            ctx.bumpGeneration()
            await ctx.persistStateAtomic().catch(() => undefined)
            return common.rpcOk(ctx.generation, { operation: settled })
          }
          if (outcome === 'failed') {
            const settled: common.OperationRecordView = { ...existing, status: 'failed', updatedAt: new Date().toISOString(), errorCode: 'OWNER_RECONCILE_FAILED' }
            ctx.operations.set(operationRef, settled)
            ctx.bumpGeneration()
            await ctx.persistStateAtomic().catch(() => undefined)
            return common.rpcFail(ctx.generation, 'OWNER_RECONCILE_FAILED', 'Owner reconciliation reported failure', { retryable: false, operationRef })
          }
          return common.rpcFail(ctx.generation, 'RECONCILE_REQUIRED', 'Original operation outcome remains unknown', { retryable: false, operationRef })
        }
        return common.rpcFail(ctx.generation, 'CAPABILITY_UNAVAILABLE', 'No structured reconcile adapter is available for this owner', {
          retryable: false,
          operationRef,
        })
      }
    }
  return undefined
}
