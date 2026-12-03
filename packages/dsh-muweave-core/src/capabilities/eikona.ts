import { lstat, readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { isSha256Digest } from '@yeisme/muweave-bundle'
import {
  MAX_OUTPUT_BYTES,
  ceilingFor,
  deepFind,
  extractOwnerErrorCode,
  freeCost,
  inputText,
  isFiniteNumber,
  isNonEmptyString,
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
 * Verified with `eikona generate --help`, `eikona status --help`, `eikona cancel --help`,
 * `eikona feedback accept --help` (no provider was called):
 *   estimate: eikona generate --input <file> --count N [--aspect A] [--model M] --dry-run --json
 *   submit:   eikona generate --input <file> --count N --max-cost-usd C --approval-cost-usd C --approve-cost
 *             --background --run-id <derived from idempotency key> --output-dir <owner-out>/<run-id> --json
 *   poll:     eikona status --json -- <run>
 *   cancel:   eikona cancel --json -- <run>
 *   review:   eikona feedback accept|reject --artifact <id> --reason composition --json -- <run>
 */

const ASPECTS = ['1:1', '2:3', '3:2', '3:4', '4:3', '9:16', '16:9']
const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/
const DONE = new Set(['succeeded', 'completed', 'complete', 'done', 'ok', 'ready', 'waiting_review'])
const FAILED = new Set(['failed', 'error', 'cancelled', 'canceled', 'rejected', 'timeout'])

export function eikonaRunId(idempotencyKey: string): string {
  return `dsh-${sha256Hex(idempotencyKey).slice(0, 16)}`
}

function validateAndBuildArgs(file: string, input: CapabilityInput, slots: number): { ok: true; args: string[] } | { ok: false; error: string } {
  const args = ['generate', '--input', file, '--count', String(slots)]
  const aspect = inputText(input, 'aspect')
  if (aspect) {
    if (!ASPECTS.includes(aspect)) return { ok: false, error: 'Unsupported aspect ratio' }
    args.push('--aspect', aspect)
  }
  const model = inputText(input, 'model')
  if (model) {
    if (!MODEL_RE.test(model)) return { ok: false, error: 'Invalid model identifier' }
    args.push('--model', model)
  }
  return { ok: true, args }
}

const COST_KEYS = ['estimated_usd', 'estimated_cost_usd', 'estimate_usd', 'cost_usd', 'total_usd'] as const

/**
 * Owner copies finished artifacts into this private plugin-data directory via `--output-dir`, so the
 * host never reads Eikona's own evidence root (`.eikona/**`). One directory per run id.
 */
export function eikonaOutputDir(ctx: AdapterContext, runId: string): string {
  return ownerOutputDir(ctx, runId)
}

/** Bytes come only from the run's output dir, matched to the owner-reported sha256 (or file name). */
async function readArtifact(update: SlotUpdate, filePath: unknown, outDir: string): Promise<SlotUpdate> {
  let names: string[]
  try {
    names = (await readdir(outDir)).sort()
  } catch {
    return { ...update, status: 'failed', errorCode: 'OWNER_STATUS_UNKNOWN', ownerErrorCode: 'OUTPUT_MISSING' }
  }
  const reportedName = isNonEmptyString(filePath) ? path.basename(filePath) : undefined
  const candidates = reportedName && names.includes(reportedName) ? [reportedName] : update.sha256 ? names : []
  let sawShaMismatch = false
  for (const name of candidates) {
    try {
      const full = path.join(outDir, name)
      const st = await lstat(full)
      if (!st.isFile() || st.size <= 0 || st.size > MAX_OUTPUT_BYTES) continue
      const bytes = await readFile(full)
      const digest = sha256OfBytes(bytes)
      if (update.sha256 && update.sha256 !== digest) {
        sawShaMismatch = true
        continue
      }
      return { ...update, sha256: digest, bytes }
    } catch {
      continue
    }
  }
  return {
    ...update,
    status: 'failed',
    errorCode: 'OWNER_STATUS_UNKNOWN',
    ownerErrorCode: sawShaMismatch ? 'SHA256_MISMATCH' : 'OUTPUT_MISSING',
  }
}

export const eikonaImageGenerate: CapabilityAdapter = {
  binary: 'eikona',
  descriptor: {
    capabilityId: 'eikona.image.generate',
    owner: 'eikona',
    kind: 'image',
    stage: 'visual',
    title: '生成图片候选',
    summary: '用 Eikona 一次生成多张候选图，逐格审阅后可关联到镜头。',
    costClass: 'paid',
    costUnit: 'usd',
    defaultSlots: 4,
    maxSlots: 8,
    inputs: [
      { name: 'prompt', label: '画面描述', inputType: 'textarea', required: true },
      { name: 'aspect', label: '画幅', inputType: 'enum', required: false, options: ASPECTS, defaultValue: '2:3' },
      { name: 'model', label: '模型（可留空）', inputType: 'text', required: false },
    ],
  },
  async estimate(ctx, input, slots) {
    const prompt = inputText(input, 'prompt')
    if (!prompt) return { ok: false, errorCode: 'ESTIMATE_FAILED', ownerErrorCode: 'INVALID_INPUT' }
    const built = validateAndBuildArgs('__placeholder__', input, slots)
    if (!built.ok) return { ok: false, errorCode: 'ESTIMATE_FAILED', ownerErrorCode: 'INVALID_INPUT', diagnostic: built.error }
    const res = await withRequestFile(ctx, prompt, (file) => {
      const runArgs = validateAndBuildArgs(file, input, slots)
      if (!runArgs.ok) throw new Error(runArgs.error)
      return ctx.runner('eikona', [...runArgs.args, '--dry-run', '--json'], { cwd: ctx.cwd, timeoutMs: 30_000 })
    })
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
    const isFree = amount === 0
    return {
      ok: true,
      value: {
        costClass: isFree ? 'free' : amount === undefined ? 'unknown' : 'paid',
        estimate: isFree ? freeCost() : usd(amount),
        suggestedCeiling: isFree ? freeCost() : ceilingFor(amount),
        slots,
        planLines: [`${slots} × 图片候选${inputText(input, 'aspect') ? ` ${inputText(input, 'aspect')}` : ''}`],
      },
    }
  },
  async submit(ctx, req) {
    const runId = eikonaRunId(req.idempotencyKey)
    const cap = req.ceiling.unit === 'none' ? (req.ceiling.amount ?? 0) : req.ceiling.amount
    if (cap === undefined) return { outcome: 'failed', ownerErrorCode: 'MISSING_CEILING' }
    const check = validateAndBuildArgs('__placeholder__', req.input, req.slots)
    if (!check.ok) return { outcome: 'failed', ownerErrorCode: 'INVALID_INPUT', diagnostic: check.error }
    const res = await withRequestFile(ctx, inputText(req.input, 'prompt'), (file) => {
      const runArgs = validateAndBuildArgs(file, req.input, req.slots)
      if (!runArgs.ok) throw new Error(runArgs.error)
      return ctx.runner(
        'eikona',
        [
          ...runArgs.args,
          '--max-cost-usd', String(cap),
          '--approval-cost-usd', String(cap),
          '--approve-cost',
          '--background',
          '--run-id', runId,
          '--output-dir', eikonaOutputDir(ctx, runId),
          ...(req.acceptUnknownCost ? ['--allow-unknown-cost'] : []),
          '--json',
        ],
        { cwd: ctx.cwd, timeoutMs: 60_000 },
      )
    })
    // Any non-zero exit after the submit call is ambiguous: `--background` may already have queued the
    // run under the derived run id, and a status check is cheap. Reconcile decides.
    if (wasTimeout(res) || res.exitCode !== 0) {
      return {
        outcome: 'ambiguous',
        ownerJobRef: runId,
        ownerErrorCode: extractOwnerErrorCode(res),
        diagnostic: sanitizeDiagnostic(res.stderr),
      }
    }
    const env = parseOwnerJson(res.stdout)
    const reported = env ? deepFind(unwrapData(env), ['run_id'], isNonEmptyString) : undefined
    return { outcome: 'submitted', ownerJobRef: reported ?? runId }
  },
  async poll(ctx, ownerJobRef, slotCount): Promise<PollOutcome> {
    const res = await ctx.runner('eikona', ['status', '--json', '--', ownerJobRef], { cwd: ctx.cwd, timeoutMs: 20_000 })
    const env = res.exitCode === 0 ? parseOwnerJson(res.stdout) : undefined
    if (!env) return { state: 'unknown', slots: [], ownerErrorCode: extractOwnerErrorCode(res) }
    const data = unwrapData(env)
    const status = String(data.status ?? '').toLowerCase()
    const cost = typeof data.cost === 'object' && data.cost !== null ? (data.cost as Record<string, unknown>) : {}
    const actual = isFiniteNumber(cost.actual_usd) ? usd(cost.actual_usd) : undefined
    if (FAILED.has(status)) return { state: 'failed', slots: [], ownerErrorCode: extractOwnerErrorCode(res), ...(actual ? { actualCost: actual } : {}) }
    if (!DONE.has(status)) return { state: 'running', slots: [] }
    const artifacts = Array.isArray(data.artifacts) ? data.artifacts : []
    const slots: SlotUpdate[] = []
    for (const [index, raw] of artifacts.slice(0, slotCount).entries()) {
      const a = (raw ?? {}) as Record<string, unknown>
      const sha = isSha256Digest(a.sha256) ? a.sha256 : undefined
      if (!isNonEmptyString(a.artifact_id)) {
        // Without an artifact id the slot can never be reviewed through the owner: fail it explicitly.
        slots.push({ index, status: 'failed', errorCode: 'OWNER_STATUS_UNKNOWN' })
        continue
      }
      slots.push(
        await readArtifact(
          {
            index,
            status: 'done',
            ...(isNonEmptyString(a.artifact_id) ? { ownerRef: a.artifact_id } : {}),
            mime: isNonEmptyString(a.mime_type) ? a.mime_type : 'image/png',
            ...(sha ? { sha256: sha } : {}),
          },
          a.path,
          eikonaOutputDir(ctx, ownerJobRef),
        ),
      )
    }
    return { state: 'done', slots, ...(actual ? { actualCost: actual } : {}) }
  },
  async cancel(ctx, ownerJobRef) {
    const res = await ctx.runner('eikona', ['cancel', '--json', '--', ownerJobRef], { cwd: ctx.cwd, timeoutMs: 20_000 })
    return res.exitCode === 0
  },
  async review(ctx, target) {
    if (!target.slotOwnerRef) return false
    const res = await ctx.runner(
      'eikona',
      ['feedback', target.decision, '--artifact', target.slotOwnerRef, '--reason', 'composition', '--json', '--', target.ownerJobRef],
      { cwd: ctx.cwd, timeoutMs: 20_000 },
    )
    return res.exitCode === 0
  },
}
