/**
 * Pure browser-safe codec and fail-closed redaction fence for MuWeave Agent Reference URIs.
 * Zero Node.js imports — shared by Node host/MCP, DSH browser plugins, and Frame Studio.
 */
import {
  containsHostPath,
  findPlaintextCredential,
  type MuweaveDomain,
  type MuweaveElementKind,
  type MuweaveSourceOwner,
} from './schema'

export const MUWEAVE_AGENT_REF_SCHEME = 'muweave://element/' as const

export interface MuweaveAgentRefV1 {
  elementId: string
  owner: MuweaveSourceOwner | 'muweave'
  sourceRef: string
  digest?: string
  title: string
  domain?: MuweaveDomain
  kind?: MuweaveElementKind
  artifactId?: string
  runId?: string
  handle?: string
  assetRef?: string
  shotRef?: string
  sceneRef?: string
  role?: string
  width?: number
  height?: number
}

export interface ParsedAgentRefUriV1 {
  rawUri: string
  elementId: string
  artifactId?: string
  runId?: string
  handle?: string
  assetRef?: string
  shotRef?: string
  sceneRef?: string
  sha256?: string
}

export type AgentRefsClipboardResult =
  | { ok: true; text: string; includedCount: number; truncatedCount: number }
  | { ok: false; code: 'unsafe_payload' | 'empty'; reason: string }

export interface FormatAgentRefsClipboardMeta {
  projectId?: string
  revision?: number
  mode?: 'structured' | 'uri_only'
  maxBytes?: number
}

const DEFAULT_CLIPBOARD_MAX_BYTES = 32_768
const VALID_OWNERS = new Set<string>(['eikona', 'auctra', 'scaena', 'pi', 'dsh', 'muweave'])
const FORBIDDEN_MEDIA_OR_TOKEN_RE = /(?:\/api\/muweave-dsh\/media\b|[?&]token=|\btoken=[A-Za-z0-9._~-]{8,})/i
// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/g
const SHA256_PREFIXED_RE = /^sha256:([0-9a-f]{12,64})$/i
const SHA256_BARE_RE = /^([0-9a-f]{12,64})$/i
const AGENT_URI_SCAN_RE = /muweave:\/\/element\/[A-Za-z0-9._~:/?@!$&*+,;=%\\-]+/g

function utf8ByteLength(text: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).byteLength
  }
  let bytes = 0
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    if (code <= 0x7f) {
      bytes += 1
    } else if (code <= 0x7ff) {
      bytes += 2
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4
        i += 1
      } else {
        bytes += 3
      }
    } else {
      bytes += 3
    }
  }
  return bytes
}

function hasForbiddenMediaOrToken(value: unknown, depth = 0): boolean {
  if (depth > 8) return true
  if (typeof value === 'string') {
    return FORBIDDEN_MEDIA_OR_TOKEN_RE.test(value)
  }
  if (Array.isArray(value)) {
    return value.some((item) => hasForbiddenMediaOrToken(item, depth + 1))
  }
  if (typeof value === 'object' && value !== null) {
    for (const [k, v] of Object.entries(value)) {
      const lower = k.toLowerCase()
      if (lower === 'token' || lower === 'mediaurl' || lower === 'media_url' || lower === 'promptexcerpt' || lower === 'prompt_excerpt' || lower === 'prompt') {
        return true
      }
      if (hasForbiddenMediaOrToken(v, depth + 1)) return true
    }
  }
  return false
}

function assertSafeValue(value: unknown, label: string): void {
  if (findPlaintextCredential(value)) {
    throw new Error(`Unsafe agent reference (${label}): plaintext credential detected`)
  }
  if (containsHostPath(value)) {
    throw new Error(`Unsafe agent reference (${label}): host filesystem path detected`)
  }
  if (hasForbiddenMediaOrToken(value)) {
    throw new Error(`Unsafe agent reference (${label}): forbidden media URL, token, or raw prompt detected`)
  }
}

