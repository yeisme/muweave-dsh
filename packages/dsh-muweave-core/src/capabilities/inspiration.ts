import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { stripHostPaths } from '@yeisme/muweave-bundle'
import {
  MAX_OUTPUT_BYTES,
  deepFind,
  extractOwnerErrorCode,
  freeCost,
  inputText,
  isNonEmptyString,
  isSafeCliValue,
  ownerOutputDir,
  parseOwnerJson,
  sanitizeDiagnostic,
  sha256OfBytes,
  unwrapData,
  wasTimeout,
  type AdapterContext,
  type CapabilityAdapter,
  type PollOutcome,
} from './types'

/*
 * Zero-cost inspiration & research adapters aligned to verified CLI contracts:
 *   - pinax.inbox.capture:         pinax inbox capture --stdin --vault <vault> --json -- <title>
 *   - manju-hotlist.research.query: manju-hotlist works --query <q> --json
 */

function outputFileFor(ctx: AdapterContext, jobKey: string): string {
  return path.join(ownerOutputDir(ctx, jobKey), 'output.json')
}

async function persistOwnerJson(ctx: AdapterContext, jobId: string, payload: unknown): Promise<void> {
  const dir = ownerOutputDir(ctx, jobId)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const sanitized = stripHostPaths(payload)
  const serialized = `${JSON.stringify(sanitized, null, 2)}\n`
  await writeFile(outputFileFor(ctx, jobId), serialized, { mode: 0o600 })
}

async function readPersistedJson(ctx: AdapterContext, ownerJobRef: string, fallbackKey: string, jobId?: string): Promise<PollOutcome> {
  const outPath = outputFileFor(ctx, jobId ?? fallbackKey)
  try {
    const st = await lstat(outPath)
    if (!st.isFile() || st.size <= 0 || st.size > MAX_OUTPUT_BYTES) {
      return {
        state: 'failed',
        slots: [{ index: 0, status: 'failed', ownerRef: ownerJobRef, errorCode: 'OWNER_STATUS_UNKNOWN', ownerErrorCode: 'OUTPUT_MISSING' }],
        ownerErrorCode: 'OUTPUT_MISSING',
      }
    }
    const bytes = await readFile(outPath)
    // Verify valid JSON before claiming done
    JSON.parse(bytes.toString('utf8'))
    return {
      state: 'done',
      slots: [{ index: 0, status: 'done', ownerRef: ownerJobRef, mime: 'application/json', bytes, sha256: sha256OfBytes(bytes) }],
    }
  } catch {
    return {
      state: 'failed',
      slots: [{ index: 0, status: 'failed', ownerRef: ownerJobRef, errorCode: 'OWNER_STATUS_UNKNOWN', ownerErrorCode: 'OUTPUT_MISSING' }],
      ownerErrorCode: 'OUTPUT_MISSING',
    }
  }
}

function deriveCaptureTitle(titleInput: string, text: string): string {
  const candidate = (titleInput || text.split(/\r?\n/).map((line) => line.trim()).find(Boolean) || 'MuWeave Inbox Capture')
    .replace(/[\x00-\x1f\x7f]/g, ' ')
    .trim()
  return candidate.slice(0, 80) || 'MuWeave Inbox Capture'
}

