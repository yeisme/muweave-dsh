import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type SyntheticEvent,
} from 'react'
import {
  CompanionList,
  CoverCollage,
  EmptyState,
  Icon,
  IconButton,
  MediaPreview,
  PillButton,
  RoomHero,
  SectionHead,
  Segmented,
  StatusTag,
  WorkspaceShell,
  consumePendingFocusRef,
  navigateToTheaterRoom,
  registerMuweaveCreatorPlugin,
  stageItemToFloatingAgent,
  usePendingFocusRef,
  useProjectCovers,
  type CreatorStageTabSpec,
  type DshClientContextLike,
  type MuweaveAgentRefV1,
  type MuweaveElementSummaryV1,
  type MuweaveElementV1,
  type MuweaveMediaBlobRefV1,
  type MuweaveRpcClient,
  type MuweaveTone,
  type MuweaveTranslator,
  type WorkspaceNotice,
} from '@yeisme/dsh-muweave-core/client'
import { copyAgentLinks, getSharedSpatialMediaQueue, SpatialCanvas, stageAgentRefsToFloatingAgent, type DensityGeometry, type SpatialBindDropTarget, type SpatialCanvasItem, type SpatialHeroDetailContext, type SpatialLayoutMode } from '@yeisme/dsh-muweave-core/client/spatial'
import { SPATIAL_CSS_CHUNK } from '@yeisme/dsh-muweave-core/client/styles/spatial.css'
import { VAULT_CSS_CHUNK } from '@yeisme/dsh-muweave-core/client/styles/vault.css'

export const name = '@yeisme/dsh-muweave-assets'
export const inject: readonly string[] = ['slots', 'locale', 'sidebarRightTabs']

export const VAULT_PANEL_ID = 'muweave-assets'
export const VAULT_COMPANION_ID = 'muweave-assets/companion'
export const VAULT_LOCALE_NS = 'muweaveAssets'

const DETAIL_FETCH_BATCH_SIZE = 16
const WATERFALL_INITIAL_WINDOW = 60
const SPATIAL_STORAGE_KEY = 'muweave.spatial.eikona.v1'
const SHA256_FULL_RE = /^sha256:[0-9a-f]{64}$/i
const SHA256_REF_RE = /^(?:sha256:)?[0-9a-f]{12,64}$/i
const ALLOWED_SUNBURST_MODELS = new Set([
  'openai/gpt-image-2.5-sunburst',
  'openai/gpt-image-2.5-flare',
  'openai/gpt-5.4-image-2',
])

const zh = {
  panelTitle: 'Eikona 视觉元件台',
  roomTitle: '视觉',
  companionTitle: '视觉候选与母版',
  tabGallery: '候选画廊',
  tabMasters: '母版',
  tabScores: '评估分卡',
  tabSpecGuard: '规格预检',
  gridLabel: '每行张数',
  compare2Up: '2 张并排',
  compare4Up: '4 宫格',
  zoomIn: '放大检视',
  zoomReset: '标准尺寸',
  acceptCandidate: '采纳',
  rejectCandidate: '淘汰',
  bindMaster: '绑定为角色母版',
  bindSceneMaster: '绑定为场景母版',
  handoffAsset: '交接并回刷 .muweave/',
  specValidMsg: '规格通过：已锁定 openai/gpt-image-2.5-sunburst 像素尺寸与高质档位',
  specTitle: 'Sunburst 付费默认规格校验',
  specHint: '出图前核对模型、像素尺寸与质量档位；简写尺寸（如 2k）会被拒绝。',
  specModel: '模型',
  specSize: '像素尺寸',
  specQuality: '质量档位',
  specPassShort: 'Sunburst 像素规格通过',
  specWarnNoDim: '缺少像素尺寸 WxH',
  specBadModel: '模型规格不合规',
  candidateCount: '张候选',
  overallScore: '综合分',
  noPreview: '仅元数据',
  previewPending: '预览载入中',
  decisionDone: '已回执并同步 .muweave/',
  handoffDone: '已完成并写入 .muweave/',
  heroEyebrow: 'Eikona · 视觉候选',
  heroLede: '挑出能进片的那一张：采纳、绑定母版，再交接给分镜。',
  heroEmptyTitle: '还没有视觉候选',
  statGroups: '组',
  statMasters: '母版',
  statScores: '分卡',
  referGroup: '引用整组',
  bindToShot: '绑定到分镜',
  bindShotSelect: '目标镜头',
  bindRoleSelect: '媒体角色',
  roleKeyframe: '关键帧',
  roleReference: '参考图',
  boundToShotDone: '已绑定到镜头',
  openInDrama: '去分镜台查看',
  gallerySearchPlaceholder: '搜索候选 ID / 提示词 / 角色…',
  galleryFilterAll: '全部状态',
  galleryNoMatch: '当前筛选条件下无视觉候选',
  copyAgentLink: '复制 Agent 链接',
  copyAgentUri: '仅复制 URI',
  copiedAgentLink: '已复制 Agent 链接',
  copyFallbackHint: '剪贴板不可用，请手动复制下方 Agent 引用：',
  copyGuardBlocked: '脱敏守卫已拦截复制',
  stageToAgent: '@ 注入助手',
  stagedToAgent: '已注入悬浮助手',
  promoteCompare2: '升格 2-up 对比',
  promoteCompare4: '升格 4-up 对比',
  multiCompareTitle: '多卡同步缩放对比台',
  compareSyncZoom: '同步缩放',
  compareClose: '关闭对比台',
  compareRemoveCard: '移出对比',
  targetCharacterMaster: '角色母版槽',
  targetSceneMaster: '场景母版槽',
  targetCompareTray: '2-up / 4-up 对比台',
  targetAgentTray: '注入悬浮助手',
  missingHandleBindWarn: '缺少 handle，请先执行「采纳」后再绑定为母版，或拖入镜头槽作为参考图',
  waterfallShowAll: '展开全部 {total} 张（或切换无限画布）',
  waterfallWindowHint: '当前瀑布流显示前 {shown}/{total} 张',
  bibleTitle: '片场连续性圣经 (Continuity Bible)',
  bibleHint: '锁定全片画幅、镜头语言、角色造型锚点与 AI 合规声明，避免跨镜头漂移。',
  bibleAspectRatio: '默认画幅',
  bibleLensStyle: '镜头语言',
  bibleLightingRule: '光影基调',
  bibleStyleDirective: '风格总指令',
  bibleNegativeGuardrails: '负向护栏（每行一条）',
  bibleComplianceDisclosure: 'AI 合规披露声明',
  bibleAnchorsTitle: '角色造型锚点',
  bibleAddAnchor: '新增角色锚点',
  bibleRemoveAnchor: '移除',
  bibleAnchorName: '角色名',
  bibleAnchorWardrobe: '服装 / 道具',
  bibleAnchorTraits: '不可变特征',
  bibleSave: '保存连续性圣经',
  bibleSaving: '保存中…',
  bibleSaved: '连续性圣经已保存',
  bibleConflict: '连续性圣经版本冲突，请刷新后重试。',
  bibleStageAgent: '@ 注入助手',
}

const en: Record<keyof typeof zh, string> = {
  panelTitle: 'Eikona Visual Studio',
  roomTitle: 'Visual',
  companionTitle: 'Visual Candidates',
  tabGallery: 'Gallery',
  tabMasters: 'Masters',
  tabScores: 'Scorecards',
  tabSpecGuard: 'Spec Preflight',
  gridLabel: 'Per Row',
  compare2Up: '2-up',
  compare4Up: '4-up',
  zoomIn: 'Zoom In',
  zoomReset: 'Fit',
  acceptCandidate: 'Accept',
  rejectCandidate: 'Reject',
  bindMaster: 'Bind Character Master',
  bindSceneMaster: 'Bind Scene Master',
  handoffAsset: 'Handoff & Refresh .muweave/',
  specValidMsg: 'Spec valid: locked to pixel WxH and high quality',
  specTitle: 'Sunburst Paid-Default Spec Check',
  specHint: 'Check model, pixel size and quality before generating; shorthand sizes such as 2k are rejected.',
  specModel: 'Model',
  specSize: 'Pixel Size',
  specQuality: 'Quality',
  specPassShort: 'Sunburst WxH valid',
  specWarnNoDim: 'Missing pixel WxH',
  specBadModel: 'Model spec invalid',
  candidateCount: 'candidates',
  overallScore: 'Overall',
  noPreview: 'Metadata only',
  previewPending: 'Loading preview',
  decisionDone: 'receipt recorded and .muweave/ synced',
  handoffDone: 'done and written to .muweave/',
  heroEyebrow: 'Eikona · Visual candidates',
  heroLede: 'Pick the frame that makes the cut: accept it, bind a master, hand it to the storyboard.',
  heroEmptyTitle: 'No visual candidates yet',
  statGroups: 'groups',
  statMasters: 'masters',
  statScores: 'scorecards',
  referGroup: 'Refer group',
  bindToShot: 'Bind to Shot',
  bindShotSelect: 'Target Shot',
  bindRoleSelect: 'Media Role',
  roleKeyframe: 'Keyframe',
  roleReference: 'Reference',
  boundToShotDone: 'Bound to shot',
  openInDrama: 'View in Production',
  gallerySearchPlaceholder: 'Search artifact, prompt, handle…',
  galleryFilterAll: 'All Statuses',
  galleryNoMatch: 'No candidates match this filter',
  copyAgentLink: 'Copy link for agents',
  copyAgentUri: 'URI only',
  copiedAgentLink: 'Copied agent link',
  copyFallbackHint: 'Clipboard unavailable — copy the agent reference below:',
  copyGuardBlocked: 'Redaction guard blocked copy',
  stageToAgent: '@ Stage to Assistant',
  stagedToAgent: 'Staged to Floating Agent',
  promoteCompare2: 'Compare 2-up',
  promoteCompare4: 'Compare 4-up',
  multiCompareTitle: 'Multi-Card Synchronized Compare',
  compareSyncZoom: 'Sync Zoom',
  compareClose: 'Close Compare',
  compareRemoveCard: 'Remove',
  targetCharacterMaster: 'Character Master',
  targetSceneMaster: 'Scene Master',
  targetCompareTray: '2-up / 4-up Compare',
  targetAgentTray: 'Stage to Assistant',
  missingHandleBindWarn: 'lacks a handle — accept first before binding as master, or drop onto a shot as reference',
  waterfallShowAll: 'Show all {total} (or switch to Infinite)',
  waterfallWindowHint: 'Showing {shown}/{total} in waterfall',
  bibleTitle: 'Continuity Bible',
  bibleHint: 'Lock aspect ratio, lens & lighting grammar, character anchors, and AI disclosure across shots.',
  bibleAspectRatio: 'Aspect Ratio',
  bibleLensStyle: 'Lens Style',
  bibleLightingRule: 'Lighting Rule',
  bibleStyleDirective: 'Style Directive',
  bibleNegativeGuardrails: 'Negative Guardrails (one per line)',
  bibleComplianceDisclosure: 'AI Compliance Disclosure',
  bibleAnchorsTitle: 'Character Anchors',
  bibleAddAnchor: 'Add Anchor',
  bibleRemoveAnchor: 'Remove',
  bibleAnchorName: 'Name',
  bibleAnchorWardrobe: 'Wardrobe',
  bibleAnchorTraits: 'Immutable Traits',
  bibleSave: 'Save Bible',
  bibleSaving: 'Saving…',
  bibleSaved: 'Continuity Bible saved',
  bibleConflict: 'Bible revision conflict; reload and retry.',
  bibleStageAgent: '@ Stage to Assistant',
}

