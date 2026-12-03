import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { existsSync as fsExistsSync } from 'node:fs'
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
} from '../protocol'
import { CapabilityService } from '../capabilities/service'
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

export interface MediaGrantEntry {
  token: string
  workspaceDir: string
  blobDigest: string
  mimeType: string
  expiresAtMs: number
}

export const BINDING_TARGETS = new Set<BindingTargetKind>([
  'eikona-run', 'eikona-handle', 'eikona-collection', 'eikona-batch', 'auctra-project',
  'auctra-scene', 'scaena-episode', 'scaena-breakdown', 'scaena-edit-session',
])
export const MEDIA_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'audio/wav', 'audio/mpeg', 'audio/ogg', 'video/mp4', 'video/webm'])
export const MEDIA_BATCH_MAX_ITEMS = 64
export const REFS_RESOLVE_MAX_ITEMS = 64
export const FORBIDDEN_URI_TOKEN_RE = /(?:\/api\/muweave-dsh\/media\b|[?&]token=|\btoken=[A-Za-z0-9._~-]{4,})/i

export function sanitizeUnresolvedUri(raw: string): string {
  if (!raw.trim()) return '[empty-uri]'
  if (findPlaintextCredential(raw) || FORBIDDEN_URI_TOKEN_RE.test(raw)) return '[redacted-uri]'
  const stripped = stripHostPaths(raw).slice(0, 200)
  if (findPlaintextCredential(stripped) || FORBIDDEN_URI_TOKEN_RE.test(stripped)) return '[redacted-uri]'
  return stripped || '[empty-uri]'
}

export function matchesSha256Prefix(full: string | undefined, query: string | undefined): boolean {
  if (!full || !query) return false
  const normFull = full.replace(/^sha256:/i, '').toLowerCase()
  const normQuery = query.replace(/^sha256:/i, '').toLowerCase()
  if (!normQuery || normQuery.length < 12) return false
  return normFull === normQuery || normFull.startsWith(normQuery)
}

export function sanitizeMediaBlobsForRef(blobs: MuweaveElementV1['mediaBlobs']): MuweaveElementV1['mediaBlobs'] {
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
export const OPERATION_STATUSES = new Set([
  'queued', 'running', 'waiting_approval', 'waiting_for_human', 'completed', 'failed',
  'cancelled', 'timeout', 'unknown', 'reconcile_required',
])
export const LEDGER_SCHEMA = 'muweave.host-ledger.v1'
export const SENSITIVE_RECORD_RE = /(?:stderr|stdout|provider|password|secret|token|authorization|cookie|path|body)/i

/** Timeout-killed children report exitCode 124 and, on newer runners, timedOut: true. */
export function isTimedOut(res: { exitCode: number; stderr: string; timedOut?: boolean }): boolean {
  return res.timedOut === true || res.exitCode === 124 || res.stderr.includes('ETIMEDOUT')
}

export function isBindingTarget(value: string): value is BindingTargetKind {
  return BINDING_TARGETS.has(value as BindingTargetKind)
}

export function parseByteRange(header: string, total: number): { start: number; end: number } | 'invalid' | 'absent' {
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

export function isSensitivePath(candidate: string): boolean {
  const normalized = path.resolve(candidate)
  return normalized === path.parse(normalized).root || ['/etc', '/proc', '/sys', '/dev', '/root', '/private/etc'].some((prefix) => normalized === prefix || normalized.startsWith(`${prefix}${path.sep}`))
}

export function containedByRoot(candidate: string, root: string): boolean {
  const relative = path.relative(root, candidate)
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

export function workspaceOwnerMarkerPresent(
  workspace: { dir: string },
  marker: keyof WorkspaceSummaryView['ownerMarkers'],
): boolean {
  if (marker === 'scaena') return existsSync(path.join(workspace.dir, '.scaena', 'project.json'))
  return existsSync(path.join(workspace.dir, `.${marker}`))
}

export function projectCreateWorkspaceIds(payload: Record<string, unknown>): string[] {
  if (Array.isArray(payload.workspaceIds)) return payload.workspaceIds as string[]
  if (Array.isArray(payload.workspaceRefs)) return payload.workspaceRefs as string[]
  return []
}

export function operationNextAction(status: TimingSpanStatus): TimingSpanProjectionV1['nextAction'] {
  if (status === 'reconcile_required' || status === 'unknown') return 'reconcile_original'
  if (status === 'waiting_approval') return 'approve'
  if (status === 'waiting_for_human') return 'human_review'
  return 'none'
}

export function safeRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const stripped = stripHostPaths(value)
  const out: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(stripped)) {
    if (SENSITIVE_RECORD_RE.test(key)) continue
    if (entry === null || ['string', 'number', 'boolean'].includes(typeof entry)) out[key] = entry
  }
  return out
}

export function reconcileOutcome(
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

export {
  bindBundleRef, BundleValidationError, casBlobPath, defaultCliRunner, filterElements, findPlaintextCredential,
  isSha256Digest, muweaveRoot, parseAgentRefUris, readBundleIndexFromDisk, readBundleManifestFromDisk,
  readCasBlobVerified, readElementFromDisk, sha256Digest, stripHostPaths, syncBundle, validateBundleOnDisk,
  validateEikonaGenerationSpec, rpcFail, rpcOk, stampHost, MUWEAVE_MEDIA_PATH, MUWEAVE_RPC_PATH,
  ScheduleInputError, ScheduleStore, ProjectInputError, ProjectStore, DramaReviewInputError, DramaReviewStore,
  isValidShotReviewStatus, DramaCutInputError, DramaCutStore, ContinuityBibleInputError, ContinuityBibleStore,
  WorkspaceTabsInputError, WorkspaceTabsStore, CanvasBoardInputError, CanvasBoardStore, runEpisodeQc,
  buildDramaExportPackage, DramaExportInputError, CUSTOM_ADAPTER_PRESETS, CustomAdapterError, testCustomAdapter,
  type BindingTargetKind, type CliRunner, type MuweaveElementV1, type AllowlistedCliCardDefV1,
  type BundleRefsResolveResultV1, type DiagnosisFindingV1, type DiagnosisReportV1, type MediaTokenBatchResultV1,
  type MediaTokenGrantV1, type MuweaveDomain, type MuweaveElementKind, type MuweaveSourceOwner,
  type OperationRecordView, type ResolvedAgentRefSubItemV1, type ResolvedAgentRefV1, type RpcEnvelope,
  type TemplateCatalogEntryV1, type TimingProjectionSnapshotV1, type TimingSpanProjectionV1, type TimingSpanStatus,
  type UnresolvedAgentRefV1, type WorkspaceSummaryView, type WorkspaceTabsResultV1, type WorkspaceTabsSaveInputV1,
  type DramaExportShotInput, type DramaExportShotMediaInput, type EpisodeQcAssetInput,
  LEGACY_PRESET_DEPRECATION, isLegacyVisualPreset,
  fsExistsSync,
}


export { path, mkdir, writeFile, randomUUID }