export const pinaxInboxCapture: CapabilityAdapter = {
  binary: 'pinax',
  descriptor: {
    capabilityId: 'pinax.inbox.capture',
    owner: 'pinax',
    kind: 'capture',
    stage: 'inspiration',
    title: '收进灵感箱',
    summary: '用 Pinax 将灵感记录收进本地 Markdown 知识库 inbox（免费）。',
    costClass: 'free',
    costUnit: 'none',
    defaultSlots: 1,
    maxSlots: 1,
    inputs: [
      { name: 'text', label: '要收集的内容', inputType: 'textarea', required: true },
      { name: 'title', label: '灵感标题（可选）', inputType: 'text', required: false },
      { name: 'vault', label: 'Vault 目录（可选，默认当前工作区）', inputType: 'text', required: false },
    ],
  },
  async estimate(_ctx, input) {
    const text = inputText(input, 'text')
    if (!text) return { ok: false, errorCode: 'ESTIMATE_FAILED', ownerErrorCode: 'INVALID_INPUT' }
    const vault = inputText(input, 'vault')
    if (vault && !isSafeCliValue(vault, 300)) {
      return { ok: false, errorCode: 'ESTIMATE_FAILED', ownerErrorCode: 'INVALID_INPUT', diagnostic: 'Invalid vault path' }
    }
    return {
      ok: true,
      value: {
        costClass: 'free',
        estimate: freeCost(),
        suggestedCeiling: freeCost(),
        slots: 1,
        planLines: ['1 × 收进 Pinax 灵感箱（本地免费）'],
      },
    }
  },
  async submit(ctx, req) {
    const text = inputText(req.input, 'text')
    if (!text) return { outcome: 'failed', ownerErrorCode: 'INVALID_INPUT' }
    const vaultInput = inputText(req.input, 'vault')
    if (vaultInput && !isSafeCliValue(vaultInput, 300)) {
      return { outcome: 'failed', ownerErrorCode: 'INVALID_INPUT', diagnostic: 'Invalid vault path' }
    }
    const vault = vaultInput || ctx.cwd
    const title = deriveCaptureTitle(inputText(req.input, 'title'), text)
    const res = await ctx.runner(
      'pinax',
      ['inbox', 'capture', '--stdin', '--vault', vault, '--json', '--', title],
      { cwd: ctx.cwd, timeoutMs: 30_000, stdin: text },
    )
    if (wasTimeout(res)) return { outcome: 'ambiguous', ownerErrorCode: 'TIMEOUT' }
    const env = res.exitCode === 0 ? parseOwnerJson(res.stdout) : undefined
    if (!env) {
      return {
        outcome: 'failed',
        ownerErrorCode: extractOwnerErrorCode(res),
        diagnostic: sanitizeDiagnostic(res.stderr),
      }
    }
    const data = unwrapData(env)
    const noteRef = deepFind(data, ['note_ref', 'ref', 'id', 'slug', 'path'], isNonEmptyString)
    await persistOwnerJson(ctx, req.jobId, {
      owner: 'pinax',
      command: 'inbox.capture',
      ...(noteRef ? { ref: noteRef } : {}),
      result: data,
    })
    return { outcome: 'submitted', ownerJobRef: `pinax:${req.jobId}` }
  },
  async poll(ctx, ownerJobRef, _slotCount, jobId) {
    const fallbackKey = ownerJobRef.startsWith('pinax:') ? ownerJobRef.slice('pinax:'.length) : ownerJobRef
    return readPersistedJson(ctx, ownerJobRef, fallbackKey, jobId)
  },
}

export const manjuHotlistQuery: CapabilityAdapter = {
  binary: 'manju-hotlist',
  descriptor: {
    capabilityId: 'manju-hotlist.research.query',
    owner: 'manju-hotlist',
    kind: 'research',
    stage: 'inspiration',
    title: '热榜调研',
    summary: '用 manju-hotlist 查询漫剧与 AIGC 榜单趋势（只读免费）。',
    costClass: 'free',
    costUnit: 'none',
    defaultSlots: 1,
    maxSlots: 1,
    inputs: [{ name: 'query', label: '关键词', inputType: 'text', required: true }],
  },
  async estimate(_ctx, input) {
    const query = inputText(input, 'query')
    if (!isSafeCliValue(query, 200)) {
      return { ok: false, errorCode: 'ESTIMATE_FAILED', ownerErrorCode: 'INVALID_INPUT', diagnostic: 'Invalid query string' }
    }
    return {
      ok: true,
      value: {
        costClass: 'free',
        estimate: freeCost(),
        suggestedCeiling: freeCost(),
        slots: 1,
        planLines: [`1 × 热榜调研: ${query.slice(0, 20)}`],
      },
    }
  },
  async submit(ctx, req) {
    const query = inputText(req.input, 'query')
    if (!isSafeCliValue(query, 200)) {
      return { outcome: 'failed', ownerErrorCode: 'INVALID_INPUT', diagnostic: 'Invalid query string' }
    }
    const res = await ctx.runner('manju-hotlist', ['works', '--query', query, '--json'], { cwd: ctx.cwd, timeoutMs: 30_000 })
    if (wasTimeout(res)) return { outcome: 'ambiguous', ownerErrorCode: 'TIMEOUT' }
    const env = res.exitCode === 0 ? parseOwnerJson(res.stdout) : undefined
    if (!env) {
      return {
        outcome: 'failed',
        ownerErrorCode: extractOwnerErrorCode(res),
        diagnostic: sanitizeDiagnostic(res.stderr),
      }
    }
    const data = unwrapData(env)
    await persistOwnerJson(ctx, req.jobId, {
      owner: 'manju-hotlist',
      command: 'works',
      query,
      result: data,
    })
    return { outcome: 'submitted', ownerJobRef: `manju:${req.jobId}` }
  },
  async poll(ctx, ownerJobRef, _slotCount, jobId) {
    const fallbackKey = ownerJobRef.startsWith('manju:') ? ownerJobRef.slice('manju:'.length) : ownerJobRef
    return readPersistedJson(ctx, ownerJobRef, fallbackKey, jobId)
  },
}
