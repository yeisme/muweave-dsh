import { createHash } from 'node:crypto'
import {
  getSharedCreatorHostService,
  mountSharedMuweaveHostRoutes,
  type CreatorHostServiceOptions,
  type DshHostContextLike,
} from '@yeisme/dsh-muweave-core'
import { validateEikonaGenerationSpec } from '@yeisme/muweave-bundle'
import { registerBotTools } from './bot-tools'
import { registerGoKernelTools } from './go-tools'
import { TOOL_DEFINITION_MAP } from '@yeisme/dsh-muweave-core/tools'

export const name = '@yeisme/dsh-muweave-kit'
// Top-level inject stays empty so this module can run both at root (`role: 'host'`) AND inside
// `@deepseek-ai/dsh-agent-preset` (`role: 'agent'`, where root `connection` is absent).
export const inject: readonly string[] = []

export interface KitRuntimeSkillDef {
  name: string
  description: string
  whenToUse: string
  content: string
  source: 'runtime'
}

export const MUWEAVE_RUNTIME_SKILLS: readonly KitRuntimeSkillDef[] = [
  {
    name: 'muweave-drama-router',
    description: 'Route MuWeave creative jobs across all 10 capabilities, Go closure gates, and bundle sync.',
    whenToUse: 'Use when planning or invoking any MuWeave inspiration, script, visual, storyboard, sound, or closure workflow.',
    source: 'runtime',
    content: [
      '# MuWeave Creator Router (10/10 Capabilities)',
      '',
      '1. Use `muweave_bundle_sync` for owner projections; local Go kernel owns closure state in `.muweave/`. Never hand-edit `.muweave/` or owner databases; check markers via `muweave-bundle doctor --json`.',
      '2. For generation use `muweave_capability_catalog` (pass `capabilityId` for full input enums/defaults) -> `muweave_capability_estimate` -> `muweave_job_request` -> `muweave_job_status`. Approval happens only in the 生成台 UI; never run owner generate commands via bash.',
      '3. 10/10 Capabilities: Inspiration (`pinax.inbox.capture`, `manju-hotlist.research.query`, `anatomia.reference.analyze`), Script (`auctra.text.generate`), Visual (`eikona.image.generate`), Storyboard (`scaena.shot.draw`, `scaena.shot.video`), Sound (`sonora.sfx.generate`, `sonora.voice.tts`, `sonora.music.generate`).',
      '4. Resolve `[MuWeaveRef uri=muweave://element/...]` via `muweave_ref_resolve`. At creative forks use `ask_user_question` (2–4 options); before editing a frozen master call `muweave_impact_preview`.',
      '5. For local Go closure use `/muweave-go-closure-studio` (`muweave_project_status`, `muweave_lint_shots`, `muweave_producer_ask`) and respect Dual Hard Gates (`waiting_bible_lock` / `waiting_spend_approval`) via validated Studio v12 `#/app/<id>` links.',
    ].join('\n'),
  },
  {
    name: 'muweave-eikona-visual',
    description: 'Generate, inspect, and hand off Eikona character/scene visual elements using Sunburst pixel rules.',
    whenToUse: 'Use when generating character turnarounds, scene references, or inspecting Eikona review packets.',
    source: 'runtime',
    content: [
      '# MuWeave Eikona Visual Skill',
      '',
      '- Default live paid model: `openai/gpt-image-2.5-sunburst` on channel `noemi`.',
      '- Always pass `--quality high` and pixel `--size WxH` (e.g. `1152x2048 --aspect 9:16`). Never pass `--size 2k` or bare model names.',
      '- To generate images, estimate with `muweave_capability_estimate` (`eikona.image.generate`) then `muweave_job_request`; tell the user "等待用户在生成台批准". Do not call `eikona generate` from bash.',
      '- After `eikona review packet` or `eikona assets handoff`, run `muweave_bundle_sync` to refresh `.muweave/`.',
      '- At a creative fork use `ask_user_question` with 2–4 structured options. Before changing a frozen master call `muweave_impact_preview`.',
      '- When the user shares `[MuWeaveRef uri=muweave://element/...]` candidate or master links from the spatial reference wall, call `muweave_ref_resolve` to recover canonical `sourceRef`, `sha256`, dimensions, and shot bindings without requesting local file exports.',
    ].join('\n'),
  },
  {
    name: 'muweave-script-scene',
    description: 'Author and refine Auctra screenplay Scene Cards, beats, and candidate diffs without overwriting canon.',
    whenToUse: 'Use when drafting or revising screenplay scenes, 3-second hooks, or dramatic turns.',
    source: 'runtime',
    content: [
      '# MuWeave Script Scene Skill',
      '',
      '- Verify `.auctra/` exists before running `auctra screenplay room` commands.',
      '- All AI revisions remain candidates/drafts with `expectedRevision` and `idempotencyKey` until human review acceptance.',
    ].join('\n'),
  },
  {
    name: 'muweave-storyboard-breakdown',
    description: 'Inspect Scaena summary storyboards, 4-axis asset readiness, and edit timeline alignment.',
    whenToUse: 'Use when checking shot lists, character/location readiness axes, or episode duration budgets.',
    source: 'runtime',
    content: [
      '# MuWeave Storyboard Breakdown Skill',
      '',
      '- Verify `.scaena/project.json` exists before running `scaena` commands so empty directories are never initialized.',
      '- Use `scaena storyboard table show <ref> --view summary --json --no-remote` and `--sort=ref_asc` on `asset list`.',
      '- When given `[MuWeaveRef uri=muweave://element/...]` asset or shot links, call `muweave_ref_resolve` first to inspect 4-axis readiness (`scaenaAdmission`/`subjectFreeze`/`productionAcceptance`/`currentUsability`) and linked shots directly from `.muweave/`. At a creative fork use `ask_user_question` with 2–4 structured options.',
    ].join('\n'),
  },
  {
    name: 'muweave-schedule-plan',
    description: 'Plan publishing dates for scenes, drafts, and shots on the MuWeave schedule board.',
    whenToUse: 'Use when scheduling or rebalancing publishing slots for .muweave/ references.',
    source: 'runtime',
    content: [
      '# MuWeave Schedule Plan',
      '',
      '- Local planning data (`schedule.v1.json`), reversible and free (no UI approval needed).',
      '- Read with `muweave_schedule_list`, write with `muweave_schedule_plan` (`ref`, `date` `YYYY-MM-DD`), remove with `muweave_schedule_clear`.',
      '- Use existing `scene:`/`shot:`/element refs from `.muweave/`; one ref holds one date.',
    ].join('\n'),
  },
  {
    name: 'muweave-cli-mcp-assist',
    description: 'Guide creators on using the muweave Creator CLI, demo seed, and local/remote MCP server safely.',
    whenToUse: 'Use when the user asks how to run muweave CLI commands, seed a demo workspace, or connect external AI clients via local stdio or remote HTTP MCP.',
    source: 'runtime',
    content: [
      '# MuWeave Creator CLI & MCP Assist',
      '',
      '- Creator CLI (`muweave`): supports human-friendly output, `--json`, and `--agent` (`spec_version=1.0`).',
      '- Common commands: `muweave status`, `muweave shots list --missing keyframe`, `muweave review set <shotRef> --status approved`, `muweave export cmx3600_edl --out roughcut.edl`, `muweave demo seed`.',
      '- Local stdio MCP: `muweave mcp --workspace ${workspaceFolder}` exposes narrow read/review/export/schedule/estimate tools, `muweave://*` resources, and prompts.',
      '- Remote Streamable HTTP MCP: `muweave mcp --transport http --host 0.0.0.0 --port 3741 --auth-token <token>` (non-loopback bindings require Bearer auth).',
      '- The DSH MCP server federates 38 tools including 11 from `~/.yeisme/bin/muweave mcp --stage all`. In the creator preset, `muweave_producer_ask` separately routes a turn through the Go HTTP assistant.',
      '- Dual Hard Gates (`waiting_bible_lock` / `waiting_spend_approval`) and paid `job.approve` can never be bypassed via CLI, Bot, or MCP; humans approve via Frame Studio or same-origin UI controls.',
    ].join('\n'),
  },
  {
    name: 'muweave-go-closure-studio',
    description: 'Guide local Go closure from project status and shot lint through human decisions and Studio v12 handoff.',
    whenToUse: 'Use for 本地闭环、圣经锁定、费用审批、跨集口味 or a handoff to Frame Studio.',
    source: 'runtime',
    content: [
      '# 本地闭环与 Frame Studio v12',
      '- Start with `muweave_project_status` for the selected workspace. Check the live `closure.status` projectMatch in the drawer before acting on the served project. For mismatch or unbound, align the workspace first. Report an offline kernel as offline.',
      '- Run `muweave_lint_shots` for shot grammar. Use `muweave_producer_ask` for a Producer turn with selected refs. Present sanitized trace summaries and pending actions.',
      '- Dual Hard Gates (Go HTTP 409): for `waiting_bible_lock` send the creator to the Bible in Studio canvas. For `waiting_spend_approval` show the pending ticket and cost. `muweave_request_spend_approval` only requests a ticket with an idempotency key. Only a human approves spend in the UI. Stop at HTTP 403 and never synthesize approval headers.',
      '- Read cross-episode `taste_rules` via `muweave_list_taste_rules`. Apply active rules to later episodes of this project. Show candidates for human activation or dismissal, then re-read status before resuming.',
      '- Follow validated Studio v12 `#/app/<id>` links for analysis, script, breakdown, canvas or storyboard, and `#/agent` for the Producer. Use safe refs from the pending action. Keep filesystem paths, prompts and access tokens out of links.',
    ].join('\n'),
  },
]

