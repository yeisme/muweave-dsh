import { createHash, randomBytes } from 'node:crypto'
import { mkdir, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { redactCliStderr, stripHostPaths, type CliExecResult, type CliRunner } from '@yeisme/muweave-bundle'
import type {
  CapabilityDescriptorV1,
  CapabilityCostClass,
  CostAmountV1,
  JobSlotStatus,
} from '../capability-protocol'

/** Runner result as the host sees it; `timedOut` is optional so older runners still compile. */
export type TimedCliResult = CliExecResult & { timedOut?: boolean }

export function wasTimeout(res: TimedCliResult): boolean {
  return res.timedOut === true || res.exitCode === 124 || res.stderr.includes('ETIMEDOUT')
}

export interface AdapterContext {
  runner: CliRunner
  /** Workspace directory; owner commands always run here. */
  cwd: string
  /** Private scratch directory for owner request files (mode 0600, deleted after submit). */
  tmpDir: string
}

export type CapabilityInput = Record<string, string | number | string[]>

export interface AdapterEstimate {
  costClass: CapabilityCostClass
  estimate: CostAmountV1
  suggestedCeiling: CostAmountV1
  slots: number
  planLines: string[]
}

export type EstimateOutcome =
  | { ok: true; value: AdapterEstimate }
  | {
      ok: false
      errorCode: 'ESTIMATE_FAILED' | 'CAPABILITY_UNAVAILABLE'
      ownerErrorCode?: string
      diagnostic?: string
    }

export interface SubmitRequest {
  jobId: string
  idempotencyKey: string
  input: CapabilityInput
  slots: number
  ceiling: CostAmountV1
  acceptUnknownCost: boolean
}

export interface SubmitOutcome {
  outcome: 'submitted' | 'ambiguous' | 'failed'
  /** Owner run/job id; for ambiguous submits only a deterministic hint the owner can be asked about. */
  ownerJobRef?: string
  ownerErrorCode?: string
  diagnostic?: string
}

export interface SlotUpdate {
  index: number
  status: JobSlotStatus
  ownerRef?: string
  label?: string
  mime?: string
  /** Bytes read through the owner's official contract; the engine writes them to CAS. */
  bytes?: Uint8Array
  sha256?: string
  errorCode?: string
  ownerErrorCode?: string
}

export interface PollOutcome {
  state: 'running' | 'done' | 'failed' | 'unknown'
  slots: SlotUpdate[]
  actualCost?: CostAmountV1
  ownerErrorCode?: string
  diagnostic?: string
}

export interface ReviewTarget {
  ownerJobRef: string
  slotOwnerRef?: string
  decision: 'accept' | 'reject'
}

export interface CapabilityAdapter {
  descriptor: Omit<CapabilityDescriptorV1, 'available' | 'unavailableReason'>
  binary: string
  /** Stable reason when verified owner flags are missing; the capability is then always unavailable. */
  blockedReason?: string
  estimate(ctx: AdapterContext, input: CapabilityInput, slots: number): Promise<EstimateOutcome>
  submit(ctx: AdapterContext, req: SubmitRequest): Promise<SubmitOutcome>
  poll(ctx: AdapterContext, ownerJobRef: string, slotCount: number, jobId?: string): Promise<PollOutcome>
  cancel?(ctx: AdapterContext, ownerJobRef: string): Promise<boolean>
  review?(ctx: AdapterContext, target: ReviewTarget): Promise<boolean>
}

export function sha256Hex(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex')
}

export function sha256OfBytes(bytes: Uint8Array): string {
  return `sha256:${createHash('sha256').update(bytes).digest('hex')}`
}

export function normalizeSha256(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  const s = raw.trim()
  if (/^sha256:[a-f0-9]{64}$/i.test(s)) return s.toLowerCase()
  if (/^[a-f0-9]{64}$/i.test(s)) return `sha256:${s.toLowerCase()}`
  return undefined
}

const ENVELOPE_HINT_KEYS = ['data', 'status', 'error', 'job_id', 'jobId', 'run_id', 'task_id', 'ok', 'job', 'command', 'spec_version'] as const

/**
 * Extract balanced JSON objects from owner stdout, tolerating leading banners, non-JSON braces,
 * and trailing log lines after the JSON payload.
 */
export function parseOwnerJson(stdout: string): Record<string, unknown> | undefined {
  const candidates: Record<string, unknown>[] = []
  let i = 0
  while (i < stdout.length) {
    const start = stdout.indexOf('{', i)
    if (start < 0) break
    let depth = 0
    let inString = false
    let escaped = false
    let end = -1
    for (let j = start; j < stdout.length; j += 1) {
      const ch = stdout[j]
      if (inString) {
        if (escaped) {
          escaped = false
        } else if (ch === '\\') {
          escaped = true
        } else if (ch === '"') {
          inString = false
        }
        continue
      }
      if (ch === '"') {
        inString = true
      } else if (ch === '{') {
        depth += 1
      } else if (ch === '}') {
        depth -= 1
        if (depth === 0) {
          end = j
          break
        }
      }
    }
    if (end < 0) {
      i = start + 1
      continue
    }
    try {
      const parsed = JSON.parse(stdout.slice(start, end + 1)) as unknown
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        candidates.push(parsed as Record<string, unknown>)
        i = end + 1
        continue
      }
    } catch {
      // Not valid JSON from this brace; continue scanning after start so nested valid objects are still found.
    }
    i = start + 1
  }
  if (!candidates.length) return undefined
  for (let idx = candidates.length - 1; idx >= 0; idx -= 1) {
    const obj = candidates[idx]!
    if (ENVELOPE_HINT_KEYS.some((k) => k in obj)) return obj
  }
  return candidates[candidates.length - 1]
}