export function AssetsVaultIcon({ size = 16, active = false }: { size?: number; active?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" data-active={active ? 'true' : 'false'}>
      <rect x="2" y="2.5" width="12" height="11" rx="2" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="5.8" cy="6.2" r="1.3" stroke="currentColor" strokeWidth="1.3" />
      <path d="M3 12l3.4-3.2 2.4 2.1 4.2-4.1" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

interface CandidateItem {
  artifactId: string
  handle?: string
  uri?: string
  role?: string
  promptExcerpt?: string
  promptSummary?: string
  modelRef?: string
  quality?: string
  sha256?: string
  blobDigest?: string
  mimeType?: string
  mime?: string
  overallScore?: number
  width?: number
  height?: number
  status?: string
}

interface EikonaCardData {
  cardId: string
  group: MuweaveElementSummaryV1
  runId: string
  cand: CandidateItem
  digest?: string
  mimeType: string
  width?: number
  height?: number
  promptDisplay: string
}

interface ShotOption {
  shotRef: string
  sceneRef: string
  order: number
  episodeRef?: string
}

interface BibleAnchorDraft {
  name: string
  wardrobe: string
  immutableTraits: string
}

interface BibleResponseShape {
  visualGrammar?: {
    aspectRatio?: string
    lensStyle?: string
    lightingRule?: string
    styleDirective?: string
  }
  characterAnchors?: Array<{ name?: string; wardrobe?: string; immutableTraits?: string }>
  negativeGuardrails?: string[]
  complianceDisclosure?: string
  revision?: string
}

interface CandidateSpecVerdict {
  tone: MuweaveTone
  sizeLabel: string
  modelShort: string
  message: string
}

const BIBLE_GET = 'project.bible.get' as string as Parameters<MuweaveRpcClient['call']>[0]
const BIBLE_SET = 'project.bible.set' as string as Parameters<MuweaveRpcClient['call']>[0]

function stopEvent(ev: SyntheticEvent): void {
  ev.stopPropagation()
}

/** Owner scores arrive as 0–1, 0–10 or 0–100; normalise to a percentage for the meter. */
function scorePercent(value: number): number {
  const pct = value <= 1 ? value * 100 : value <= 10 ? value * 10 : value
  return Math.max(0, Math.min(100, pct))
}

function scoreTone(pct: number): 'ok' | 'warn' | 'bad' {
  return pct >= 75 ? 'ok' : pct >= 50 ? 'warn' : 'bad'
}

function ScoreMeter({ label, value }: { label: string; value: number }) {
  const pct = scorePercent(value)
  return (
    <div className="mw-stack" data-gap="xs">
      <div className="mw-spread">
        <span className="mw-dsh-muted">{label}</span>
        <span className="mw-dsh-code">{Number.isInteger(value) ? value : value.toFixed(2)}</span>
      </div>
      <div
        className="mw-meter"
        data-tone={scoreTone(pct)}
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
        style={{ '--mw-bar': `${pct}%` } as CSSProperties}
      />
    </div>
  )
}

function CandidateMediaPreview({
  rpc,
  sha256,
  alt,
  t,
}: {
  rpc: MuweaveRpcClient
  sha256?: string
  alt: string
  t: (k: string) => string
}) {
  return <MediaPreview rpc={rpc} sha256={sha256} alt={alt} pendingLabel={t('previewPending')} emptyLabel={t('noPreview')} />
}

function GalleryTabPresence({ onActiveChange }: { onActiveChange: (active: boolean) => void }) {
  useEffect(() => {
    onActiveChange(true)
    return () => onActiveChange(false)
  }, [onActiveChange])
  return null
}

function normalizeSafeDigest(raw?: string): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed || !SHA256_REF_RE.test(trimmed)) return undefined
  return trimmed.startsWith('sha256:') ? trimmed.toLowerCase() : `sha256:${trimmed.toLowerCase()}`
}

function normalizeSafeSourceRef(raw: string | undefined, fallback: string): string {
  const candidate = typeof raw === 'string' && raw.trim() && !/\s/.test(raw.trim()) ? raw.trim() : fallback
  return candidate
}

function buildCandidateAgentRef(
  group: MuweaveElementSummaryV1,
  runId: string,
  cand: CandidateItem,
  digest?: string,
  width?: number,
  height?: number,
): MuweaveAgentRefV1 {
  const safeDigest = normalizeSafeDigest(digest)
  const safeTitle = cand.handle ? `${cand.artifactId} (${cand.handle})` : cand.artifactId
  const safeRole = typeof cand.role === 'string' && cand.role.trim() && !/\s/.test(cand.role.trim()) ? cand.role.trim() : undefined
  const safeHandle = typeof cand.handle === 'string' && cand.handle.trim() ? cand.handle.trim() : undefined
  const safeRunId = typeof runId === 'string' && runId.trim() ? runId.trim() : undefined
  return {
    elementId: group.elementId,
    owner: 'eikona',
    sourceRef: normalizeSafeSourceRef(group.sourceRef, `eikona://runs/${safeRunId ?? group.elementId}`),
    ...(safeDigest ? { digest: safeDigest } : {}),
    title: safeTitle,
    domain: 'eikona',
    kind: 'eikona.candidate_group',
    artifactId: cand.artifactId,
    ...(safeRunId ? { runId: safeRunId } : {}),
    ...(safeHandle ? { handle: safeHandle } : {}),
    ...(safeRole ? { role: safeRole } : {}),
    ...(typeof width === 'number' && Number.isFinite(width) && width > 0 ? { width: Math.round(width) } : {}),
    ...(typeof height === 'number' && Number.isFinite(height) && height > 0 ? { height: Math.round(height) } : {}),
  }
}

function buildMasterAgentRef(m: MuweaveElementSummaryV1, detail?: MuweaveElementV1): MuweaveAgentRefV1 {
  const payload = (detail?.payload ?? {}) as { handle?: string; role?: string }
  const firstBlob = detail?.mediaBlobs?.[0] ?? m.mediaBlobs?.[0]
  const safeDigest = normalizeSafeDigest(firstBlob?.blobDigest ?? m.digest)
  const safeHandle = typeof payload.handle === 'string' && payload.handle.trim() ? payload.handle.trim() : undefined
  const rawRole = typeof payload.role === 'string' && payload.role.trim() ? payload.role.trim() : m.role
  const safeRole = rawRole && !/\s/.test(rawRole) ? rawRole : undefined
  return {
    elementId: m.elementId,
    owner: 'eikona',
    sourceRef: normalizeSafeSourceRef(m.sourceRef, `eikona://assets/${m.elementId}`),
    ...(safeDigest ? { digest: safeDigest } : {}),
    title: m.title || m.elementId,
    domain: 'eikona',
    kind: m.kind,
    ...(safeHandle ? { handle: safeHandle } : {}),
    ...(safeRole ? { role: safeRole } : {}),
    ...(typeof firstBlob?.width === 'number' && firstBlob.width > 0 ? { width: Math.round(firstBlob.width) } : {}),
    ...(typeof firstBlob?.height === 'number' && firstBlob.height > 0 ? { height: Math.round(firstBlob.height) } : {}),
  }
}

function evaluateCandidateSpec(
  cand: CandidateItem,
  width: number | undefined,
  height: number | undefined,
  t: (k: string) => string,
): CandidateSpecVerdict {
  const model = (cand.modelRef ?? '').trim()
  const modelShort = model ? model.split('/').pop() ?? model : 'eikona'
  const hasValidDims =
    typeof width === 'number' &&
    Number.isFinite(width) &&
    width >= 100 &&
    width <= 9999 &&
    typeof height === 'number' &&
    Number.isFinite(height) &&
    height >= 100 &&
    height <= 9999
  const sizeLabel = hasValidDims ? `${Math.round(width)}×${Math.round(height)}` : '—'

  if (model && (!ALLOWED_SUNBURST_MODELS.has(model) || model.includes(':'))) {
    return { tone: 'bad', sizeLabel, modelShort, message: t('specBadModel') }
  }
  if (model === 'openai/gpt-image-2.5-sunburst' && cand.quality && cand.quality !== 'high') {
    return { tone: 'bad', sizeLabel, modelShort, message: t('specBadModel') }
  }
  if (!hasValidDims) {
    return { tone: 'warn', sizeLabel, modelShort, message: t('specWarnNoDim') }
  }
  return { tone: 'ok', sizeLabel, modelShort, message: t('specPassShort') }
}

async function fetchElementsInBatches(
  rpc: MuweaveRpcClient,
  summaries: readonly MuweaveElementSummaryV1[],
  batchSize = DETAIL_FETCH_BATCH_SIZE,
): Promise<Record<string, MuweaveElementV1>> {
  const map: Record<string, MuweaveElementV1> = {}
  for (let i = 0; i < summaries.length; i += batchSize) {
    const slice = summaries.slice(i, i + batchSize)
    const entries = await Promise.all(
      slice.map(async (el) => {
        const d = await rpc.call<{ element: MuweaveElementV1 }>('bundle.element.get', { elementId: el.elementId })
        return d.ok && d.data?.element ? ([el.elementId, d.data.element] as const) : undefined
      }),
    )
    for (const pair of entries) {
      if (pair) map[pair[0]] = pair[1]
    }
  }
  return map
}

