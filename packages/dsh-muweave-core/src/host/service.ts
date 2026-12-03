import { spawn, type ChildProcess } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  bindBundleRef,
  BundleValidationError,
  casBlobPath,
  defaultCliRunner,
  filterElements,
  findPlaintextCredential,
  isSha256Digest,
  muweaveRoot,
  parseAgentRefUris,
  readBundleIndexFromDisk,
  readBundleManifestFromDisk,
  readCasBlobVerified,
  readElementFromDisk,
  sha256Digest,
  stripHostPaths,
  syncBundle,
  validateBundleOnDisk,
  validateEikonaGenerationSpec,
  type BindingTargetKind,
  type CliRunner,
  type MuweaveElementV1,
} from '@yeisme/muweave-bundle'
import {
  MUWEAVE_MEDIA_PATH,
  MUWEAVE_PROTOCOL_REVISION,
  RETIRED_RPC_ACTIONS,
  MUWEAVE_RPC_PATH,
  isRetiredRpcAction,
  rpcFail,
  rpcOk,
  stampHost,
  validateIncomingRpcBody,
  type AllowlistedCliCardDefV1,
  type BundleRefsResolveResultV1,
  type DiagnosisFindingV1,
  type DiagnosisReportV1,
  type MediaTokenBatchResultV1,
  type MediaTokenGrantV1,
  type MuweaveDomain,
  type MuweaveElementKind,
  type MuweaveSourceOwner,
  type OperationRecordView,
  type ResolvedAgentRefSubItemV1,
  type ResolvedAgentRefV1,
  type RpcEnvelope,
  type TemplateCatalogEntryV1,
  type TimingProjectionSnapshotV1,
  type TimingSpanProjectionV1,
  type TimingSpanStatus,
  type UnresolvedAgentRefV1,
  type WorkspaceSummaryView,
  type WorkspaceTabsResultV1,
  type WorkspaceTabsSaveInputV1,
  type HostInfoResultV1,
} from '../protocol'
import { buildProductionIndex, type ProductionIndex, type ImpactTarget, type VaultOp, type VaultOverlayV1 } from '../projections'
import { VaultOverlayStore, VaultOverlayStoreError } from '../vault-overlay-store'
import { VaultLedgerStore, VaultLedgerStoreError } from '../vault-ledger-store'
import { CapabilityService } from '../capabilities/service'
import type { FfprobeInspector } from '../capabilities/media-probe'
import {
  CUSTOM_ADAPTER_PRESETS,
  CustomAdapterError,
  CustomAdapterStore,
  testCustomAdapter,
} from '../capabilities/custom-adapters'
import { BotTaskService } from '../bot-task/service'
import { ScheduleInputError, ScheduleStore } from '../schedule-store'
import { ProjectInputError, ProjectStore } from '../project-store'
import { DramaReviewInputError, DramaReviewStore, isValidShotReviewStatus } from '../drama-review-store'
import { DramaCutInputError, DramaCutStore } from '../drama-cut-store'
import { ContinuityBibleInputError, ContinuityBibleStore } from '../continuity-bible-store'
import { WorkspaceTabsInputError, WorkspaceTabsStore } from '../workspace-tabs-store'
import { LEGACY_PRESET_DEPRECATION, isLegacyVisualPreset } from '../tabs-presets'
import { CanvasBoardInputError, CanvasBoardStore } from '../canvas-board-store'
import { runEpisodeQc, type EpisodeQcAssetInput } from '../drama-qc'
import {
  buildDramaExportPackage,
  DramaExportInputError,
  type DramaExportShotInput,
  type DramaExportShotMediaInput,
} from '../drama-export'
import type { JobRecordV1 } from '../capability-protocol'
import { handleBundleAction } from './handlers/bundle'
import { handleProjectAction } from './handlers/project'
import { handleEikonaAction } from './handlers/eikona'
import { handleScriptAction } from './handlers/script'
import { handleDramaAction } from './handlers/drama'
import { handleJobsAction } from './handlers/jobs'
import { handleScheduleAction } from './handlers/schedule'
import { handleCanvasAction } from './handlers/canvas'
import { handleTabsAction } from './handlers/tabs'
import { handleBotAction } from './handlers/bot'
import { handleHostInfoAction } from './handlers/host-info'
import { handleGuidedAction } from './handlers/guided'
import { handleImpactAction } from './handlers/impact'
import { handleVaultAction } from './handlers/vault'
import { handleChartsAction } from './handlers/charts'
import { handleAgentContextAction } from './handlers/agent-context'
import { handleClosureAction, type RpcCallSecurityContext } from './handlers/closure'
import { AgentContextInputError, AgentContextStore } from '../agent-context'
import { GoKernelEventRelay, GoKernelHttpClient, GoMcpStdioBridge, sanitizeGoString, type GoClosureSnapshot, type GoWorkspaceProjectMatch } from '../go-kernel'
import { resolveGoMuweaveBin } from '../go-kernel/bin'

export interface DshRequestLike {
  method?: string
  url?: string
  headers?: { get(name: string): string | null }
  signal?: AbortSignal
  text(): Promise<string>
}
export interface DshFetchRouteDef {
  path: string
  methods: readonly string[]
  requestBody?: 'buffered'
  fetch: (request: DshRequestLike) => Promise<Response>
}

export type DshDisposer = () => void | Promise<void>

export interface DshHostContextLike {
  connection?: {
    fetch: {
      register(route: DshFetchRouteDef): DshDisposer
    }
  }
  effect(fn: () => void | DshDisposer, label?: string): void
  inject?(deps: readonly string[], callback: (subCtx: Record<string, unknown>) => void): void
  logger?(name: string): { info(...args: unknown[]): void; warn(...args: unknown[]): void }
}

export const ALLOWLISTED_CLI_CARDS: readonly AllowlistedCliCardDefV1[] = [
  {
    operationId: 'bundle.doctor',
    owner: 'muweave-bundle',
    title: '检查工作区做剧标记 (.muweave / .eikona / .auctra / .scaena / .pi)',
    description: '本地只读检查项目目录初始化状态，不创建隐藏数据库文件。',
    readOnly: true,
  },
  {
    operationId: 'bundle.validate',
    owner: 'muweave-bundle',
    title: '校验 .muweave/ 物化元件完整性与脱敏约束',
    description: '核对全部元件 SHA-256 摘要、CAS 媒体哈希及零路径/零密钥围栏。',
    readOnly: true,
  },
  {
    operationId: 'eikona.doctor',
    owner: 'eikona',
    title: 'Eikona 环境与渠道就绪诊断',
    description: '执行 eikona doctor --agent，零远端生图调用、零额度消耗。',
    readOnly: true,
  },
  {
    operationId: 'eikona.models.recommend',
    owner: 'eikona',
    title: '读取 Eikona 推荐图像模型清单',
    description: '执行 eikona models recommend --agent，默认付费推荐 openai/gpt-image-2.5-sunburst。',
    readOnly: true,
  },
  {
    operationId: 'auctra.room.describe',
    owner: 'auctra',
    title: '读取 Auctra 可视化编剧室结构快照',
    description: '预检 .auctra/ 存在后执行 auctra screenplay room describe --json。',
    readOnly: true,
    requiresMarker: 'auctra',
  },
  {
    operationId: 'scaena.production.doctor',
    owner: 'scaena',
    title: 'Scaena 生产控制面本地诊断',
    description: '预检 .scaena/project.json 存在后执行 scaena production doctor --agent --no-remote。',
    readOnly: true,
    requiresMarker: 'scaena',
  },
]

