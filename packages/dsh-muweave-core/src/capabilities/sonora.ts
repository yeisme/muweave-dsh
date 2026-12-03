import { lstat, mkdir, readFile, realpath } from 'node:fs/promises'
import path from 'node:path'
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
  ownerOutputRoot,
  parseOwnerJson,
  sanitizeDiagnostic,
  sha256Hex,
  sha256OfBytes,
  unwrapData,
  usd,
  wasTimeout,
  withRequestFile,
  type AdapterContext,
  type CapabilityAdapter,
  type CapabilityInput,
  type PollOutcome,
  type SlotUpdate,
} from './types'

/*
 * Verified with `sonora sfx|tts|music --help` and Phase 4 CLI contracts:
 *   SFX:
 *     estimate: sonora sfx estimate --target <t> --text-file <f> [--duration-seconds D] --json
 *     submit:   sonora sfx generate --target <t> --text-file <f> [--duration-seconds D]
 *               --confirm-live --idempotency-key K --max-cost-usd C [--confirm-unknown-price] --json
 *     poll:     sonora sfx job get --json -- <job-id>
 *   TTS:
 *     estimate: sonora tts generate --text-file <f> [--provider P] [--voice V] --dry-run --json
 *     submit:   sonora tts generate --text-file <f> [--provider P] [--voice V]
 *               [--confirm-external-call] --idempotency-key K --max-cost-usd C --output-file <owner-out>/<jobId>/output.wav|mp3 --overwrite --json
 *     poll:     sonora tts job get --json -- <job-id>
 *   Music:
 *     estimate: sonora music generate --prompt-file <f> [--provider P] [--duration-sec N] --dry-run --json
 *     submit:   sonora music generate --prompt-file <f> [--provider P] [--output-format F] [--duration-sec N]
 *               --max-cost-usd C --idempotency-key K [--confirm-external-call] [--confirm-unknown-price]
 *               --wait --output-file <owner-out>/<jobId>/output.wav|mp3 --overwrite --json
 *     poll:     sonora music job status --json -- <job-id> (reconcile via `sonora music job list --json`)
 *     cancel:   sonora music job cancel --json -- <job-id>
 */

const DONE = new Set(['succeeded', 'completed', 'complete', 'done', 'ready', 'ok', 'handoff_ready'])
const FAILED = new Set(['failed', 'error', 'cancelled', 'canceled', 'rejected', 'timeout'])
const COST_KEYS = ['estimated_cost_usd', 'estimated_usd', 'estimate_usd', 'cost_usd', 'total_usd'] as const
const ACTUAL_KEYS = ['actual_cost_usd', 'actual_usd'] as const
const JOB_KEYS = ['job_id', 'jobId', 'id', 'job_ref'] as const
const IDEM_PREFIX = 'idem:'

function isUnknownSonoraPricing(env: Record<string, unknown>, data: Record<string, unknown>): boolean {
  const markers = [
    deepFind(data, ['price_status', 'budget_status', 'estimate_confidence'], isNonEmptyString),
    deepFind(env.facts, ['price_status', 'budget_status', 'estimate_confidence'], isNonEmptyString),
  ]
  return markers.some((m) => {
    const v = m?.toLowerCase()
    return v === 'unknown' || v === 'pricing_unverified' || v === 'unverified'
  })
}

function isFixtureSonoraEstimate(env: Record<string, unknown>, data: Record<string, unknown>, provider?: string): boolean {
  if (provider === 'fixture') return true
  if (deepFind(data, ['is_fixture'], (v): v is boolean => typeof v === 'boolean') === true) return true
  const factFlag = deepFind(env.facts, ['is_fixture'], isNonEmptyString)
  if (factFlag?.toLowerCase() === 'true') return true
  const conf = deepFind(data, ['estimate_confidence'], isNonEmptyString)?.toLowerCase()
  return conf === 'fixture'
}

function ttsOutputFileName(provider: string): string {
  return provider === 'elevenlabs' ? 'output.mp3' : 'output.wav'
}