const OWNER_CODE_RE = /^[A-Za-z0-9_.:/-]{1,80}$/

/** Extract a safe, bounded owner error code from stdout/stderr JSON envelopes when present. */
export function extractOwnerErrorCode(res: Pick<CliExecResult, 'exitCode' | 'stdout' | 'stderr'>): string | undefined {
  for (const text of [res.stdout, res.stderr]) {
    if (!text) continue
    const env = parseOwnerJson(text)
    if (!env) continue
    const errObj = typeof env.error === 'object' && env.error !== null && !Array.isArray(env.error)
      ? (env.error as Record<string, unknown>)
      : undefined
    const candidates = [
      errObj?.code,
      errObj?.error_code,
      env.error_code,
      res.exitCode !== 0 || env.status === 'error' || env.status === 'failed' ? env.code : undefined,
    ]
    for (const candidate of candidates) {
      if (typeof candidate === 'string' && OWNER_CODE_RE.test(candidate.trim())) {
        return candidate.trim()
      }
    }
  }
  return undefined
}

/** Produce a compact, credential-redacted, host-path-free single-line diagnostic from owner stderr/stdout. */
export function sanitizeDiagnostic(raw: string): string | undefined {
  const cleaned = redactCliStderr(raw).replace(/\s+/g, ' ').trim()
  if (!cleaned) return undefined
  const stripped = stripHostPaths({ msg: cleaned }).msg
  const text = typeof stripped === 'string' ? stripped.trim() : cleaned
  return text ? text.slice(0, 200) : undefined
}

/** Owner envelopes wrap their payload under `data`; fall back to the object itself. */
export function unwrapData(env: Record<string, unknown>): Record<string, unknown> {
  const data = env.data
  return typeof data === 'object' && data !== null && !Array.isArray(data) ? (data as Record<string, unknown>) : env
}