export const BUILTIN_CREATOR_TEMPLATES: readonly TemplateCatalogEntryV1[] = [
  {
    templateRef: 'promptrepo://official/image/drama-character-turnaround-v1@1.0.0?locale=zh',
    releaseId: 'rel_char_turnaround_v1',
    title: '漫剧角色三视图与定妆母版配方',
    category: 'eikona',
    version: '1.0.0',
    digest: sha256Digest('drama-character-turnaround-v1@1.0.0'),
    summary: '生成正面/侧面/背面一致服装光影的角色定妆图，自动对齐 Sunburst 1152x2048 高质规格。',
    slots: [
      { name: 'character_name', label: '角色姓名与年龄气质', inputType: 'text', required: true },
      { name: 'wardrobe_anchor', label: '核心服装与随身标志道具', inputType: 'textarea', required: true },
      { name: 'visual_style', label: '漫剧画风基调', inputType: 'enum', required: true, options: ['赛博霓虹写实漫', '东方新国风厚涂', '韩系都市高反差条漫'] },
    ],
  },
  {
    templateRef: 'promptrepo://official/writing/screenplay-scene-conflict-turn-v1@1.0.0?locale=zh',
    releaseId: 'rel_scene_conflict_v1',
    title: '单场戏剧冲突与前三秒钩子精修',
    category: 'script',
    version: '1.0.0',
    digest: sha256Digest('screenplay-scene-conflict-turn-v1@1.0.0'),
    summary: '围绕目标、阻碍、代价与反转（Turn）重构 60 秒竖屏短剧单场 Scene Card 与对白候选。',
    slots: [
      { name: 'scene_goal', label: '主动人物本场核心目标', inputType: 'text', required: true },
      { name: 'core_obstacle', label: '最大外部/心理阻碍', inputType: 'text', required: true },
      { name: 'hook_line', label: '开场 3 秒视觉或台词钩子草案', inputType: 'textarea', required: false },
    ],
  },
  {
    templateRef: 'promptrepo://official/video/vertical-shot-breakdown-9x16-v1@1.0.0?locale=zh',
    releaseId: 'rel_shot_breakdown_v1',
    title: '9:16 竖屏连载分镜拆解与景别节奏卡',
    category: 'drama',
    version: '1.0.0',
    digest: sha256Digest('vertical-shot-breakdown-9x16-v1@1.0.0'),
    summary: '将已审阅剧本场次拆解为镜头序列、景别运动、预计微秒时长与声画意图。',
    slots: [
      { name: 'episode_scene_ref', label: '目标集场引用 (如 episode:01 / scene:01)', inputType: 'text', required: true },
      { name: 'target_duration_sec', label: '目标总时长（秒）', inputType: 'enum', required: true, options: ['45', '60', '90'] },
      { name: 'pacing_mode', label: '剪辑节奏档位', inputType: 'enum', required: true, options: ['高频快切反转', '情绪张力递进', '悬疑压迫留白'] },
    ],
  },
  {
    templateRef: 'promptrepo://official/audio/drama-ambient-sfx-v1@1.0.0?locale=zh',
    releaseId: 'rel_drama_ambient_sfx_v1',
    title: '声景氛围与关键动作音效配方 (Sonora)',
    category: 'drama',
    version: '1.0.0',
    digest: sha256Digest('drama-ambient-sfx-v1@1.0.0'),
    summary: '为竖屏短剧单镜或转场生成可落地的环境底噪、拟音与情绪重音提示词，直通 Sonora 音效槽位。',
    slots: [
      { name: 'scene_space', label: '空间环境与天气声场', inputType: 'text', required: true },
      { name: 'foley_action', label: '关键动作拟音与节拍点', inputType: 'textarea', required: true },
      { name: 'mood_layer', label: '情绪氛围层次', inputType: 'enum', required: true, options: ['雨夜霓虹压迫感', '日常轻快节奏', '反转骤停冲击'] },
    ],
  },
  {
    templateRef: 'promptrepo://official/video/cinematic-camera-motion-v1@1.0.0?locale=zh',
    releaseId: 'rel_cinematic_camera_motion_v1',
    title: '电影级运镜与情绪特写提示词卡',
    category: 'drama',
    version: '1.0.0',
    digest: sha256Digest('cinematic-camera-motion-v1@1.0.0'),
    summary: '将镜头景别、推拉摇移轨迹与人物微表情光影编排为电影感短剧分镜提示词。',
    slots: [
      { name: 'shot_subject', label: '画面主体与情绪微表情', inputType: 'text', required: true },
      { name: 'camera_move', label: '运镜轨迹与焦段节奏', inputType: 'enum', required: true, options: ['缓推至眼神特写', '环绕跟拍揭示环境', '低角度仰拍定格反转'] },
      { name: 'lighting_cue', label: '光线质感与色彩对比', inputType: 'textarea', required: false },
    ],
  },
]

interface MediaGrantEntry {
  token: string
  workspaceDir: string
  blobDigest: string
  mimeType: string
  expiresAtMs: number
}

const BINDING_TARGETS = new Set<BindingTargetKind>([
  'eikona-run', 'eikona-handle', 'eikona-collection', 'eikona-batch', 'auctra-project',
  'auctra-scene', 'scaena-episode', 'scaena-breakdown', 'scaena-edit-session',
])
const MEDIA_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'audio/wav', 'audio/mpeg', 'audio/ogg', 'video/mp4', 'video/webm'])
const MEDIA_BATCH_MAX_ITEMS = 64
const REFS_RESOLVE_MAX_ITEMS = 64
const FORBIDDEN_URI_TOKEN_RE = /(?:\/api\/muweave-dsh\/media\b|[?&]token=|\btoken=[A-Za-z0-9._~-]{4,})/i

function sanitizeUnresolvedUri(raw: string): string {
  if (!raw.trim()) return '[empty-uri]'
  if (findPlaintextCredential(raw) || FORBIDDEN_URI_TOKEN_RE.test(raw)) return '[redacted-uri]'
  const stripped = stripHostPaths(raw).slice(0, 200)
  if (findPlaintextCredential(stripped) || FORBIDDEN_URI_TOKEN_RE.test(stripped)) return '[redacted-uri]'
  return stripped || '[empty-uri]'
}

function matchesSha256Prefix(full: string | undefined, query: string | undefined): boolean {
  if (!full || !query) return false
  const normFull = full.replace(/^sha256:/i, '').toLowerCase()
  const normQuery = query.replace(/^sha256:/i, '').toLowerCase()
  if (!normQuery || normQuery.length < 12) return false
  return normFull === normQuery || normFull.startsWith(normQuery)
}

function sanitizeMediaBlobsForRef(blobs: MuweaveElementV1['mediaBlobs']): MuweaveElementV1['mediaBlobs'] {
  if (!Array.isArray(blobs) || blobs.length === 0) return undefined
  return blobs.map((b) => ({
    blobDigest: b.blobDigest,
    mimeType: b.mimeType,
    role: b.role,
    ...(typeof b.width === 'number' ? { width: b.width } : {}),
    ...(typeof b.height === 'number' ? { height: b.height } : {}),
    ...(typeof b.aspectRatio === 'number' ? { aspectRatio: b.aspectRatio } : {}),
    ...(b.dominantTone ? { dominantTone: { l: b.dominantTone.l, c: b.dominantTone.c, h: b.dominantTone.h } } : {}),
    ...(b.label ? { label: stripHostPaths(b.label) } : {}),
  }))
}
const OPERATION_STATUSES = new Set([
  'queued', 'running', 'waiting_approval', 'waiting_for_human', 'completed', 'failed',
  'cancelled', 'timeout', 'unknown', 'reconcile_required',
])
const LEDGER_SCHEMA = 'muweave.host-ledger.v1'
const SENSITIVE_RECORD_RE = /(?:stderr|stdout|provider|password|secret|token|authorization|cookie|path|body)/i

/** Timeout-killed children report exitCode 124 and, on newer runners, timedOut: true. */
function isTimedOut(res: { exitCode: number; stderr: string; timedOut?: boolean }): boolean {
  return res.timedOut === true || res.exitCode === 124 || res.stderr.includes('ETIMEDOUT')
}

function isBindingTarget(value: string): value is BindingTargetKind {
  return BINDING_TARGETS.has(value as BindingTargetKind)
}

function parseByteRange(header: string, total: number): { start: number; end: number } | 'invalid' | 'absent' {
  if (!header) return 'absent'
  const matched = /^bytes=(\d*)-(\d*)$/.exec(header)
  if (!matched || total <= 0) return 'invalid'
  const rawStart = matched[1] ?? ''
  const rawEnd = matched[2] ?? ''
  if (!rawStart && !rawEnd) return 'invalid'
  if (!rawStart) {
    const suffix = Number(rawEnd)
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return 'invalid'
    return { start: Math.max(0, total - suffix), end: total - 1 }
  }
  const start = Number(rawStart)
  if (!Number.isSafeInteger(start) || start < 0 || start >= total) return 'invalid'
  if (!rawEnd) return { start, end: total - 1 }
  const requestedEnd = Number(rawEnd)
  if (!Number.isSafeInteger(requestedEnd) || requestedEnd < start) return 'invalid'
  return { start, end: Math.min(requestedEnd, total - 1) }
}

