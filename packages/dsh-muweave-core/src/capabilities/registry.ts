import type { CapabilityDescriptorV1 } from '../capability-protocol'
import { anatomiaReferenceAnalyze } from './anatomia'
import { auctraTextGenerate } from './auctra'
import { BLOCKED_ADAPTERS } from './blocked'
import { eikonaImageGenerate } from './eikona'
import { manjuHotlistQuery, pinaxInboxCapture } from './inspiration'
import { LOCAL_PREVIEW_ADAPTER } from './preview-adapter'
import { scaenaShotDraw, scaenaShotVideo } from './scaena'
import { sonoraMusicGenerate, sonoraSfxGenerate, sonoraTtsGenerate } from './sonora'
import type { AdapterContext, CapabilityAdapter } from './types'

export const PROBE_FAILURE_TTL_MS = 30_000

export const CAPABILITY_ADAPTERS: readonly CapabilityAdapter[] = [
  eikonaImageGenerate,
  sonoraSfxGenerate,
  sonoraTtsGenerate,
  sonoraMusicGenerate,
  scaenaShotDraw,
  scaenaShotVideo,
  anatomiaReferenceAnalyze,
  auctraTextGenerate,
  pinaxInboxCapture,
  manjuHotlistQuery,
  ...BLOCKED_ADAPTERS,
]

function localPreviewEnabled(): boolean {
  return process.env.MUWEAVE_LOCAL_PREVIEW_ADAPTER === '1'
}

export function findAdapter(capabilityId: string): CapabilityAdapter | undefined {
  if (capabilityId === LOCAL_PREVIEW_ADAPTER.descriptor.capabilityId && localPreviewEnabled()) {
    return LOCAL_PREVIEW_ADAPTER
  }
  return CAPABILITY_ADAPTERS.find((a) => a.descriptor.capabilityId === capabilityId)
}

interface ProbeCacheEntry {
  promise: Promise<boolean>
  failedAt?: number
}

export interface CapabilityRegistryOptions {
  failureTtlMs?: number
  now?: () => number
}

/**
 * Binary probe results (`<bin> --version` with `version` fallback via the injected runner, never a shell):
 * successes cache for the process; failures expire after `failureTtlMs` (default 30s) or via `invalidateProbe`.
 */
export class CapabilityRegistry {
  private readonly probes = new Map<string, ProbeCacheEntry>()
  private readonly dynamicSource?: () => readonly CapabilityAdapter[]
  private readonly failureTtlMs: number
  private readonly now: () => number

  constructor(
    private readonly adapters: readonly CapabilityAdapter[] = CAPABILITY_ADAPTERS,
    dynamicSourceOrOptions?: (() => readonly CapabilityAdapter[]) | CapabilityRegistryOptions,
    options?: CapabilityRegistryOptions,
  ) {
    const opts = typeof dynamicSourceOrOptions === 'function' ? (options ?? {}) : (dynamicSourceOrOptions ?? options ?? {})
    this.dynamicSource = typeof dynamicSourceOrOptions === 'function' ? dynamicSourceOrOptions : undefined
    this.failureTtlMs = opts.failureTtlMs ?? PROBE_FAILURE_TTL_MS
    this.now = opts.now ?? (() => Date.now())
  }

  private activeAdapters(): readonly CapabilityAdapter[] {
    const out: CapabilityAdapter[] = [...this.adapters]
    if (
      localPreviewEnabled() &&
      !out.some((a) => a.descriptor.capabilityId === LOCAL_PREVIEW_ADAPTER.descriptor.capabilityId)
    ) {
      out.push(LOCAL_PREVIEW_ADAPTER)
    }
    if (this.dynamicSource) {
      for (const dyn of this.dynamicSource()) {
        if (!out.some((a) => a.descriptor.capabilityId === dyn.descriptor.capabilityId)) {
          out.push(dyn)
        }
      }
    }
    return out
  }

  find(capabilityId: string): CapabilityAdapter | undefined {
    return this.activeAdapters().find((a) => a.descriptor.capabilityId === capabilityId)
  }

  /** Clear cached binary probe result(s) so newly installed CLIs are picked up without restarting the host. */
  invalidateProbe(binary?: string): void {
    if (binary) this.probes.delete(binary)
    else this.probes.clear()
  }

  private probe(ctx: AdapterContext, binary: string): Promise<boolean> {
    if (binary === 'builtin') return Promise.resolve(true)
    const hit = this.probes.get(binary)
    if (hit && (hit.failedAt === undefined || this.now() - hit.failedAt < this.failureTtlMs)) {
      return hit.promise
    }
    const runProbe = async (): Promise<boolean> => {
      const first = await ctx.runner(binary, ['--version'], { cwd: ctx.cwd, timeoutMs: 8_000 }).catch(() => ({
        exitCode: 1,
        stdout: '',
        stderr: 'ENOENT',
      }))
      if (first.exitCode === 0) return true
      // Some owner CLIs (anatomia, pinax, manju-hotlist) expose a `version` subcommand instead of `--version`.
      // Only fall back when the binary actually ran (not ENOENT / not found).
      if (/\b(?:ENOENT|not found)\b/i.test(first.stderr)) return false
      const fallback = await ctx.runner(binary, ['version'], { cwd: ctx.cwd, timeoutMs: 8_000 }).catch(() => ({
        exitCode: 1,
        stdout: '',
        stderr: '',
      }))
      return fallback.exitCode === 0
    }
    const entry: ProbeCacheEntry = {
      promise: runProbe().then((ok) => {
        if (!ok) entry.failedAt = this.now()
        return ok
      }),
    }
    this.probes.set(binary, entry)
    return entry.promise
  }

  async describe(ctx: AdapterContext, adapter: CapabilityAdapter): Promise<CapabilityDescriptorV1> {
    const installed = await this.probe(ctx, adapter.binary)
    const reason = !installed ? 'OWNER_NOT_INSTALLED' : adapter.blockedReason
    return {
      ...adapter.descriptor,
      available: reason === undefined,
      ...(reason ? { unavailableReason: reason } : {}),
    }
  }

  async catalog(ctx: AdapterContext): Promise<CapabilityDescriptorV1[]> {
    return Promise.all(this.activeAdapters().map((a) => this.describe(ctx, a)))
  }
}