export interface MuweaveKitConfig extends CreatorHostServiceOptions {
  role?: 'host' | 'agent'
}

export function apply(ctx: DshHostContextLike, config: MuweaveKitConfig = {}): void {
  const role = config.role ?? 'host'

  if (role === 'host') {
    if (typeof ctx.inject === 'function') {
      ctx.inject(['connection'], (sub) => {
        const subHostCtx: DshHostContextLike = {
          connection: sub.connection as DshHostContextLike['connection'],
          effect: (sub.effect as DshHostContextLike['effect']) ?? ctx.effect.bind(ctx),
        }
        mountSharedMuweaveHostRoutes(subHostCtx, 'muweave-kit', config)
      })
    } else if (ctx.connection?.fetch) {
      mountSharedMuweaveHostRoutes(ctx, 'muweave-kit', config)
    }
    return
  }

  // Agent preset child row (`role: 'agent'`): register scoped runtime skills & PTC tools ONLY in `muweave-creator` preset!
  const service = getSharedCreatorHostService(config)

  ctx.inject?.(['skills'], (sub) => {
    const skillsSvc = sub.skills as { register(def: KitRuntimeSkillDef): () => void } | undefined
    if (!skillsSvc?.register) return
    const subCtx = sub as { effect?: (fn: () => () => void, label?: string) => void }
    for (const skill of MUWEAVE_RUNTIME_SKILLS) {
      subCtx.effect?.(() => skillsSvc.register(skill), `muweave-kit: skill ${skill.name}`)
    }
  })

  ctx.inject?.(['tools'], (sub) => {
    const toolsSvc = sub.tools as { register(def: Record<string, unknown>): () => void } | undefined
    if (!toolsSvc?.register) return
    const subCtx = sub as { effect?: (fn: () => () => void, label?: string) => void }
    registerBotTools(toolsSvc, subCtx.effect)
    registerGoKernelTools(toolsSvc, service, subCtx.effect)

    subCtx.effect?.(
      () =>
        toolsSvc.register({
          name: 'muweave_bundle_sync',
          description: 'Synchronize bound Eikona, Auctra, Scaena, and .pi elements into the local .muweave/ materialized bundle.',
          parameters: TOOL_DEFINITION_MAP.get('muweave_bundle_sync')!.parameters,
          output: {
            schema: {
              type: 'object',
              properties: {
                ok: { type: 'boolean' },
                revision: { type: 'number' },
                total: { type: 'number' },
              },
              required: ['ok', 'revision', 'total'],
              additionalProperties: false,
            },
            render(v: { ok: boolean; revision: number; total: number }) {
              return `Synced .muweave/ bundle (revision ${v.revision}, total elements ${v.total})`
            },
            presentationMeta(args: unknown, value: unknown) {
              return TOOL_DEFINITION_MAP.get('muweave_bundle_sync')!.output.presentationMeta(args, value)
            },
          },
          async execute() {
            const res = await service.handleRpcAction('bundle.sync', {})
            if (!res.ok) return { ok: false, revision: 0, total: 0 }
            const idx = (res.data as { index: { revision: number; counts: { total: number } } }).index
            return { ok: true, revision: idx.revision, total: idx.counts.total }
          },
        }),
      'muweave-kit: tool muweave_bundle_sync',
    )

    subCtx.effect?.(
      () =>
        toolsSvc.register({
          name: 'muweave_validate_eikona_spec',
          description: 'Validate Eikona image generation model, pixel size WxH, and quality against Sunburst rules.',
          parameters: {
            type: 'object',
            properties: {
              model: { type: 'string', description: 'Slash-form model ref, e.g. openai/gpt-image-2.5-sunburst' },
              size: { type: 'string', description: 'Pixel size WxH, e.g. 1152x2048' },
              quality: { type: 'string', description: 'Quality tier, e.g. high' },
            },
            required: ['model', 'size'],
            additionalProperties: false,
          },
          output: {
            schema: {
              type: 'object',
              properties: {
                valid: { type: 'boolean' },
                code: { type: 'string' },
                message: { type: 'string' },
              },
              required: ['valid', 'code', 'message'],
              additionalProperties: false,
            },
            render(v: { valid: boolean; code: string; message: string }) {
              return v.valid ? `Valid Eikona spec: ${v.message}` : `Invalid Eikona spec [${v.code}]: ${v.message}`
            },
          },
          async execute(args: { model: string; size: string; quality?: string }) {
            const check = validateEikonaGenerationSpec(args)
            if (check.ok) {
              return {
                valid: true,
                code: 'ok',
                message: `${check.normalized.model} ${check.normalized.size} quality=${check.normalized.quality}`,
              }
            }
            return { valid: false, code: check.code, message: check.message }
          },
        }),
      'muweave-kit: tool muweave_validate_eikona_spec',
    )

    const reg = (name: string, def: Record<string, unknown>, execute: (args: any) => Promise<unknown>): void => {
      const shared = TOOL_DEFINITION_MAP.get(name)
      const merged = shared ? { ...def, description: `${shared.description}${def.description ? ` ${String(def.description)}` : ''}`, parameters: shared.parameters, output: { ...(def.output as Record<string, unknown> | undefined), presentationMeta: shared.output.presentationMeta } } : def
      subCtx.effect?.(() => toolsSvc.register({ name, ...merged, execute }), `muweave-kit: tool ${name}`)
    }
    const NO_BASH = ' Approval only happens in the MuWeave 生成台 UI by the user; the agent cannot approve and must not try to run owner generate commands through bash.'
    const fail = (res: { error?: { code?: string; message?: string } }) => ({ ok: false, code: res.error?.code ?? 'error', message: res.error?.message ?? 'failed' })
    const jobLine = (j: Record<string, any>) => {
      const slots = (j.slots ?? []) as Array<{ status: string }>
      const done = slots.filter((x) => x.status === 'done').length
      return { jobId: j.jobId, capabilityId: j.capabilityId, title: j.title, status: j.status, slotsDone: done, slotsTotal: slots.length, nextAction: j.nextAction }
    }
    const jsonOut = (v: unknown) => JSON.stringify(v)

    reg('muweave_capability_catalog', {
      description: 'List creator capabilities (compact list) or inspect full input schema/enums/defaults for one capabilityId, plus whether paid generation is enabled.' + NO_BASH,
      parameters: {
        type: 'object',
        properties: {
          capabilityId: {
            type: 'string',
            description: 'Optional capabilityId (e.g. scaena.shot.video) to return full input schema, required flags, enum options, and defaults.',
          },
        },
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: jsonOut },
    }, async (args: { capabilityId?: string } = {}) => {
      const res = await service.handleRpcAction('capability.catalog', {})
      if (!res.ok) return fail(res as never)
      const d = res.data as { paidEnabled: boolean; capabilities: Array<Record<string, any>> }
      if (typeof args?.capabilityId === 'string' && args.capabilityId.trim()) {
        const wanted = args.capabilityId.trim()
        const hit = d.capabilities.find((c) => c.capabilityId === wanted)
        if (!hit) return { ok: false, code: 'CAPABILITY_UNAVAILABLE', message: `Unknown capability: ${wanted}` }
        return {
          ok: true,
          paidEnabled: d.paidEnabled,
          capability: {
            capabilityId: hit.capabilityId,
            owner: hit.owner,
            kind: hit.kind,
            stage: hit.stage,
            title: hit.title,
            summary: hit.summary,
            costClass: hit.costClass,
            costUnit: hit.costUnit,
            available: hit.available,
            ...(hit.unavailableReason ? { unavailableReason: hit.unavailableReason } : {}),
            defaultSlots: hit.defaultSlots,
            maxSlots: hit.maxSlots,
            inputs: hit.inputs ?? [],
          },
        }
      }
      const pick = (c: Record<string, any>) => ({ capabilityId: c.capabilityId, title: c.title, stage: c.stage, costClass: c.costClass, defaultSlots: c.defaultSlots, inputs: (c.inputs ?? []).map((i: any) => i.name), ...(c.unavailableReason ? { reason: c.unavailableReason } : {}) })
      return {
        ok: true,
        paidEnabled: d.paidEnabled,
        available: d.capabilities.filter((c) => c.available).map(pick),
        unavailable: d.capabilities.filter((c) => !c.available).map(pick),
      }
    })

    reg('muweave_capability_estimate', {
      description: 'Zero-cost estimate for a capability: returns estimateId, plan lines, estimate and suggested ceiling. Creates nothing and spends nothing.' + NO_BASH,
      parameters: {
        type: 'object',
        properties: {
          capabilityId: { type: 'string', description: 'e.g. eikona.image.generate' },
          input: { type: 'object', description: 'Field values from the catalog inputs, e.g. {"prompt": "..."}' },
          slots: { type: 'number' },
          anchor: { type: 'object', description: 'Optional {episodeRef, sceneRef, shotRef, characterRefs}' },
        },
        required: ['capabilityId', 'input'],
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: jsonOut },
    }, async (args: { capabilityId: string; input: Record<string, unknown>; slots?: number; anchor?: Record<string, unknown> }) => {
      const res = await service.handleRpcAction('capability.estimate', { capabilityId: args.capabilityId, input: args.input, ...(args.slots ? { slots: args.slots } : {}), ...(args.anchor ? { anchor: args.anchor } : {}) })
      if (!res.ok) return fail(res as never)
      const e = (res.data as { estimate: Record<string, any> }).estimate
      return { ok: true, estimateId: e.estimateId, planLines: e.planLines, estimate: e.estimate, suggestedCeiling: e.suggestedCeiling, costClass: e.costClass, slots: e.slots, expiresAt: e.expiresAt }
    })

    reg('muweave_job_request', {
      description: 'Create a generation job from an estimateId. The job is created in waiting_approval and nothing is submitted to the owner. Tell the user: 等待用户在生成台批准.' + NO_BASH,
      parameters: { type: 'object', properties: { estimateId: { type: 'string' } }, required: ['estimateId'], additionalProperties: false },
      output: { schema: { type: 'object' }, render: jsonOut },
    }, async (args: { estimateId: string; anchor?: Record<string, unknown> }) => {
      const anchor = (args as any).anchor
      const idempotencyKey = `agent-${createHash('sha256').update(JSON.stringify({ estimateId: args.estimateId, anchor: anchor ?? null })).digest('hex').slice(0, 24)}`
      const prior = anchor ? await service.handleRpcAction('job.list', {}) : undefined
      const parentJobId = prior?.ok ? (prior.data as any).jobs?.find((job: any) => JSON.stringify(job.anchor ?? null) === JSON.stringify(anchor))?.jobId : undefined
      const res = await service.requestJobFromAgent({ estimateId: args.estimateId, idempotencyKey, ...(parentJobId ? { requester: { parentJobId } } as any : {}) } as any)
      if (!res.ok) return fail(res as never)
      const j = res.data as Record<string, any>
      return { ok: true, jobId: j.jobId, status: j.status, message: '等待用户在生成台批准' }
    })

    reg('muweave_drama_qc_report', {
      description: 'Run the read-only drama QC report.',
      parameters: { type: 'object', properties: { workspaceId: { type: 'string' }, episodeRef: { type: 'string' } }, additionalProperties: false },
      output: { schema: { type: 'object' }, render: jsonOut },
    }, async (args: { workspaceId?: string; episodeRef?: string }) => {
      const res = await service.handleRpcAction('drama.qc.report', args)
      return res.ok ? { ok: true, ...(res.data as Record<string, unknown>) } : fail(res as never)
    })

    reg('muweave_job_status', {
      description: 'Read status and slot progress of one job (jobId) or the recent jobs of the workspace.' + NO_BASH,
      parameters: { type: 'object', properties: { jobId: { type: 'string' } }, additionalProperties: false },
      output: { schema: { type: 'object' }, render: jsonOut },
    }, async (args: { jobId?: string }) => {
      if (args.jobId) {
        const res = await service.handleRpcAction('job.get', { jobId: args.jobId })
        if (!res.ok) return fail(res as never)
        return { ok: true, jobs: [jobLine((res.data as { job: Record<string, any> }).job)] }
      }
      const res = await service.handleRpcAction('job.list', {})
      if (!res.ok) return fail(res as never)
      return { ok: true, jobs: (res.data as { jobs: Array<Record<string, any>> }).jobs.slice(0, 20).map(jobLine) }
    })

    // Publishing board: local, reversible, spends nothing — so the agent may write it directly.
    const boardOut = (res: { ok: boolean; data?: unknown; error?: { code?: string; message?: string } }) => {
      if (!res.ok) return fail(res as never)
      const board = res.data as { entries: Array<Record<string, any>>; updatedAt: string }
      return { ok: true, entries: board.entries, updatedAt: board.updatedAt, total: board.entries.length }
    }

    reg('muweave_schedule_list', {
      description: 'List the publishing schedule board (one row per .muweave/ reference: ref, label, kind, date YYYY-MM-DD, note). Optionally filter by from/to dates.',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'Inclusive start day, YYYY-MM-DD' },
          to: { type: 'string', description: 'Inclusive end day, YYYY-MM-DD' },
        },
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: jsonOut },
    }, async (args: { from?: string; to?: string }) => {
      const res = await service.handleRpcAction('schedule.list', {})
      if (!res.ok) return fail(res as never)
      const board = res.data as { entries: Array<Record<string, any>>; updatedAt: string }
      const entries = board.entries.filter((e) => {
        const date = String(e.date ?? '')
        if (args.from && date < args.from) return false
        if (args.to && date > args.to) return false
        return true
      })
      return { ok: true, entries, updatedAt: board.updatedAt, total: entries.length }
    })

    reg('muweave_schedule_plan', {
      description: 'Plan one .muweave/ reference on a publishing day (YYYY-MM-DD). One reference holds exactly one date; planning again moves it. Local, reversible, spends nothing.',
      parameters: {
        type: 'object',
        properties: {
          ref: { type: 'string', description: 'Element id, or a bundle ref such as scene:ep01:s01' },
          date: { type: 'string', description: 'Local calendar day, YYYY-MM-DD' },
          label: { type: 'string', description: 'Display title; defaults to the ref' },
          kind: { type: 'string', description: 'Element kind or ref family, e.g. auctra.scene_card' },
          note: { type: 'string', description: 'One line about what matters that day' },
        },
        required: ['ref', 'date'],
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: jsonOut },
    }, async (args: { ref: string; date: string; label?: string; kind?: string; note?: string }) => {
      const res = await service.handleRpcAction('schedule.plan', { ...args })
      return boardOut(res as never)
    })

    reg('muweave_schedule_clear', {
      description: 'Remove one reference from the publishing schedule board.',
      parameters: {
        type: 'object',
        properties: { ref: { type: 'string', description: 'The ref to unschedule' } },
        required: ['ref'],
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: jsonOut },
    }, async (args: { ref: string }) => {
      const res = await service.handleRpcAction('schedule.clear', { ref: args.ref })
      return boardOut(res as never)
    })

    const ALL_MEDIA_ROLES = ['keyframe', 'reference', 'video', 'voice', 'music', 'sfx'] as const

    reg('muweave_drama_shots_list', {
      description: 'List storyboard shots with director review status and 6-track media readiness. Optional filters: sceneRef, status, missing role.',
      parameters: TOOL_DEFINITION_MAP.get('muweave_drama_shots_list')!.parameters,
      output: { schema: { type: 'object' }, render: jsonOut },
    }, async (args: { workspaceId?: string; sceneRef?: string; episodeRef?: string; reviewStatus?: string; missingRole?: string; status?: string; missing?: string }) => {
      const reviewStatus = args.reviewStatus ?? args.status
      const missingRole = args.missingRole ?? args.missing
      const scope = {
        ...(typeof args.workspaceId === 'string' ? { workspaceId: args.workspaceId } : {}),
      }
      const [tablesRes, reviewsRes] = await Promise.all([
        service.handleRpcAction('bundle.elements.list', { ...scope, kind: 'drama.storyboard_table', ...(typeof args.episodeRef === 'string' ? { episodeRef: args.episodeRef } : {}) }),
        service.handleRpcAction('drama.shot.review.list', scope),
      ])
      if (!tablesRes.ok) return fail(tablesRes as never)
      const reviewsMap = new Map<string, { status: string; note?: string }>()
      if (reviewsRes.ok) {
        const recs = (reviewsRes.data as { reviews?: Array<{ shotRef: string; status: string; note?: string }> }).reviews ?? []
        for (const rec of recs) reviewsMap.set(rec.shotRef, rec)
      }
      const tables = (tablesRes.data as { elements?: Array<{ elementId: string }> }).elements ?? []
      const shots: Array<Record<string, unknown>> = []
      for (const tbl of tables) {
        const detail = await service.handleRpcAction('bundle.element.get', { elementId: tbl.elementId })
        if (!detail.ok) continue
        const rows = ((detail.data as { element?: { payload?: { rows?: Array<Record<string, any>> } } }).element?.payload?.rows ?? [])
        for (const row of rows) {
          const shotRef = String(row.shotRef ?? '')
          const sceneRef = String(row.sceneRef ?? '')
          const review = reviewsMap.get(shotRef)
          const actualReviewStatus = review?.status ?? 'draft'
          const linked = Array.isArray(row.linkedMedia) ? (row.linkedMedia as Array<{ role?: string }>) : []
          const linkedRoles = [...new Set(linked.map((m) => String(m.role ?? '')).filter(Boolean))]
          const missingRoles = ALL_MEDIA_ROLES.filter((role) => !linkedRoles.includes(role))
          if (args.sceneRef && sceneRef !== args.sceneRef) continue
          if (reviewStatus && actualReviewStatus !== reviewStatus) continue
          if (missingRole && !missingRoles.includes(missingRole as (typeof ALL_MEDIA_ROLES)[number])) continue
          shots.push({
            shotRef,
            sceneRef,
            order: Number(row.order ?? 0),
            plannedDurationMs: Math.round(Number(row.plannedDurationMicros ?? 0) / 1000),
            reviewStatus: actualReviewStatus,
            ...(review?.note ? { reviewNote: review.note } : {}),
            linkedRoles,
            missingRoles,
          })
        }
      }
      return { ok: true, total: shots.length, shots }
    })

    reg('muweave_drama_review_set', {
      description: 'Update director review status, note, or tags for one storyboard shot. Local, reversible, spends nothing.',
      parameters: TOOL_DEFINITION_MAP.get('muweave_drama_review_set')!.parameters,
      output: { schema: { type: 'object' }, render: jsonOut },
    }, async (args: { workspaceId?: string; shotRef: string; sceneRef?: string; episodeRef?: string; status: string; note?: string; tags?: string[]; expectedRevision?: number }) => {
      const res = await service.handleRpcAction('drama.shot.review.set', { ...args })
      if (!res.ok) return fail(res as never)
      const review = (res.data as { review?: Record<string, unknown> }).review
      return { ok: true, review }
    })

    reg('muweave_drama_export', {
      description: 'Export a sanitized rough-cut package (cut_manifest_v1, cmx3600_edl, or shotlist_csv) with zero host paths or credentials.',
      parameters: TOOL_DEFINITION_MAP.get('muweave_drama_export')!.parameters,
      output: { schema: { type: 'object' }, render: jsonOut },
    }, async (args: { workspaceId?: string; format: string; fps?: number; aspectRatio?: string; episodeRef?: string }) => {
      const res = await service.handleRpcAction('drama.export.manifest', { ...args })
      if (!res.ok) return fail(res as never)
      const exp = res.data as Record<string, unknown>
      return {
        ok: true,
        filename: exp.filename,
        mimeType: exp.mimeType,
        shotCount: exp.shotCount,
        totalDurationMs: exp.totalDurationMs,
        fps: exp.fps,
        aspectRatio: exp.aspectRatio,
        content: exp.content,
      }
    })

    reg('muweave_project_diagnose', {
      description: 'Run read-only project diagnosis and registry v1->v2 migration readiness report.',
      parameters: {
        type: 'object',
        properties: {
          projectId: { type: 'string', description: 'Optional projectId to scope diagnosis' },
        },
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: jsonOut },
    }, async (args: { projectId?: string }) => {
      const [diagRes, migRes] = await Promise.all([
        service.handleRpcAction('project.diagnose', args.projectId ? { projectId: args.projectId } : {}),
        service.handleRpcAction('project.migration.report', {}),
      ])
      if (!diagRes.ok) return fail(diagRes as never)
      return {
        ok: true,
        reports: (diagRes.data as { reports?: unknown[] }).reports ?? [],
        ...(migRes.ok ? { migrationReport: migRes.data } : {}),
      }
    })

    reg('muweave_ref_resolve', {
      description: 'Resolve one or more muweave://element/... URIs or [MuWeaveRef ...] lines into sanitized .muweave/ metadata, matched sub-items, linked shots, and 4-axis readiness. Read-only; never reads owner SQLite or exposes host paths/raw prompts.',
      parameters: {
        type: 'object',
        properties: {
          uris: {
            type: 'array',
            items: { type: 'string' },
            description: 'List of muweave://element/... URIs to resolve (max 64)',
          },
          text: {
            type: 'string',
            description: 'Raw text or Markdown containing [MuWeaveRef ...] lines or muweave://element/... URIs',
          },
        },
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: jsonOut },
    }, async (args: { uris?: string[]; text?: string }) => {
      const res = await service.handleRpcAction('bundle.refs.resolve', {
        ...(Array.isArray(args.uris) ? { uris: args.uris } : {}),
        ...(typeof args.text === 'string' ? { text: args.text } : {}),
      })
      if (!res.ok) return fail(res as never)
      const data = res.data as { resolved?: unknown[]; unresolved?: unknown[] }
      return {
        ok: true,
        resolved: data.resolved ?? [],
        unresolved: data.unresolved ?? [],
        total: (data.resolved ?? []).length,
      }
    })
  })
}
