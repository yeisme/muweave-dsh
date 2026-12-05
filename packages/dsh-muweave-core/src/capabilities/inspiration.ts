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
 *   - pinax.inbox.capture:          pinax inbox capture --stdin --vault <vault> --json -- <title>
 *   - manju-hotlist.research.query: MANJU_RESEARCH_ENDPOINT HTTP /api/v1/research/query?view=works&...
 *                                   -> CLI `manju-hotlist research query --view works --query <q> --json`
 *                                   -> graceful legacy fallback `manju-hotlist works --query <q> --json`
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

function parseResearchEndpoint(raw: string | undefined): URL | undefined {
  const trimmed = raw?.trim()
  if (!trimmed) return undefined
  try {
    const parsed = new URL(trimmed)
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username || parsed.password) {
      return undefined
    }
    return parsed
  } catch {
    return undefined
  }
}

async function queryManjuResearchHttp(
  endpoint: URL,
  query: string,
  token: string | undefined,
): Promise<Record<string, unknown> | undefined> {
  const paths = ['/api/v1/research/query', '/v1/query'] as const
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (token?.trim()) headers.Authorization = `Bearer ${token.trim()}`

  for (const pathname of paths) {
    const target = new URL(pathname, endpoint)
    target.searchParams.set('view', 'works')
    target.searchParams.set('query', query)
    let res: Response
    try {
      res = await fetch(target, {
        method: 'GET',
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      })
    } catch {
      return undefined
    }
    if (res.status === 404 && pathname === '/api/v1/research/query') {
      continue
    }
    if (!res.ok) return undefined
    let body: unknown
    try {
      body = await res.json()
    } catch {
      return undefined
    }
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return undefined
    const env = body as Record<string, unknown>
    if (env.status === 'failed' || env.status === 'error') return undefined
    return unwrapData(env)
  }
  return undefined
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

    // 1. Prefer PostgreSQL research HTTP contract when MANJU_RESEARCH_ENDPOINT is configured.
    const endpoint = parseResearchEndpoint(process.env.MANJU_RESEARCH_ENDPOINT)
    if (endpoint) {
      const httpData = await queryManjuResearchHttp(endpoint, query, process.env.MANJU_RESEARCH_TOKEN)
      if (httpData) {
        await persistOwnerJson(ctx, req.jobId, {
          owner: 'manju-hotlist',
          command: 'research.query',
          transport: 'http',
          query,
          result: httpData,
        })
        return { outcome: 'submitted', ownerJobRef: `manju:${req.jobId}` }
      }
    }

    // 2. Try PostgreSQL research CLI contract before falling back to legacy file-mode works.
    const researchRes = await ctx.runner(
      'manju-hotlist',
      ['research', 'query', '--view', 'works', '--query', query, '--json'],
      { cwd: ctx.cwd, timeoutMs: 30_000 },
    )
    const researchEnv = !wasTimeout(researchRes) && researchRes.exitCode === 0 ? parseOwnerJson(researchRes.stdout) : undefined
    if (researchEnv && researchEnv.status !== 'failed' && researchEnv.status !== 'error') {
      const data = unwrapData(researchEnv)
      await persistOwnerJson(ctx, req.jobId, {
        owner: 'manju-hotlist',
        command: 'research.query',
        transport: 'cli',
        query,
        result: data,
      })
      return { outcome: 'submitted', ownerJobRef: `manju:${req.jobId}` }
    }

    // 3. Graceful fallback to legacy file-mode CLI only when research endpoint/command is unavailable.
    const legacyRes = await ctx.runner('manju-hotlist', ['works', '--query', query, '--json'], { cwd: ctx.cwd, timeoutMs: 30_000 })
    if (wasTimeout(legacyRes)) return { outcome: 'ambiguous', ownerErrorCode: 'TIMEOUT' }
    const legacyEnv = legacyRes.exitCode === 0 ? parseOwnerJson(legacyRes.stdout) : undefined
    if (!legacyEnv || legacyEnv.status === 'failed' || legacyEnv.status === 'error') {
      return {
        outcome: 'failed',
        ownerErrorCode: extractOwnerErrorCode(legacyRes) ?? extractOwnerErrorCode(researchRes),
        diagnostic: sanitizeDiagnostic(legacyRes.stderr || researchRes.stderr),
      }
    }
    const data = unwrapData(legacyEnv)
    await persistOwnerJson(ctx, req.jobId, {
      owner: 'manju-hotlist',
      command: 'works',
      transport: 'legacy-cli',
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
