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
 * Verified with Auctra `auctra sidecar` (`cli/auctra/internal/cli/cobra_sidecar.go`):
 *   estimate: auctra sidecar generate --prompt-file <f> --driver <d> --dry-run --json
 *   submit:   auctra sidecar generate --prompt-file <f> --driver <d> --max-cost-usd C
 *             --idempotency-key K --output-file <owner-out>/<jobId>/output.md --json
 *   poll:     auctra sidecar job get --json -- <job-id>
 */

const DRIVERS = ['agy', 'acp', 'deterministic'] as const
const DONE = new Set(['succeeded', 'completed', 'complete', 'done', 'ok'])
const FAILED = new Set(['failed', 'error', 'cancelled', 'canceled', 'timeout'])
const COST_KEYS = ['estimated_cost_usd', 'estimated_usd', 'cost_usd'] as const
const JOB_KEYS = ['job_id', 'jobId', 'id'] as const
const IDEM_PREFIX = 'idem:'

function parseDriver(input: CapabilityInput): { ok: true; value: string } | { ok: false; error: string } {
  const d = inputText(input, 'driver')
  if (!d) return { ok: true, value: 'agy' }
  if ((DRIVERS as readonly string[]).includes(d)) return { ok: true, value: d }
  return { ok: false, error: `Unsupported driver: ${d}` }
}

export function auctraOutputPath(ctx: AdapterContext, jobKey: string): string {
  return path.join(ownerOutputDir(ctx, jobKey), 'output.md')
}

async function readCandidateSlot(
  ctx: AdapterContext,
  ownerJobRef: string,
  data: Record<string, unknown>,
  jobId?: string,
): Promise<SlotUpdate> {
  const sha = normalizeSha256(deepFind(data, ['output_sha256', 'sha256', 'digest'], isNonEmptyString))
  const outKeys = jobId ? [jobId] : [ownerJobRef]

  for (const key of outKeys) {
    const outPath = auctraOutputPath(ctx, key)
    try {
      const st = await lstat(outPath)
      if (!st.isFile() || st.size <= 0 || st.size > MAX_OUTPUT_BYTES) continue
      const bytes = await readFile(outPath)
      const computed = sha256OfBytes(bytes)
      if (sha && sha !== computed) {
        return { index: 0, status: 'failed', ownerRef: ownerJobRef, errorCode: 'OWNER_STATUS_UNKNOWN', ownerErrorCode: 'SHA256_MISMATCH' }
      }
      return { index: 0, status: 'done', ownerRef: ownerJobRef, mime: 'text/markdown', bytes, sha256: computed }
    } catch {
      // File may not exist if owner returned inline content only; fall through below.
    }
  }

  const content = deepFind(data, ['content'], isNonEmptyString)
  if (content) {
    const bytes = Buffer.from(content, 'utf8')
    const computed = sha256OfBytes(bytes)
    if (sha && sha !== computed) {
      return { index: 0, status: 'failed', ownerRef: ownerJobRef, errorCode: 'OWNER_STATUS_UNKNOWN', ownerErrorCode: 'SHA256_MISMATCH' }
    }
    return { index: 0, status: 'done', ownerRef: ownerJobRef, mime: 'text/markdown', bytes, sha256: computed }
  }

  // Never silently return status='done' when neither file nor inline candidate content exists.
  return { index: 0, status: 'failed', ownerRef: ownerJobRef, errorCode: 'OWNER_STATUS_UNKNOWN', ownerErrorCode: 'OUTPUT_MISSING' }
}

async function queryAuctraByIdemKey(ctx: AdapterContext, key: string): Promise<{ env?: Record<string, unknown>; resolvedRef?: string; ownerErrorCode?: string }> {
  // Real `auctra sidecar job get <job-id>` derives deterministic job_id = `auc_sc_<sha256[:16]>`.
  const derived = `auc_sc_${sha256Hex(key).slice(0, 16)}`
  const primary = await ctx.runner('auctra', ['sidecar', 'job', 'get', '--json', '--', derived], { cwd: ctx.cwd, timeoutMs: 30_000 })
  if (!wasTimeout(primary) && primary.exitCode === 0) {
    const env = parseOwnerJson(primary.stdout)
    if (env) return { env, resolvedRef: derived }
  }
  const byKey = await ctx.runner('auctra', ['sidecar', 'job', 'get', '--idempotency-key', key, '--json'], { cwd: ctx.cwd, timeoutMs: 30_000 })
  if (!wasTimeout(byKey) && byKey.exitCode === 0) {
    const env = parseOwnerJson(byKey.stdout)
    if (env) {
      const ref = deepFind(unwrapData(env), JOB_KEYS, isNonEmptyString)
      return { env, resolvedRef: ref ?? derived }
    }
  }
  return { ownerErrorCode: extractOwnerErrorCode(primary) ?? extractOwnerErrorCode(byKey) }
}

