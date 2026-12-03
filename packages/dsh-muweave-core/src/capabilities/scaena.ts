import { copyFile, lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { stripHostPaths } from '@yeisme/muweave-bundle'
import { normalizeMediaMime } from './media-probe'
import {
  MAX_OUTPUT_BYTES,
  ceilingFor,
  deepFind,
  extractOwnerErrorCode,
  freeCost,
  inputText,
  isFiniteNumber,
  isNonEmptyString,
  isSafeIdentifier,
  normalizeSha256,
  ownerOutputDir,
  parseOwnerJson,
  sanitizeDiagnostic,
  sanitizeDirKey,
  sha256OfBytes,
  unwrapData,
  usd,
  wasTimeout,
  withRequestFile,
  type AdapterContext,
  type CapabilityAdapter,
  type CapabilityInput,
  type PollOutcome,
} from './types'

/*
 * Verified against `agent/scaena` Phase 4/5 CLI contracts (`T4-05`, `T4-06`, `T5-03`):
 *   scaena.shot.video:
 *     estimate: scaena video generate --model <id> --prompt-file <f> --duration <sec> --ratio <r> --task-mode <m> --dry-run --no-remote --json
 *     submit:   scaena video generate --model <id> --prompt-file <f> --duration <sec> --ratio <r> --task-mode <m>
 *               --max-cost-usd <n> --idempotency-key <key> [--allow-unknown-cost] --no-remote --json
 *     poll:     scaena video task show --model <id> --task <task_id> --no-remote --json
 *               + scaena video task download --model <id> --task <task_id> --output .muweave/tmp-downloads/<jobId>/output.mp4 --overwrite --max-download-bytes 67108864 --no-remote --json
 *     cancel:   scaena video task cancel --model <id> --task <task_id> --no-remote --json
 *   scaena.shot.draw:
 *     estimate: scaena draw plan --slot <slot> --count <n> [--graph <g>] --no-remote --json
 *     submit:   scaena draw run --slot <slot> --count <n> [--graph <g>] --confirm --no-remote --json
 *     poll:     scaena draw status --shot <shot_ref> [--graph <g>] --no-remote --json
 */

const VIDEO_DURATIONS = ['4', '5', '6', '8', '10'] as const
const VIDEO_RATIOS = ['9:16', '16:9', '1:1', '3:4', '4:3'] as const
/** Exact values accepted by `scaena video generate --task-mode`: text, reference, edit, extend, frames. */
const VIDEO_TASK_MODES = ['text', 'reference', 'edit', 'extend', 'frames'] as const
const VIDEO_TASK_MODE_ALIASES: Readonly<Record<string, (typeof VIDEO_TASK_MODES)[number]>> = {
  text_to_video: 'text',
  reference_to_video: 'reference',
  image_to_video: 'frames',
}
const DEFAULT_VIDEO_MODEL = 'grok-imagine-video'
const DONE = new Set(['succeeded', 'completed', 'complete', 'done', 'ready'])
const FAILED = new Set(['failed', 'error', 'cancelled', 'canceled', 'rejected', 'timeout', 'expired'])
const COST_KEYS = ['estimated_usd', 'estimated_cost_usd', 'estimate_usd', 'cost_usd', 'total_usd'] as const
const ACTUAL_KEYS = ['actual_usd', 'actual_cost_usd'] as const
const TASK_KEYS = ['task_id', 'taskId', 'job_id', 'jobId', 'id'] as const
const IDEM_PREFIX = 'idem:'

function parseVideoOptions(input: CapabilityInput):
  | { ok: true; model: string; duration: string; ratio: string; taskMode: string }
  | { ok: false; error: string } {
  const model = inputText(input, 'model') || DEFAULT_VIDEO_MODEL
  if (!isSafeIdentifier(model)) return { ok: false, error: 'Invalid video model identifier' }

  const rawDur = input.duration !== undefined && input.duration !== '' ? String(input.duration).trim() : '5'
  const durNum = Number(rawDur)
  if (!Number.isInteger(durNum) || durNum < 1 || durNum > 30) {
    return { ok: false, error: 'duration must be an integer between 1 and 30' }
  }

  const ratio = inputText(input, 'ratio') || '9:16'
  if (!(VIDEO_RATIOS as readonly string[]).includes(ratio)) {
    return { ok: false, error: `Unsupported ratio: ${ratio}` }
  }

  const rawMode = inputText(input, 'taskMode') || 'text'
  const taskMode = VIDEO_TASK_MODE_ALIASES[rawMode] ?? rawMode
  if (!(VIDEO_TASK_MODES as readonly string[]).includes(taskMode)) {
    return { ok: false, error: `Unsupported taskMode: ${rawMode}` }
  }

  return { ok: true, model, duration: String(durNum), ratio, taskMode }
}

function encodeVideoRef(model: string, ref: string): string {
  return `${model}::${ref}`
}

function decodeVideoRef(ownerJobRef: string): { model?: string; ref: string } {
  const sep = ownerJobRef.indexOf('::')
  if (sep < 0) return { ref: ownerJobRef }
  return { model: ownerJobRef.slice(0, sep) || undefined, ref: ownerJobRef.slice(sep + 2) }
}

export function scaenaVideoOutputPath(ctx: AdapterContext, jobKey: string): string {
  return path.join(ownerOutputDir(ctx, jobKey), 'output.mp4')
}

export const scaenaShotVideo: CapabilityAdapter = {
  binary: 'scaena',
  descriptor: {
    capabilityId: 'scaena.shot.video',
    owner: 'scaena',
    kind: 'video',
    stage: 'storyboard',
    title: '为镜头生成视频',
    summary: '用 Scaena 生成镜头视频（全模型费用封顶、无条件幂等预留、受控下载与容器校验）。',
    costClass: 'paid',
    costUnit: 'usd',
    defaultSlots: 1,
    maxSlots: 1,
    inputs: [
      { name: 'prompt', label: '视频描述', inputType: 'textarea', required: true },
      { name: 'model', label: '视频模型', inputType: 'text', required: false, defaultValue: DEFAULT_VIDEO_MODEL },
      { name: 'duration', label: '时长（秒）', inputType: 'enum', required: false, options: [...VIDEO_DURATIONS], defaultValue: '5' },
      { name: 'ratio', label: '画幅比例', inputType: 'enum', required: false, options: [...VIDEO_RATIOS], defaultValue: '9:16' },
      { name: 'taskMode', label: '任务模式', inputType: 'enum', required: false, options: [...VIDEO_TASK_MODES], defaultValue: 'text' },
    ],
  },

  async estimate(ctx, input) {
    const prompt = inputText(input, 'prompt')
    if (!prompt) return { ok: false, errorCode: 'ESTIMATE_FAILED', ownerErrorCode: 'INVALID_INPUT' }
    const opts = parseVideoOptions(input)
    if (!opts.ok) return { ok: false, errorCode: 'ESTIMATE_FAILED', ownerErrorCode: 'INVALID_INPUT', diagnostic: opts.error }

    const res = await withRequestFile(ctx, prompt, (file) =>
      ctx.runner(
        'scaena',
        [
          'video', 'generate',
          '--model', opts.model,
          '--prompt-file', file,
          '--duration', opts.duration,
          '--ratio', opts.ratio,
          '--task-mode', opts.taskMode,
          '--dry-run',
          '--no-remote',
          '--json',
        ],
        { cwd: ctx.cwd, timeoutMs: 30_000 },
      ),
    )
    const env = res.exitCode === 0 ? parseOwnerJson(res.stdout) : undefined
    if (!env) {
      return {
        ok: false,
        errorCode: 'ESTIMATE_FAILED',
        ownerErrorCode: extractOwnerErrorCode(res),
        diagnostic: sanitizeDiagnostic(res.stderr),
      }
    }
    const data = unwrapData(env)
    const costKnown = deepFind(env, ['cost_known'], (v): v is boolean => typeof v === 'boolean')
    const amount = costKnown === false ? undefined : deepFind(env, COST_KEYS, isFiniteNumber) ?? deepFind(data, COST_KEYS, isFiniteNumber)
    const isFree = costKnown !== false && amount === 0
    return {
      ok: true,
      value: {
        costClass: isFree ? 'free' : amount === undefined ? 'unknown' : 'paid',
        estimate: isFree ? freeCost() : usd(amount),
        suggestedCeiling: isFree ? freeCost() : ceilingFor(amount),
        slots: 1,
        planLines: [`1 × 镜头视频 (${opts.model}, ${opts.duration}s, ${opts.ratio}, ${opts.taskMode})`],
      },
    }
  },

  async submit(ctx, req) {
    const prompt = inputText(req.input, 'prompt')
    if (!prompt) return { outcome: 'failed', ownerErrorCode: 'INVALID_INPUT' }
    const opts = parseVideoOptions(req.input)
    if (!opts.ok) return { outcome: 'failed', ownerErrorCode: 'INVALID_INPUT', diagnostic: opts.error }
    const cap = req.ceiling.unit === 'none' ? (req.ceiling.amount ?? 0) : req.ceiling.amount
    if (cap === undefined) return { outcome: 'failed', ownerErrorCode: 'MISSING_CEILING' }

    const res = await withRequestFile(ctx, prompt, (file) =>
      ctx.runner(
        'scaena',
        [
          'video', 'generate',
          '--model', opts.model,
          '--prompt-file', file,
          '--duration', opts.duration,
          '--ratio', opts.ratio,
          '--task-mode', opts.taskMode,
          '--max-cost-usd', String(cap),
          '--idempotency-key', req.idempotencyKey,
          ...(req.acceptUnknownCost ? ['--allow-unknown-cost'] : []),
          '--no-remote',
          '--json',
        ],
        { cwd: ctx.cwd, timeoutMs: 60_000 },
      ),
    )
    if (wasTimeout(res)) {
      return { outcome: 'ambiguous', ownerJobRef: encodeVideoRef(opts.model, `${IDEM_PREFIX}${req.idempotencyKey}`), ownerErrorCode: 'TIMEOUT' }
    }
    if (res.exitCode !== 0) {
      return {
        outcome: 'failed',
        ownerErrorCode: extractOwnerErrorCode(res),
        diagnostic: sanitizeDiagnostic(res.stderr),
      }
    }
    const env = parseOwnerJson(res.stdout)
    const facts = env && typeof env.facts === 'object' && env.facts !== null ? (env.facts as Record<string, unknown>) : undefined
    const taskId = env
      ? (deepFind(facts, TASK_KEYS, isNonEmptyString) ?? deepFind(unwrapData(env), TASK_KEYS, isNonEmptyString))
      : undefined
    return taskId
      ? { outcome: 'submitted', ownerJobRef: encodeVideoRef(opts.model, taskId) }
      : { outcome: 'ambiguous', ownerJobRef: encodeVideoRef(opts.model, `${IDEM_PREFIX}${req.idempotencyKey}`) }
  },

  async poll(ctx, ownerJobRef, _slotCount, jobId): Promise<PollOutcome> {
    const { model, ref } = decodeVideoRef(ownerJobRef)
    const showRes = ref.startsWith(IDEM_PREFIX)
      ? await ctx.runner('scaena', ['video', 'task', 'reconcile', '--idempotency-key', ref.slice(IDEM_PREFIX.length), '--no-remote', '--json'], { cwd: ctx.cwd, timeoutMs: 25_000 })
      : await ctx.runner('scaena', ['video', 'task', 'show', ...(model ? ['--model', model] : []), '--task', ref, '--no-remote', '--json'], { cwd: ctx.cwd, timeoutMs: 25_000 })

    const env = !wasTimeout(showRes) && showRes.exitCode === 0 ? parseOwnerJson(showRes.stdout) : undefined
    if (!env) return { state: 'unknown', slots: [], ownerErrorCode: extractOwnerErrorCode(showRes) }

    const facts = typeof env.facts === 'object' && env.facts !== null && !Array.isArray(env.facts) ? (env.facts as Record<string, unknown>) : undefined
    const hasData = typeof env.data === 'object' && env.data !== null && !Array.isArray(env.data)
    const data = hasData ? (env.data as Record<string, unknown>) : {}
    // Never confuse the CLI envelope's top-level `status: "ok"` with the video task's actual lifecycle status.
    const status = String(
      deepFind(facts, ['task_status'], isNonEmptyString) ??
      deepFind(data, ['task_status', 'status', 'state'], isNonEmptyString) ??
      '',
    ).toLowerCase()
    const actualAmount = deepFind(data, ACTUAL_KEYS, isFiniteNumber) ?? deepFind(facts, ACTUAL_KEYS, isFiniteNumber)
    const actual = actualAmount === undefined ? {} : { actualCost: usd(actualAmount) }

    if (FAILED.has(status)) {
      return {
        state: 'failed',
        slots: [{ index: 0, status: 'failed', ownerRef: ref, errorCode: 'OWNER_STATUS_UNKNOWN', ownerErrorCode: extractOwnerErrorCode(showRes) }],
        ownerErrorCode: extractOwnerErrorCode(showRes),
        ...actual,
      }
    }
    if (!DONE.has(status)) {
      return { state: 'running', slots: [{ index: 0, status: 'running', ownerRef: ref }] }
    }

    const resolvedTaskId =
      deepFind(facts, TASK_KEYS, isNonEmptyString) ??
      deepFind(data, TASK_KEYS, isNonEmptyString) ??
      (ref.startsWith(IDEM_PREFIX) ? undefined : ref)
    const outKey = jobId ?? resolvedTaskId ?? ref
    const outDir = ownerOutputDir(ctx, outKey)
    await mkdir(outDir, { recursive: true, mode: 0o700 })
    const outPath = scaenaVideoOutputPath(ctx, outKey)

    // `scaena video task download --output` enforces `paths.ResolveInside(project, outputPath)` inside `ctx.cwd`.
    // Stage inside `.muweave/tmp-downloads/<key>/output.mp4`, move into managed `owner-out/<key>/output.mp4`, and clean up.
    const stageRelDir = path.join('.muweave', 'tmp-downloads', sanitizeDirKey(outKey))
    const stageRelPath = path.join(stageRelDir, 'output.mp4')
    const stageAbsDir = path.join(ctx.cwd, stageRelDir)
    const stageAbsPath = path.join(ctx.cwd, stageRelPath)
    await mkdir(stageAbsDir, { recursive: true, mode: 0o700 })

    try {
      const dlArgs = [
        'video', 'task', 'download',
        ...(model ? ['--model', model] : []),
        ...(resolvedTaskId ? ['--task', resolvedTaskId] : ['--idempotency-key', ref.slice(IDEM_PREFIX.length)]),
        '--output', stageRelPath,
        '--overwrite',
        '--max-download-bytes', String(MAX_OUTPUT_BYTES),
        '--no-remote',
        '--json',
      ]
      const dlRes = await ctx.runner('scaena', dlArgs, { cwd: ctx.cwd, timeoutMs: 90_000 })
      if (wasTimeout(dlRes) || dlRes.exitCode !== 0) {
        const code = extractOwnerErrorCode(dlRes) ?? 'DOWNLOAD_FAILED'
        return {
          state: 'failed',
          slots: [{ index: 0, status: 'failed', ownerRef: resolvedTaskId ?? ref, errorCode: 'OWNER_STATUS_UNKNOWN', ownerErrorCode: code }],
          ownerErrorCode: code,
          ...actual,
        }
      }
      const dlEnv = parseOwnerJson(dlRes.stdout)
      const dlData = dlEnv ? unwrapData(dlEnv) : {}
      // Only check explicit video file hash fields; never match `route_snapshot.digest`.
      const sha = normalizeSha256(
        deepFind(dlData, ['output_sha256', 'sha256', 'local_sha256', 'file_sha256'], isNonEmptyString) ??
        deepFind(data, ['output_sha256', 'sha256', 'local_sha256', 'file_sha256'], isNonEmptyString),
      )

      const st = await lstat(stageAbsPath)
      if (!st.isFile() || st.size <= 0 || st.size > MAX_OUTPUT_BYTES) {
        return {
          state: 'failed',
          slots: [{ index: 0, status: 'failed', ownerRef: resolvedTaskId ?? ref, errorCode: 'OWNER_STATUS_UNKNOWN', ownerErrorCode: 'OUTPUT_MISSING' }],
          ownerErrorCode: 'OUTPUT_MISSING',
          ...actual,
        }
      }
      await copyFile(stageAbsPath, outPath)
      const bytes = await readFile(outPath)
      const computed = sha256OfBytes(bytes)
      if (sha && sha !== computed) {
        return {
          state: 'failed',
          slots: [{ index: 0, status: 'failed', ownerRef: resolvedTaskId ?? ref, errorCode: 'OWNER_STATUS_UNKNOWN', ownerErrorCode: 'SHA256_MISMATCH' }],
          ownerErrorCode: 'SHA256_MISMATCH',
          ...actual,
        }
      }
      const reportedMime = normalizeMediaMime(
        deepFind(dlData, ['mime_type', 'mime', 'media_type'], isNonEmptyString) ??
        deepFind(data, ['mime_type', 'mime', 'media_type'], isNonEmptyString),
      )
      const mime = reportedMime === 'video/webm' ? 'video/webm' : 'video/mp4'
      return {
        state: 'done',
        slots: [{ index: 0, status: 'done', ownerRef: resolvedTaskId ?? ref, mime, bytes, sha256: computed }],
        ...actual,
      }
    } catch {
      return {
        state: 'failed',
        slots: [{ index: 0, status: 'failed', ownerRef: resolvedTaskId ?? ref, errorCode: 'OWNER_STATUS_UNKNOWN', ownerErrorCode: 'OUTPUT_MISSING' }],
        ownerErrorCode: 'OUTPUT_MISSING',
        ...actual,
      }
    } finally {
      await rm(stageAbsDir, { recursive: true, force: true }).catch(() => undefined)
    }
  },

  async cancel(ctx, ownerJobRef) {
    const { model, ref } = decodeVideoRef(ownerJobRef)
    const args = ref.startsWith(IDEM_PREFIX)
      ? ['video', 'task', 'cancel', '--idempotency-key', ref.slice(IDEM_PREFIX.length), '--no-remote', '--json']
      : ['video', 'task', 'cancel', ...(model ? ['--model', model] : []), '--task', ref, '--no-remote', '--json']
    const res = await ctx.runner('scaena', args, { cwd: ctx.cwd, timeoutMs: 20_000 })
    return res.exitCode === 0
  },
}

function drawOutputPath(ctx: AdapterContext, jobKey: string): string {
  return path.join(ownerOutputDir(ctx, jobKey), 'output.json')
}

function encodeDrawRef(shotRef: string, graph?: string): string {
  return graph ? `draw:${shotRef}::${graph}` : `draw:${shotRef}`
}

function decodeDrawRef(ownerJobRef: string): { shotRef: string; graph?: string } {
  const body = ownerJobRef.startsWith('draw:') ? ownerJobRef.slice('draw:'.length) : ownerJobRef
  const sep = body.indexOf('::')
  if (sep < 0) return { shotRef: body }
  return { shotRef: body.slice(0, sep), graph: body.slice(sep + 2) || undefined }
}

export const scaenaShotDraw: CapabilityAdapter = {
  binary: 'scaena',
  descriptor: {
    capabilityId: 'scaena.shot.draw',
    owner: 'scaena',
    kind: 'image',
    stage: 'storyboard',
    title: '为镜头编排出图',
    summary: '推进 Scaena 本地分镜绘制工作流状态机（免费、零外部生图；实际出图由 Eikona 负责）。',
    costClass: 'free',
    costUnit: 'none',
    defaultSlots: 1,
    maxSlots: 4,
    inputs: [
      { name: 'slot', label: '镜头格子', inputType: 'element', required: true, elementKinds: ['shot'] },
      { name: 'shot', label: '镜头引用（可选，用于 draw status 查询）', inputType: 'text', required: false },
      { name: 'graph', label: '工作流图引用（可选）', inputType: 'text', required: false },
    ],
  },

  async estimate(ctx, input, slots) {
    const slot = inputText(input, 'slot')
    if (!isSafeIdentifier(slot)) {
      return { ok: false, errorCode: 'ESTIMATE_FAILED', ownerErrorCode: 'INVALID_INPUT', diagnostic: 'Missing or invalid shot slot ref' }
    }
    const graph = inputText(input, 'graph')
    if (graph && !isSafeIdentifier(graph)) {
      return { ok: false, errorCode: 'ESTIMATE_FAILED', ownerErrorCode: 'INVALID_INPUT', diagnostic: 'Invalid workflow graph ref' }
    }

    const res = await ctx.runner(
      'scaena',
      ['draw', 'plan', '--slot', slot, '--count', String(slots), ...(graph ? ['--graph', graph] : []), '--no-remote', '--json'],
      { cwd: ctx.cwd, timeoutMs: 25_000 },
    )
    const env = res.exitCode === 0 ? parseOwnerJson(res.stdout) : undefined
    if (!env) {
      return {
        ok: false,
        errorCode: 'ESTIMATE_FAILED',
        ownerErrorCode: extractOwnerErrorCode(res),
        diagnostic: sanitizeDiagnostic(res.stderr),
      }
    }
    const costClassRaw = deepFind(env, ['cost_class'], isNonEmptyString)
    const costUnitRaw = deepFind(env, ['cost_unit'], isNonEmptyString)
    const amount = deepFind(env, COST_KEYS, isFiniteNumber)
    const isFree = costClassRaw === 'free' || costUnitRaw === 'none' || amount === undefined || amount === 0
    return {
      ok: true,
      value: {
        costClass: isFree ? 'free' : 'paid',
        estimate: isFree ? freeCost() : usd(amount),
        suggestedCeiling: isFree ? freeCost() : ceilingFor(amount),
        slots: 1,
        planLines: [`${slots} × 镜头绘制状态机编排 (${slot}${isFree ? ', 本地免费' : ''})`],
      },
    }
  },

  async submit(ctx, req) {
    const slot = inputText(req.input, 'slot')
    if (!isSafeIdentifier(slot)) return { outcome: 'failed', ownerErrorCode: 'INVALID_INPUT' }
    const shotInput = inputText(req.input, 'shot')
    if (shotInput && !isSafeIdentifier(shotInput)) return { outcome: 'failed', ownerErrorCode: 'INVALID_INPUT' }
    const graph = inputText(req.input, 'graph')
    if (graph && !isSafeIdentifier(graph)) return { outcome: 'failed', ownerErrorCode: 'INVALID_INPUT' }

    const res = await ctx.runner(
      'scaena',
      ['draw', 'run', '--slot', slot, '--count', String(req.slots), ...(graph ? ['--graph', graph] : []), '--confirm', '--no-remote', '--json'],
      { cwd: ctx.cwd, timeoutMs: 30_000 },
    )
    if (wasTimeout(res)) return { outcome: 'ambiguous', ownerJobRef: encodeDrawRef(shotInput || slot, graph), ownerErrorCode: 'TIMEOUT' }
    const env = res.exitCode === 0 ? parseOwnerJson(res.stdout) : undefined
    if (!env) {
      return {
        outcome: 'failed',
        ownerErrorCode: extractOwnerErrorCode(res),
        diagnostic: sanitizeDiagnostic(res.stderr),
      }
    }
    const status = String(env.status ?? '').toLowerCase()
    if (status === 'blocked' || status === 'error' || status === 'failed') {
      return { outcome: 'failed', ownerErrorCode: extractOwnerErrorCode(res) ?? 'DRAW_BLOCKED' }
    }
    const data = unwrapData(env)
    const shotRef = shotInput || deepFind(env, ['shot_ref', 'shotRef'], isNonEmptyString) || slot
    const outDir = ownerOutputDir(ctx, req.jobId)
    await mkdir(outDir, { recursive: true, mode: 0o700 })
    const sanitized = stripHostPaths({ owner: 'scaena', command: 'draw.run', slot, shotRef, result: data })
    await writeFile(drawOutputPath(ctx, req.jobId), `${JSON.stringify(sanitized, null, 2)}\n`, { mode: 0o600 })
    return { outcome: 'submitted', ownerJobRef: encodeDrawRef(shotRef, graph) }
  },

  async poll(ctx, ownerJobRef, _slotCount, jobId): Promise<PollOutcome> {
    const { shotRef, graph } = decodeDrawRef(ownerJobRef)
    const statusRes = await ctx.runner(
      'scaena',
      ['draw', 'status', '--shot', shotRef, ...(graph ? ['--graph', graph] : []), '--no-remote', '--json'],
      { cwd: ctx.cwd, timeoutMs: 20_000 },
    )
    if (!wasTimeout(statusRes) && statusRes.exitCode === 0) {
      const env = parseOwnerJson(statusRes.stdout)
      if (env) {
        const sanitized = stripHostPaths({ owner: 'scaena', command: 'draw.status', shotRef, result: unwrapData(env), facts: env.facts ?? undefined })
        const bytes = Buffer.from(`${JSON.stringify(sanitized, null, 2)}\n`, 'utf8')
        return {
          state: 'done',
          slots: [{ index: 0, status: 'done', ownerRef: shotRef, mime: 'application/json', bytes, sha256: sha256OfBytes(bytes) }],
        }
      }
    }
    if (jobId) {
      try {
        const outPath = drawOutputPath(ctx, jobId)
        const st = await lstat(outPath)
        if (st.isFile() && st.size > 0 && st.size <= MAX_OUTPUT_BYTES) {
          const bytes = await readFile(outPath)
          JSON.parse(bytes.toString('utf8'))
          return {
            state: 'done',
            slots: [{ index: 0, status: 'done', ownerRef: shotRef, mime: 'application/json', bytes, sha256: sha256OfBytes(bytes) }],
          }
        }
      } catch {
        // Fall through to explicit failure below.
      }
    }
    return {
      state: 'failed',
      slots: [{ index: 0, status: 'failed', ownerRef: shotRef, errorCode: 'OWNER_STATUS_UNKNOWN', ownerErrorCode: extractOwnerErrorCode(statusRes) ?? 'OUTPUT_MISSING' }],
      ownerErrorCode: extractOwnerErrorCode(statusRes) ?? 'OUTPUT_MISSING',
    }
  },
}