function musicOutputFormat(provider: string): { fileName: string; formatFlag?: string } {
  if (provider === 'elevenlabs') return { fileName: 'output.mp3' }
  if (provider === 'suno-kie') return { fileName: 'output.wav', formatFlag: 'wav' }
  return { fileName: 'output.wav' }
}

function sfxDurationArgs(input: CapabilityInput): { ok: true; args: string[] } | { ok: false; error: string } {
  const rawVal = input.durationSeconds ?? input.duration
  if (rawVal === undefined || rawVal === '') return { ok: true, args: [] }
  const raw = Number(rawVal)
  if (!Number.isFinite(raw) || raw < 0.5 || raw > 30) {
    return { ok: false, error: 'durationSeconds must be between 0.5 and 30' }
  }
  return { ok: true, args: ['--duration-seconds', String(raw)] }
}

function musicDurationArgs(input: CapabilityInput): { ok: true; args: string[] } | { ok: false; error: string } {
  const rawVal = input.durationSec ?? input.durationSeconds ?? input.duration
  if (rawVal === undefined || rawVal === '') return { ok: true, args: [] }
  const raw = Number(rawVal)
  if (!Number.isFinite(raw) || raw < 5 || raw > 240) {
    return { ok: false, error: 'durationSec must be between 5 and 240' }
  }
  return { ok: true, args: ['--duration-sec', String(Math.round(raw))] }
}

function detectAudioMime(bytes: Uint8Array, reported: string | undefined, fallback: string): string {
  const normalized = normalizeMediaMime(reported)
  if (normalized && normalized !== 'application/octet-stream') return normalized
  if (bytes.byteLength >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45) {
    return 'audio/wav'
  }
  if (bytes.byteLength >= 4 && bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
    return 'audio/ogg'
  }
  if (bytes.byteLength >= 3 && ((bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) || (bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0))) {
    return 'audio/mpeg'
  }
  return fallback
}

async function readConfinedFile(candidatePath: string, allowedRoots: readonly string[]): Promise<Buffer | undefined> {
  const realRoots: string[] = []
  for (const root of allowedRoots) {
    try {
      realRoots.push(await realpath(root))
    } catch {
      // Root may not exist yet (e.g. owner-out before first write).
    }
  }
  for (const realRoot of realRoots) {
    const abs = path.resolve(realRoot, candidatePath)
    const rel = path.relative(realRoot, abs)
    if (rel.startsWith('..') || path.isAbsolute(rel)) continue
    try {
      const st = await lstat(abs)
      if (!st.isFile() || st.size <= 0 || st.size > MAX_OUTPUT_BYTES) continue
      const realAbs = await realpath(abs)
      if (realAbs !== realRoot && !realAbs.startsWith(realRoot + path.sep)) continue
      return await readFile(abs)
    } catch {
      continue
    }
  }
  return undefined
}

function extractAudioSha256(data: Record<string, unknown>): string | undefined {
  // Explicitly read audio artifact digests only; never recurse into `prompt_capture.digest` or `plan_digest`.
  const artifact = typeof data.artifact === 'object' && data.artifact !== null && !Array.isArray(data.artifact)
    ? (data.artifact as Record<string, unknown>)
    : undefined
  const candidates = [
    data.output_sha256,
    data.sha256,
    data.artifact_digest,
    artifact?.digest,
    artifact?.sha256,
    artifact?.output_sha256,
  ]
  for (const c of candidates) {
    if (isNonEmptyString(c)) {
      const norm = normalizeSha256(c)
      if (norm) return norm
    }
  }
  return undefined
}

/**
 * Reads audio bytes exclusively from either the managed `owner-out/<jobId>/` directory or a
 * regular file strictly confined inside the workspace. Never returns `done` without bytes.
 */