export function VaultGalleryPage({
  rpc,
  t,
  coreT,
  embedded = false,
}: {
  rpc: MuweaveRpcClient
  t: (k: string) => string
  coreT: MuweaveTranslator
  embedded?: boolean
}) {
  const [embeddedTab, setEmbeddedTab] = useState('gallery')
  const [elements, setElements] = useState<MuweaveElementSummaryV1[]>([])
  const [details, setDetails] = useState<Record<string, MuweaveElementV1>>({})
  const [bundleMeta, setBundleMeta] = useState<{ projectId?: string; revision?: number }>({})
  const [shotOptions, setShotOptions] = useState<ShotOption[]>([])
  const [gridCols, setGridCols] = useState<2 | 4>(4)
  const [zoomed, setZoomed] = useState(false)
  const [galleryTabActive, setGalleryTabActive] = useState(true)
  const [galleryLayoutMode, setGalleryLayoutMode] = useState<SpatialLayoutMode>('waterfall')
  const [waterfallShowAll, setWaterfallShowAll] = useState(false)
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set())
  const [focusedCardId, setFocusedCardId] = useState<string | undefined>(undefined)
  const [compareCardIds, setCompareCardIds] = useState<string[]>([])
  const [compareCols, setCompareCols] = useState<2 | 4>(2)
  const [compareZoomPct, setCompareZoomPct] = useState<100 | 150 | 200>(100)
  const [heroCopyStatus, setHeroCopyStatus] = useState<{ tone: 'ok' | 'warn' | 'bad'; text: string; fallbackText?: string } | null>(null)
  const [copyFallbackText, setCopyFallbackText] = useState<string | null>(null)
  const [notice, setNotice] = useState<WorkspaceNotice | null>(null)
  const [specModel, setSpecModel] = useState('openai/gpt-image-2.5-sunburst')
  const [specSize, setSpecSize] = useState('1152x2048')
  const [specQuality, setSpecQuality] = useState('high')
  const [specResult, setSpecResult] = useState<string>('')
  const [galleryQuery, setGalleryQuery] = useState('')
  const [galleryStatus, setGalleryStatus] = useState<string>('all')
  const [bindTargetByCand, setBindTargetByCand] = useState<Record<string, { shotRef: string; role: 'keyframe' | 'reference' }>>({})
  const [bindingCandId, setBindingCandId] = useState<string | null>(null)
  const [lastBoundShot, setLastBoundShot] = useState<{ shotRef: string; artifactId: string; role: string; count?: number } | null>(null)
  const [bibleRevision, setBibleRevision] = useState<string>('')
  const [bibleAspectRatio, setBibleAspectRatio] = useState<string>('9:16')
  const [bibleLensStyle, setBibleLensStyle] = useState<string>('')
  const [bibleLightingRule, setBibleLightingRule] = useState<string>('')
  const [bibleStyleDirective, setBibleStyleDirective] = useState<string>('')
  const [bibleNegativeGuardrails, setBibleNegativeGuardrails] = useState<string>('')
  const [bibleComplianceDisclosure, setBibleComplianceDisclosure] = useState<string>('')
  const [bibleAnchors, setBibleAnchors] = useState<BibleAnchorDraft[]>([])
  const [bibleSaving, setBibleSaving] = useState<boolean>(false)
  const [bibleReceipt, setBibleReceipt] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null)
  const loadSeqRef = useRef(0)
  const handledFocusNonceRef = useRef(0)
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])
  const lang = coreT('langCode')
  const covers = useProjectCovers(rpc, 3)
  const pendingFocus = usePendingFocusRef()

  const applyBibleData = useCallback((bible: BibleResponseShape | undefined) => {
    if (!bible || typeof bible !== 'object') return
    setBibleRevision(typeof bible.revision === 'string' ? bible.revision : '')
    setBibleAspectRatio(bible.visualGrammar?.aspectRatio ?? '9:16')
    setBibleLensStyle(bible.visualGrammar?.lensStyle ?? '')
    setBibleLightingRule(bible.visualGrammar?.lightingRule ?? '')
    setBibleStyleDirective(bible.visualGrammar?.styleDirective ?? '')
    setBibleNegativeGuardrails(Array.isArray(bible.negativeGuardrails) ? bible.negativeGuardrails.join('\n') : '')
    setBibleComplianceDisclosure(bible.complianceDisclosure ?? '')
    setBibleAnchors(
      Array.isArray(bible.characterAnchors)
        ? bible.characterAnchors.map((a) => ({
            name: String(a.name ?? ''),
            wardrobe: String(a.wardrobe ?? ''),
            immutableTraits: String(a.immutableTraits ?? ''),
          }))
        : [],
    )
  }, [])

  const loadBible = useCallback(async () => {
    try {
      const res = await rpc.call<{ bible?: BibleResponseShape }>(BIBLE_GET, {})
      if (res?.ok) {
        const payload = (res.data as { bible?: BibleResponseShape } | undefined)?.bible ?? (res.data as BibleResponseShape | undefined)
        if (payload && typeof payload === 'object' && ('visualGrammar' in payload || 'revision' in payload)) {
          applyBibleData(payload)
        }
      }
    } catch {
      // Gracefully tolerate older/mock hosts without project.bible.get.
    }
  }, [rpc, applyBibleData])

  const loadEikona = useCallback(async () => {
    const seq = ++loadSeqRef.current
    const [res, sbRes] = await Promise.all([
      rpc.call<{ elements: MuweaveElementSummaryV1[]; projectId?: string; revision?: number }>('bundle.elements.list', {
        domain: 'eikona',
      }),
      rpc.call<{ elements: MuweaveElementSummaryV1[] }>('bundle.elements.list', { kind: 'drama.storyboard_table' }),
    ])
    await loadBible()
    if (seq !== loadSeqRef.current) return

    if (res.ok && Array.isArray(res.data?.elements)) {
      setElements(res.data.elements)
      setBundleMeta({
        ...(typeof res.data.projectId === 'string' ? { projectId: res.data.projectId } : {}),
        ...(typeof res.data.revision === 'number' ? { revision: res.data.revision } : {}),
      })
      const detailMap = await fetchElementsInBatches(rpc, res.data.elements, DETAIL_FETCH_BATCH_SIZE)
      if (seq !== loadSeqRef.current) return
      setDetails(detailMap)
    }

    if (sbRes.ok && Array.isArray(sbRes.data?.elements)) {
      const sbDetails = await fetchElementsInBatches(rpc, sbRes.data.elements, 8)
      if (seq !== loadSeqRef.current) return
      const opts: ShotOption[] = []
      const seen = new Set<string>()
      for (const sb of sbRes.data.elements) {
        const element = sbDetails[sb.elementId]
        if (!element) continue
        const rows = ((element.payload ?? {}) as { rows?: Array<{ shotRef?: string; sceneRef?: string; order?: number }> }).rows ?? []
        for (const row of rows) {
          if (typeof row.shotRef === 'string' && row.shotRef && !seen.has(row.shotRef)) {
            seen.add(row.shotRef)
            opts.push({
              shotRef: row.shotRef,
              sceneRef: typeof row.sceneRef === 'string' ? row.sceneRef : '',
              order: typeof row.order === 'number' ? row.order : opts.length + 1,
              episodeRef: sb.sourceRef,
            })
          }
        }
      }
      setShotOptions(opts)
    }
  }, [rpc, loadBible])

  useEffect(() => {
    void loadEikona()
  }, [loadEikona])

  const candidateGroups = useMemo(() => elements.filter((e) => e.kind === 'eikona.candidate_group'), [elements])
  const masterBindings = useMemo(
    () => elements.filter((e) => e.kind === 'eikona.master_binding' || e.kind === 'eikona.handoff'),
    [elements],
  )
  const scoreCards = useMemo(() => elements.filter((e) => e.kind === 'eikona.assessment_card'), [elements])
  const groupStatuses = useMemo(
    () => Array.from(new Set(candidateGroups.map((g) => g.status).filter((s): s is string => Boolean(s)))),
    [candidateGroups],
  )

  const allSpatialItems = useMemo<SpatialCanvasItem<EikonaCardData>[]>(() => {
    const out: SpatialCanvasItem<EikonaCardData>[] = []
    for (const group of candidateGroups) {
      const full = details[group.elementId]
      const payload = (full?.payload ?? {}) as { runId?: string; candidates?: CandidateItem[] }
      const runId = payload.runId ?? group.elementId
      const cands = Array.isArray(payload.candidates) ? payload.candidates : []
      const blobs = full?.mediaBlobs ?? group.mediaBlobs ?? []
      const blobByDigest = new Map<string, MuweaveMediaBlobRefV1>()
      for (const b of blobs) {
        if (b.blobDigest) blobByDigest.set(b.blobDigest.toLowerCase(), b)
      }
      cands.forEach((cand, idx) => {
        const rawDigest = cand.sha256 || cand.blobDigest
        const matchedBlob =
          (rawDigest ? blobByDigest.get(rawDigest.toLowerCase()) : undefined) ??
          (blobs.length === cands.length ? blobs[idx] : undefined)
        const digest = rawDigest || matchedBlob?.blobDigest
        const mimeType = cand.mimeType || cand.mime || matchedBlob?.mimeType || 'image/png'
        const width = cand.width ?? matchedBlob?.width
        const height = cand.height ?? matchedBlob?.height
        const aspectRatio =
          typeof width === 'number' && width > 0 && typeof height === 'number' && height > 0
            ? width / height
            : typeof matchedBlob?.aspectRatio === 'number' && matchedBlob.aspectRatio > 0
              ? matchedBlob.aspectRatio
              : 3 / 4
        const cardId = `${group.elementId}::${cand.artifactId}`
        const promptDisplay = cand.promptExcerpt ?? cand.promptSummary ?? ''
        const agentRef = buildCandidateAgentRef(group, runId, cand, digest, width, height)
        const subtitleParts = [
          cand.modelRef ? cand.modelRef.split('/').pop() : '',
          width && height ? `${Math.round(width)}×${Math.round(height)}` : '',
          cand.role ?? '',
          group.title,
        ].filter(Boolean)
        const badgeTone: MuweaveTone | undefined =
          typeof cand.overallScore === 'number' ? scoreTone(scorePercent(cand.overallScore)) : undefined

        out.push({
          id: cardId,
          title: cand.artifactId,
          subtitle: subtitleParts.join(' · '),
          aspectRatio,
          ...(digest ? { sha256: digest } : {}),
          mimeType,
          ...(matchedBlob?.dominantTone ? { dominantTone: matchedBlob.dominantTone } : {}),
          ...(idx === 0 && cands.length > 1 ? { stackCount: cands.length } : {}),
          ...(badgeTone ? { badgeTone, badgeLabel: `${t('overallScore')}: ${cand.overallScore}` } : {}),
          agentRef,
          data: {
            cardId,
            group,
            runId,
            cand,
            digest,
            mimeType,
            width,
            height,
            promptDisplay,
          },
        })
      })
    }
    return out
  }, [candidateGroups, details, t])

  const filteredSpatialItems = useMemo(() => {
    const q = galleryQuery.trim().toLowerCase()
    return allSpatialItems.filter((item) => {
      if (galleryStatus !== 'all' && item.data.group.status !== galleryStatus) return false
      if (!q) return true
      const { group, cand, promptDisplay } = item.data
      return `${group.title} ${cand.artifactId} ${cand.handle ?? ''} ${promptDisplay} ${cand.role ?? ''}`
        .toLowerCase()
        .includes(q)
    })
  }, [allSpatialItems, galleryQuery, galleryStatus])

  const spatialItemById = useMemo(() => {
    const map = new Map<string, SpatialCanvasItem<EikonaCardData>>()
    for (const it of allSpatialItems) map.set(it.id, it)
    return map
  }, [allSpatialItems])

  // Consume reverse @ focus from Floating Agent or Workbench "Locate on Canvas"
  useEffect(() => {
    if (!pendingFocus) return
    if (pendingFocus.nonce === handledFocusNonceRef.current) return
    if (pendingFocus.roomId && pendingFocus.roomId !== VAULT_PANEL_ID) return
    if (allSpatialItems.length === 0) return

    let targetElementId = pendingFocus.elementId
    let targetSubRef = pendingFocus.subRef
    if (!targetSubRef && targetElementId.includes(':')) {
      const colonIdx = targetElementId.indexOf(':')
      const maybeEl = targetElementId.slice(0, colonIdx)
      const maybeSub = targetElementId.slice(colonIdx + 1)
      if (allSpatialItems.some((it) => it.data.group.elementId === maybeEl)) {
        targetElementId = maybeEl
        targetSubRef = maybeSub
      }
    }

    const matched =
      (targetSubRef
        ? allSpatialItems.find(
            (it) =>
              it.data.group.elementId === targetElementId &&
              (it.data.cand.artifactId === targetSubRef || it.data.cand.handle === targetSubRef),
          )
        : undefined) ??
      allSpatialItems.find((it) => it.data.group.elementId === targetElementId) ??
      (targetSubRef
        ? allSpatialItems.find((it) => it.data.cand.artifactId === targetSubRef || it.data.cand.handle === targetSubRef)
        : undefined)

    if (!matched) return

    handledFocusNonceRef.current = pendingFocus.nonce
    const visibleIdx = filteredSpatialItems.findIndex((it) => it.id === matched.id)
    if (visibleIdx === -1) {
      setGalleryQuery('')
      setGalleryStatus('all')
    }
    if (galleryLayoutMode === 'waterfall') {
      const targetIdx = allSpatialItems.findIndex((it) => it.id === matched.id)
      if (targetIdx >= WATERFALL_INITIAL_WINDOW) {
        setWaterfallShowAll(true)
      }
    }
    setSelectedIds(new Set([matched.id]))
    setFocusedCardId(undefined)
    queueMicrotask(() => {
      if (mountedRef.current) setFocusedCardId(matched.id)
    })
    consumePendingFocusRef(pendingFocus.nonce)
  }, [allSpatialItems, filteredSpatialItems, galleryLayoutMode, pendingFocus])

  const canvasItems = useMemo(() => {
    if (galleryLayoutMode === 'infinite' || waterfallShowAll || filteredSpatialItems.length <= WATERFALL_INITIAL_WINDOW) {
      return filteredSpatialItems
    }
    return filteredSpatialItems.slice(0, WATERFALL_INITIAL_WINDOW)
  }, [filteredSpatialItems, galleryLayoutMode, waterfallShowAll])

  const compareItems = useMemo(
    () =>
      compareCardIds
        .map((id) => spatialItemById.get(id))
        .filter((item): item is SpatialCanvasItem<EikonaCardData> => Boolean(item)),
    [compareCardIds, spatialItemById],
  )

  const dropTargets = useMemo<SpatialBindDropTarget[]>(() => {
    const targets: SpatialBindDropTarget[] = []
    bibleAnchors.forEach((anchor, idx) => {
      const cleanName = anchor.name.trim()
      if (!cleanName) return
      targets.push({
        id: `char-anchor:${idx}`,
        group: 'character',
        label: cleanName,
        subtitle: anchor.wardrobe.trim() || t('targetCharacterMaster'),
        acceptRoles: ['character'],
      })
    })
    targets.push({
      id: 'master:character',
      group: 'character',
      label: t('targetCharacterMaster'),
      acceptRoles: ['character'],
    })
    targets.push({
      id: 'master:scene',
      group: 'scene',
      label: t('targetSceneMaster'),
      acceptRoles: ['scene'],
    })
    for (const opt of shotOptions.slice(0, 8)) {
      targets.push({
        id: `shot:${opt.shotRef}`,
        group: 'shot',
        label: opt.shotRef,
        subtitle: opt.sceneRef || opt.episodeRef,
        acceptRoles: ['reference', 'keyframe'],
      })
    }
    targets.push({
      id: 'tray:compare',
      group: 'compare',
      label: t('targetCompareTray'),
      subtitle: '2-up / 4-up',
      maxItems: 4,
    })
    targets.push({
      id: 'tray:agent',
      group: 'agent',
      label: t('targetAgentTray'),
      subtitle: '@',
    })
    return targets
  }, [bibleAnchors, shotOptions, t])

  const runControlledDecision = async (runId: string, artifactId: string, decision: 'accept' | 'reject') => {
    const idem = `eikona-${decision}-${runId}-${artifactId}`
    const res = await rpc.call('eikona.feedback.decide', {
      runId,
      artifactId,
      decision,
      reason: decision === 'accept' ? 'composition' : 'artifact_quality',
      idempotencyKey: idem,
    })
    const verb = decision === 'accept' ? t('acceptCandidate') : t('rejectCandidate')
    setNotice(
      res.ok
        ? { tone: 'ok', text: `${artifactId} · ${verb} · ${t('decisionDone')}` }
        : { tone: 'bad', text: `${res.error.code}: ${res.error.message}` },
    )
    await loadEikona()
  }

  const runControlledHandoff = async (
    handle: string,
    kind: 'bind' | 'handoff',
    role: 'character' | 'scene' = 'character',
    targetLabel?: string,
  ): Promise<boolean> => {
    const action = kind === 'bind' ? 'eikona.asset.bind' : 'eikona.asset.handoff'
    const idempotencyKey =
      role === 'character' ? `eikona-${kind}-${handle}` : `eikona-${kind}-${role}-${handle}`
    const res = await rpc.call(action, {
      handle,
      role,
      idempotencyKey,
    })
    const verb =
      kind === 'bind'
        ? targetLabel
          ? `${t('bindMaster')} (${targetLabel})`
          : role === 'scene'
            ? t('bindSceneMaster')
            : t('bindMaster')
        : t('handoffAsset')
    setNotice(
      res.ok
        ? { tone: 'ok', text: `${handle} · ${verb} · ${t('handoffDone')}` }
        : { tone: 'bad', text: `${res.error.code}: ${res.error.message}` },
    )
    if (res.ok) {
      await loadEikona()
    }
    return res.ok
  }

  const handleSpecCheck = async () => {
    const res = await rpc.call<{ normalized: { model: string; size: string; quality: string; channel: string } }>(
      'eikona.spec.validate',
      { model: specModel, size: specSize, quality: specQuality, aspect: '9:16', channel: 'noemi' },
    )
    if (res.ok) {
      const n = res.data.normalized
      setSpecResult(
        `✓ ${t('specValidMsg')} → eikona generate --use-channel ${n.channel} --model ${n.model} --size ${n.size} --aspect 9:16 --quality ${n.quality} --agent`,
      )
    } else {
      setSpecResult(`✕ [${res.error.code}] ${res.error.message}`)
    }
  }

  const linkItemsToShot = async (
    itemsToLink: readonly SpatialCanvasItem<EikonaCardData>[],
    shotRef: string,
    roleOverride?: 'keyframe' | 'reference',
  ) => {
    if (!shotRef || itemsToLink.length === 0) return
    const opt = shotOptions.find((s) => s.shotRef === shotRef)
    const firstCard = itemsToLink[0]!
    setBindingCandId(firstCard.data.cand.artifactId)
    let linkedCount = 0
    let lastArtifactId = firstCard.data.cand.artifactId
    let lastRole: 'keyframe' | 'reference' = roleOverride ?? (itemsToLink.length > 1 ? 'reference' : 'keyframe')

    try {
      for (const item of itemsToLink) {
        const { group, cand, digest } = item.data
        const effectiveRole: 'keyframe' | 'reference' =
          roleOverride ?? (itemsToLink.length > 1 ? 'reference' : bindTargetByCand[cand.artifactId]?.role ?? 'keyframe')
        const hasFullSha = Boolean(digest && SHA256_FULL_RE.test(digest))
        const res = await rpc.call<{ ok: true }>('shot.media.link', {
          shotRef,
          ...(opt?.sceneRef ? { sceneRef: opt.sceneRef } : {}),
          ...(opt?.episodeRef ? { episodeRef: opt.episodeRef } : {}),
          role: effectiveRole,
          ...(hasFullSha ? { sha256: digest } : { elementId: group.elementId }),
          artifactId: cand.artifactId,
        })
        if (!res.ok) {
          setNotice({ tone: 'bad', text: `${res.error.code}: ${res.error.message}` })
          return
        }
        linkedCount += 1
        lastArtifactId = cand.artifactId
        lastRole = effectiveRole
      }
      setLastBoundShot({ shotRef, artifactId: lastArtifactId, role: lastRole, count: linkedCount })
      setNotice({
        tone: 'ok',
        text:
          linkedCount > 1
            ? `${linkedCount} ${t('candidateCount')} → ${shotRef} (${lastRole}) · ${t('boundToShotDone')}`
            : `${lastArtifactId} → ${shotRef} (${lastRole}) · ${t('boundToShotDone')}`,
      })
    } finally {
      setBindingCandId(null)
    }
  }

  const handleBindToShot = async (item: SpatialCanvasItem<EikonaCardData>) => {
    const choice = bindTargetByCand[item.data.cand.artifactId] ?? {
      shotRef: shotOptions[0]?.shotRef ?? '',
      role: 'keyframe' as const,
    }
    if (!choice.shotRef) return
    await linkItemsToShot([item], choice.shotRef, choice.role)
  }

  const handleDropBind = async (
    droppedItems: readonly SpatialCanvasItem<EikonaCardData>[],
    target: SpatialBindDropTarget,
    role?: string,
  ) => {
    if (droppedItems.length === 0) return

    if (target.group === 'character' || target.group === 'scene') {
      const bindRole: 'character' | 'scene' = target.group === 'scene' ? 'scene' : 'character'
      const missingHandleIds: string[] = []
      const boundHandles: string[] = []
      for (const item of droppedItems) {
        const handle = item.data.cand.handle?.trim()
        if (!handle) {
          missingHandleIds.push(item.data.cand.artifactId)
          continue
        }
        const ok = await runControlledHandoff(handle, 'bind', bindRole, target.label)
        if (ok) boundHandles.push(handle)
      }
      if (missingHandleIds.length > 0 && boundHandles.length === 0) {
        setNotice({
          tone: 'warn',
          text: `${missingHandleIds.join(', ')} ${t('missingHandleBindWarn')}`,
        })
      } else if (missingHandleIds.length > 0 && boundHandles.length > 0) {
        setNotice({
          tone: 'warn',
          text: `${boundHandles.join(', ')} · ${t('handoffDone')}；${missingHandleIds.join(', ')} ${t('missingHandleBindWarn')}`,
        })
      }
      return
    }

    if (target.group === 'shot') {
      const shotRef = target.id.startsWith('shot:') ? target.id.slice(5) : target.label
      const explicitRole =
        droppedItems.length > 1
          ? 'reference'
          : role === 'keyframe'
            ? 'keyframe'
            : bindTargetByCand[droppedItems[0]!.data.cand.artifactId]?.role ?? 'keyframe'
      await linkItemsToShot(droppedItems, shotRef, explicitRole)
    }
  }

  const openMultiCompare = (picked: readonly SpatialCanvasItem<EikonaCardData>[], desiredCols?: 2 | 4) => {
    if (picked.length === 0) return
    const targetMax = desiredCols ?? (picked.length <= 2 ? 2 : 4)
    const ids: string[] = []
    const seen = new Set<string>()
    for (const item of picked) {
      if (ids.length >= targetMax) break
      if (!seen.has(item.id)) {
        seen.add(item.id)
        ids.push(item.id)
      }
    }
    // Only auto-pad with selected/sibling cards when promoting a single card (e.g. from Hero Zoom)
    if (picked.length === 1) {
      for (const id of selectedIds) {
        if (ids.length >= targetMax) break
        if (!seen.has(id) && spatialItemById.has(id)) {
          seen.add(id)
          ids.push(id)
        }
      }
      if (ids.length < Math.min(targetMax, filteredSpatialItems.length)) {
        const lead = picked[0]!
        const sameGroupSiblings = filteredSpatialItems.filter(
          (it) => it.data.group.elementId === lead.data.group.elementId && !seen.has(it.id),
        )
        for (const sib of sameGroupSiblings) {
          if (ids.length >= targetMax) break
          seen.add(sib.id)
          ids.push(sib.id)
        }
        for (const other of filteredSpatialItems) {
          if (ids.length >= targetMax) break
          if (!seen.has(other.id)) {
            seen.add(other.id)
            ids.push(other.id)
          }
        }
      }
    }
    setCompareCols(desiredCols ?? (ids.length <= 2 ? 2 : 4))
    setCompareCardIds(ids.slice(0, 4))
  }

  const copyRefsWithFeedback = async (
    refs: readonly MuweaveAgentRefV1[],
    mode: 'structured' | 'uri_only' = 'structured',
  ) => {
    setCopyFallbackText(null)
    const res = await copyAgentLinks(refs, {
      mode,
      ...(bundleMeta.projectId ? { projectId: bundleMeta.projectId } : {}),
      ...(bundleMeta.revision !== undefined ? { revision: bundleMeta.revision } : {}),
    })
    if (!res.ok) {
      setNotice({ tone: 'bad', text: `${t('copyGuardBlocked')}: ${res.reason}` })
      return
    }
    if (res.fallbackRequired) {
      setCopyFallbackText(res.text)
      setNotice({ tone: 'warn', text: t('copyFallbackHint') })
      return
    }
    setNotice({
      tone: 'ok',
      text: `${t('copiedAgentLink')} (${res.includedCount})`,
    })
  }

  const stageRefsWithFeedback = (refs: readonly MuweaveAgentRefV1[]) => {
    const staged = stageAgentRefsToFloatingAgent(refs, { lang: lang === 'en' ? 'en' : 'zh' })
    setNotice({
      tone: 'ok',
      text: `${t('stagedToAgent')} (${staged.stagedCount})`,
    })
  }

  const firstGroup = candidateGroups[0]
  const candidateTotal = allSpatialItems.length

  const buildPinCompareNode = (item: SpatialCanvasItem<EikonaCardData>) => {
    const { cand, digest, promptDisplay } = item.data
    return (
      <div className="mw-stack" data-gap="sm">
        <CandidateMediaPreview rpc={rpc} sha256={digest} alt={cand.artifactId} t={t} />
        <strong className="mw-dsh-code">{cand.artifactId}</strong>
        {promptDisplay ? <p className="mw-dsh-muted">{promptDisplay}</p> : null}
        {cand.uri ? <span className="mw-dsh-code">{cand.uri}</span> : null}
        <div className="mw-row" data-gap="xs">
          <button
            type="button"
            className="mw-dsh-btn"
            data-size="sm"
            data-variant="quiet"
            onClick={() => void copyRefsWithFeedback([item.agentRef], 'structured')}
          >
            <Icon name="copy" />
            <span>{t('copyAgentLink')}</span>
          </button>
          <button
            type="button"
            className="mw-dsh-btn"
            data-size="sm"
            data-variant="ghost"
            onClick={() => stageRefsWithFeedback([item.agentRef])}
          >
            <Icon name="at" />
            <span>{t('stageToAgent')}</span>
          </button>
        </div>
      </div>
    )
  }

  const stageTabs: CreatorStageTabSpec[] = [
        {
          id: 'gallery',
          label: () => t('tabGallery'),
          render: ({ onPinCompare }) => {
            if (candidateGroups.length === 0) {
              return (
                <>
                  <GalleryTabPresence onActiveChange={setGalleryTabActive} />
                  <EmptyState icon="image">{coreT('emptyElements')}</EmptyState>
                </>
              )
            }

            const renderCardOverlay = (
              item: SpatialCanvasItem<EikonaCardData>,
              _ctx: { selected: boolean; density: DensityGeometry },
            ) => {
              const { runId, cand, width, height, promptDisplay } = item.data
              const metaLine = [
                cand.modelRef ? cand.modelRef.split('/').pop() : '',
                width && height ? `${Math.round(width)}×${Math.round(height)}` : '',
                cand.role ?? '',
              ]
                .filter(Boolean)
                .join(' · ')

              if (galleryLayoutMode === 'infinite') {
                return (
                  <div className="mw-spread">
                    <span className="mw-dsh-muted">{metaLine || item.data.group.title}</span>
                    {typeof cand.overallScore === 'number' ? (
                      <span className="mw-chip" data-mono="true">
                        {Number.isInteger(cand.overallScore) ? cand.overallScore : cand.overallScore.toFixed(1)}
                      </span>
                    ) : null}
                  </div>
                )
              }

              const bindChoice = bindTargetByCand[cand.artifactId] ?? {
                shotRef: shotOptions[0]?.shotRef ?? '',
                role: 'keyframe' as const,
              }

              return (
                <div
                  className="mw-stack"
                  data-gap="xs"
                  onClick={stopEvent}
                  onPointerDown={stopEvent}
                  onDoubleClick={stopEvent}
                  onKeyDown={stopEvent}
                >
                  {metaLine ? <span className="mw-dsh-muted">{metaLine}</span> : null}
                  {promptDisplay ? (
                    <span className="mw-dsh-muted mw-clamp-2" title={promptDisplay}>
                      {promptDisplay}
                    </span>
                  ) : null}
                  {typeof cand.overallScore === 'number' ? (
                    <ScoreMeter label={t('overallScore')} value={cand.overallScore} />
                  ) : null}
                  <div className="ek-cand-actions">
                    <PillButton
                      variant="primary"
                      icon="check"
                      onClick={() => void runControlledDecision(runId, cand.artifactId, 'accept')}
                    >
                      {t('acceptCandidate')}
                    </PillButton>
                    <PillButton onClick={() => void runControlledDecision(runId, cand.artifactId, 'reject')}>
                      {t('rejectCandidate')}
                    </PillButton>
                    {cand.handle ? (
                      <>
                        <IconButton
                          icon="star"
                          size="sm"
                          label={t('bindMaster')}
                          onClick={() => void runControlledHandoff(cand.handle!, 'bind', 'character')}
                        />
                        <IconButton
                          icon="handoff"
                          size="sm"
                          label={t('handoffAsset')}
                          onClick={() => void runControlledHandoff(cand.handle!, 'handoff', 'character')}
                        />
                      </>
                    ) : null}
                    <IconButton
                      icon="pin"
                      size="sm"
                      label={coreT('openCompareB')}
                      onClick={() => onPinCompare(buildPinCompareNode(item))}
                    />
                    <IconButton
                      icon="copy"
                      size="sm"
                      label={t('copyAgentLink')}
                      onClick={() => void copyRefsWithFeedback([item.agentRef], 'structured')}
                    />
                    <IconButton
                      icon="at"
                      size="sm"
                      label={coreT('insertRefChip')}
                      onClick={() => stageRefsWithFeedback([item.agentRef])}
                    />
                  </div>
                  {shotOptions.length > 0 ? (
                    <div className="ek-bind-shot" data-eikona-bind-shot={cand.artifactId}>
                      <select
                        className="mw-input"
                        aria-label={`${t('bindShotSelect')} (${cand.artifactId})`}
                        data-bind-shot-select={cand.artifactId}
                        value={bindChoice.shotRef}
                        onChange={(ev) =>
                          setBindTargetByCand((prev) => ({
                            ...prev,
                            [cand.artifactId]: { ...bindChoice, shotRef: ev.target.value },
                          }))
                        }
                      >
                        {shotOptions.map((opt) => (
                          <option key={opt.shotRef} value={opt.shotRef}>
                            {opt.shotRef}
                            {opt.sceneRef ? ` · ${opt.sceneRef}` : ''}
                          </option>
                        ))}
                      </select>
                      <select
                        className="mw-input"
                        aria-label={`${t('bindRoleSelect')} (${cand.artifactId})`}
                        data-bind-role-select={cand.artifactId}
                        value={bindChoice.role}
                        onChange={(ev) =>
                          setBindTargetByCand((prev) => ({
                            ...prev,
                            [cand.artifactId]: {
                              ...bindChoice,
                              role: ev.target.value === 'reference' ? 'reference' : 'keyframe',
                            },
                          }))
                        }
                      >
                        <option value="keyframe">{t('roleKeyframe')}</option>
                        <option value="reference">{t('roleReference')}</option>
                      </select>
                      <button
                        type="button"
                        className="mw-dsh-btn"
                        data-size="sm"
                        data-variant="quiet"
                        data-bind-shot-submit={cand.artifactId}
                        disabled={bindingCandId === cand.artifactId || !bindChoice.shotRef}
                        onClick={() => void handleBindToShot(item)}
                      >
                        {t('bindToShot')}
                      </button>
                    </div>
                  ) : null}
                </div>
              )
            }

            const renderHeroDetail = (item: SpatialCanvasItem<EikonaCardData>, ctx: SpatialHeroDetailContext) => {
              const { group, runId, cand, width, height, promptDisplay } = item.data
              const spec = evaluateCandidateSpec(cand, width, height, t)
              const bindChoice = bindTargetByCand[cand.artifactId] ?? {
                shotRef: shotOptions[0]?.shotRef ?? '',
                role: 'keyframe' as const,
              }
              return (
                <div className="mw-stack" data-gap="md" data-eikona-hero-detail={cand.artifactId}>
                  <div className="mw-row" data-gap="xs">
                    <span className="mw-chip" data-mono="true" data-hero-dimensions={spec.sizeLabel}>
                      {spec.sizeLabel}
                    </span>
                    <span className="mw-chip" data-mono="true">
                      {spec.modelShort}
                    </span>
                    <span className="mw-status" data-tone={spec.tone} data-hero-spec-status={spec.tone}>
                      <span className="mw-dot" />
                      {spec.message}
                    </span>
                    <StatusTag status={group.status} lang={lang} />
                  </div>

                  {promptDisplay ? <p className="mw-dsh-muted">{promptDisplay}</p> : null}

                  {typeof cand.overallScore === 'number' ? (
                    <ScoreMeter label={t('overallScore')} value={cand.overallScore} />
                  ) : null}

                  <div className="ek-cand-actions">
                    <button
                      type="button"
                      className="mw-dsh-btn"
                      data-variant="primary"
                      data-size="sm"
                      data-hero-accept="true"
                      onClick={() => void runControlledDecision(runId, cand.artifactId, 'accept')}
                    >
                      <Icon name="check" />
                      <span>{t('acceptCandidate')}</span>
                    </button>
                    <button
                      type="button"
                      className="mw-dsh-btn"
                      data-size="sm"
                      data-hero-reject="true"
                      onClick={() => void runControlledDecision(runId, cand.artifactId, 'reject')}
                    >
                      <span>{t('rejectCandidate')}</span>
                    </button>
                  </div>

                  <div className="mw-row" data-gap="xs">
                    <button
                      type="button"
                      className="mw-dsh-btn"
                      data-variant="quiet"
                      data-size="sm"
                      data-hero-bind-master="character"
                      onClick={() => {
                        if (!cand.handle) {
                          setNotice({ tone: 'warn', text: `${cand.artifactId} ${t('missingHandleBindWarn')}` })
                          return
                        }
                        void runControlledHandoff(cand.handle, 'bind', 'character')
                      }}
                    >
                      <Icon name="star" />
                      <span>{t('bindMaster')}</span>
                    </button>
                    <button
                      type="button"
                      className="mw-dsh-btn"
                      data-variant="ghost"
                      data-size="sm"
                      data-hero-bind-master="scene"
                      onClick={() => {
                        if (!cand.handle) {
                          setNotice({ tone: 'warn', text: `${cand.artifactId} ${t('missingHandleBindWarn')}` })
                          return
                        }
                        void runControlledHandoff(cand.handle, 'bind', 'scene')
                      }}
                    >
                      <Icon name="image" />
                      <span>{t('bindSceneMaster')}</span>
                    </button>
                    {cand.handle ? (
                      <button
                        type="button"
                        className="mw-dsh-btn"
                        data-variant="ghost"
                        data-size="sm"
                        data-hero-handoff="true"
                        onClick={() => void runControlledHandoff(cand.handle!, 'handoff', 'character')}
                      >
                        <Icon name="handoff" />
                        <span>{t('handoffAsset')}</span>
                      </button>
                    ) : null}
                  </div>

                  {shotOptions.length > 0 ? (
                    <div className="ek-bind-shot" data-hero-bind-shot="true">
                      <select
                        className="mw-input"
                        aria-label={`${t('bindShotSelect')} (${cand.artifactId})`}
                        value={bindChoice.shotRef}
                        onChange={(ev) =>
                          setBindTargetByCand((prev) => ({
                            ...prev,
                            [cand.artifactId]: { ...bindChoice, shotRef: ev.target.value },
                          }))
                        }
                      >
                        {shotOptions.map((opt) => (
                          <option key={opt.shotRef} value={opt.shotRef}>
                            {opt.shotRef}
                            {opt.sceneRef ? ` · ${opt.sceneRef}` : ''}
                          </option>
                        ))}
                      </select>
                      <select
                        className="mw-input"
                        aria-label={`${t('bindRoleSelect')} (${cand.artifactId})`}
                        value={bindChoice.role}
                        onChange={(ev) =>
                          setBindTargetByCand((prev) => ({
                            ...prev,
                            [cand.artifactId]: {
                              ...bindChoice,
                              role: ev.target.value === 'reference' ? 'reference' : 'keyframe',
                            },
                          }))
                        }
                      >
                        <option value="keyframe">{t('roleKeyframe')}</option>
                        <option value="reference">{t('roleReference')}</option>
                      </select>
                      <button
                        type="button"
                        className="mw-dsh-btn"
                        data-size="sm"
                        data-variant="quiet"
                        data-hero-bind-shot-submit="true"
                        disabled={bindingCandId === cand.artifactId || !bindChoice.shotRef}
                        onClick={() => void handleBindToShot(item)}
                      >
                        {t('bindToShot')}
                      </button>
                    </div>
                  ) : null}

                  <div className="mw-row" data-gap="xs">
                    <button
                      type="button"
                      className="mw-dsh-btn"
                      data-size="sm"
                      data-variant="quiet"
                      data-hero-promote-compare="2"
                      onClick={() => {
                        openMultiCompare([item], 2)
                        ctx.close()
                      }}
                    >
                      <Icon name="splitH" />
                      <span>{t('promoteCompare2')}</span>
                    </button>
                    <button
                      type="button"
                      className="mw-dsh-btn"
                      data-size="sm"
                      data-variant="ghost"
                      data-hero-promote-compare="4"
                      onClick={() => {
                        openMultiCompare([item], 4)
                        ctx.close()
                      }}
                    >
                      <Icon name="splitV" />
                      <span>{t('promoteCompare4')}</span>
                    </button>
                    <button
                      type="button"
                      className="mw-dsh-btn"
                      data-size="sm"
                      data-variant="ghost"
                      data-hero-pin-compare="true"
                      onClick={() => {
                        onPinCompare(buildPinCompareNode(item))
                        ctx.close()
                      }}
                    >
                      <Icon name="pin" />
                      <span>{coreT('openCompareB')}</span>
                    </button>
                  </div>

                  <div className="mw-row" data-gap="xs">
                    <button
                      type="button"
                      className="mw-dsh-btn"
                      data-size="sm"
                      data-hero-copy-agent-link="structured"
                      onClick={() => {
                        void copyAgentLinks([item.agentRef], {
                          mode: 'structured',
                          ...(bundleMeta.projectId ? { projectId: bundleMeta.projectId } : {}),
                          ...(bundleMeta.revision !== undefined ? { revision: bundleMeta.revision } : {}),
                        }).then((res) => {
                          if (!res.ok) {
                            setHeroCopyStatus({ tone: 'bad', text: `${t('copyGuardBlocked')}: ${res.reason}` })
                          } else if (res.fallbackRequired) {
                            setHeroCopyStatus({ tone: 'warn', text: t('copyFallbackHint'), fallbackText: res.text })
                          } else {
                            setHeroCopyStatus({ tone: 'ok', text: `${t('copiedAgentLink')} (${res.includedCount})` })
                          }
                        })
                      }}
                    >
                      <Icon name="copy" />
                      <span>{t('copyAgentLink')}</span>
                    </button>
                    <button
                      type="button"
                      className="mw-dsh-btn"
                      data-variant="ghost"
                      data-size="sm"
                      data-hero-copy-agent-link="uri_only"
                      onClick={() => {
                        void copyAgentLinks([item.agentRef], {
                          mode: 'uri_only',
                          ...(bundleMeta.projectId ? { projectId: bundleMeta.projectId } : {}),
                          ...(bundleMeta.revision !== undefined ? { revision: bundleMeta.revision } : {}),
                        }).then((res) => {
                          if (!res.ok) {
                            setHeroCopyStatus({ tone: 'bad', text: `${t('copyGuardBlocked')}: ${res.reason}` })
                          } else if (res.fallbackRequired) {
                            setHeroCopyStatus({ tone: 'warn', text: t('copyFallbackHint'), fallbackText: res.text })
                          } else {
                            setHeroCopyStatus({ tone: 'ok', text: `${t('copiedAgentLink')} (${res.includedCount})` })
                          }
                        })
                      }}
                    >
                      <Icon name="link" />
                      <span>{t('copyAgentUri')}</span>
                    </button>
                    <button
                      type="button"
                      className="mw-dsh-btn"
                      data-variant="ghost"
                      data-size="sm"
                      data-hero-stage-agent="true"
                      onClick={() => {
                        ctx.stageToAgent()
                        setHeroCopyStatus({ tone: 'ok', text: t('stagedToAgent') })
                      }}
                    >
                      <Icon name="at" />
                      <span>{t('stageToAgent')}</span>
                    </button>
                  </div>

                  {heroCopyStatus ? (
                    <div className="mw-stack" data-gap="xs" data-hero-copy-status={heroCopyStatus.tone}>
                      <span className="mw-status" data-tone={heroCopyStatus.tone} role="status">
                        <span className="mw-dot" />
                        {heroCopyStatus.text}
                      </span>
                      {heroCopyStatus.fallbackText ? (
                        <textarea
                          className="mw-sc-copy-textarea"
                          data-hero-copy-fallback="true"
                          readOnly
                          rows={3}
                          value={heroCopyStatus.fallbackText}
                          aria-label={t('copyAgentLink')}
                          onFocus={(ev) => ev.currentTarget.select()}
                        />
                      ) : null}
                    </div>
                  ) : null}
                </div>
              )
            }

            const filterControls = (
              <div className="mw-row" data-gap="xs" data-eikona-gallery-filter="true">
                <input
                  type="search"
                  className="mw-input"
                  aria-label={t('gallerySearchPlaceholder')}
                  placeholder={t('gallerySearchPlaceholder')}
                  data-eikona-search="true"
                  value={galleryQuery}
                  onChange={(ev) => setGalleryQuery(ev.target.value)}
                />
                <select
                  className="mw-input"
                  aria-label={t('galleryFilterAll')}
                  data-eikona-status-filter="true"
                  value={galleryStatus}
                  onChange={(ev) => setGalleryStatus(ev.target.value)}
                >
                  <option value="all">{t('galleryFilterAll')}</option>
                  {groupStatuses.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
                <span className="mw-chip" data-mono="true" data-eikona-candidate-total={filteredSpatialItems.length}>
                  {`${filteredSpatialItems.length} ${t('candidateCount')}`}
                </span>
              </div>
            )

            const waterfallEffectiveCols = zoomed ? 2 : gridCols

            return (
              <div
                className={galleryLayoutMode === 'infinite' ? 'mw-sc-root' : 'mw-stack'}
                data-gap={galleryLayoutMode === 'infinite' ? undefined : 'md'}
                data-eikona-compare-grid={String(gridCols)}
                data-eikona-gallery-mode={galleryLayoutMode}
              >
                <GalleryTabPresence onActiveChange={setGalleryTabActive} />
                {lastBoundShot ? (
                  <div className="mw-dsh-card mw-spread" data-flat="true" data-eikona-bind-receipt="true" role="status">
                    <span className="mw-dsh-muted">
                      {lastBoundShot.count && lastBoundShot.count > 1
                        ? `${lastBoundShot.count} ${t('candidateCount')} (${lastBoundShot.artifactId})`
                        : lastBoundShot.artifactId}{' '}
                      → <code className="mw-dsh-code">{lastBoundShot.shotRef}</code> ({lastBoundShot.role}) ·{' '}
                      {t('boundToShotDone')}
                    </span>
                    <button
                      type="button"
                      className="mw-dsh-btn"
                      data-size="sm"
                      data-variant="primary"
                      data-eikona-goto-drama="true"
                      onClick={() => navigateToTheaterRoom('muweave-drama')}
                    >
                      {t('openInDrama')}
                    </button>
                  </div>
                ) : null}

                {copyFallbackText ? (
                  <div className="mw-sc-copy-feedback" data-copy-kind="fallback" role="dialog" aria-label={t('copyAgentLink')}>
                    <div className="mw-spread">
                      <span>{t('copyFallbackHint')}</span>
                      <IconButton
                        icon="close"
                        size="sm"
                        label={coreT('dismissNotice')}
                        onClick={() => setCopyFallbackText(null)}
                      />
                    </div>
                    <textarea
                      className="mw-sc-copy-textarea"
                      readOnly
                      rows={3}
                      value={copyFallbackText}
                      aria-label={t('copyAgentLink')}
                      onFocus={(ev) => ev.currentTarget.select()}
                    />
                  </div>
                ) : null}

                {compareItems.length > 0 ? (
                  <section
                    className="mw-dsh-card mw-stack"
                    data-gap="sm"
                    data-eikona-multi-compare="true"
                    data-compare-layout={String(compareCols)}
                    data-compare-zoom={String(compareZoomPct)}
                    aria-label={t('multiCompareTitle')}
                  >
                    <div className="mw-spread">
                      <div className="mw-row" data-gap="xs">
                        <strong className="mw-title">{t('multiCompareTitle')}</strong>
                        <span className="mw-chip" data-mono="true">
                          {`${compareItems.length} ${t('candidateCount')}`}
                        </span>
                      </div>
                      <div className="mw-row" data-gap="xs">
                        <Segmented<'2' | '4'>
                          label={t('gridLabel')}
                          value={String(compareCols) as '2' | '4'}
                          onChange={(v) => setCompareCols(v === '2' ? 2 : 4)}
                          options={[
                            { value: '2', label: t('compare2Up') },
                            { value: '4', label: t('compare4Up') },
                          ]}
                        />
                        <button
                          type="button"
                          className="mw-dsh-btn"
                          data-size="sm"
                          data-variant="ghost"
                          data-compare-zoom-btn="true"
                          onClick={() => setCompareZoomPct((z) => (z === 100 ? 150 : z === 150 ? 200 : 100))}
                        >
                          <Icon name={compareZoomPct === 100 ? 'zoomIn' : 'zoomOut'} />
                          <span>{`${t('compareSyncZoom')} ${compareZoomPct}%`}</span>
                        </button>
                        <button
                          type="button"
                          className="mw-dsh-btn"
                          data-size="sm"
                          data-variant="quiet"
                          data-compare-copy-links="true"
                          onClick={() => void copyRefsWithFeedback(compareItems.map((it) => it.agentRef), 'structured')}
                        >
                          <Icon name="copy" />
                          <span>{t('copyAgentLink')}</span>
                        </button>
                        <button
                          type="button"
                          className="mw-dsh-btn"
                          data-size="sm"
                          data-variant="ghost"
                          data-compare-stage-agent="true"
                          onClick={() => stageRefsWithFeedback(compareItems.map((it) => it.agentRef))}
                        >
                          <Icon name="at" />
                          <span>{t('stageToAgent')}</span>
                        </button>
                        <IconButton
                          icon="close"
                          size="sm"
                          label={t('compareClose')}
                          data-compare-close="true"
                          onClick={() => setCompareCardIds([])}
                        />
                      </div>
                    </div>

                    <div
                      className="mw-sc-waterfall"
                      data-columns={String(compareCols)}
                      style={{
                        gridTemplateColumns:
                          compareCols === 2 ? 'repeat(2, minmax(0, 1fr))' : 'repeat(4, minmax(0, 1fr))',
                      }}
                    >
                      {compareItems.map((item) => {
                        const { runId, cand, digest, width, height } = item.data
                        const spec = evaluateCandidateSpec(cand, width, height, t)
                        return (
                          <article
                            key={item.id}
                            className="mw-dsh-card mw-stack"
                            data-gap="xs"
                            data-eikona-compare-card={cand.artifactId}
                          >
                            <CandidateMediaPreview rpc={rpc} sha256={digest} alt={cand.artifactId} t={t} />
                            <div className="mw-spread">
                              <strong className="mw-dsh-code">{cand.artifactId}</strong>
                              <span className="mw-chip" data-mono="true">
                                {spec.sizeLabel}
                              </span>
                            </div>
                            {typeof cand.overallScore === 'number' ? (
                              <ScoreMeter label={t('overallScore')} value={cand.overallScore} />
                            ) : null}
                            <div className="ek-cand-actions">
                              <PillButton
                                variant="primary"
                                icon="check"
                                onClick={() => void runControlledDecision(runId, cand.artifactId, 'accept')}
                              >
                                {t('acceptCandidate')}
                              </PillButton>
                              <PillButton onClick={() => void runControlledDecision(runId, cand.artifactId, 'reject')}>
                                {t('rejectCandidate')}
                              </PillButton>
                              {cand.handle ? (
                                <IconButton
                                  icon="star"
                                  size="sm"
                                  label={t('bindMaster')}
                                  onClick={() => void runControlledHandoff(cand.handle!, 'bind', 'character')}
                                />
                              ) : null}
                              <IconButton
                                icon="pin"
                                size="sm"
                                label={coreT('openCompareB')}
                                onClick={() => onPinCompare(buildPinCompareNode(item))}
                              />
                              <IconButton
                                icon="close"
                                size="sm"
                                label={t('compareRemoveCard')}
                                onClick={() => setCompareCardIds((prev) => prev.filter((id) => id !== item.id))}
                              />
                            </div>
                          </article>
                        )
                      })}
                    </div>
                  </section>
                ) : null}

                <SpatialCanvas<EikonaCardData>
                  items={canvasItems}
                  rpc={rpc}
                  t={coreT}
                  storageKey={SPATIAL_STORAGE_KEY}
                  mode={galleryLayoutMode}
                  onModeChange={setGalleryLayoutMode}
                  selectedIds={selectedIds}
                  onSelectionChange={setSelectedIds}
                  focusItemId={focusedCardId}
                  projectId={bundleMeta.projectId}
                  revision={bundleMeta.revision}
                  waterfallColumns={waterfallEffectiveCols}
                  dropTargets={dropTargets}
                  onDropBind={handleDropBind}
                  onStageToAgent={(picked) => stageRefsWithFeedback(picked.map((p) => p.agentRef))}
                  onOpenCompare={(picked) => openMultiCompare(picked)}
                  onOpenHero={(item) => {
                    setHeroCopyStatus(null)
                    if (item.sha256) {
                      void getSharedSpatialMediaQueue(rpc).requestUrl(item.sha256, item.mimeType ?? 'image/png')
                    }
                  }}
                  renderCardOverlay={renderCardOverlay}
                  renderHeroDetail={renderHeroDetail}
                  extraToolbarActions={filterControls}
                  emptyLabel={t('galleryNoMatch')}
                />

                {galleryLayoutMode === 'waterfall' &&
                !waterfallShowAll &&
                filteredSpatialItems.length > WATERFALL_INITIAL_WINDOW ? (
                  <div className="mw-dsh-card mw-spread" data-flat="true">
                    <span className="mw-dsh-muted">
                      {t('waterfallWindowHint')
                        .replace('{shown}', String(canvasItems.length))
                        .replace('{total}', String(filteredSpatialItems.length))}
                    </span>
                    <button
                      type="button"
                      className="mw-dsh-btn"
                      data-size="sm"
                      data-variant="quiet"
                      data-eikona-waterfall-show-all="true"
                      onClick={() => setWaterfallShowAll(true)}
                    >
                      {t('waterfallShowAll').replace('{total}', String(filteredSpatialItems.length))}
                    </button>
                  </div>
                ) : null}
              </div>
            )
          },
        },
        {
          id: 'masters',
          label: () => t('tabMasters'),
          render: () => {
            const handleSaveBible = async () => {
              setBibleSaving(true)
              setBibleReceipt(null)
              try {
                const guardrails = bibleNegativeGuardrails
                  .split(/\r?\n/)
                  .map((line) => line.trim())
                  .filter(Boolean)
                const anchors = bibleAnchors
                  .map((a) => ({
                    name: a.name.trim(),
                    wardrobe: a.wardrobe.trim(),
                    immutableTraits: a.immutableTraits.trim(),
                  }))
                  .filter((a) => a.name.length > 0)
                const res = await rpc.call<{ bible?: BibleResponseShape }>(BIBLE_SET, {
                  visualGrammar: {
                    aspectRatio: bibleAspectRatio.trim() || '9:16',
                    lensStyle: bibleLensStyle.trim(),
                    lightingRule: bibleLightingRule.trim(),
                    styleDirective: bibleStyleDirective.trim(),
                  },
                  characterAnchors: anchors,
                  negativeGuardrails: guardrails,
                  complianceDisclosure: bibleComplianceDisclosure.trim(),
                  ...(bibleRevision ? { expectedRevision: bibleRevision } : {}),
                })
                if (!res?.ok) {
                  const isConflict = res?.error?.code === 'muweave/bible_revision_conflict'
                  setBibleReceipt({
                    tone: 'bad',
                    text: isConflict ? t('bibleConflict') : (res?.error?.message ?? '保存失败'),
                  })
                  return
                }
                const saved = (res.data as { bible?: BibleResponseShape } | undefined)?.bible ?? (res.data as BibleResponseShape | undefined)
                if (saved) applyBibleData(saved)
                setBibleReceipt({ tone: 'ok', text: t('bibleSaved') })
              } finally {
                setBibleSaving(false)
              }
            }

            const handleStageBible = () => {
              const anchorNames = bibleAnchors
                .map((a) => a.name.trim())
                .filter(Boolean)
                .join(', ')
              const summaryParts = [
                `aspect=${bibleAspectRatio || '9:16'}`,
                bibleLensStyle ? `lens=${bibleLensStyle}` : '',
                bibleLightingRule ? `lighting=${bibleLightingRule}` : '',
                anchorNames ? `anchors=${anchorNames}` : '',
              ].filter(Boolean)
              stageItemToFloatingAgent({
                kind: 'project.continuity_bible' as unknown as 'element',
                ref: 'project:continuity-bible',
                label: t('bibleTitle'),
                serializedLine: `[MuWeaveContinuityBible rev=${bibleRevision || 'draft'} ${summaryParts.join(' ')}]`,
              })
            }

            return (
              <div className="mw-stack" data-gap="lg">
                <section
                  className="mw-bible-card mw-dsh-card mw-stack"
                  data-flat="true"
                  data-gap="md"
                  data-continuity-bible-card="true"
                >
                  <SectionHead
                    title={t('bibleTitle')}
                    meta={t('bibleHint')}
                    actions={
                      <button
                        type="button"
                        className="mw-dsh-btn"
                        data-variant="quiet"
                        data-size="sm"
                        data-bible-stage-agent="true"
                        onClick={handleStageBible}
                      >
                        {t('bibleStageAgent')}
                      </button>
                    }
                  />
                  <form
                    className="mw-stack"
                    data-gap="md"
                    onSubmit={(e) => {
                      e.preventDefault()
                      void handleSaveBible()
                    }}
                  >
                    <div className="mw-bible-grid">
                      <label className="mw-field">
                        <span>{t('bibleAspectRatio')}</span>
                        <input
                          className="mw-input"
                          type="text"
                          data-bible-field="aspectRatio"
                          value={bibleAspectRatio}
                          onChange={(e) => setBibleAspectRatio(e.target.value)}
                        />
                      </label>
                      <label className="mw-field">
                        <span>{t('bibleLensStyle')}</span>
                        <input
                          className="mw-input"
                          type="text"
                          data-bible-field="lensStyle"
                          value={bibleLensStyle}
                          onChange={(e) => setBibleLensStyle(e.target.value)}
                        />
                      </label>
                      <label className="mw-field">
                        <span>{t('bibleLightingRule')}</span>
                        <input
                          className="mw-input"
                          type="text"
                          data-bible-field="lightingRule"
                          value={bibleLightingRule}
                          onChange={(e) => setBibleLightingRule(e.target.value)}
                        />
                      </label>
                      <label className="mw-field">
                        <span>{t('bibleStyleDirective')}</span>
                        <input
                          className="mw-input"
                          type="text"
                          data-bible-field="styleDirective"
                          value={bibleStyleDirective}
                          onChange={(e) => setBibleStyleDirective(e.target.value)}
                        />
                      </label>
                      <label className="mw-field">
                        <span>{t('bibleNegativeGuardrails')}</span>
                        <textarea
                          className="mw-input"
                          rows={2}
                          data-bible-field="negativeGuardrails"
                          value={bibleNegativeGuardrails}
                          onChange={(e) => setBibleNegativeGuardrails(e.target.value)}
                        />
                      </label>
                      <label className="mw-field">
                        <span>{t('bibleComplianceDisclosure')}</span>
                        <input
                          className="mw-input"
                          type="text"
                          data-bible-field="complianceDisclosure"
                          value={bibleComplianceDisclosure}
                          onChange={(e) => setBibleComplianceDisclosure(e.target.value)}
                        />
                      </label>
                    </div>

                    <div className="mw-bible-anchors mw-stack" data-gap="xs">
                      <div className="mw-spread">
                        <span className="mw-eyebrow">{t('bibleAnchorsTitle')}</span>
                        <button
                          type="button"
                          className="mw-dsh-btn"
                          data-variant="quiet"
                          data-size="sm"
                          data-bible-add-anchor="true"
                          onClick={() =>
                            setBibleAnchors((prev) => [...prev, { name: '', wardrobe: '', immutableTraits: '' }])
                          }
                        >
                          {t('bibleAddAnchor')}
                        </button>
                      </div>
                      {bibleAnchors.map((anchor, idx) => (
                        <div key={idx} className="mw-bible-anchor-row" data-bible-anchor-row={idx}>
                          <input
                            className="mw-input"
                            type="text"
                            placeholder={t('bibleAnchorName')}
                            aria-label={t('bibleAnchorName')}
                            value={anchor.name}
                            onChange={(e) =>
                              setBibleAnchors((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row)),
                              )
                            }
                          />
                          <input
                            className="mw-input"
                            type="text"
                            placeholder={t('bibleAnchorWardrobe')}
                            aria-label={t('bibleAnchorWardrobe')}
                            value={anchor.wardrobe}
                            onChange={(e) =>
                              setBibleAnchors((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, wardrobe: e.target.value } : row)),
                              )
                            }
                          />
                          <input
                            className="mw-input"
                            type="text"
                            placeholder={t('bibleAnchorTraits')}
                            aria-label={t('bibleAnchorTraits')}
                            value={anchor.immutableTraits}
                            onChange={(e) =>
                              setBibleAnchors((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, immutableTraits: e.target.value } : row)),
                              )
                            }
                          />
                          <button
                            type="button"
                            className="mw-dsh-btn"
                            data-variant="ghost"
                            data-size="sm"
                            data-bible-remove-anchor={idx}
                            onClick={() => setBibleAnchors((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            {t('bibleRemoveAnchor')}
                          </button>
                        </div>
                      ))}
                    </div>

                    <div className="mw-row" data-gap="sm">
                      <button
                        type="submit"
                        className="mw-dsh-btn"
                        data-variant="primary"
                        data-size="sm"
                        disabled={bibleSaving}
                        data-bible-save="true"
                      >
                        {bibleSaving ? t('bibleSaving') : t('bibleSave')}
                      </button>
                      {bibleRevision ? (
                        <span className="mw-chip" data-mono="true" data-bible-revision={bibleRevision}>
                          rev {bibleRevision}
                        </span>
                      ) : null}
                      {bibleReceipt ? (
                        <span
                          className="mw-status"
                          role="status"
                          data-tone={bibleReceipt.tone}
                          data-bible-receipt="true"
                        >
                          <span className="mw-dot" />
                          {bibleReceipt.text}
                        </span>
                      ) : null}
                    </div>
                  </form>
                </section>

                {masterBindings.length === 0 ? (
                  <EmptyState icon="star">{coreT('emptyElements')}</EmptyState>
                ) : (
                  <div className="mw-grid-auto" style={{ '--mw-card-min': '16rem' } as CSSProperties}>
                    {masterBindings.map((m) => {
                      const masterRef = buildMasterAgentRef(m, details[m.elementId])
                      return (
                        <article key={m.elementId} className="mw-dsh-card mw-stack" data-gap="xs" data-master-card={m.elementId}>
                          <div className="mw-spread">
                            <span className="mw-title">{m.title}</span>
                            <StatusTag status={m.status} lang={lang} />
                          </div>
                          {m.subtitle ? <span className="mw-dsh-muted">{m.subtitle}</span> : null}
                          <code className="mw-dsh-code mw-dsh-muted">{m.sourceRef}</code>
                          <div className="mw-row" data-gap="xs">
                            <button
                              type="button"
                              className="mw-dsh-btn"
                              data-size="sm"
                              data-variant="quiet"
                              data-master-copy-agent-link={m.elementId}
                              onClick={() => void copyRefsWithFeedback([masterRef], 'structured')}
                            >
                              <Icon name="copy" />
                              <span>{t('copyAgentLink')}</span>
                            </button>
                            <button
                              type="button"
                              className="mw-dsh-btn"
                              data-size="sm"
                              data-variant="ghost"
                              data-master-stage-agent={m.elementId}
                              onClick={() => stageRefsWithFeedback([masterRef])}
                            >
                              <Icon name="at" />
                              <span>{t('stageToAgent')}</span>
                            </button>
                          </div>
                        </article>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          },
        },
        {
          id: 'scores',
          label: () => t('tabScores'),
          render: () =>
            scoreCards.length === 0 ? (
              <EmptyState>{coreT('emptyElements')}</EmptyState>
            ) : (
              <div className="mw-stack" data-gap="lg">
                {scoreCards.map((sc) => {
                  const pl = (details[sc.elementId]?.payload ?? {}) as {
                    criteriaId?: string
                    modelRef?: string
                    scores?: Array<Record<string, unknown>>
                  }
                  const rows = Array.isArray(pl.scores) ? pl.scores : []
                  return (
                    <section key={sc.elementId} className="mw-stack" data-gap="sm">
                      <SectionHead title={sc.title} meta={sc.subtitle} />
                      {rows.length === 0 ? (
                        <pre className="mw-pre">{JSON.stringify(pl, null, 2)}</pre>
                      ) : (
                        <div className="mw-grid-auto" style={{ '--mw-card-min': '15rem' } as CSSProperties}>
                          {rows.map((row, idx) => {
                            const id = String(row.artifact_id ?? row.artifactId ?? row.handle ?? `#${idx + 1}`)
                            const numeric = Object.entries(row).filter(
                              (entry): entry is [string, number] => typeof entry[1] === 'number',
                            )
                            const overall = numeric.find(([k]) => k === 'overall_score' || k === 'overallScore')
                            const rest = numeric.filter(([k]) => k !== 'overall_score' && k !== 'overallScore')
                            const notes = typeof row.summary === 'string' ? row.summary : typeof row.notes === 'string' ? row.notes : ''
                            return (
                              <article key={id} className="mw-dsh-card">
                                <span className="mw-title mw-dsh-code">{id}</span>
                                {overall ? <ScoreMeter label={t('overallScore')} value={overall[1]} /> : null}
                                {rest.map(([k, v]) => (
                                  <ScoreMeter key={k} label={k} value={v} />
                                ))}
                                {notes ? <span className="mw-dsh-muted mw-clamp-2">{notes}</span> : null}
                              </article>
                            )
                          })}
                        </div>
                      )}
                    </section>
                  )
                })}
              </div>
            ),
        },
        {
          id: 'spec-guard',
          label: () => t('tabSpecGuard'),
          render: () => (
            <section className="mw-dsh-card mw-stack">
              <SectionHead title={t('specTitle')} />
              <p className="mw-dsh-muted">{t('specHint')}</p>
              <div className="mw-form-grid">
                <label className="mw-field">
                  <span>{t('specModel')}</span>
                  <input
                    type="text"
                    className="mw-input"
                    aria-label="Eikona Model"
                    value={specModel}
                    onChange={(e) => setSpecModel(e.target.value)}
                  />
                </label>
                <label className="mw-field">
                  <span>{t('specSize')}</span>
                  <input
                    type="text"
                    className="mw-input"
                    aria-label="Eikona Pixel Size"
                    value={specSize}
                    onChange={(e) => setSpecSize(e.target.value)}
                  />
                </label>
                <label className="mw-field">
                  <span>{t('specQuality')}</span>
                  <select
                    className="mw-input"
                    aria-label="Eikona Quality"
                    value={specQuality}
                    onChange={(e) => setSpecQuality(e.target.value)}
                  >
                    <option value="high">high (Sunburst 必需)</option>
                    <option value="low">low</option>
                  </select>
                </label>
              </div>
              <div>
                <button type="button" className="mw-dsh-btn" data-variant="primary" onClick={() => void handleSpecCheck()}>
                  校验出图参数规格
                </button>
              </div>
              {specResult ? (
                <p
                  role="status"
                  className="mw-callout mw-dsh-code"
                  data-tone={specResult.startsWith('✓') ? 'ok' : 'bad'}
                  data-spec-verdict={specResult.startsWith('✓') ? 'pass' : 'fail'}
                >
                  {specResult}
                </p>
              ) : null}
            </section>
          ),
        },
      ]
  if (embedded) {
    const active = stageTabs.find((tab) => tab.id === embeddedTab) ?? stageTabs[0]!
    return (
      <div className="mw-stack" data-gap="md" data-mw-embedded-gallery="true">
        <div className="mw-row" data-gap="xs" role="tablist">
          {stageTabs.map((tab) => (
            <button key={tab.id} type="button" className="mw-dsh-btn" data-size="sm" data-variant={active.id === tab.id ? 'primary' : 'quiet'} aria-selected={active.id === tab.id} data-mw-gallery-subtab={tab.id} onClick={() => setEmbeddedTab(tab.id)}>
              {tab.label()}
            </button>
          ))}
        </div>
        {notice ? <div className="mw-status" role="status" data-tone={notice.tone ?? 'info'}>{notice.text}</div> : null}
        {active.render({ splitMode: 'single', onPinCompare: () => undefined })}
      </div>
    )
  }
  return (
    <WorkspaceShell
      title={t('panelTitle')}
      rpc={rpc}
      t={coreT}
      onSyncRequested={loadEikona}
      notice={notice}
      onDismissNotice={() => setNotice(null)}
      immersiveCanvas={galleryTabActive && galleryLayoutMode === 'infinite'}
      hero={
        <RoomHero
          eyebrow={t('heroEyebrow')}
          title={firstGroup?.title ?? t('heroEmptyTitle')}
          lede={t('heroLede')}
          stats={[
            { icon: 'image', value: candidateTotal, label: t('candidateCount') },
            { icon: 'inbox', value: candidateGroups.length, label: t('statGroups') },
            { icon: 'star', value: masterBindings.length, label: t('statMasters') },
            { icon: 'sliders', value: scoreCards.length, label: t('statScores') },
          ]}
          actions={
            firstGroup ? (
              <PillButton
                icon="at"
                onClick={() =>
                  stageAgentRefsToFloatingAgent(
                    [
                      {
                        elementId: firstGroup.elementId,
                        owner: 'eikona',
                        sourceRef: normalizeSafeSourceRef(firstGroup.sourceRef, `eikona://runs/${firstGroup.elementId}`),
                        title: firstGroup.title,
                        domain: 'eikona',
                        kind: 'eikona.candidate_group',
                      },
                    ],
                    { lang: lang === 'en' ? 'en' : 'zh' },
                  )
                }
              >
                {t('referGroup')}
              </PillButton>
            ) : null
          }
          cover={<CoverCollage covers={covers} posterTitle={t('roomTitle')} posterMeta="Eikona" />}
        />
      }
      headerActions={
        <>
          <Segmented<'2' | '4'>
            label={t('gridLabel')}
            value={String(gridCols) as '2' | '4'}
            onChange={(v) => setGridCols(v === '2' ? 2 : 4)}
            options={[
              { value: '2', label: t('compare2Up') },
              { value: '4', label: t('compare4Up') },
            ]}
          />
          <IconButton
            icon={zoomed ? 'zoomOut' : 'zoomIn'}
            label={zoomed ? t('zoomReset') : t('zoomIn')}
            pressed={zoomed}
            onClick={() => setZoomed((z) => !z)}
          />
        </>
      }
      stageTabs={stageTabs}
    />
  )
}

export { zh as EIKONA_DICT_ZH, en as EIKONA_DICT_EN }

export function VaultGalleryCompanionPane({
  rpc,
  t,
  coreT,
}: {
  rpc: MuweaveRpcClient
  t: (k: string) => string
  coreT: MuweaveTranslator
}) {
  return <CompanionList rpc={rpc} coreT={coreT} title={t('companionTitle')} domain="eikona" companionId="eikona" />
}

export function apply(ctx: DshClientContextLike): void {
  const tFn = () => ctx.locale.bind(VAULT_LOCALE_NS)
  registerMuweaveCreatorPlugin(ctx, {
    pluginNamespace: VAULT_LOCALE_NS,
    dictionaries: { zh, en },
    pane: {
      pluginId: 'muweave-assets',
      panelId: VAULT_PANEL_ID,
      order: 42,
      title: () => tFn()('panelTitle'),
      roomTitle: () => tFn()('roomTitle'),
      domains: ['eikona'],
      icon: AssetsVaultIcon,
    },
    MainComponent: VaultGalleryPage,
    CompanionComponent: VaultGalleryCompanionPane,
    styleChunks: [SPATIAL_CSS_CHUNK, VAULT_CSS_CHUNK],
  })
}

export const EikonaMainPage = VaultGalleryPage