function isSensitivePath(candidate: string): boolean {
  const normalized = path.resolve(candidate)
  return normalized === path.parse(normalized).root || ['/etc', '/proc', '/sys', '/dev', '/root', '/private/etc'].some((prefix) => normalized === prefix || normalized.startsWith(`${prefix}${path.sep}`))
}

function containedByRoot(candidate: string, root: string): boolean {
  const relative = path.relative(root, candidate)
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

function workspaceOwnerMarkerPresent(
  workspace: { dir: string },
  marker: keyof WorkspaceSummaryView['ownerMarkers'],
): boolean {
  if (marker === 'scaena') return existsSync(path.join(workspace.dir, '.scaena', 'project.json'))
  return existsSync(path.join(workspace.dir, `.${marker}`))
}

function projectCreateWorkspaceIds(payload: Record<string, unknown>): string[] {
  if (Array.isArray(payload.workspaceIds)) return payload.workspaceIds as string[]
  if (Array.isArray(payload.workspaceRefs)) return payload.workspaceRefs as string[]
  return []
}

function operationNextAction(status: TimingSpanStatus): TimingSpanProjectionV1['nextAction'] {
  if (status === 'reconcile_required' || status === 'unknown') return 'reconcile_original'
  if (status === 'waiting_approval') return 'approve'
  if (status === 'waiting_for_human') return 'human_review'
  return 'none'
}

function safeRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const stripped = stripHostPaths(value)
  const out: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(stripped)) {
    if (SENSITIVE_RECORD_RE.test(key)) continue
    if (entry === null || ['string', 'number', 'boolean'].includes(typeof entry)) out[key] = entry
  }
  return out
}

function reconcileOutcome(
  stdout: string,
  exitCode: number,
  expected: { operationRef: string; idempotencyKey: string; workspaceId: string },
): 'completed' | 'failed' | 'reconcile_required' {
  if (exitCode !== 0) return 'reconcile_required'
  try {
    const parsed = JSON.parse(stdout) as { status?: unknown; operationRef?: unknown; idempotencyKey?: unknown; workspaceId?: unknown }
    const matches = (value: unknown, expectedValue: string) => value === undefined || value === expectedValue
    const identityMatches = matches(parsed.operationRef, expected.operationRef) &&
      matches(parsed.idempotencyKey, expected.idempotencyKey) &&
      matches(parsed.workspaceId, expected.workspaceId)
    const hasIdentity = parsed.operationRef !== undefined || parsed.idempotencyKey !== undefined || parsed.workspaceId !== undefined
    if (!identityMatches || !hasIdentity) return 'reconcile_required'
    if (parsed.status === 'completed') return 'completed'
    if (parsed.status === 'failed') return 'failed'
  } catch {
    return 'reconcile_required'
  }
  return 'reconcile_required'
}

export interface CreatorHostServiceOptions {
  defaultWorkspaceDir?: string
  pluginDataDir?: string
  templateRegistryUrl?: string
  runner?: CliRunner
  ffprobe?: FfprobeInspector
  fetchImpl?: typeof globalThis.fetch
  mediaTtlMs?: number
  workspaceRoots?: readonly string[]
  logger?: DshHostContextLike['logger']
  servedBy?: string
  staleServiceDetected?: boolean
  goKernelBaseUrl?: string
  studioBaseUrl?: string
  goKernelFetchImpl?: typeof globalThis.fetch
  goBinPath?: string
  enableGoKernelInTest?: boolean
}

export class CreatorHostService {
  private generation = 1
  private readonly workspaces = new Map<string, { id: string; label: string; dir: string }>()
  private readonly operations = new Map<string, OperationRecordView>()
  private readonly idempotencyIndex = new Map<string, string>()
  private readonly mediaGrants = new Map<string, MediaGrantEntry>()
  private readonly mutationTails = new Map<string, Promise<void>>()
  private readonly runner: CliRunner
  private readonly fetchImpl?: typeof globalThis.fetch
  private readonly templateRegistryUrl?: string
  private readonly pluginDataDir: string
  private readonly mediaTtlMs: number
  private readonly allowedRoots: string[]
  private readonly defaultWorkspaceId: string
  private readonly hostInstanceId = randomUUID()
  private readonly logger?: DshHostContextLike['logger']
  private readonly servedBy: string
  private staleServiceDetected: boolean
  private disposed = false
  private readonly ledgerDiagnostics: string[] = []
  private readonly invalidOperationWorkspaceIds = new Set<string>()
  private readonly capabilities: CapabilityService
  private readonly botTask: BotTaskService
  /** Publishing board; its own file, so a bad schedule never touches the job ledger. */
  private readonly schedule: ScheduleStore
  /** Project registry: identity + user intent only; element truth stays in .muweave/. */
  private readonly projects: ProjectStore
  /** Director shot-review persistence; never touches canonical owner databases. */
  private readonly dramaReviews: DramaReviewStore
  /** Non-destructive episode cut overrides; never touches canonical Scaena data. */
  private readonly dramaCuts: DramaCutStore
  /** User-configured external engine bridge adapters (env var names only, zero plaintext secrets). */
  private readonly customAdapters: CustomAdapterStore
  /** Per-workspace continuity bible & compliance disclosure metadata. */
  private readonly continuityBibles: ContinuityBibleStore
  /** Modular theater workspace tabs layout & presets. */
  private readonly workspaceTabs: WorkspaceTabsStore
  /** Infinite canvas board nodes & edges. */
  private readonly canvasBoards: CanvasBoardStore
  readonly vaultOverlay: VaultOverlayStore
  readonly vaultLedger: VaultLedgerStore
  private readonly agentContext: AgentContextStore
  readonly goKernel: GoKernelHttpClient
  readonly goEventRelay: GoKernelEventRelay
  readonly goMcpBridge: GoMcpStdioBridge
  private readonly goKernelTestDisabled: boolean
  private hostGoKernelCache?: { expiresAt: number; value: HostInfoResultV1['goKernel'] }
  private managedServeChild: ChildProcess | null = null
  private productionIndexCache?: { key: string; index: ProductionIndex }

  constructor(options: CreatorHostServiceOptions = {}) {
    this.runner = options.runner ?? defaultCliRunner
    this.logger = options.logger
    this.servedBy = options.servedBy ?? 'muweave-core'
    this.staleServiceDetected = options.staleServiceDetected === true
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch
    this.templateRegistryUrl = options.templateRegistryUrl ?? process.env.MUWEAVE_TEMPLATE_REGISTRY_URL
    const dshHome = process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh')
    this.pluginDataDir = options.pluginDataDir ?? path.join(dshHome, 'plugin-data', 'muweave-dsh')
    this.mediaTtlMs = options.mediaTtlMs ?? 5 * 60 * 1000
    const initialWs = this.canonicalDir(options.defaultWorkspaceDir ?? process.env.MUWEAVE_WORKSPACE_DIR ?? process.cwd())
    const configuredRoots = options.workspaceRoots?.length ? options.workspaceRoots : [initialWs]
    this.allowedRoots = configuredRoots.map((root) => this.canonicalDir(root))
    this.defaultWorkspaceId = this.registerWorkspaceInternal(initialWs).workspaceId
    this.schedule = new ScheduleStore(path.join(this.pluginDataDir, 'schedule.v1.json'))
    this.projects = new ProjectStore(path.join(this.pluginDataDir, 'projects.v1.json'))
    this.dramaReviews = new DramaReviewStore(path.join(this.pluginDataDir, 'drama-reviews.v1.json'))
    this.dramaCuts = new DramaCutStore(path.join(this.pluginDataDir, 'drama-cuts.v1.json'))
    this.customAdapters = new CustomAdapterStore(path.join(this.pluginDataDir, 'custom-adapters.v1.json'))
    this.continuityBibles = new ContinuityBibleStore(this.pluginDataDir)
    this.workspaceTabs = new WorkspaceTabsStore(this.pluginDataDir)
    this.canvasBoards = new CanvasBoardStore(this.pluginDataDir)
    this.vaultOverlay = new VaultOverlayStore(this.pluginDataDir)
    this.vaultLedger = new VaultLedgerStore(this.pluginDataDir)
    this.agentContext = new AgentContextStore(this.pluginDataDir)
    const goFetch = options.goKernelFetchImpl ?? options.fetchImpl ?? globalThis.fetch.bind(globalThis)
    this.goKernelTestDisabled =
      Boolean(process.env.VITEST) &&
      !options.goKernelBaseUrl &&
      !options.goKernelFetchImpl &&
      !options.enableGoKernelInTest &&
      !process.env.MUWEAVE_KERNEL_URL
    this.goKernel = new GoKernelHttpClient({
      baseUrl: options.goKernelBaseUrl,
      studioBaseUrl: options.studioBaseUrl,
      fetchImpl: goFetch,
    })
    this.goEventRelay = new GoKernelEventRelay({
      baseUrl: this.goKernel.baseUrl,
      fetchImpl: goFetch,
    })
    this.goMcpBridge = new GoMcpStdioBridge({
      binPath: options.goBinPath,
      studioBaseUrl: this.goKernel.studioBaseUrl,
    })
    this.restorePersistedLedgerSync()
    this.capabilities = new CapabilityService({
      pluginDataDir: this.pluginDataDir,
      runner: this.runner,
      resolveWorkspace: (id) => this.resolveWorkspace(id),
      generation: () => this.generation,
      bumpGeneration: () => void this.bumpGeneration(),
      syncWorkspace: async (ws) => {
        await syncBundle({ workspaceDir: ws.dir, runner: this.runner })
      },
      customAdapters: this.customAdapters,
      fetchImpl: this.fetchImpl,
      ...(options.ffprobe ? { ffprobe: options.ffprobe } : {}),
      logger: (event, fields) => this.logger?.('muweave').info({ event, hostInstanceId: this.hostInstanceId, ...fields }),
    })

    this.botTask = new BotTaskService({
      pluginDataDir: this.pluginDataDir,
      logger: (event, fields) => this.logger?.('muweave').info({ event, hostInstanceId: this.hostInstanceId, ...fields }),
      onTasksCancelled: (ids) => this.capabilities.cancelJobsForTasks(ids),
      getGoClosureSnapshot: (wsId) => this.readGoClosureSnapshotForInbox(wsId),
    })
    if (!this.goKernelTestDisabled && process.env.MUWEAVE_AUTO_START_SERVE === '1') {
      void this.maybeAutoStartGoServe(initialWs)
    }
  }

