import {
  containsHostPath,
  findPlaintextCredential,
  formatAgentRefLine,
  formatAgentRefUri,
  formatAgentRefsClipboard,
  type MuweaveAgentRefV1,
} from '@yeisme/muweave-bundle/consumer'
import {
  stageItemsToFloatingAgent,
  type StageItemsResult,
  type StagedComposerItem,
} from '../floating-agent'

export type AgentLinkCopyMode = 'structured' | 'uri_only'

export interface CopyAgentLinksOptions {
  mode?: AgentLinkCopyMode
  projectId?: string
  revision?: number
  maxBytes?: number
  clipboard?: { writeText(text: string): Promise<void> }
}

export type CopyAgentLinksResult =
  | {
      ok: true
      copied: boolean
      text: string
      includedCount: number
      truncatedCount: number
      fallbackRequired: boolean
    }
  | {
      ok: false
      code: 'empty' | 'unsafe_payload'
      reason: string
    }

function containsMediaTokenQuery(text: string): boolean {
  return /(?:\/api\/muweave-dsh\/media|[?&]token=)/i.test(text)
}

/**
 * Copies 1+ sanitized MuWeave Agent References (`muweave://element/...`) to the clipboard.
 * - Defaults to compact structured `[MuWeaveRef ...]` (or Markdown list for multi-select),
 *   with secondary `uri_only` mode.
 * - Fail-closed redaction gate rejects plaintext credentials, host paths, or short-TTL media tokens.
 * - Never fails silently when Clipboard API is unavailable or blocked: sets `fallbackRequired: true`
 *   so callers can show an accessible copyable fallback popover.
 */
export async function copyAgentLinks(
  refs: readonly MuweaveAgentRefV1[],
  options: CopyAgentLinksOptions = {},
): Promise<CopyAgentLinksResult> {
  if (refs.length === 0) {
    return { ok: false, code: 'empty', reason: 'No agent references selected' }
  }

  const formatted = formatAgentRefsClipboard(refs, {
    mode: options.mode ?? 'structured',
    ...(options.projectId ? { projectId: options.projectId } : {}),
    ...(options.revision !== undefined ? { revision: options.revision } : {}),
    ...(options.maxBytes !== undefined ? { maxBytes: options.maxBytes } : {}),
  })

  if (!formatted.ok) {
    return { ok: false, code: formatted.code, reason: formatted.reason }
  }

  // Defense-in-depth fail-closed check before touching clipboard
  if (
    findPlaintextCredential(formatted.text) ||
    containsHostPath(formatted.text) ||
    containsMediaTokenQuery(formatted.text)
  ) {
    return {
      ok: false,
      code: 'unsafe_payload',
      reason: 'Agent reference output rejected by redaction guard',
    }
  }

  const clipboard =
    options.clipboard ??
    (typeof globalThis.navigator !== 'undefined' ? globalThis.navigator.clipboard : undefined)

  if (clipboard && typeof clipboard.writeText === 'function') {
    try {
      await clipboard.writeText(formatted.text)
      return {
        ok: true,
        copied: true,
        text: formatted.text,
        includedCount: formatted.includedCount,
        truncatedCount: formatted.truncatedCount,
        fallbackRequired: false,
      }
    } catch {
      // Clipboard write rejected (non-secure context / permission denied); surface accessible fallback.
    }
  }

  return {
    ok: true,
    copied: false,
    text: formatted.text,
    includedCount: formatted.includedCount,
    truncatedCount: formatted.truncatedCount,
    fallbackRequired: true,
  }
}

export function buildStagedAgentItems(
  refs: readonly MuweaveAgentRefV1[],
): Array<Omit<StagedComposerItem, 'id'>> {
  const out: Array<Omit<StagedComposerItem, 'id'>> = []
  for (const ref of refs) {
    try {
      const uri = formatAgentRefUri(ref)
      const line = formatAgentRefLine(ref)
      if (
        findPlaintextCredential(line) ||
        containsHostPath(line) ||
        containsMediaTokenQuery(line)
      ) {
        continue
      }
      out.push({
        kind: 'element',
        ref: uri,
        label: ref.title || ref.elementId,
        serializedLine: line,
      })
    } catch {
      // Fail-closed: skip unsafe reference entries
    }
  }
  return out
}

export function stageAgentRefsToFloatingAgent(
  refs: readonly MuweaveAgentRefV1[],
  options: { lang?: 'zh' | 'en'; maxBytes?: number } = {},
): StageItemsResult {
  const staged = buildStagedAgentItems(refs)
  const isEn = options.lang === 'en'
  const groupLabel = isEn
    ? `${staged.length} reference items`
    : `${staged.length} 项参考图`
  return stageItemsToFloatingAgent(staged, {
    groupLabel,
    ...(options.maxBytes !== undefined ? { maxBytes: options.maxBytes } : {}),
  })
}