export const auctraTextGenerate: CapabilityAdapter = {
  binary: 'auctra',
  descriptor: {
    capabilityId: 'auctra.text.generate',
    owner: 'auctra',
    kind: 'text',
    stage: 'script',
    title: '剧本文本生成',
    summary: '用 Auctra 统一 ACP/Headless Sidecar 生成带费用上限与幂等键的剧本候选（不覆盖正文）。',
    costClass: 'paid',
    costUnit: 'usd',
    defaultSlots: 1,
    maxSlots: 1,
    inputs: [
      { name: 'prompt', label: '写作要求', inputType: 'textarea', required: true },
      { name: 'driver', label: 'Sidecar 驱动', inputType: 'enum', required: false, options: [...DRIVERS], defaultValue: 'agy' },
    ],
  },

  async estimate(ctx, input) {
    const prompt = inputText(input, 'prompt')
    if (!prompt) return { ok: false, errorCode: 'ESTIMATE_FAILED', ownerErrorCode: 'INVALID_INPUT' }
    const driver = parseDriver(input)
    if (!driver.ok) return { ok: false, errorCode: 'ESTIMATE_FAILED', ownerErrorCode: 'INVALID_INPUT', diagnostic: driver.error }
    const res = await withRequestFile(ctx, prompt, (file) =>
      ctx.runner('auctra', ['sidecar', 'generate', '--prompt-file', file, '--driver', driver.value, '--dry-run', '--json'], { cwd: ctx.cwd, timeoutMs: 30_000 }),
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
    const isFree = driver.value === 'deterministic' || amount === 0
    return {
      ok: true,
      value: {
        costClass: isFree ? 'free' : amount === undefined ? 'unknown' : 'paid',
        estimate: isFree ? freeCost() : usd(amount),
        suggestedCeiling: isFree ? freeCost() : ceilingFor(amount),
        slots: 1,
        planLines: [`1 × 剧本候选生成 (driver=${driver.value})`],
      },
    }
  },

  async submit(ctx, req) {
    const prompt = inputText(req.input, 'prompt')
    if (!prompt) return { outcome: 'failed', ownerErrorCode: 'INVALID_INPUT' }
    const driver = parseDriver(req.input)
    if (!driver.ok) return { outcome: 'failed', ownerErrorCode: 'INVALID_INPUT', diagnostic: driver.error }
    const cap = req.ceiling.unit === 'none' ? (req.ceiling.amount ?? 0) : req.ceiling.amount
    if (cap === undefined) return { outcome: 'failed', ownerErrorCode: 'MISSING_CEILING' }

    const outDir = ownerOutputDir(ctx, req.jobId)
    await mkdir(outDir, { recursive: true, mode: 0o700 })
    const outPath = auctraOutputPath(ctx, req.jobId)
    const res = await withRequestFile(ctx, prompt, (file) =>
      ctx.runner(
        'auctra',
        [
          'sidecar', 'generate',
          '--prompt-file', file,
          '--driver', driver.value,
          '--max-cost-usd', String(cap),
          '--idempotency-key', req.idempotencyKey,
          '--output-file', outPath,
          '--json',
        ],
        { cwd: ctx.cwd, timeoutMs: 120_000 },
      ),
    )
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
      const found = await queryAuctraByIdemKey(ctx, ownerJobRef.slice(IDEM_PREFIX.length))
      env = found.env
      if (found.resolvedRef) resolvedRef = found.resolvedRef
      ownerErrorCode = found.ownerErrorCode
    } else {
      const res = await ctx.runner('auctra', ['sidecar', 'job', 'get', '--json', '--', ownerJobRef], { cwd: ctx.cwd, timeoutMs: 30_000 })
      if (!wasTimeout(res) && res.exitCode === 0) env = parseOwnerJson(res.stdout)
      else ownerErrorCode = extractOwnerErrorCode(res)
    }

    if (!env) return { state: 'unknown', slots: [], ...(ownerErrorCode ? { ownerErrorCode } : {}) }
    const data = unwrapData(env)
    const status = deepFind(data, ['status', 'state'], isNonEmptyString)?.toLowerCase() ?? ''
    if (FAILED.has(status)) {
      return {
        state: 'failed',
        slots: [{ index: 0, status: 'failed', ownerRef: resolvedRef, errorCode: 'OWNER_STATUS_UNKNOWN', ...(ownerErrorCode ? { ownerErrorCode } : {}) }],
        ...(ownerErrorCode ? { ownerErrorCode } : {}),
      }
    }
    if (DONE.has(status)) {
      const slot = await readCandidateSlot(ctx, resolvedRef, data, jobId)
      const cost = deepFind(data, COST_KEYS, isFiniteNumber)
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