  /** Agent tools call this directly; it creates a waiting_approval job and has no approve counterpart. */
  requestJobFromAgent(input: { estimateId: string; idempotencyKey: string; workspaceId?: string; requester?: { parentJobId?: string } }): Promise<RpcEnvelope<JobRecordV1>> {
    return this.capabilities.request({ ...input, requestedBy: 'agent' }).then((job) => stampHost(rpcOk(this.generation, job), this.hostInstanceId)).catch((err) => {
      const message = err instanceof Error ? err.message : 'Job request failed'
      return stampHost(rpcFail(this.generation, 'capability/request_failed', message, { retryable: false }), this.hostInstanceId)
    })
  }

  /** Stops the job poller, Go bridges, and managed child processes; safe to call more than once. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.capabilities.dispose()
    this.botTask.dispose()
    this.goEventRelay.dispose()
    this.goMcpBridge.dispose()
    if (this.managedServeChild) {
      try {
        this.managedServeChild.kill('SIGTERM')
      } catch {
        // ignore exit race
      }
      this.managedServeChild = null
    }
    this.mediaGrants.clear()
    this.mutationTails.clear()
  }

  private async maybeAutoStartGoServe(projectDir: string): Promise<void> {
    if (this.disposed || this.managedServeChild) return
    const probe = await this.goKernel.probe()
    if (probe.available) return
    const bin = await resolveGoMuweaveBin()
    if (!bin || this.disposed) return
    try {
      const addr = new URL(this.goKernel.baseUrl).host
      const child = spawn(bin, ['serve', '--addr', addr, '--project-dir', projectDir], {
        stdio: 'ignore',
      })
      child.unref?.()
      child.on('exit', () => {
        if (this.managedServeChild === child) this.managedServeChild = null
      })
      this.managedServeChild = child
    } catch {
      // Optional auto-start failure degrades cleanly to offline probe state
    }
  }

  readWorkspaceProjectId(workspaceId?: string): string | undefined {
    const wsDir = this.resolveWorkspaceDirStrict(workspaceId)
    if (!wsDir) return undefined
    const goProjPath = path.join(wsDir, '.muweave', 'project.json')
    if (existsSync(goProjPath)) {
      try {
        const parsed = JSON.parse(readFileSync(goProjPath, 'utf8')) as { project_id?: unknown }
        if (typeof parsed.project_id === 'string' && parsed.project_id.trim()) {
          return sanitizeGoString(parsed.project_id.trim())
        }
      } catch {
        // ignore unreadable project.json
      }
    }
    const bundlePath = path.join(wsDir, '.muweave', 'bundle.v1.json')
    if (existsSync(bundlePath)) {
      try {
        const parsed = JSON.parse(readFileSync(bundlePath, 'utf8')) as { projectId?: unknown }
        if (typeof parsed.projectId === 'string' && parsed.projectId.trim()) {
          return sanitizeGoString(parsed.projectId.trim())
        }
      } catch {
        // ignore unreadable bundle.v1.json
      }
    }
    return undefined
  }

  async getClosureSnapshotForWorkspace(workspaceId?: string): Promise<GoClosureSnapshot> {
    const snapshot = await this.goKernel.getClosureSnapshot()
    const workspaceProjectId = this.readWorkspaceProjectId(workspaceId)
    let projectMatch: GoWorkspaceProjectMatch | undefined
    if (snapshot.available && snapshot.project?.project_id) {
      if (!workspaceProjectId) projectMatch = 'unbound'
      else projectMatch = workspaceProjectId === snapshot.project.project_id ? 'matched' : 'mismatch'
    }
    return {
      ...snapshot,
      ...(workspaceProjectId ? { workspaceProjectId } : {}),
      ...(projectMatch ? { projectMatch } : {}),
    }
  }

  private async readGoClosureSnapshotForInbox(workspaceId?: string): Promise<GoClosureSnapshot | null> {
    if (this.goKernelTestDisabled) return null
    try {
      return await Promise.race([
        this.getClosureSnapshotForWorkspace(workspaceId),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 900)),
      ])
    } catch {
      return null
    }
  }

  async getHostGoKernelInfo(): Promise<HostInfoResultV1['goKernel']> {
    if (this.goKernelTestDisabled) {
      return {
        available: false,
        status: 'offline',
        studioBaseUrl: this.goKernel.studioBaseUrl,
        binaryFound: false,
      }
    }
    const now = Date.now()
    if (this.hostGoKernelCache && this.hostGoKernelCache.expiresAt > now) {
      return this.hostGoKernelCache.value
    }
    const [probe, bin] = await Promise.all([
      this.goKernel.probe(),
      this.goMcpBridge.resolveBinary(),
    ])
    const value: HostInfoResultV1['goKernel'] = {
      available: probe.available,
      status: probe.status,
      studioBaseUrl: this.goKernel.studioBaseUrl,
      binaryFound: Boolean(bin),
    }
    this.hostGoKernelCache = { expiresAt: now + 5000, value }
    return value
  }

  getAllowedRoots(): readonly string[] {
    return this.allowedRoots
  }

  resolveWorkspaceDirStrict(workspaceId?: string): string | undefined {
    const explicit = typeof workspaceId === 'string' ? workspaceId.trim() : ''
    if (!explicit) return this.workspaces.get(this.defaultWorkspaceId)?.dir
    try {
      return this.resolveWorkspace(explicit).dir
    } catch {
      return undefined
    }
  }

  resolveWorkspaceDirOptional(workspaceId?: string): string | undefined {
    try {
      return this.resolveWorkspace(workspaceId).dir
    } catch {
      return this.workspaces.get(this.defaultWorkspaceId)?.dir
    }
  }

  markStaleServiceDetected(): void {
    this.staleServiceDetected = true
  }

  async getProductionIndex(workspaceId?: string): Promise<ProductionIndex> {
    const ws = this.resolveWorkspace(workspaceId)
    const manifest = await readBundleManifestFromDisk(ws.dir)
    const bundleIndex = await readBundleIndexFromDisk(ws.dir)
    const elements = []
    for (const summary of bundleIndex.elements) elements.push(await readElementFromDisk(ws.dir, summary.elementId))
    const overlay = this.vaultOverlay.get(bundleIndex.projectId)
    const jobs = this.capabilities.engine.list(ws.id)
    const ledgerRevision = this.vaultLedger.list().map((batch) => `${batch.batchId}:${batch.state}:${batch.createdAt}`).join('|')
    const key = `${bundleIndex.revision}:${ledgerRevision}:${overlay.revision}`
    if (this.productionIndexCache?.key === key) return this.productionIndexCache.index
    const index = buildProductionIndex({
      bundle: { bound: true, index: bundleIndex, elements, manifest },
      jobs,
      bible: this.continuityBibles.get(ws.id),
      overlay,
    })
    this.productionIndexCache = { key, index }
    return index
  }

  private restorePersistedLedgerSync(): void {
    const ledgerFile = path.join(this.pluginDataDir, 'ledger.v1.json')
    if (!existsSync(ledgerFile)) return
    const restored = new Map<string, OperationRecordView>()
    const restoredIndex = new Map<string, string>()
    try {
      const parsed = JSON.parse(readFileSync(ledgerFile, 'utf8')) as {
        schema?: unknown
        generation?: unknown
        operations?: unknown
      }
      if (parsed.schema !== LEDGER_SCHEMA || !Number.isSafeInteger(parsed.generation) || Number(parsed.generation) < 1) return
      if (!Array.isArray(parsed.operations)) return
      for (const raw of parsed.operations) {
        const op = this.validOperation(raw)
        if (!op) {
          this.ledgerDiagnostics.push('skipped_invalid_operation')
          if (typeof raw === 'object' && raw !== null) {
            const candidate = raw as { workspaceId?: unknown; status?: unknown }
            if (typeof candidate.workspaceId === 'string' && typeof candidate.status === 'string' && !OPERATION_STATUSES.has(candidate.status)) {
              this.invalidOperationWorkspaceIds.add(candidate.workspaceId)
            }
          }
          continue
        }
        const scopeKey = `${op.workspaceId}:${op.owner}:${op.action}:${op.idempotencyKey}`
        if (restored.has(op.operationRef) || restoredIndex.has(scopeKey)) {
          this.ledgerDiagnostics.push('skipped_duplicate_operation')
          continue
        }
        restored.set(op.operationRef, op)
        if (this.workspaces.has(op.workspaceId)) restoredIndex.set(scopeKey, op.operationRef)
      }
      this.operations.clear()
      this.idempotencyIndex.clear()
      for (const [ref, op] of restored) this.operations.set(ref, op)
      for (const [scope, ref] of restoredIndex) this.idempotencyIndex.set(scope, ref)
      this.generation = Math.max(this.generation, Number(parsed.generation))
    } catch {
      // Corrupted ledger degrades fail-closed without crashing host startup or polluting memory.
    }
  }

  private validOperation(raw: unknown): OperationRecordView | undefined {
    if (typeof raw !== 'object' || raw === null) return undefined
    const op = raw as Partial<OperationRecordView>
    const owners = new Set(['eikona', 'auctra', 'scaena', 'cli'])
    if (typeof op.operationRef !== 'string' || !/^op_[a-z]+_[a-z0-9-]{8,}$/.test(op.operationRef)) return undefined
    if (typeof op.workspaceId !== 'string' || typeof op.action !== 'string' || !owners.has(String(op.owner))) return undefined
    if (typeof op.idempotencyKey !== 'string' || !op.idempotencyKey.trim() || !isSha256Digest(op.requestDigest)) return undefined
    if (typeof op.status !== 'string' || !OPERATION_STATUSES.has(op.status)) return undefined
    if (typeof op.createdAt !== 'string' || typeof op.updatedAt !== 'string') return undefined
    if (Number.isNaN(Date.parse(op.createdAt)) || Number.isNaN(Date.parse(op.updatedAt))) return undefined
    return {
      operationRef: op.operationRef,
      workspaceId: op.workspaceId,
      action: op.action,
      owner: op.owner as OperationRecordView['owner'],
      idempotencyKey: op.idempotencyKey,
      requestDigest: op.requestDigest,
      ...(typeof op.expectedRevision === 'string' ? { expectedRevision: op.expectedRevision } : {}),
      status: op.status,
      createdAt: op.createdAt,
      updatedAt: op.updatedAt,
      ...(safeRecord(op.receiptSummary) ? { receiptSummary: safeRecord(op.receiptSummary) } : {}),
      ...(typeof op.errorCode === 'string' && /^[A-Z0-9_]{1,80}$/.test(op.errorCode) ? { errorCode: op.errorCode } : {}),
    }
  }

  private bumpGeneration(): number {
    this.generation += 1
    return this.generation
  }

  currentGeneration(): number {
    return this.generation
  }

  registerWorkspaceInternal(dirPath: string, customLabel?: string): WorkspaceSummaryView {
    const resolved = this.canonicalDir(dirPath)
    const id = `ws_${createHash('sha256').update(resolved).digest('hex').slice(0, 12)}`
    const label = customLabel?.trim() || path.basename(resolved) || 'workspace'
    this.workspaces.set(id, { id, label, dir: resolved })
    this.reindexWorkspace(id)
    return this.describeWorkspace(id)!
  }

  private canonicalDir(dirPath: string): string {
    const resolved = path.resolve(dirPath)
    try {
      return realpathSync(resolved)
    } catch {
      return resolved
    }
  }

  private reindexWorkspace(workspaceId: string): void {
    for (const op of this.operations.values()) {
      if (op.workspaceId !== workspaceId) continue
      this.idempotencyIndex.set(`${op.workspaceId}:${op.owner}:${op.action}:${op.idempotencyKey}`, op.operationRef)
    }
  }

  private assertRegisterableWorkspace(requested: string): string {
    const base = this.workspaces.get(this.defaultWorkspaceId)?.dir ?? process.cwd()
    const candidate = path.resolve(base, requested)
    let linked: ReturnType<typeof lstatSync>
    let resolvedStat: ReturnType<typeof statSync>
    let resolved: string
    try {
      linked = lstatSync(candidate)
      resolved = realpathSync(candidate)
      resolvedStat = statSync(resolved)
    } catch {
      throw new Error('WORKSPACE_PATH_REJECTED')
    }
    if (!linked.isDirectory() || !resolvedStat.isDirectory() || isSensitivePath(resolved)) throw new Error('WORKSPACE_PATH_REJECTED')
    if (!this.allowedRoots.some((root) => containedByRoot(resolved, root))) throw new Error('WORKSPACE_PATH_REJECTED')
    return resolved
  }

  private describeWorkspace(workspaceId: string): WorkspaceSummaryView | undefined {
    const entry = this.workspaces.get(workspaceId)
    if (!entry) return undefined
    return {
      workspaceId: entry.id,
      label: entry.label,
      hasBundle: existsSync(path.join(muweaveRoot(entry.dir), 'bundle.v1.json')),
      ownerMarkers: {
        eikona: existsSync(path.join(entry.dir, '.eikona')),
        auctra: existsSync(path.join(entry.dir, '.auctra')),
        scaena: existsSync(path.join(entry.dir, '.scaena', 'project.json')),
        pi: existsSync(path.join(entry.dir, '.pi')),
      },
    }
  }

  private resolveWorkspace(workspaceId?: unknown): { id: string; label: string; dir: string } {
    if (workspaceId === undefined) {
      const fallback = this.workspaces.get(this.defaultWorkspaceId)
      if (fallback) return fallback
    }
    if (typeof workspaceId === 'string' && this.workspaces.has(workspaceId)) return this.workspaces.get(workspaceId)!
    throw new Error('WORKSPACE_NOT_FOUND')
  }

  private async persistStateAtomic(): Promise<void> {
    await mkdir(this.pluginDataDir, { recursive: true })
    const file = path.join(this.pluginDataDir, 'ledger.v1.json')
    const tmp = `${file}.tmp.${randomUUID().slice(0, 8)}`
    const safeOps = Array.from(this.operations.values()).map((op) => this.validOperation(op)).filter((op) => op !== undefined)
    const body = { schema: LEDGER_SCHEMA, generation: this.generation, operations: safeOps }
    await writeFile(tmp, `${JSON.stringify(body, null, 2)}\n`, { mode: 0o600 })
    await rename(tmp, file)
  }

  private async withIdempotencyLock<T>(scopeKey: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.mutationTails.get(scopeKey) ?? Promise.resolve()
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const tail = previous.then(() => gate)
    this.mutationTails.set(scopeKey, tail)
    await previous.catch(() => undefined)
    try {
      return await fn()
    } finally {
      release()
      if (this.mutationTails.get(scopeKey) === tail) this.mutationTails.delete(scopeKey)
    }
  }

  issueMediaToken(workspaceId: string | undefined, blobDigest: string, mimeType = 'image/png'): string {
    if (!MEDIA_MIME_TYPES.has(mimeType) || !isSha256Digest(blobDigest)) throw new Error('INVALID_MEDIA_GRANT')
    const ws = this.resolveWorkspace(workspaceId)
    const token = randomBytes(24).toString('hex')
    this.mediaGrants.set(token, {
      token,
      workspaceDir: ws.dir,
      blobDigest,
      mimeType,
      expiresAtMs: Date.now() + this.mediaTtlMs,
    })
    return token
  }

  private async executeControlledMutation(params: {
    workspace: { id: string; dir: string }
    action: string
    owner: 'eikona' | 'auctra' | 'scaena' | 'cli'
    idempotencyKey: string
    expectedRevision?: string
    canonicalPayload: Record<string, unknown>
    invoke: () => Promise<{ status: 'completed' | 'failed' | 'unknown'; receipt?: Record<string, unknown>; errorCode?: string }>
  }): Promise<RpcEnvelope<{ operation: OperationRecordView }>> {
    const idem = params.idempotencyKey.trim()
    if (!idem) {
      return rpcFail(this.generation, 'muweave/missing_idempotency_key', 'Controlled mutations require idempotencyKey')
    }
    const reqDigest = sha256Digest(JSON.stringify(params.canonicalPayload))
    const scopeKey = `${params.workspace.id}:${params.owner}:${params.action}:${idem}`
    return this.withIdempotencyLock(scopeKey, async () => {
      const existingRef = this.idempotencyIndex.get(scopeKey)
      if (existingRef) {
        const prev = this.operations.get(existingRef)!
        if (prev.requestDigest !== reqDigest) {
          return rpcFail(this.generation, 'IDEMPOTENCY_CONFLICT', 'Same idempotencyKey submitted with a different payload digest', {
            retryable: false,
            operationRef: prev.operationRef,
          })
        }
        if (prev.status === 'completed') return rpcOk(this.generation, { operation: prev })
        const code = prev.status === 'unknown' || prev.status === 'reconcile_required' || prev.status === 'running'
          ? 'RECONCILE_REQUIRED'
          : 'IDEMPOTENT_REPLAY_NOT_SUCCESSFUL'
        return rpcFail(this.generation, code, 'Original operation did not complete successfully', {
          retryable: false,
          operationRef: prev.operationRef,
        })
      }

      const now = new Date().toISOString()
      const operationRef = `op_${params.owner}_${randomUUID().slice(0, 10)}`
      const record: OperationRecordView = {
        operationRef,
        workspaceId: params.workspace.id,
        action: params.action,
        owner: params.owner,
        idempotencyKey: idem,
        requestDigest: reqDigest,
        ...(params.expectedRevision ? { expectedRevision: params.expectedRevision } : {}),
        status: 'running',
        createdAt: now,
        updatedAt: now,
      }
      this.operations.set(operationRef, record)
      this.idempotencyIndex.set(scopeKey, operationRef)
      try {
        await this.persistStateAtomic()
      } catch {
        this.operations.delete(operationRef)
        this.idempotencyIndex.delete(scopeKey)
        return rpcFail(this.generation, 'muweave/ledger_persist_failed', 'Operation was not started because its ledger record could not be persisted', { retryable: true })
      }
      const outcome = await params.invoke()
      const nextStatus = outcome.status === 'unknown' ? 'reconcile_required' : outcome.status
      const updated: OperationRecordView = {
        ...record,
        status: nextStatus,
        updatedAt: new Date().toISOString(),
        ...(safeRecord(outcome.receipt) ? { receiptSummary: safeRecord(outcome.receipt) } : {}),
        ...(outcome.errorCode ? { errorCode: outcome.errorCode } : {}),
      }
      this.operations.set(operationRef, updated)
      this.bumpGeneration()
      await this.persistStateAtomic().catch(() => undefined)
      if (nextStatus === 'reconcile_required') {
        return rpcFail(this.generation, 'RECONCILE_REQUIRED', 'Mutation outcome is unknown; reconcile the original operation instead of retrying', {
          retryable: false,
          operationRef,
        })
      }
      if (nextStatus === 'failed') {
        return rpcFail(this.generation, outcome.errorCode ?? 'OWNER_MUTATION_FAILED', 'Owner rejected the controlled mutation', {
          retryable: false,
          operationRef,
        })
      }
      return rpcOk(this.generation, { operation: updated })
    })
  }

  async handleRpcAction(
    action: string,
    payload: Record<string, unknown>,
    callCtx: RpcCallSecurityContext = {},
  ): Promise<RpcEnvelope<unknown>> {
    try {
      return stampHost(await this.dispatchRpcAction(action, payload, callCtx), this.hostInstanceId)
    } catch (err) {
      this.logger?.('muweave').warn({
        event: 'host.error',
        hostInstanceId: this.hostInstanceId,
        errorCode: 'muweave/internal_error',
        ...(typeof payload.jobId === 'string' ? { jobRef: payload.jobId } : {}),
        ...(typeof payload.taskId === 'string' ? { taskRef: payload.taskId } : {}),
      })
      if (err instanceof Error && err.message === 'WORKSPACE_NOT_FOUND') {
        return stampHost(rpcFail(this.generation, 'WORKSPACE_NOT_FOUND', 'Workspace is not registered', { retryable: false }), this.hostInstanceId)
      }
      if (err instanceof Error && err.message === 'WORKSPACE_PATH_REJECTED') {
        return stampHost(rpcFail(this.generation, 'muweave/workspace_path_rejected', 'Workspace path is outside the configured roots', { retryable: false }), this.hostInstanceId)
      }
      if (err instanceof BundleValidationError) {
        return stampHost(rpcFail(this.generation, `muweave/${err.code}`, err.message, { retryable: false }), this.hostInstanceId)
      }
      if (err instanceof ProjectInputError) {
        return stampHost(rpcFail(this.generation, err.code, err.message, {
          retryable: false,
          ...(err.details ? { details: err.details } : {}),
        }), this.hostInstanceId)
      }
      if (err instanceof DramaReviewInputError) {
        return stampHost(rpcFail(this.generation, err.code, err.message, {
          retryable: false,
          ...(err.details ? { details: err.details } : {}),
        }), this.hostInstanceId)
      }
      if (err instanceof DramaExportInputError) {
        return stampHost(rpcFail(this.generation, err.code, err.message, { retryable: false }), this.hostInstanceId)
      }
      if (err instanceof DramaCutInputError) {
        return stampHost(rpcFail(this.generation, err.code, err.message, {
          retryable: false,
          ...(err.details ? { details: err.details } : {}),
        }), this.hostInstanceId)
      }
      if (err instanceof CustomAdapterError) {
        return stampHost(rpcFail(this.generation, err.code, err.message, { retryable: false }), this.hostInstanceId)
      }
      if (err instanceof ContinuityBibleInputError) {
        return stampHost(rpcFail(this.generation, err.code, err.message, {
          retryable: false,
          ...(err.details ? { details: err.details } : {}),
        }), this.hostInstanceId)
      }
      if (
        err instanceof WorkspaceTabsInputError ||
        err instanceof CanvasBoardInputError
      ) {
        return stampHost(rpcFail(this.generation, err.code, err.message, {
          retryable: false,
          ...(err.details ? { details: err.details } : {}),
        }), this.hostInstanceId)
      }
      if (err instanceof VaultOverlayStoreError || err instanceof VaultLedgerStoreError) {
        return stampHost(rpcFail(this.generation, err.code, err.message, { retryable: false, ...(err instanceof VaultOverlayStoreError && err.details ? { details: err.details } : {}) }), this.hostInstanceId)
      }
      if (err instanceof AgentContextInputError) {
        return stampHost(rpcFail(this.generation, err.code, err.message, {
          retryable: false,
          ...(err.details ? { details: err.details } : {}),
        }), this.hostInstanceId)
      }
      throw err
    }
  }

  private async diagnoseProject(project: {
    id: string
    title: string
    workspaceRefs: string[]
    ownerBindings: Array<{
      workspaceId: string
      owner: 'eikona' | 'auctra' | 'scaena' | 'pi'
      bindingState: 'bound' | 'uninitialized' | 'unavailable' | 'conflict'
    }>
    lastObservedRevisions?: Record<string, string>
  }, registryCorrupt: boolean): Promise<DiagnosisReportV1> {
    const findings: DiagnosisFindingV1[] = []
    let uncertain = false
    const observedIndexes = new Map<string, { revision: string; ownerStates: Record<string, string> }>()
    const ownerUnavailable = new Set<string>()
    const ownerMarkers: Record<'eikona' | 'auctra' | 'scaena' | 'pi', keyof WorkspaceSummaryView['ownerMarkers']> = {
      eikona: 'eikona',
      auctra: 'auctra',
      scaena: 'scaena',
      pi: 'pi',
    }
    const owners = ['eikona', 'auctra', 'scaena', 'pi'] as const

    const addOwnerUnavailable = (workspaceId: string, owner: (typeof owners)[number], detail: string) => {
      const key = `${workspaceId}/${owner}`
      if (ownerUnavailable.has(key)) return
      ownerUnavailable.add(key)
      findings.push({
        code: 'owner_unavailable',
        severity: 'warn',
        detail,
        action: 'Retry the owner read, or reconcile the original operation if an operation reference is available.',
      })
    }

    if (registryCorrupt) {
      findings.push({
        code: 'registry_corrupt',
        severity: 'error',
        detail: 'The project registry could not be loaded and was isolated for inspection.',
        action: 'Inspect the isolated registry backup, then run project.diagnose again.',
      })
    }

    for (const workspaceId of project.workspaceRefs) {
      const workspace = this.workspaces.get(workspaceId)
      if (!workspace) {
        // A registry reference without a registered workspace is not enough evidence to call it missing.
        // It is an inability to determine health, so it must never become healthy.
        uncertain = true
        continue
      }
      const bundleFile = path.join(muweaveRoot(workspace.dir), 'bundle.v1.json')
      if (!existsSync(bundleFile)) {
        findings.push({
          code: 'bundle_missing',
          severity: 'error',
          detail: `Workspace ${workspaceId} has no .muweave/bundle.v1.json.`,
          action: 'Run bundle.sync for this workspace, then run project.diagnose again.',
        })
        continue
      }

      try {
        const manifest = await readBundleManifestFromDisk(workspace.dir)
        const index = await readBundleIndexFromDisk(workspace.dir)
        const ownerStates = index.ownerStates as Record<string, string>
        observedIndexes.set(workspaceId, { revision: String(index.revision), ownerStates })

        // A readable but internally divergent bundle cannot prove a healthy project.
        if (manifest.projectId !== index.projectId || manifest.revision !== index.revision) uncertain = true

        for (const owner of owners) {
          const state = ownerStates[owner]
          if (state === 'unavailable') {
            addOwnerUnavailable(workspaceId, owner, `Owner ${owner} is unavailable in workspace ${workspaceId}.`)
          } else if (state === 'uninitialized_owner' && project.ownerBindings.some((binding) => binding.workspaceId === workspaceId && binding.owner === owner)) {
            addOwnerUnavailable(workspaceId, owner, `Owner ${owner} is not initialized in workspace ${workspaceId}.`)
          }
        }

        for (const binding of project.ownerBindings) {
          if (binding.workspaceId !== workspaceId) continue
          if (binding.bindingState === 'unavailable' || binding.bindingState === 'uninitialized') {
            addOwnerUnavailable(workspaceId, binding.owner, `Owner ${binding.owner} is marked unavailable for workspace ${workspaceId}.`)
          }
          if (binding.bindingState === 'conflict') {
            findings.push({
              code: 'revision_conflict',
              severity: 'warn',
              detail: `Owner ${binding.owner} has a conflicting binding revision in workspace ${workspaceId}.`,
              action: 'Reload bundle.status and retry only after confirming the current revision.',
            })
          }
          if (!workspaceOwnerMarkerPresent(workspace, ownerMarkers[binding.owner])) {
            addOwnerUnavailable(workspaceId, binding.owner, `Owner ${binding.owner} marker is unavailable in workspace ${workspaceId}.`)
          }
        }
      } catch {
        // A present bundle whose manifest/index cannot be read is not equivalent to a missing bundle.
        // The cause is unknown; keep the report unknown rather than claiming success.
        uncertain = true
      }
    }

    for (const [revisionKey, expected] of Object.entries(project.lastObservedRevisions ?? {})) {
      const separator = revisionKey.lastIndexOf('/')
      if (separator <= 0) {
        uncertain = true
        continue
      }
      const workspaceId = revisionKey.slice(0, separator)
      const owner = revisionKey.slice(separator + 1)
      const observed = observedIndexes.get(workspaceId)
      if (!observed) continue
      if (observed.revision !== expected) {
        findings.push({
          code: 'revision_conflict',
          severity: 'warn',
          detail: `Workspace ${workspaceId} revision changed from ${expected} to ${observed.revision}.`,
          action: 'Reload bundle.status, confirm the current revision, and retry the binding or claim.',
        })
      }
      // Keep the owner component in the machine-readable key validation path without exposing host data.
      if (owner && !owners.includes(owner as (typeof owners)[number])) uncertain = true
    }

    for (const operation of this.operations.values()) {
      if (!['unknown', 'reconcile_required'].includes(operation.status)) continue
      if (!project.workspaceRefs.includes(operation.workspaceId)) continue
      findings.push({
        code: 'unknown_operation',
        severity: 'error',
        detail: `Operation ${operation.operationRef} (${operation.action}) remains ${operation.status}.`,
        action: 'Call operation.reconcile with the original operation reference; do not retry the mutation yet.',
      })
      uncertain = true
    }
    for (const workspaceId of this.invalidOperationWorkspaceIds) {
      if (!project.workspaceRefs.includes(workspaceId)) continue
      findings.push({
        code: 'unknown_operation',
        severity: 'error',
        detail: `An operation record for workspace ${workspaceId} had an unrecognized status.`,
        action: 'Inspect the operation ledger and reconcile the original operation before retrying.',
      })
      uncertain = true
    }

    // Project exists and no findings is healthy. Warnings are warning and errors are broken.
    // However, any unreadable or otherwise indeterminate evidence wins: unknown must never be healthy.
    let state: DiagnosisReportV1['state']
    if (uncertain) state = 'unknown'
    else if (findings.some((finding) => finding.severity === 'error')) state = 'broken'
    else if (findings.some((finding) => finding.severity === 'warn')) state = 'warning'
    else state = 'healthy'
    return { projectId: project.id, title: project.title, state, findings }
  }

  private async diagnoseProjects(projectId?: string): Promise<{ reports: DiagnosisReportV1[] }> {
    const snapshot = this.projects.diagnosticSnapshot(projectId)
    if (snapshot.projects.length === 0 && snapshot.registryCorrupt) {
      return {
        reports: [{
          projectId: 'registry',
          title: 'Project registry',
          state: 'broken',
          findings: [{
            code: 'registry_corrupt',
            severity: 'error',
            detail: 'The project registry could not be loaded and was isolated for inspection.',
            action: 'Inspect the isolated registry backup, then run project.diagnose again.',
          }],
        }],
      }
    }
    const reports = []
    for (const project of snapshot.projects) reports.push(await this.diagnoseProject(project, snapshot.registryCorrupt))
    return { reports }
  }

  private async dispatchRpcAction(
    action: string,
    payload: Record<string, unknown>,
    callCtx: RpcCallSecurityContext = {},
  ): Promise<RpcEnvelope<unknown>> {
    if (isRetiredRpcAction(action)) return rpcFail(this.generation, 'muweave/action_retired', 'Action retired in v11', { retryable: false, details: { retiredIn: 'v11', action } })
    if (action === 'host.info') return (await handleHostInfoAction(this as any, action))!
    if (action.startsWith('closure.') || action.startsWith('go.mcp.')) {
      return (await handleClosureAction(this as any, action, payload, callCtx))!
    }
    if (action.startsWith('guided.')) return (await handleGuidedAction(this as any, action, payload))!
    if (action.startsWith('impact.')) return (await handleImpactAction(this as any, action, payload))!
    if (action.startsWith('vault.')) return (await handleVaultAction(this as any, action, payload))!
    if (action.startsWith('charts.')) return (await handleChartsAction(this as any, action, payload))!
    if (action.startsWith('agent.') || action.startsWith('memory.') || action.startsWith('learnings.')) {
      return (await handleAgentContextAction(this as any, action, payload))!
    }
    if (this.capabilities.isCapabilityAction(action)) return this.capabilities.handle(action, payload)
    if (this.botTask.isBotTaskAction(action)) return (await handleBotAction(this as any, action, payload))!
    const ctx = this as any
    const handlers: Array<(ctx: any, action: string, payload: Record<string, unknown>) => Promise<RpcEnvelope<unknown> | undefined>> = []
    if (action.startsWith('workspace.tabs.')) handlers.push(handleTabsAction)
    if (action.startsWith('project.bible.')) handlers.push(handleDramaAction)
    if (action.startsWith('workspace.') || action.startsWith('bundle.') || action.startsWith('media.')) handlers.push(handleBundleAction)
    if (action.startsWith('project.')) handlers.push(handleProjectAction)
    if (action.startsWith('eikona.')) handlers.push(handleEikonaAction)
    if (action.startsWith('auctra.')) handlers.push(handleScriptAction)
    if (action.startsWith('drama.')) handlers.push(handleDramaAction)
    if (action.startsWith('schedule.')) handlers.push(handleScheduleAction)
    if (action.startsWith('canvas.')) handlers.push(handleCanvasAction)
    if (action.startsWith('cli.') || action.startsWith('templates.') || action.startsWith('timing.') || action.startsWith('operation.') || action.startsWith('adapter.custom.')) handlers.push(handleJobsAction)
    for (const handler of handlers) {
      const result = await handler(ctx, action, payload)
      if (result) return result
    }
    return rpcFail(this.generation, 'muweave/unsupported', 'Unhandled action')
  }

  createRpcFetchHandler(): (request: DshRequestLike) => Promise<Response> {
    const headers = {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    }
    return async (request) => {
      try {
        const method = (request.method ?? 'POST').toUpperCase()
        if (method !== 'POST') {
          return new Response(JSON.stringify(rpcFail(this.generation, 'muweave/method_not_allowed', 'Only POST is allowed')), {
            status: 405,
            headers,
          })
        }
        const site = request.headers?.get('sec-fetch-site')
        if (site && site !== 'same-origin' && site !== 'none') {
          return new Response(JSON.stringify(rpcFail(this.generation, 'muweave/cross_site_rejected', 'Cross-site requests rejected')), {
            status: 403,
            headers,
          })
        }
        const rawText = await request.text()
        if (rawText.length > 1024 * 1024) {
          return new Response(JSON.stringify(rpcFail(this.generation, 'muweave/payload_too_large', 'Request exceeds 1 MiB')), {
            status: 413,
            headers,
          })
        }
        let parsedJson: unknown
        try {
          parsedJson = JSON.parse(rawText)
        } catch {
          return new Response(JSON.stringify(rpcFail(this.generation, 'muweave/invalid_json', 'Body is not valid JSON')), {
            status: 200,
            headers,
          })
        }
        const validated = validateIncomingRpcBody(parsedJson)
        if (!validated.ok) {
          return new Response(JSON.stringify(rpcFail(this.generation, validated.code, validated.message)), {
            status: 200,
            headers,
          })
        }
        const humanIntent = request.headers?.get('x-muweave-human-action') === '1'
        if (
          (validated.action === 'job.approve' ||
            validated.action === 'closure.spend.approve' ||
            validated.action === 'closure.taste_rule.toggle') &&
          site !== 'same-origin'
        ) {
          // Approval and human-gate actions must come from the user's same-origin browser UI.
          return new Response(
            JSON.stringify(rpcFail(this.generation, 'APPROVAL_REQUIRED', 'Approval must be given from the browser UI', { retryable: false })),
            { status: 403, headers },
          )
        }
        if (validated.action === 'closure.spend.approve' && !humanIntent) {
          return new Response(
            JSON.stringify(rpcFail(this.generation, 'APPROVAL_REQUIRED', 'Explicit human approval header is required', { retryable: false })),
            { status: 403, headers },
          )
        }
        const envelope = await this.handleRpcAction(validated.action, validated.payload, {
          isSameOriginBrowser: site === 'same-origin',
          hasHumanIntentHeader: humanIntent,
        })
        return new Response(JSON.stringify(envelope), { status: 200, headers })
      } catch (err) {
        const msg = err instanceof Error ? stripHostPaths(err.message.slice(0, 160)) : 'Unexpected host error'
        return new Response(JSON.stringify(rpcFail(this.generation, 'muweave/internal_error', msg)), {
          status: 200,
          headers,
        })
      }
    }
  }

  createEventsFetchHandler(): (request: DshRequestLike) => Promise<Response> {
    return async (request) => {
      try {
        const method = (request.method ?? 'GET').toUpperCase()
        if (method !== 'GET') {
          return new Response(null, { status: 405 })
        }
        const site = request.headers?.get('sec-fetch-site')
        if (site && site !== 'same-origin' && site !== 'none') {
          return new Response(null, { status: 403 })
        }
        const url = new URL(request.url ?? 'http://127.0.0.1/api/muweave-dsh/events', 'http://127.0.0.1')
        const rawSince = url.searchParams.get('sinceSeq') ?? request.headers?.get('last-event-id') ?? '0'
        const sinceSeq = Number.isFinite(Number(rawSince)) ? Math.max(0, Math.floor(Number(rawSince))) : 0
        return new Response(this.goEventRelay.createSseStream(sinceSeq, request.signal), {
          status: 200,
          headers: {
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-cache, no-transform',
            'x-content-type-options': 'nosniff',
          },
        })
      } catch {
        return new Response(null, { status: 500 })
      }
    }
  }

  createMediaFetchHandler(): (request: DshRequestLike) => Promise<Response> {
    return async (request) => {
      try {
        const site = request.headers?.get('sec-fetch-site')
        if (site && site !== 'same-origin' && site !== 'none') {
          return new Response(null, { status: 403 })
        }
        const url = new URL(request.url ?? 'http://127.0.0.1/api/muweave-dsh/media', 'http://127.0.0.1')
        if (url.searchParams.get('source') === 'go-kernel') {
          const rel = url.searchParams.get('rel') ?? ''
          const rawW = url.searchParams.get('w')
          const w = rawW ? Number(rawW) : 360
          const fmtParam = url.searchParams.get('fmt')
          const fmt = fmtParam === 'jpeg' || fmtParam === 'png' ? fmtParam : 'webp'
          const ifNoneMatch = request.headers?.get('if-none-match') ?? undefined
          const proxied = await this.goKernel.fetchMediaThumb(rel, { w, fmt, ifNoneMatch })
          const proxyHeaders: Record<string, string> = {
            'cache-control': 'private, max-age=30',
            'x-content-type-options': 'nosniff',
            'content-security-policy': "default-src 'none'",
            ...(proxied.etag ? { etag: proxied.etag } : {}),
            ...(proxied.contentType ? { 'content-type': proxied.contentType } : {}),
          }
          if (proxied.status === 304) {
            return new Response(null, { status: 304, headers: proxyHeaders })
          }
          if (proxied.status !== 200 || !proxied.body) {
            return new Response(null, { status: proxied.status, headers: proxyHeaders })
          }
          return new Response(new Uint8Array(proxied.body), {
            status: 200,
            headers: {
              ...proxyHeaders,
              'content-length': String(proxied.body.byteLength),
            },
          })
        }
        const token = url.searchParams.get('token') ?? ''
        const grant = this.mediaGrants.get(token)
        if (!grant || Date.now() > grant.expiresAtMs) {
          if (grant) this.mediaGrants.delete(token)
          return new Response(null, { status: 404 })
        }
        const bytes = await readCasBlobVerified(grant.workspaceDir, grant.blobDigest)
        const total = bytes.byteLength
        const rangeHeader = request.headers?.get('range')
        const baseHeaders: Record<string, string> = {
          'content-type': grant.mimeType,
          'accept-ranges': 'bytes',
          'cache-control': 'private, no-store',
          'x-content-type-options': 'nosniff',
          'content-security-policy': "default-src 'none'",
        }

        const parsedRange = parseByteRange(rangeHeader ?? '', total)
        if (parsedRange === 'invalid') {
          return new Response(null, {
            status: 416,
            headers: { ...baseHeaders, 'content-range': `bytes */${total}` },
          })
        }
        if (parsedRange !== 'absent') {
          const { start, end } = parsedRange
          const slice = new Uint8Array(bytes.subarray(start, end + 1))
          return new Response(slice, {
            status: 206,
            headers: {
              ...baseHeaders,
              'content-range': `bytes ${start}-${end}/${total}`,
              'content-length': String(slice.byteLength),
            },
          })
        }

        return new Response(new Uint8Array(bytes), {
          status: 200,
          headers: {
            ...baseHeaders,
            'content-length': String(total),
          },
        })
      } catch {
        return new Response(null, { status: 404 })
      }
    }
  }
}
