import { lstat, mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import {
  MAX_OUTPUT_BYTES,
  ceilingFor,
  deepFind,
  extractOwnerErrorCode,
  freeCost,
  inputText,
  isFiniteNumber,
  isNonEmptyString,
  normalizeSha256,
  ownerOutputDir,
  parseOwnerJson,
  sanitizeDiagnostic,
  sha256OfBytes,
  unwrapData,
  usd,
  wasTimeout,
  type AdapterContext,
  type CapabilityAdapter,
  type CapabilityInput,
  type PollOutcome,
  type SlotUpdate,
} from './types'

/*
 * Verified with Anatomia v4 (`anatomia decompile --help`, `anatomia jobs get --help`):
 *   estimate: anatomia decompile --framework <fw> --engine <eng> --dry-run --json -- <source>
 *   submit:   anatomia decompile --framework <fw> --engine <eng> --max-cost-usd C
 *             --idempotency-key K --output-file <owner-out>/<jobId>/output.json --json -- <source>
 *   poll:     anatomia jobs get --json -- <job-id>
 */

const FRAMEWORKS = ['av-timeline', 'storyboard-spec', 'script-beat', 'asset-bible'] as const
const ENGINES = ['agy', 'model', 'deterministic'] as const
const DONE = new Set(['succeeded', 'completed', 'complete', 'done', 'ok'])
const FAILED = new Set(['failed', 'validation_failed', 'error', 'cancelled', 'canceled', 'timeout'])
const COST_KEYS = ['estimated_cost_usd', 'estimated_usd', 'cost_usd'] as const
const JOB_KEYS = ['job_id', 'jobId', 'id'] as const
const IDEM_PREFIX = 'idem:'

function parseFramework(input: CapabilityInput): { ok: true; value: string } | { ok: false; error: string } {
  const fw = inputText(input, 'framework')
  if (!fw) return { ok: true, value: 'storyboard-spec' }
  if ((FRAMEWORKS as readonly string[]).includes(fw)) return { ok: true, value: fw }
  return { ok: false, error: `Unsupported framework: ${fw}` }
}

function parseEngine(input: CapabilityInput): { ok: true; value: string } | { ok: false; error: string } {
  const eng = inputText(input, 'engine')
  if (!eng) return { ok: true, value: 'agy' }
  if ((ENGINES as readonly string[]).includes(eng)) return { ok: true, value: eng }
  return { ok: false, error: `Unsupported engine: ${eng}` }
}

function validateSource(source: string): boolean {
  return source.length > 0 && source.length <= 500 && !/[\x00-\x1f\x7f]/.test(source)
}

export function anatomiaOutputPath(ctx: AdapterContext, jobKey: string): string {
  return path.join(ownerOutputDir(ctx, jobKey), 'output.json')
}

async function readMetadataSlot(
  ctx: AdapterContext,
  ownerJobRef: string,
  data: Record<string, unknown>,
  jobId?: string,
): Promise<SlotUpdate> {
  const sha = normalizeSha256(deepFind(data, ['output_sha256', 'sha256', 'digest'], isNonEmptyString))
  const outKeys = jobId ? [jobId] : [ownerJobRef]

  for (const key of outKeys) {
    const outPath = anatomiaOutputPath(ctx, key)
    try {
      const st = await lstat(outPath)
      if (!st.isFile() || st.size <= 0 || st.size > MAX_OUTPUT_BYTES) continue
      const bytes = await readFile(outPath)
      const computed = sha256OfBytes(bytes)
      if (!sha || sha === computed) {
        return { index: 0, status: 'done', ownerRef: ownerJobRef, mime: 'application/json', bytes, sha256: computed }
      }
      // Anatomia hashes compact JSON in SQLite while writing indented JSON to `--output-file`.
      // Accept if the parsed JSON matches the exact compact digest; reject any content tampering.
      try {
        const parsed = JSON.parse(bytes.toString('utf8')) as unknown
        const compactBytes = Buffer.from(JSON.stringify(parsed), 'utf8')
        const compactSha = sha256OfBytes(compactBytes)
        if (sha === compactSha) {
          return { index: 0, status: 'done', ownerRef: ownerJobRef, mime: 'application/json', bytes: compactBytes, sha256: compactSha }
        }
      } catch {
        // Invalid JSON falls through to SHA256_MISMATCH below.
      }
      return { index: 0, status: 'failed', ownerRef: ownerJobRef, errorCode: 'OWNER_STATUS_UNKNOWN', ownerErrorCode: 'SHA256_MISMATCH' }
    } catch {
      // File may not exist if owner returned inline metadata only; fall through below.
    }
  }

  const meta = data.metadata
  if (meta && typeof meta === 'object') {
    const prettyBytes = Buffer.from(JSON.stringify(meta, null, 2), 'utf8')
    const prettySha = sha256OfBytes(prettyBytes)
    if (!sha || sha === prettySha) {
      return { index: 0, status: 'done', ownerRef: ownerJobRef, mime: 'application/json', bytes: prettyBytes, sha256: prettySha }
    }
    const compactBytes = Buffer.from(JSON.stringify(meta), 'utf8')
    const compactSha = sha256OfBytes(compactBytes)
    if (sha === compactSha) {
      return { index: 0, status: 'done', ownerRef: ownerJobRef, mime: 'application/json', bytes: compactBytes, sha256: compactSha }
    }
    return { index: 0, status: 'failed', ownerRef: ownerJobRef, errorCode: 'OWNER_STATUS_UNKNOWN', ownerErrorCode: 'SHA256_MISMATCH' }
  }

  // Never silently return status='done' when neither output file nor inline metadata bytes exist.
  return { index: 0, status: 'failed', ownerRef: ownerJobRef, errorCode: 'OWNER_STATUS_UNKNOWN', ownerErrorCode: 'OUTPUT_MISSING' }
}

async function queryJobByIdemKey(ctx: AdapterContext, key: string): Promise<{ env?: Record<string, unknown>; resolvedRef?: string; ownerErrorCode?: string }> {
  const direct = await ctx.runner('anatomia', ['jobs', 'get', '--idempotency-key', key, '--json'], { cwd: ctx.cwd, timeoutMs: 30_000 })
  if (!wasTimeout(direct) && direct.exitCode === 0) {
    const env = parseOwnerJson(direct.stdout)
    if (env) {
      const ref = deepFind(unwrapData(env), JOB_KEYS, isNonEmptyString)
      return { env, resolvedRef: ref ?? `${IDEM_PREFIX}${key}` }
    }
  }
  const listed = await ctx.runner('anatomia', ['jobs', 'list', '--json'], { cwd: ctx.cwd, timeoutMs: 30_000 })
  if (wasTimeout(listed) || listed.exitCode !== 0) {
    return { ownerErrorCode: extractOwnerErrorCode(listed) ?? extractOwnerErrorCode(direct) }
  }
  const listEnv = parseOwnerJson(listed.stdout)
  const listData = listEnv ? unwrapData(listEnv) : undefined
  const items = Array.isArray(listData?.items) ? listData.items : Array.isArray(listData?.jobs) ? listData.jobs : []
  for (const item of items) {
    if (typeof item !== 'object' || item === null) continue
    const rec = item as Record<string, unknown>
    if (rec.idempotency_key === key || rec.idempotencyKey === key) {
      const foundId = deepFind(rec, JOB_KEYS, isNonEmptyString)
      if (foundId) {
        const got = await ctx.runner('anatomia', ['jobs', 'get', '--json', '--', foundId], { cwd: ctx.cwd, timeoutMs: 30_000 })
        if (!wasTimeout(got) && got.exitCode === 0) {
          const env = parseOwnerJson(got.stdout)
          if (env) return { env, resolvedRef: foundId }
        }
      }
    }
  }
  return { ownerErrorCode: extractOwnerErrorCode(direct) }
}

export const anatomiaReferenceAnalyze: CapabilityAdapter = {
  binary: 'anatomia',
  descriptor: {
    capabilityId: 'anatomia.reference.analyze',
    owner: 'anatomia',
    kind: 'analysis',
    stage: 'inspiration',
    title: '参考视频拆解',
    summary: '用 Anatomia v4 将参考视频/音频拆解为受约束的框架元数据（storyboard-spec / script-beat / asset-bible / av-timeline）。',
    costClass: 'paid',
    costUnit: 'usd',
    defaultSlots: 1,
    maxSlots: 1,
    inputs: [
      { name: 'source', label: '来源视频或 media_id', inputType: 'text', required: true },
      { name: 'framework', label: '输出框架', inputType: 'enum', required: false, options: [...FRAMEWORKS], defaultValue: 'storyboard-spec' },
      { name: 'engine', label: '引擎', inputType: 'enum', required: false, options: [...ENGINES], defaultValue: 'agy' },
    ],
  },

  async estimate(ctx, input) {
    const source = inputText(input, 'source')
    if (!validateSource(source)) {
      return { ok: false, errorCode: 'ESTIMATE_FAILED', ownerErrorCode: 'INVALID_INPUT', diagnostic: 'Invalid source argument' }
    }
    const fw = parseFramework(input)
    if (!fw.ok) return { ok: false, errorCode: 'ESTIMATE_FAILED', ownerErrorCode: 'INVALID_INPUT', diagnostic: fw.error }
    const eng = parseEngine(input)
    if (!eng.ok) return { ok: false, errorCode: 'ESTIMATE_FAILED', ownerErrorCode: 'INVALID_INPUT', diagnostic: eng.error }

    const res = await ctx.runner(
      'anatomia',
      ['decompile', '--framework', fw.value, '--engine', eng.value, '--dry-run', '--json', '--', source],
      { cwd: ctx.cwd, timeoutMs: 30_000 },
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
    const amount = deepFind(unwrapData(env), COST_KEYS, isFiniteNumber)
    const isFree = eng.value !== 'model' || amount === 0
    return {
      ok: true,
      value: {
        costClass: isFree ? 'free' : amount === undefined ? 'unknown' : 'paid',
        estimate: isFree ? freeCost() : usd(amount),
        suggestedCeiling: isFree ? freeCost() : ceilingFor(amount),
        slots: 1,
        planLines: [`1 × 视频拆解 (${fw.value}, engine=${eng.value})`],
      },
    }
  },

  async submit(ctx, req) {
    const source = inputText(req.input, 'source')
    if (!validateSource(source)) return { outcome: 'failed', ownerErrorCode: 'INVALID_INPUT' }
    const fw = parseFramework(req.input)
    if (!fw.ok) return { outcome: 'failed', ownerErrorCode: 'INVALID_INPUT', diagnostic: fw.error }
    const eng = parseEngine(req.input)
    if (!eng.ok) return { outcome: 'failed', ownerErrorCode: 'INVALID_INPUT', diagnostic: eng.error }

    const cap = req.ceiling.unit === 'none' ? (req.ceiling.amount ?? 0) : req.ceiling.amount
    if (cap === undefined) return { outcome: 'failed', ownerErrorCode: 'MISSING_CEILING' }

    const outDir = ownerOutputDir(ctx, req.jobId)
    await mkdir(outDir, { recursive: true, mode: 0o700 })
    const outPath = anatomiaOutputPath(ctx, req.jobId)
    const args = [
      'decompile',
      '--framework', fw.value,
      '--engine', eng.value,
      '--max-cost-usd', String(cap),
      '--idempotency-key', req.idempotencyKey,
      '--output-file', outPath,
      '--json',
      '--',
      source,
    ]
    const res = await ctx.runner('anatomia', args, { cwd: ctx.cwd, timeoutMs: 120_000 })
    if (wasTimeout(res)) {
      return { outcome: 'ambiguous', ownerJobRef: `${IDEM_PREFIX}${req.idempotencyKey}`, ownerErrorCode: 'TIMEOUT' }
    }
    const env = res.exitCode === 0 ? parseOwnerJson(res.stdout) : undefined
    if (!env) {
      return {
        outcome: 'failed',
        ownerErrorCode: extractOwnerErrorCode(res),
        diagnostic: sanitizeDiagnostic(res.stderr),
      }
    }
    const ownerJobRef = deepFind(unwrapData(env), JOB_KEYS, isNonEmptyString)
    return ownerJobRef
      ? { outcome: 'submitted', ownerJobRef }
      : { outcome: 'ambiguous', ownerJobRef: `${IDEM_PREFIX}${req.idempotencyKey}` }
  },

  async poll(ctx, ownerJobRef, _slotCount, jobId): Promise<PollOutcome> {
    let env: Record<string, unknown> | undefined
    let resolvedRef = ownerJobRef
    let ownerErrorCode: string | undefined

    if (ownerJobRef.startsWith(IDEM_PREFIX)) {
      const found = await queryJobByIdemKey(ctx, ownerJobRef.slice(IDEM_PREFIX.length))
      env = found.env
      if (found.resolvedRef) resolvedRef = found.resolvedRef
      ownerErrorCode = found.ownerErrorCode
    } else {
      const res = await ctx.runner('anatomia', ['jobs', 'get', '--json', '--', ownerJobRef], { cwd: ctx.cwd, timeoutMs: 30_000 })
      if (!wasTimeout(res) && res.exitCode === 0) env = parseOwnerJson(res.stdout)
      else ownerErrorCode = extractOwnerErrorCode(res)
    }

    if (!env) return { state: 'unknown', slots: [], ...(ownerErrorCode ? { ownerErrorCode } : {}) }
    const data = unwrapData(env)
    const job = typeof data.job === 'object' && data.job !== null ? (data.job as Record<string, unknown>) : data
    const status = deepFind(job, ['status', 'state'], isNonEmptyString)?.toLowerCase() ?? ''
    if (FAILED.has(status)) {
      const code = status === 'validation_failed' ? 'VALIDATION_FAILED' : ownerErrorCode
      return {
        state: 'failed',
        slots: [{ index: 0, status: 'failed', ownerRef: resolvedRef, errorCode: 'OWNER_STATUS_UNKNOWN', ...(code ? { ownerErrorCode: code } : {}) }],
        ...(code ? { ownerErrorCode: code } : {}),
      }
    }
    if (DONE.has(status)) {
      const slot = await readMetadataSlot(ctx, resolvedRef, data, jobId)
      const cost = deepFind(job, COST_KEYS, isFiniteNumber)
      if (slot.status === 'failed') {
        return {
          state: 'failed',
          slots: [slot],
          ...(slot.ownerErrorCode ? { ownerErrorCode: slot.ownerErrorCode } : {}),
          ...(cost !== undefined ? { actualCost: usd(cost) } : {}),
        }
      }
      return { state: 'done', slots: [slot], ...(cost !== undefined ? { actualCost: usd(cost) } : {}) }
    }
    return { state: 'running', slots: [{ index: 0, status: 'running', ownerRef: resolvedRef }] }
  },
}
