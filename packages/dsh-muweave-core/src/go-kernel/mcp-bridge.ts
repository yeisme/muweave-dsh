import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { findPlaintextCredential, stripHostPaths } from '@yeisme/muweave-bundle'
import { resolveGoMuweaveBin } from './bin'
import { buildStudioDeepLink } from '../studio-link'
import { sanitizeGoValue } from './types'

export const GO_KERNEL_MCP_TOOL_NAMES = [
  'muweave_doctor',
  'muweave_operators_list',
  'muweave_intake_m2',
  'muweave_intake_m4',
  'muweave_audit_check',
  'muweave_enhance_loudnorm',
  'muweave_project_status',
  'muweave_lint_shots',
  'muweave_request_spend_approval',
  'muweave_list_taste_rules',
  'muweave_export_jianying',
] as const

export type GoKernelMcpToolName = (typeof GO_KERNEL_MCP_TOOL_NAMES)[number]

const GO_TOOL_ALLOWLIST = new Set<string>(GO_KERNEL_MCP_TOOL_NAMES)
const PROJECT_DIR_TOOLS = new Set<string>([
  'muweave_project_status',
  'muweave_lint_shots',
  'muweave_request_spend_approval',
  'muweave_list_taste_rules',
  'muweave_export_jianying',
])
const PATH_ARG_KEYS = ['project_dir', 'video_path', 'audit_path', 'input_path', 'output_path', 'script_path', 'out_dir', 'data_dir'] as const

export interface GoMcpToolDef {
  name: GoKernelMcpToolName
  description: string
  inputSchema: Record<string, unknown>
}

export const GO_KERNEL_MCP_TOOLS: readonly GoMcpToolDef[] = [
  {
    name: 'muweave_doctor',
    description: 'Check local MuWeave toolchain binaries (ffmpeg, ffprobe, auctra, scaena, eikona, sonora, credentialctl) and config.',
    inputSchema: {
      type: 'object',
      properties: {
        data_dir: { type: 'string' },
        profile: { enum: ['core', 'full'], type: 'string' },
        workspaceId: { type: 'string' },
      },
    },
  },
  {
    name: 'muweave_operators_list',
    description: 'Discover local media enhancement operators (Tier A ffmpeg, Tier B NCNN, Tier C external) and host capability tags.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'muweave_intake_m2',
    description: 'Run M2 script preflight or local-first project intake via Go core.',
    inputSchema: {
      type: 'object',
      properties: {
        workspaceId: { type: 'string' },
        out_dir: { type: 'string' },
        project_dir: { type: 'string' },
        reuse_bible: { type: 'boolean' },
        script: { type: 'string' },
        script_path: { type: 'string' },
        title: { type: 'string' },
      },
    },
  },
  {
    name: 'muweave_intake_m4',
    description: 'Run M4 deterministic video prep: ffprobe metadata, ffmpeg scene cuts, midpoint keyframe PNGs, and prep-manifest.json.',
    inputSchema: {
      type: 'object',
      properties: {
        workspaceId: { type: 'string' },
        extract_audio: { type: 'boolean' },
        out_dir: { type: 'string' },
        threshold: { type: 'number' },
        video_path: { type: 'string' },
      },
      required: ['video_path'],
    },
  },
  {
    name: 'muweave_audit_check',
    description: 'Validate an S2 consistency-audit.json file against schema_version=1, 0..100 score ranges, and >=80/no-blocker pass invariants.',
    inputSchema: {
      type: 'object',
      properties: { workspaceId: { type: 'string' }, audit_path: { type: 'string' } },
      required: ['audit_path'],
    },
  },
  {
    name: 'muweave_enhance_loudnorm',
    description: 'Normalize audio loudness via ffmpeg loudnorm (default -14 LUFS) and return a muweave.operator.v1 receipt.',
    inputSchema: {
      type: 'object',
      properties: {
        workspaceId: { type: 'string' },
        input_path: { type: 'string' },
        output_path: { type: 'string' },
        target_lufs: { type: 'number' },
      },
      required: ['input_path', 'output_path'],
    },
  },
  {
    name: 'muweave_project_status',
    description: 'Inspect local .muweave/ project status including stage, bible lock progress, shot counts, taste rules, and spend ledger.',
    inputSchema: {
      type: 'object',
      properties: { workspaceId: { type: 'string' }, project_dir: { type: 'string' } },
    },
  },
  {
    name: 'muweave_lint_shots',
    description: 'Run deterministic Stage 3 shot_grammar lint on the local .muweave/ project (scene completeness, duration bounds, size progression, bible bindings).',
    inputSchema: {
      type: 'object',
      properties: { workspaceId: { type: 'string' }, project_dir: { type: 'string' } },
    },
  },
  {
    name: 'muweave_request_spend_approval',
    description: 'Create a PENDING spend approval ticket for human confirmation in Frame Studio. Never approves spend or bypasses Gate 2.',
    inputSchema: {
      type: 'object',
      properties: {
        workspaceId: { type: 'string' },
        estimated_minor: { type: 'integer' },
        idempotency_key: { type: 'string' },
        project_dir: { type: 'string' },
        shot_ids: { items: { type: 'string' }, type: 'array' },
      },
      required: ['idempotency_key'],
    },
  },
  {
    name: 'muweave_list_taste_rules',
    description: 'List candidate, active, and dismissed cross-episode taste rules stored in the local .muweave/ project.',
    inputSchema: {
      type: 'object',
      properties: { workspaceId: { type: 'string' }, project_dir: { type: 'string' } },
    },
  },
  {
    name: 'muweave_export_jianying',
    description: 'Export JianYing draft (draft_content.json + draft_meta_info.json + manifest), FCPXML, review_deck.html, and cost_ledger.json.',
    inputSchema: {
      type: 'object',
      properties: { workspaceId: { type: 'string' }, project_dir: { type: 'string' } },
    },
  },
]