async function readAudioOutput(
  ctx: AdapterContext,
  data: Record<string, unknown>,
  defaultMime: string,
  jobId?: string,
  preferredNames: readonly string[] = [],
): Promise<SlotUpdate> {
  const sha = extractAudioSha256(data)
  const reportedMime = deepFind(data, ['mime_type', 'mime'], isNonEmptyString)
  const filePath = deepFind(data, ['path', 'output_path', 'audio_path', 'output_file'], isNonEmptyString)
  const ownerRef = deepFind(data, ['asset_id', 'asset_ref', 'artifact_id', 'job_id', 'id'], isNonEmptyString)
  const outRoot = ownerOutputRoot(ctx)

  let bytes: Buffer | undefined
  if (jobId && preferredNames.length) {
    const outDir = ownerOutputDir(ctx, jobId)
    for (const fileName of preferredNames) {
      bytes = await readConfinedFile(path.join(outDir, fileName), [outRoot])
      if (bytes) break
    }
  }
  if (!bytes && filePath) {
    bytes = await readConfinedFile(filePath, [outRoot, ctx.cwd])
  }

  if (!bytes || bytes.byteLength === 0) {
    return {
      index: 0,
      status: 'failed',
      errorCode: 'OWNER_STATUS_UNKNOWN',
      ownerErrorCode: 'OUTPUT_MISSING',
      ...(ownerRef ? { ownerRef } : {}),
    }
  }

  const computed = sha256OfBytes(bytes)
  if (sha && sha !== computed) {
    return {
      index: 0,
      status: 'failed',
      errorCode: 'OWNER_STATUS_UNKNOWN',
      ownerErrorCode: 'SHA256_MISMATCH',
      ...(ownerRef ? { ownerRef } : {}),
    }
  }

  const mime = detectAudioMime(bytes, reportedMime, defaultMime)
  return {
    index: 0,
    status: 'done',
    mime,
    bytes,
    sha256: computed,
    ...(ownerRef ? { ownerRef } : {}),
  }
}