function isSafeElementId(value: string): boolean {
  if (!value || value.length > 256 || value !== value.trim()) return false
  if (CONTROL_CHAR_RE.test(value)) {
    CONTROL_CHAR_RE.lastIndex = 0
    return false
  }
  if (/[\s/\\?#]/.test(value) || value.includes('..') || value.startsWith('~')) return false
  if (containsHostPath(value) || findPlaintextCredential(value) || hasForbiddenMediaOrToken(value)) return false
  return true
}

function isSafeOpaqueParam(value: string): boolean {
  if (!value || value.length > 256 || value !== value.trim()) return false
  if (CONTROL_CHAR_RE.test(value)) {
    CONTROL_CHAR_RE.lastIndex = 0
    return false
  }
  if (value.includes('\\') || value.includes('..') || value.startsWith('~')) return false
  if (containsHostPath(value) || findPlaintextCredential(value) || hasForbiddenMediaOrToken(value)) return false
  return true
}

function normalizeDigestValue(raw?: string): { full: string; short: string } | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  assertSafeValue(trimmed, 'digest')
  const prefixed = SHA256_PREFIXED_RE.exec(trimmed)
  if (prefixed) {
    const hex = prefixed[1]!.toLowerCase()
    return { full: `sha256:${hex}`, short: `sha256:${hex.slice(0, 12)}` }
  }
  const bare = SHA256_BARE_RE.exec(trimmed)
  if (bare) {
    const hex = bare[1]!.toLowerCase()
    return { full: `sha256:${hex}`, short: `sha256:${hex.slice(0, 12)}` }
  }
  throw new Error('Unsafe agent reference (digest): invalid sha256 digest format')
}

function encodeQueryValue(value: string): string {
  // Keep RFC 3986 pchar ':' unencoded so opaque refs (asset:..., sha256:...) remain compact and readable.
  return encodeURIComponent(value).replace(/%3A/gi, ':')
}

function sanitizeInlineToken(raw: string, label: string): string {
  const trimmed = raw.replace(CONTROL_CHAR_RE, ' ').trim()
  CONTROL_CHAR_RE.lastIndex = 0
  if (!trimmed) return ''
  assertSafeValue(trimmed, label)
  if (/[\s\[\]]/.test(trimmed)) {
    throw new Error(`Unsafe agent reference (${label}): whitespace or bracket characters are not allowed`)
  }
  return trimmed
}

function sanitizeTitle(raw: string): string {
  assertSafeValue(raw, 'title')
  const cleaned = raw.replace(CONTROL_CHAR_RE, ' ').replace(/\s+/g, ' ').trim()
  CONTROL_CHAR_RE.lastIndex = 0
  return cleaned.slice(0, 160)
}

/**
 * Build a canonical, sanitized `muweave://element/<encodedElementId>?...` URI.
 * Query params are sorted alphabetically (`artifact`, `asset`, `handle`, `run`, `scene`, `sha256`, `shot`).
 * Fails closed on host paths, plaintext credentials, media URLs, or `?token=`.
 */
export function formatAgentRefUri(ref: MuweaveAgentRefV1): string {
  if (!ref || typeof ref !== 'object') {
    throw new Error('Invalid agent reference: object required')
  }
  const elementId = typeof ref.elementId === 'string' ? ref.elementId.trim() : ''
  assertSafeValue(elementId, 'elementId')
  if (!isSafeElementId(elementId)) {
    throw new Error('Invalid agent reference: elementId must be a safe opaque identifier')
  }

  const digest = normalizeDigestValue(ref.digest)
  const rawParams: Array<[string, string | undefined]> = [
    ['artifact', ref.artifactId],
    ['asset', ref.assetRef],
    ['handle', ref.handle],
    ['run', ref.runId],
    ['scene', ref.sceneRef],
    ['sha256', digest?.full],
    ['shot', ref.shotRef],
  ]

  const queryParts: string[] = []
  for (const [key, rawVal] of rawParams) {
    if (typeof rawVal !== 'string') continue
    const trimmed = rawVal.trim()
    if (!trimmed) continue
    assertSafeValue(trimmed, key)
    if (!isSafeOpaqueParam(trimmed)) {
      throw new Error(`Invalid agent reference (${key}): parameter is not a safe opaque value`)
    }
    queryParts.push(`${key}=${encodeQueryValue(trimmed)}`)
  }

  const encodedId = encodeURIComponent(elementId)
  const uri = `${MUWEAVE_AGENT_REF_SCHEME}${encodedId}${queryParts.length > 0 ? `?${queryParts.join('&')}` : ''}`
  assertSafeValue(uri, 'uri')
  return uri
}

/**
 * Build a single compact `[MuWeaveRef uri=... owner=... ref=... digest=... role=... size=...] <sanitizedTitle>` line.
 * Fails closed if credentials, host paths, media tokens, or raw prompt fields are present.
 */
export function formatAgentRefLine(ref: MuweaveAgentRefV1): string {
  assertSafeValue(ref, 'ref')
  const uri = formatAgentRefUri(ref)
  const owner = typeof ref.owner === 'string' && VALID_OWNERS.has(ref.owner.trim()) ? ref.owner.trim() : ''
  if (!owner) {
    throw new Error('Invalid agent reference: owner is not allowlisted')
  }

  const fields: string[] = [`uri=${uri}`, `owner=${owner}`]

  if (typeof ref.sourceRef === 'string' && ref.sourceRef.trim()) {
    const sourceRef = sanitizeInlineToken(ref.sourceRef, 'sourceRef')
    if (sourceRef) fields.push(`ref=${sourceRef}`)
  }

  const digest = normalizeDigestValue(ref.digest)
  if (digest) {
    fields.push(`digest=${digest.short}`)
  }

  if (typeof ref.role === 'string' && ref.role.trim()) {
    const role = sanitizeInlineToken(ref.role, 'role')
    if (role) fields.push(`role=${role}`)
  }

  if (
    typeof ref.width === 'number' &&
    Number.isFinite(ref.width) &&
    ref.width > 0 &&
    typeof ref.height === 'number' &&
    Number.isFinite(ref.height) &&
    ref.height > 0
  ) {
    fields.push(`size=${Math.round(ref.width)}x${Math.round(ref.height)}`)
  }

  const title = typeof ref.title === 'string' ? sanitizeTitle(ref.title) : ''
  const line = title ? `[MuWeaveRef ${fields.join(' ')}] ${title}` : `[MuWeaveRef ${fields.join(' ')}]`
  assertSafeValue(line, 'line')
  return line
}

function isSafeClipboardOutput(text: string): boolean {
  return !findPlaintextCredential(text) && !containsHostPath(text) && !hasForbiddenMediaOrToken(text)
}

/**
 * Format 1 or many MuWeave Agent References for clipboard export with fail-closed redaction
 * and strict UTF-8 byte budget enforcement (default 32 KiB).
 */
export function formatAgentRefsClipboard(
  refs: readonly MuweaveAgentRefV1[],
  meta: FormatAgentRefsClipboardMeta = {},
): AgentRefsClipboardResult {
  if (!Array.isArray(refs) || refs.length === 0) {
    return { ok: false, code: 'empty', reason: 'No agent references selected' }
  }

  const mode = meta.mode === 'uri_only' ? 'uri_only' : 'structured'
  const maxBytes =
    typeof meta.maxBytes === 'number' && Number.isFinite(meta.maxBytes) && meta.maxBytes > 0
      ? Math.floor(meta.maxBytes)
      : DEFAULT_CLIPBOARD_MAX_BYTES

  if (findPlaintextCredential(meta) || containsHostPath(meta) || hasForbiddenMediaOrToken(meta)) {
    return { ok: false, code: 'unsafe_payload', reason: 'Clipboard metadata failed redaction fence' }
  }

  const formattedEntries: string[] = []
  try {
    for (const ref of refs) {
      assertSafeValue(ref, 'ref')
      formattedEntries.push(mode === 'uri_only' ? formatAgentRefUri(ref) : formatAgentRefLine(ref))
    }
  } catch (err) {
    return {
      ok: false,
      code: 'unsafe_payload',
      reason: err instanceof Error ? err.message : 'Agent reference failed safety check',
    }
  }

  if (formattedEntries.length === 1) {
    const single = formattedEntries[0]!
    if (!isSafeClipboardOutput(single)) {
      return { ok: false, code: 'unsafe_payload', reason: 'Formatted reference failed final redaction check' }
    }
    if (utf8ByteLength(single) <= maxBytes) {
      return { ok: true, text: single, includedCount: 1, truncatedCount: 0 }
    }
    // If single structured line exceeds tight maxBytes, check if bare URI fits; otherwise report truncation.
    const fallbackUri = formatAgentRefUri(refs[0]!)
    if (mode === 'structured' && utf8ByteLength(fallbackUri) <= maxBytes && isSafeClipboardOutput(fallbackUri)) {
      return { ok: true, text: fallbackUri, includedCount: 1, truncatedCount: 0 }
    }
    return { ok: true, text: '', includedCount: 0, truncatedCount: 1 }
  }

  // Multiple refs
  const headerParts = [`${formattedEntries.length} items`]
  if (typeof meta.projectId === 'string' && meta.projectId.trim()) {
    const safeProject = meta.projectId.replace(CONTROL_CHAR_RE, ' ').trim()
    CONTROL_CHAR_RE.lastIndex = 0
    if (safeProject) headerParts.push(`project ${safeProject}`)
  }
  if (typeof meta.revision === 'number' && Number.isSafeInteger(meta.revision) && meta.revision >= 0) {
    headerParts.push(`rev ${meta.revision}`)
  }
  const header = `# MuWeave Agent References (${headerParts.join(' · ')})`
  const listLines = formattedEntries.map((entry) => (mode === 'uri_only' ? entry : `- ${entry}`))

  const fullText = mode === 'uri_only' ? listLines.join('\n') : [header, ...listLines].join('\n')
  if (!isSafeClipboardOutput(fullText)) {
    return { ok: false, code: 'unsafe_payload', reason: 'Clipboard payload failed final redaction check' }
  }
  if (utf8ByteLength(fullText) <= maxBytes) {
    return { ok: true, text: fullText, includedCount: formattedEntries.length, truncatedCount: 0 }
  }

  // Fit as many entries as possible within maxBytes, reserving space for a concise truncation notice in structured mode.
  const keptLines: string[] = []
  let includedCount = 0

  const renderCandidate = (lines: string[], omitted: number): string => {
    const parts: string[] = []
    if (mode === 'structured') parts.push(header)
    parts.push(...lines)
    if (mode === 'structured' && omitted > 0) {
      parts.push(`- ... (${omitted} more omitted to stay within ${maxBytes}B budget)`)
    }
    return parts.join('\n')
  }

  for (let i = 0; i < listLines.length; i += 1) {
    const nextLines = [...keptLines, listLines[i]!]
    const remaining = listLines.length - (i + 1)
    const candidate = renderCandidate(nextLines, remaining)
    if (utf8ByteLength(candidate) <= maxBytes) {
      keptLines.push(listLines[i]!)
      includedCount += 1
    } else {
      break
    }
  }

  const truncatedCount = listLines.length - includedCount
  let finalText = renderCandidate(keptLines, truncatedCount)
  if (utf8ByteLength(finalText) > maxBytes) {
    // Tight budget edge case: drop truncation notice or header if necessary so maxBytes is never exceeded.
    const withoutNotice = mode === 'structured' ? [header, ...keptLines].join('\n') : keptLines.join('\n')
    finalText = utf8ByteLength(withoutNotice) <= maxBytes ? withoutNotice : keptLines.join('\n')
    if (utf8ByteLength(finalText) > maxBytes) {
      finalText = ''
      includedCount = 0
    }
  }

  if (!isSafeClipboardOutput(finalText)) {
    return { ok: false, code: 'unsafe_payload', reason: 'Clipboard payload failed final redaction check' }
  }
  return {
    ok: true,
    text: finalText,
    includedCount,
    truncatedCount: listLines.length - includedCount,
  }
}

function stripTrailingProsePunctuation(uri: string): string {
  return uri.replace(/[.,;!?]+$/, '')
}

/**
 * Safely extract and parse all valid `muweave://element/...` URIs from raw text or `[MuWeaveRef ...]` lines.
 * Deduplicated by `rawUri`; silently skips malformed URIs, host paths, credentials, and `?token=` params.
 */
export function parseAgentRefUris(input: string): ParsedAgentRefUriV1[] {
  if (typeof input !== 'string' || !input) return []
  AGENT_URI_SCAN_RE.lastIndex = 0
  const seen = new Set<string>()
  const out: ParsedAgentRefUriV1[] = []

  for (const match of input.matchAll(AGENT_URI_SCAN_RE)) {
    const rawUri = stripTrailingProsePunctuation(match[0])
    if (!rawUri || seen.has(rawUri)) continue
    if (findPlaintextCredential(rawUri) || containsHostPath(rawUri) || hasForbiddenMediaOrToken(rawUri)) continue
    if (!rawUri.startsWith(MUWEAVE_AGENT_REF_SCHEME)) continue

    const rest = rawUri.slice(MUWEAVE_AGENT_REF_SCHEME.length)
    const hashIdx = rest.indexOf('#')
    const withoutHash = hashIdx === -1 ? rest : rest.slice(0, hashIdx)
    const qIdx = withoutHash.indexOf('?')
    const encodedId = qIdx === -1 ? withoutHash : withoutHash.slice(0, qIdx)
    const queryStr = qIdx === -1 ? '' : withoutHash.slice(qIdx + 1)

    let elementId: string
    try {
      elementId = decodeURIComponent(encodedId).trim()
    } catch {
      continue
    }
    if (!isSafeElementId(elementId)) continue

    const parsed: ParsedAgentRefUriV1 = { rawUri, elementId }
    let invalid = false

    if (queryStr) {
      for (const pair of queryStr.split('&')) {
        if (!pair) continue
        const eqIdx = pair.indexOf('=')
        const rawKey = eqIdx === -1 ? pair : pair.slice(0, eqIdx)
        const rawVal = eqIdx === -1 ? '' : pair.slice(eqIdx + 1)
        let key: string
        let val: string
        try {
          key = decodeURIComponent(rawKey).trim()
          val = decodeURIComponent(rawVal).trim()
        } catch {
          invalid = true
          break
        }
        if (!key) continue
        if (key.toLowerCase() === 'token') {
          invalid = true
          break
        }
        if (!val) continue
        if (!isSafeOpaqueParam(val)) {
          invalid = true
          break
        }
        switch (key) {
          case 'artifact':
            parsed.artifactId = val
            break
          case 'run':
            parsed.runId = val
            break
          case 'handle':
            parsed.handle = val
            break
          case 'asset':
            parsed.assetRef = val
            break
          case 'shot':
            parsed.shotRef = val
            break
          case 'scene':
            parsed.sceneRef = val
            break
          case 'sha256': {
            try {
              const norm = normalizeDigestValue(val)
              if (norm) parsed.sha256 = norm.full
            } catch {
              invalid = true
            }
            break
          }
          default:
            // Ignore unknown safe query parameters for forward compatibility
            break
        }
        if (invalid) break
      }
    }

    if (invalid) continue
    seen.add(rawUri)
    out.push(parsed)
  }

  return out
}