/** Breadth-first lookup of the first value under `keys` that passes `accept`; depth-limited. */
export function deepFind<T>(root: unknown, keys: readonly string[], accept: (v: unknown) => v is T, maxDepth = 5): T | undefined {
  let level: unknown[] = [root]
  for (let depth = 0; depth <= maxDepth && level.length; depth += 1) {
    const next: unknown[] = []
    for (const node of level) {
      if (typeof node !== 'object' || node === null) continue
      const rec = node as Record<string, unknown>
      for (const key of keys) if (accept(rec[key])) return rec[key] as T
      for (const value of Array.isArray(node) ? node : Object.values(rec)) next.push(value)
    }
    level = next
  }
  return undefined
}

export const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
export const isNonEmptyString = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0

export function freeCost(): CostAmountV1 {
  return { unit: 'none' }
}

export function usd(amount?: number): CostAmountV1 {
  return amount === undefined ? { unit: 'usd' } : { unit: 'usd', amount }
}

/** Round up to cents so the ceiling handed to the owner never sits below its own estimate. */
export function ceilingFor(amount: number | undefined): CostAmountV1 {
  return amount === undefined ? { unit: 'usd' } : { unit: 'usd', amount: Math.ceil(amount * 100) / 100 }
}

/** Safe identifier allowlist for CLI option values (provider, model, target, slot, etc.): never starts with '-'. */
export const SAFE_IDENTIFIER_RE = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,119}$/

export function isSafeIdentifier(value: string): boolean {
  return SAFE_IDENTIFIER_RE.test(value)
}

/** Rejects leading '-' flag injection and control characters in free-form option values. */
export function isSafeCliValue(value: string, maxLen = 240): boolean {
  return value.length > 0 && value.length <= maxLen && !value.startsWith('-') && !/[\x00-\x1f\x7f]/.test(value)
}

export const MAX_OUTPUT_BYTES = 64 * 1024 * 1024

/** Managed parent directory for all adapter output files, cleaned by JobEngine.startupCleanup(). */
export function ownerOutputRoot(ctx: AdapterContext): string {
  return path.join(path.dirname(ctx.tmpDir), 'owner-out')
}

export function sanitizeDirKey(dirKey: string): string {
  const safe = dirKey.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '_')
  return safe || 'job'
}

/** Managed per-job output directory under `owner-out/<dirKey>/`. */
export function ownerOutputDir(ctx: AdapterContext, dirKey: string): string {
  return path.join(ownerOutputRoot(ctx), sanitizeDirKey(dirKey))
}

/**
 * Title built only from the capability title, anchor refs and a time; never from prompt/text fields,
 * because titles are persisted and shown in lists.
 */
export function deriveTitle(fallback: string, anchor?: { shotRef?: string; sceneRef?: string }, now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const refs = [anchor?.shotRef, anchor?.sceneRef].filter((x): x is string => !!x).map((x) => Array.from(x).slice(0, 16).join(''))
  const tail = refs.length ? refs.join(' · ') : `${pad(now.getHours())}:${pad(now.getMinutes())}`
  return `${fallback} · ${tail}`
}

export function promptDigestOf(input: CapabilityInput): string {
  const body = Object.keys(input).sort().map((k) => `${k}=${JSON.stringify(input[k])}`).join('\n')
  return `sha256:${sha256Hex(body)}`
}

/** Write an owner request file under tmpDir (0600), run `fn`, always delete the file. */
export async function withRequestFile<T>(ctx: AdapterContext, text: string, fn: (file: string) => Promise<T>): Promise<T> {
  await mkdir(ctx.tmpDir, { recursive: true, mode: 0o700 })
  const file = path.join(ctx.tmpDir, `req-${randomBytes(8).toString('hex')}.txt`)
  await writeFile(file, text, { mode: 0o600 })
  try {
    return await fn(file)
  } finally {
    await unlink(file).catch(() => undefined)
  }
}

export function inputText(input: CapabilityInput, key: string): string {
  const v = input[key]
  return typeof v === 'string' ? v.trim() : ''
}