export const sonoraSfxGenerate: CapabilityAdapter = {
  binary: 'sonora',
  descriptor: {
    capabilityId: 'sonora.sfx.generate',
    owner: 'sonora',
    kind: 'sfx',
    stage: 'sound',
    title: '生成音效',
    summary: '用 Sonora 按文字描述与执行目标生成一条音效，试听后可关联到镜头。',
    costClass: 'paid',
    costUnit: 'usd',
    defaultSlots: 1,
    maxSlots: 1,
    inputs: [
      { name: 'target', label: '执行目标（如 elevenlabs/sfx-v2）', inputType: 'text', required: true },
      { name: 'text', label: '音效描述', inputType: 'textarea', required: true },
      { name: 'durationSeconds', label: '时长（秒，0.5–30）', inputType: 'number', required: false },
    ],
  },
  async estimate(ctx, input) {
    const target = inputText(input, 'target')
    if (!isSafeIdentifier(target)) {
      return { ok: false, errorCode: 'ESTIMATE_FAILED', ownerErrorCode: 'INVALID_INPUT', diagnostic: 'Missing or invalid SFX target' }
    }
    const text = inputText(input, 'text')
    if (!text) return { ok: false, errorCode: 'ESTIMATE_FAILED', ownerErrorCode: 'INVALID_INPUT' }
    const dur = sfxDurationArgs(input)
    if (!dur.ok) return { ok: false, errorCode: 'ESTIMATE_FAILED', ownerErrorCode: 'INVALID_INPUT', diagnostic: dur.error }

    const res = await withRequestFile(ctx, text, (file) =>
      ctx.runner('sonora', ['sfx', 'estimate', '--target', target, '--text-file', file, ...dur.args, '--json'], { cwd: ctx.cwd, timeoutMs: 30_000 }),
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
    const unknownPrice = isUnknownSonoraPricing(env, data)
    const amount = unknownPrice ? undefined : deepFind(data, COST_KEYS, isFiniteNumber)
    const isFree = !unknownPrice && amount === 0
    return {
      ok: true,
      value: {
        costClass: isFree ? 'free' : amount === undefined ? 'unknown' : 'paid',
        estimate: isFree ? freeCost() : usd(amount),
        suggestedCeiling: isFree ? freeCost() : ceilingFor(amount),
        slots: 1,
        planLines: [`1 × 音效 (${target})`],
      },
    }
  },
  async submit(ctx, req) {
    const target = inputText(req.input, 'target')
    if (!isSafeIdentifier(target)) return { outcome: 'failed', ownerErrorCode: 'INVALID_INPUT', diagnostic: 'Missing or invalid SFX target' }
    const text = inputText(req.input, 'text')
    if (!text) return { outcome: 'failed', ownerErrorCode: 'INVALID_INPUT' }
    const dur = sfxDurationArgs(req.input)
    if (!dur.ok) return { outcome: 'failed', ownerErrorCode: 'INVALID_INPUT', diagnostic: dur.error }
    const cap = req.ceiling.unit === 'none' ? (req.ceiling.amount ?? 0) : req.ceiling.amount
    if (cap === undefined) return { outcome: 'failed', ownerErrorCode: 'MISSING_CEILING' }

    const res = await withRequestFile(ctx, text, (file) =>
      ctx.runner(
        'sonora',
        [
          'sfx', 'generate',
          '--target', target,
          '--text-file', file,
          ...dur.args,
          '--confirm-live',
          '--idempotency-key', req.idempotencyKey,
          '--max-cost-usd', String(cap),
          ...(req.acceptUnknownCost ? ['--confirm-unknown-price'] : []),
          '--json',
        ],
        { cwd: ctx.cwd, timeoutMs: 60_000 },
      ),
    )
    if (wasTimeout(res)) return { outcome: 'ambiguous', ownerErrorCode: 'TIMEOUT' }
    if (res.exitCode !== 0) {
      return {
        outcome: 'failed',
        ownerErrorCode: extractOwnerErrorCode(res),
        diagnostic: sanitizeDiagnostic(res.stderr),
      }
    }
    const env = parseOwnerJson(res.stdout)
    const jobRef = env ? deepFind(unwrapData(env), JOB_KEYS, isNonEmptyString) : undefined
    return jobRef ? { outcome: 'submitted', ownerJobRef: jobRef } : { outcome: 'ambiguous' }
  },
  async poll(ctx, ownerJobRef, _slotCount, jobId): Promise<PollOutcome> {
    const res = await ctx.runner('sonora', ['sfx', 'job', 'get', '--json', '--', ownerJobRef], { cwd: ctx.cwd, timeoutMs: 20_000 })
    const env = res.exitCode === 0 ? parseOwnerJson(res.stdout) : undefined
    if (!env) return { state: 'unknown', slots: [], ownerErrorCode: extractOwnerErrorCode(res) }
    const data = unwrapData(env)
    const status = String(deepFind(data, ['status', 'state'], isNonEmptyString) ?? '').toLowerCase()
    const actualAmount = deepFind(data, ACTUAL_KEYS, isFiniteNumber)
    const actual = actualAmount === undefined ? {} : { actualCost: usd(actualAmount) }
    if (FAILED.has(status)) return { state: 'failed', slots: [], ownerErrorCode: extractOwnerErrorCode(res), ...actual }
    if (!DONE.has(status)) return { state: 'running', slots: [] }
    const slot = await readAudioOutput(ctx, data, 'audio/mpeg', jobId)
    if (slot.status === 'failed') {
      return { state: 'failed', slots: [slot], ...(slot.ownerErrorCode ? { ownerErrorCode: slot.ownerErrorCode } : {}), ...actual }
    }
    return { state: 'done', slots: [slot], ...actual }
  },
}

export const sonoraTtsGenerate: CapabilityAdapter = {
  binary: 'sonora',
  descriptor: {
    capabilityId: 'sonora.voice.tts',
    owner: 'sonora',
    kind: 'voice',
    stage: 'sound',
    title: '生成配音',
    summary: '用 Sonora 按台词文本生成带费用封顶与幂等键的配音音频（支持 fixture/live provider）。',
    costClass: 'paid',
    costUnit: 'usd',
    defaultSlots: 1,
    maxSlots: 1,
    inputs: [
      { name: 'text', label: '台词', inputType: 'textarea', required: true },
      { name: 'voiceModel', label: '音色模型引用（可选）', inputType: 'text', required: false },
      { name: 'provider', label: 'Provider（默认 fixture / 已配置渠道）', inputType: 'text', required: false },
    ],
  },
  async estimate(ctx, input) {
    const text = inputText(input, 'text')
    if (!text) return { ok: false, errorCode: 'ESTIMATE_FAILED', ownerErrorCode: 'INVALID_INPUT' }
    const provider = inputText(input, 'provider')
    const voice = inputText(input, 'voiceModel')
    if (provider && !isSafeIdentifier(provider)) {
      return { ok: false, errorCode: 'ESTIMATE_FAILED', ownerErrorCode: 'INVALID_INPUT', diagnostic: 'Invalid provider identifier' }
    }
    if (voice && !isSafeIdentifier(voice)) {
      return { ok: false, errorCode: 'ESTIMATE_FAILED', ownerErrorCode: 'INVALID_INPUT', diagnostic: 'Invalid voiceModel identifier' }
    }
    const extra = [
      ...(provider ? ['--provider', provider] : []),
      ...(voice ? ['--voice', voice] : []),
    ]
    const res = await withRequestFile(ctx, text, (file) =>
      ctx.runner('sonora', ['tts', 'generate', '--text-file', file, ...extra, '--dry-run', '--json'], { cwd: ctx.cwd, timeoutMs: 30_000 }),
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
    const unknownPrice = isUnknownSonoraPricing(env, data)
    const amount = unknownPrice ? undefined : deepFind(data, COST_KEYS, isFiniteNumber)
    const isFree = !unknownPrice && (isFixtureSonoraEstimate(env, data, provider) || amount === 0)
    return {
      ok: true,
      value: {
        costClass: isFree ? 'free' : amount === undefined ? 'unknown' : 'paid',
        estimate: isFree ? freeCost() : usd(amount),
        suggestedCeiling: isFree ? freeCost() : ceilingFor(amount),
        slots: 1,
        planLines: ['1 × 角色配音 (TTS)'],
      },
    }
  },
  async submit(ctx, req) {
    const text = inputText(req.input, 'text')
    if (!text) return { outcome: 'failed', ownerErrorCode: 'INVALID_INPUT' }
    const provider = inputText(req.input, 'provider')
    const voice = inputText(req.input, 'voiceModel')
    if (provider && !isSafeIdentifier(provider)) {
      return { outcome: 'failed', ownerErrorCode: 'INVALID_INPUT', diagnostic: 'Invalid provider identifier' }
    }
    if (voice && !isSafeIdentifier(voice)) {
      return { outcome: 'failed', ownerErrorCode: 'INVALID_INPUT', diagnostic: 'Invalid voiceModel identifier' }
    }
    const cap = req.ceiling.unit === 'none' ? (req.ceiling.amount ?? 0) : req.ceiling.amount
    if (cap === undefined) return { outcome: 'failed', ownerErrorCode: 'MISSING_CEILING' }

    const outDir = ownerOutputDir(ctx, req.jobId)
    await mkdir(outDir, { recursive: true, mode: 0o700 })
    const outPath = path.join(outDir, ttsOutputFileName(provider))
    const needsExternalConfirm = provider ? provider !== 'fixture' : req.ceiling.unit !== 'none'
    const extra = [
      ...(provider ? ['--provider', provider] : []),
      ...(voice ? ['--voice', voice] : []),
      ...(needsExternalConfirm ? ['--confirm-external-call'] : []),
    ]
    const res = await withRequestFile(ctx, text, (file) =>
      ctx.runner(
        'sonora',
        [
          'tts', 'generate',
          '--text-file', file,
          ...extra,
          '--idempotency-key', req.idempotencyKey,
          '--max-cost-usd', String(cap),
          '--output-file', outPath,
          '--overwrite',
          '--json',
        ],
        { cwd: ctx.cwd, timeoutMs: 60_000 },
      ),
    )
    if (wasTimeout(res)) {
      return { outcome: 'ambiguous', ownerJobRef: `${IDEM_PREFIX}${req.idempotencyKey}`, ownerErrorCode: 'TIMEOUT' }
    }
    if (res.exitCode !== 0) {
      return {
        outcome: 'failed',
        ownerErrorCode: extractOwnerErrorCode(res),
        diagnostic: sanitizeDiagnostic(res.stderr),
      }
    }
    const env = parseOwnerJson(res.stdout)
    const jobRef = env ? deepFind(unwrapData(env), JOB_KEYS, isNonEmptyString) : undefined
    return jobRef ? { outcome: 'submitted', ownerJobRef: jobRef } : { outcome: 'ambiguous', ownerJobRef: `${IDEM_PREFIX}${req.idempotencyKey}` }
  },
  async poll(ctx, ownerJobRef, _slotCount, jobId): Promise<PollOutcome> {
    let env: Record<string, unknown> | undefined
    let ownerErrorCode: string | undefined
    if (ownerJobRef.startsWith(IDEM_PREFIX)) {
      const key = ownerJobRef.slice(IDEM_PREFIX.length)
      // Sonora derives TTS job IDs deterministically as `tts_<full-sha256-hex(idempotencyKey)>`.
      const fullDerived = `tts_${sha256Hex(key)}`
      const primary = await ctx.runner('sonora', ['tts', 'job', 'get', '--json', '--', fullDerived], { cwd: ctx.cwd, timeoutMs: 20_000 })
      if (!wasTimeout(primary) && primary.exitCode === 0) {
        env = parseOwnerJson(primary.stdout)
      } else {
        ownerErrorCode = extractOwnerErrorCode(primary)
      }
    } else {
      const res = await ctx.runner('sonora', ['tts', 'job', 'get', '--json', '--', ownerJobRef], { cwd: ctx.cwd, timeoutMs: 20_000 })
      if (!wasTimeout(res) && res.exitCode === 0) env = parseOwnerJson(res.stdout)
      else ownerErrorCode = extractOwnerErrorCode(res)
    }

    if (!env) return { state: 'unknown', slots: [], ...(ownerErrorCode ? { ownerErrorCode } : {}) }
    const data = unwrapData(env)
    const status = String(deepFind(data, ['status', 'state'], isNonEmptyString) ?? '').toLowerCase()
    const actualAmount = deepFind(data, ACTUAL_KEYS, isFiniteNumber) ?? deepFind(data, COST_KEYS, isFiniteNumber)
    const actual = actualAmount === undefined ? {} : { actualCost: usd(actualAmount) }
    if (FAILED.has(status)) return { state: 'failed', slots: [], ...(ownerErrorCode ? { ownerErrorCode } : {}), ...actual }
    if (!DONE.has(status)) return { state: 'running', slots: [] }
    const slot = await readAudioOutput(ctx, data, 'audio/wav', jobId, ['output.wav', 'output.mp3'])
    if (slot.status === 'failed') {
      return { state: 'failed', slots: [slot], ...(slot.ownerErrorCode ? { ownerErrorCode: slot.ownerErrorCode } : {}), ...actual }
    }
    return { state: 'done', slots: [slot], ...actual }
  },
}

export const sonoraMusicGenerate: CapabilityAdapter = {
  binary: 'sonora',
  descriptor: {
    capabilityId: 'sonora.music.generate',
    owner: 'sonora',
    kind: 'music',
    stage: 'sound',
    title: '生成配乐',
    summary: '用 Sonora 统一单次编排入口生成带费用上限、幂等键与音频校验的配乐。',
    costClass: 'paid',
    costUnit: 'usd',
    defaultSlots: 1,
    maxSlots: 1,
    inputs: [
      { name: 'prompt', label: '配乐描述', inputType: 'textarea', required: true },
      { name: 'provider', label: 'Provider（fixture / suno-kie / elevenlabs / yue2）', inputType: 'text', required: false },
      { name: 'durationSec', label: '目标时长（秒，5–240）', inputType: 'number', required: false, defaultValue: '30' },
    ],
  },
  async estimate(ctx, input) {
    const prompt = inputText(input, 'prompt') || inputText(input, 'brief')
    if (!prompt) return { ok: false, errorCode: 'ESTIMATE_FAILED', ownerErrorCode: 'INVALID_INPUT' }
    const provider = inputText(input, 'provider')
    if (provider && !isSafeIdentifier(provider)) {
      return { ok: false, errorCode: 'ESTIMATE_FAILED', ownerErrorCode: 'INVALID_INPUT', diagnostic: 'Invalid provider identifier' }
    }
    const dur = musicDurationArgs(input)
    if (!dur.ok) return { ok: false, errorCode: 'ESTIMATE_FAILED', ownerErrorCode: 'INVALID_INPUT', diagnostic: dur.error }

    const args = [
      'music', 'generate',
      ...(provider ? ['--provider', provider] : []),
      ...dur.args,
      '--dry-run',
      '--json',
    ]
    const res = await withRequestFile(ctx, prompt, (file) =>
      ctx.runner('sonora', ['music', 'generate', '--prompt-file', file, ...args.slice(2)], { cwd: ctx.cwd, timeoutMs: 30_000 }),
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
    const unknownPrice = isUnknownSonoraPricing(env, data)
    const amount = unknownPrice ? undefined : deepFind(data, COST_KEYS, isFiniteNumber)
    const isFree = !unknownPrice && (isFixtureSonoraEstimate(env, data, provider) || amount === 0)
    return {
      ok: true,
      value: {
        costClass: isFree ? 'free' : amount === undefined ? 'unknown' : 'paid',
        estimate: isFree ? freeCost() : usd(amount),
        suggestedCeiling: isFree ? freeCost() : ceilingFor(amount),
        slots: 1,
        planLines: [`1 × 配乐生成${provider ? ` (${provider})` : ''}`],
      },
    }
  },
  async submit(ctx, req) {
    const prompt = inputText(req.input, 'prompt') || inputText(req.input, 'brief')
    if (!prompt) return { outcome: 'failed', ownerErrorCode: 'INVALID_INPUT' }
    const provider = inputText(req.input, 'provider')
    if (provider && !isSafeIdentifier(provider)) {
      return { outcome: 'failed', ownerErrorCode: 'INVALID_INPUT', diagnostic: 'Invalid provider identifier' }
    }
    const dur = musicDurationArgs(req.input)
    if (!dur.ok) return { outcome: 'failed', ownerErrorCode: 'INVALID_INPUT', diagnostic: dur.error }
    const cap = req.ceiling.unit === 'none' ? (req.ceiling.amount ?? 0) : req.ceiling.amount
    if (cap === undefined) return { outcome: 'failed', ownerErrorCode: 'MISSING_CEILING' }

    const outDir = ownerOutputDir(ctx, req.jobId)
    await mkdir(outDir, { recursive: true, mode: 0o700 })
    const fmt = musicOutputFormat(provider)
    const outPath = path.join(outDir, fmt.fileName)
    const needsExternalConfirm = provider ? provider !== 'fixture' : req.ceiling.unit !== 'none'
    const res = await withRequestFile(ctx, prompt, (file) =>
      ctx.runner(
        'sonora',
        [
          'music', 'generate',
          '--prompt-file', file,
          ...(provider ? ['--provider', provider] : []),
          ...(fmt.formatFlag ? ['--output-format', fmt.formatFlag] : []),
          ...dur.args,
          '--max-cost-usd', String(cap),
          '--idempotency-key', req.idempotencyKey,
          ...(needsExternalConfirm ? ['--confirm-external-call'] : []),
          ...(req.acceptUnknownCost ? ['--confirm-unknown-price'] : []),
          '--wait',
          '--output-file', outPath,
          '--overwrite',
          '--json',
        ],
        { cwd: ctx.cwd, timeoutMs: 120_000 },
      ),
    )
    if (wasTimeout(res)) {
      return { outcome: 'ambiguous', ownerJobRef: `${IDEM_PREFIX}${req.idempotencyKey}`, ownerErrorCode: 'TIMEOUT' }
    }
    if (res.exitCode !== 0) {
      return {
        outcome: 'failed',
        ownerErrorCode: extractOwnerErrorCode(res),
        diagnostic: sanitizeDiagnostic(res.stderr),
      }
    }
    const env = parseOwnerJson(res.stdout)
    const data = env ? unwrapData(env) : undefined
    const jobObj = data && typeof data.music_job === 'object' && data.music_job !== null ? (data.music_job as Record<string, unknown>) : data
    const jobRef = jobObj ? deepFind(jobObj, JOB_KEYS, isNonEmptyString) : undefined
    return jobRef ? { outcome: 'submitted', ownerJobRef: jobRef } : { outcome: 'ambiguous', ownerJobRef: `${IDEM_PREFIX}${req.idempotencyKey}` }
  },
  async poll(ctx, ownerJobRef, _slotCount, jobId): Promise<PollOutcome> {
    let resolvedRef = ownerJobRef
    if (ownerJobRef.startsWith(IDEM_PREFIX)) {
      const key = ownerJobRef.slice(IDEM_PREFIX.length)
      const listRes = await ctx.runner('sonora', ['music', 'job', 'list', '--json'], { cwd: ctx.cwd, timeoutMs: 20_000 })
      const listEnv = !wasTimeout(listRes) && listRes.exitCode === 0 ? parseOwnerJson(listRes.stdout) : undefined
      const listData = listEnv ? unwrapData(listEnv) : undefined
      const jobs = Array.isArray(listData?.music_jobs) ? listData.music_jobs : []
      const match = jobs.find((item) => typeof item === 'object' && item !== null && (item as Record<string, unknown>).idempotency_key === key) as Record<string, unknown> | undefined
      const foundId = match ? deepFind(match, JOB_KEYS, isNonEmptyString) : undefined
      if (!foundId) {
        return { state: 'unknown', slots: [], ownerErrorCode: extractOwnerErrorCode(listRes) }
      }
      resolvedRef = foundId
    }
    const res = await ctx.runner('sonora', ['music', 'job', 'status', '--json', '--', resolvedRef], { cwd: ctx.cwd, timeoutMs: 20_000 })
    const env = !wasTimeout(res) && res.exitCode === 0 ? parseOwnerJson(res.stdout) : undefined
    if (!env) return { state: 'unknown', slots: [], ownerErrorCode: extractOwnerErrorCode(res) }
    const data = unwrapData(env)
    const jobObj = typeof data.music_job === 'object' && data.music_job !== null ? (data.music_job as Record<string, unknown>) : data
    const status = String(deepFind(jobObj, ['state', 'status'], isNonEmptyString) ?? '').toLowerCase()
    const actualAmount = deepFind(jobObj, ACTUAL_KEYS, isFiniteNumber) ?? deepFind(jobObj, COST_KEYS, isFiniteNumber)
    const actual = actualAmount === undefined ? {} : { actualCost: usd(actualAmount) }
    if (FAILED.has(status)) return { state: 'failed', slots: [], ownerErrorCode: extractOwnerErrorCode(res), ...actual }
    if (!DONE.has(status)) return { state: 'running', slots: [] }
    const slot = await readAudioOutput(ctx, data, 'audio/wav', jobId, ['output.wav', 'output.mp3', 'output.ogg'])
    if (slot.status === 'failed') {
      return { state: 'failed', slots: [slot], ...(slot.ownerErrorCode ? { ownerErrorCode: slot.ownerErrorCode } : {}), ...actual }
    }
    return { state: 'done', slots: [slot], ...actual }
  },
  async cancel(ctx, ownerJobRef) {
    if (ownerJobRef.startsWith(IDEM_PREFIX)) return false
    const res = await ctx.runner('sonora', ['music', 'job', 'cancel', '--json', '--', ownerJobRef], { cwd: ctx.cwd, timeoutMs: 20_000 })
    return res.exitCode === 0
  },
}

export type { AdapterContext }