export function isGoKernelMcpToolName(name: string): name is GoKernelMcpToolName {
  return GO_TOOL_ALLOWLIST.has(name)
}

function containedByRoot(candidate: string, root: string): boolean {
  const rel = path.relative(root, candidate)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

function canonicalExistingOrParent(target: string): string {
  const resolved = path.resolve(target)
  if (existsSync(resolved)) {
    try {
      return realpathSync(resolved)
    } catch {
      return resolved
    }
  }
  const parent = path.dirname(resolved)
  if (existsSync(parent)) {
    try {
      return path.join(realpathSync(parent), path.basename(resolved))
    } catch {
      return resolved
    }
  }
  return resolved
}

function studioDeepLinkForTool(toolName: GoKernelMcpToolName, studioBaseUrl: string): string | undefined {
  switch (toolName) {
    case 'muweave_intake_m4':
      return buildStudioDeepLink({ baseUrl: studioBaseUrl, app: 'analysis' })
    case 'muweave_intake_m2':
      return buildStudioDeepLink({ baseUrl: studioBaseUrl, app: 'script' })
    case 'muweave_lint_shots':
      return buildStudioDeepLink({ baseUrl: studioBaseUrl, app: 'breakdown' })
    case 'muweave_project_status':
    case 'muweave_request_spend_approval':
    case 'muweave_list_taste_rules':
    case 'muweave_audit_check':
    case 'muweave_export_jianying':
      return buildStudioDeepLink({ baseUrl: studioBaseUrl, app: 'storyboard' })
    default:
      return undefined
  }
}

export interface GoMcpBridgeOptions {
  binPath?: string
  env?: NodeJS.ProcessEnv
  studioBaseUrl?: string
  callTimeoutMs?: number
  idleTimeoutMs?: number
}

interface PendingRpc {
  resolve: (value: unknown) => void
  reject: (err: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export class GoMcpStdioBridge {
  private readonly explicitBin?: string
  private readonly env: NodeJS.ProcessEnv
  private readonly studioBaseUrl: string
  private readonly callTimeoutMs: number
  private readonly idleTimeoutMs: number
  private child: ChildProcessWithoutNullStreams | null = null
  private initialized = false
  private starting: Promise<void> | null = null
  private nextId = 1
  private lineBuffer = ''
  private readonly pending = new Map<number, PendingRpc>()
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private disposed = false

  constructor(options: GoMcpBridgeOptions = {}) {
    this.explicitBin = options.binPath
    this.env = options.env ?? process.env
    this.studioBaseUrl = options.studioBaseUrl ?? 'http://127.0.0.1:4196'
    this.callTimeoutMs = options.callTimeoutMs ?? 30_000
    this.idleTimeoutMs = options.idleTimeoutMs ?? 120_000
  }

  async resolveBinary(): Promise<string | null> {
    if (this.explicitBin) {
      return resolveGoMuweaveBin({ ...this.env, MUWEAVE_BIN: this.explicitBin })
    }
    return resolveGoMuweaveBin(this.env)
  }

  private resetIdleTimer(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer)
    if (this.disposed || !this.child) return
    this.idleTimer = setTimeout(() => {
      if (this.pending.size === 0) {
        this.stopChild()
      } else {
        this.resetIdleTimer()
      }
    }, this.idleTimeoutMs)
    this.idleTimer.unref?.()
  }

  private stopChild(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer)
      this.idleTimer = null
    }
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer)
      entry.reject(new Error('Go MCP bridge closed'))
      this.pending.delete(id)
    }
    if (this.child) {
      try {
        this.child.stdin.end()
        this.child.kill('SIGTERM')
      } catch {
        // ignore kill error
      }
      this.child = null
    }
    this.initialized = false
    this.lineBuffer = ''
  }

  private async ensureStarted(): Promise<void> {
    if (this.disposed) throw new Error('Go MCP bridge disposed')
    if (this.child && this.initialized) {
      this.resetIdleTimer()
      return
    }
    if (this.starting) {
      await this.starting
      return
    }
    this.starting = (async () => {
      const bin = await this.resolveBinary()
      if (!bin) {
        throw new Error('GO_BINARY_UNAVAILABLE')
      }
      const child = spawn(bin, ['mcp', '--stage', 'all'], {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: this.env,
      })
      this.child = child
      this.lineBuffer = ''
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (chunk: string) => this.handleStdout(chunk))
      child.stderr.on('data', () => {
        // Drain stderr so child never blocks on pipe buffer
      })
      child.on('exit', () => {
        if (this.child === child) {
          this.child = null
          this.initialized = false
          for (const [id, entry] of this.pending.entries()) {
            clearTimeout(entry.timer)
            entry.reject(new Error('Go MCP process exited unexpectedly'))
            this.pending.delete(id)
          }
        }
      })

      await this.sendRaw('initialize', {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'muweave-dsh', version: '0.1.0' },
      })
      child.stdin.write(
        `${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} })}\n`,
      )
      this.initialized = true
      this.resetIdleTimer()
    })()

    try {
      await this.starting
    } finally {
      this.starting = null
    }
  }

  private handleStdout(chunk: string): void {
    this.lineBuffer += chunk
    let idx: number
    while ((idx = this.lineBuffer.indexOf('\n')) !== -1) {
      const line = this.lineBuffer.slice(0, idx).trim()
      this.lineBuffer = this.lineBuffer.slice(idx + 1)
      if (!line) continue
      let msg: { id?: unknown; result?: unknown; error?: { code?: number; message?: string } }
      try {
        msg = JSON.parse(line)
      } catch {
        continue
      }
      if (typeof msg.id !== 'number') continue
      const entry = this.pending.get(msg.id)
      if (!entry) continue
      clearTimeout(entry.timer)
      this.pending.delete(msg.id)
      if (msg.error) {
        entry.reject(new Error(stripHostPaths(msg.error.message ?? 'Go MCP error')))
      } else {
        entry.resolve(msg.result)
      }
    }
  }

  private sendRaw(method: string, params: Record<string, unknown>): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (!this.child) {
        reject(new Error('Go MCP child not running'))
        return
      }
      const id = this.nextId++
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`Go MCP call timed out after ${this.callTimeoutMs}ms`))
      }, this.callTimeoutMs)
      timer.unref?.()
      this.pending.set(id, { resolve, reject, timer })
      this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    })
  }

  async listTools(): Promise<
    | { ok: true; source: 'live' | 'unavailable'; tools: readonly GoMcpToolDef[] }
    | { ok: false; code: string; message: string }
  > {
    const bin = await this.resolveBinary()
    if (!bin) {
      return { ok: false, code: 'muweave/go_binary_unavailable', message: 'Local Go binary ~/.yeisme/bin/muweave was not found' }
    }
    try {
      await this.ensureStarted()
      const res = (await this.sendRaw('tools/list', {})) as { tools?: GoMcpToolDef[] }
      const liveTools = Array.isArray(res?.tools)
        ? res.tools.filter((tool) => tool && GO_TOOL_ALLOWLIST.has(tool.name))
        : []
      return { ok: true, source: 'live', tools: liveTools }
    } catch (err) {
      return {
        ok: false,
        code: 'muweave/go_mcp_error',
        message: stripHostPaths(err instanceof Error ? err.message : 'Failed to list Go MCP tools'),
      }
    }
  }

  async callTool(
    toolName: string,
    rawArgs: Record<string, unknown>,
    options: {
      allowedRoots: readonly string[]
      resolveWorkspaceDir: (workspaceId?: string) => string | undefined
      studioBaseUrl?: string
    },
  ): Promise<
    | { ok: true; toolName: GoKernelMcpToolName; data: unknown; rawText: string; isError: boolean; studioDeepLink?: string }
    | { ok: false; code: string; message: string }
  > {
    if (!isGoKernelMcpToolName(toolName)) {
      return { ok: false, code: 'muweave/tool_not_allowlisted', message: `Tool is not on the Go MCP allowlist: ${toolName}` }
    }
    const credHit = findPlaintextCredential(rawArgs)
    if (credHit) {
      return { ok: false, code: 'muweave/plaintext_credential_rejected', message: 'Plaintext credentials are prohibited' }
    }

    const args: Record<string, unknown> = { ...rawArgs }
    const workspaceId = typeof args.workspaceId === 'string' ? args.workspaceId.trim() : undefined
    delete args.workspaceId

    const workspaceDir = options.resolveWorkspaceDir(workspaceId)
    if (PROJECT_DIR_TOOLS.has(toolName) && (typeof args.project_dir !== 'string' || !args.project_dir.trim())) {
      if (!workspaceDir) {
        return { ok: false, code: 'WORKSPACE_NOT_FOUND', message: 'Workspace directory could not be resolved' }
      }
      args.project_dir = workspaceDir
    }

    const canonicalRoots = options.allowedRoots.map((r) => canonicalExistingOrParent(r))
    const baseDir = workspaceDir ?? canonicalRoots[0]
    for (const key of PATH_ARG_KEYS) {
      const val = args[key]
      if (val === undefined) continue
      if (typeof val !== 'string' || !val.trim()) {
        return { ok: false, code: 'muweave/invalid_path', message: `${key} must be a non-empty path` }
      }
      const resolvedInput = path.isAbsolute(val) || !baseDir ? path.resolve(val) : path.resolve(baseDir, val)
      const canonical = canonicalExistingOrParent(resolvedInput)
      const inBounds = canonicalRoots.some((root) => containedByRoot(canonical, root))
      if (!inBounds) {
        return {
          ok: false,
          code: 'muweave/path_outside_workspace',
          message: `${key} must stay inside registered workspace roots`,
        }
      }
      args[key] = canonical
    }

    try {
      await this.ensureStarted()
      const res = (await this.sendRaw('tools/call', { name: toolName, arguments: args })) as {
        content?: Array<{ type?: string; text?: string }>
        isError?: boolean
      }
      const firstText = Array.isArray(res?.content)
        ? res.content.map((c) => (typeof c?.text === 'string' ? c.text : '')).filter(Boolean).join('\n')
        : ''
      const sanitizedText = stripHostPaths(firstText)
      let parsed: unknown = sanitizedText
      try {
        parsed = sanitizedText ? sanitizeGoValue(JSON.parse(sanitizedText)) : {}
      } catch {
        parsed = sanitizeGoValue({ text: sanitizedText })
      }
      if (findPlaintextCredential(parsed)) {
        return { ok: false, code: 'muweave/unsafe_output_blocked', message: 'Go MCP output blocked by credential fence' }
      }
      const studioDeepLink = studioDeepLinkForTool(toolName, options.studioBaseUrl ?? this.studioBaseUrl)
      return {
        ok: true,
        toolName,
        data: parsed,
        rawText: stripHostPaths(JSON.stringify(parsed)),
        isError: Boolean(res?.isError),
        ...(studioDeepLink ? { studioDeepLink } : {}),
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Go MCP call failed'
      if (msg === 'GO_BINARY_UNAVAILABLE') {
        return { ok: false, code: 'muweave/go_binary_unavailable', message: 'Local Go binary ~/.yeisme/bin/muweave was not found' }
      }
      return { ok: false, code: 'muweave/go_mcp_error', message: stripHostPaths(msg) }
    }
  }

  dispose(): void {
    this.disposed = true
    this.stopChild()
  }
}
