import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AnimaticPlayer,
  CompanionList,
  CoverCollage,
  EmptyState,
  IconButton,
  MediaCard,
  Poster,
  RoomHero,
  SHOT_MEDIA_ROLE_LIST,
  SectionHead,
  Segmented,
  ShotGenerateButton,
  ShotMedia,
  StatusTag,
  ToneDot,
  WorkspaceShell,
  consumePendingFocusRef,
  publishTheaterRoomBadges,
  registerMuweaveCreatorPlugin,
  shotDescription,
  shotReadinessSummary,
  stageItemToFloatingAgent,
  statusTone,
  usePendingFocusRef,
  useProjectCovers,
  type CutTransitionKind,
  type DshClientContextLike,
  type EpisodeCutOverrideV1,
  type EpisodeQcReportV1,
  type MuweaveElementSummaryV1,
  type MuweaveElementV1,
  type MuweaveRpcClient,
  type MuweaveTranslator,
  type ShotReviewBatchResultV1,
  type ShotReviewRecordV1,
  type ShotReviewSetInputV1,
  type ShotReviewStatus,
  type WorkspaceNotice,
} from '@yeisme/dsh-muweave-core/client'
import { AssetsView, dramaAssetItemId, type AssetsViewMode } from './assets-view'
import { DRAMA_CSS_CHUNK } from '@yeisme/dsh-muweave-core/client/styles/drama.css'
import { VAULT_CSS_CHUNK } from '@yeisme/dsh-muweave-core/client/styles/vault.css'
import {
  REVIEW_STATUSES,
  ShotInspector,
  formatCell,
  formatDurationSec,
  pad2,
  reviewStatusLabel,
  type AssetRow,
  type EikonaBindableItem,
  type StoryboardRow,
} from './shot-inspector'
import { SideBySideView } from './side-by-side-view'
import { TimelineView } from './timeline-view'
import { CandidateDiff } from './script/CandidateDiff'
import { ContextGraph } from './script/ContextGraph'
import { DualTimeline } from './script/DualTimeline'
import { SceneCards } from './script/SceneCards'
import { useScriptRoom, type ScriptSubview } from './script/use-script-room'

export const name = '@yeisme/dsh-muweave-drama'
export const inject: readonly string[] = ['slots', 'locale', 'sidebarRightTabs']

export const DRAMA_PANEL_ID = 'muweave-drama'
export const DRAMA_COMPANION_ID = 'muweave-drama/companion'
export const DRAMA_LOCALE_NS = 'muweaveDrama'

const zh = {
  panelTitle: '剧本与分镜 (Auctra · Scaena)',
  roomTitle: '剧本与分镜',
  companionTitle: '分镜与资产四轴',
  tabStoryboard: '分镜表',
  tabAssets: '资产就绪',
  tabTimeline: '剪辑时间线',
  tabSideBySide: '剧本 ↔ 分镜',
  colOrder: '序',
  colShot: '镜头',
  colScene: '场次',
  colDuration: '时长',
  colCells: '镜头要素',
  colAsset: '资产',
  colRole: '角色',
  colVersion: '版本',
  colReview: '审片',
  colMedia: '6 轨媒体',
  axisAdmission: '准入',
  axisFreeze: '冻结',
  axisAcceptance: '验收',
  axisUsability: '可用',
  restrictedNote: '受保护字段（仅显示字段名）',
  aspect: '画幅',
  shotCount: '镜',
  clipCount: '片段',
  scriptSide: '剧本场次卡 (Auctra)',
  shotSide: '对应拆解镜头 (Scaena)',
  seconds: '秒',
  heroEyebrow: 'Scaena · 分镜生产',
  heroEmptyTitle: '还没有分镜',
  heroLede: '一镜一格地看本集：时长、要素、6 轨媒体和导演审片是否就绪。',
  statDuration: '秒总时长',
  statReady: '项资产就绪',
  statApproved: '审片通过',
  inspectorTitle: '镜头详情检查器',
  closeInspector: '关闭检查器',
  inspectShot: '检查',
  reviewSectionTitle: '导演审片',
  reviewStatusLabel: '审片状态',
  reviewStatusDraft: '草稿',
  reviewStatusInReview: '待审',
  reviewStatusNeedsRevision: '需修改',
  reviewStatusApproved: '已通过',
  reviewStatusLocked: '已锁定',
  reviewTagsLabel: '快捷批注标签',
  tagPacing: '节奏',
  tagFraming: '构图',
  tagLipsync: '口型',
  tagLighting: '光影',
  tagVoice: '配音',
  tagVfx: '特效',
  reviewNoteLabel: '导演批注',
  reviewNotePlaceholder: '记录镜头修改意见或锁定说明…',
  saveReview: '保存审片',
  savingReview: '保存中…',
  reviewSaved: '审片已保存',
  reviewConflictMsg: '审片记录已被更新（版本冲突），请重新读取最新记录后再保存。',
  reviewConflictReload: '重新读取',
  mediaSlotsTitle: '6 轨媒体槽位',
  role_keyframe: '关键帧 (Keyframe)',
  role_reference: '参考图 (Reference)',
  role_video: '成片视频 (Video)',
  role_voice: '对白配音 (Voice)',
  role_music: '背景音乐 (Music)',
  role_sfx: '环境音效 (SFX)',
  slotEmpty: '未绑定',
  unlinkMedia: '解绑',
  bindEikonaSelect: '选择已有视觉元件',
  bindMedia: '绑定',
  genVisualForRole: '一键生成画面',
  genAudioForRole: '一键生成音效',
  exportEdl: '导出 EDL',
  exportCutManifest: '导出 Cut Manifest JSON',
  exportShotlistCsv: '导出分镜表 CSV',
  exportDone: '已导出粗剪包',
  trackVisual: '画面 / 视频轨',
  trackVoice: '配音轨',
  trackSfxMusic: '音效 / 配乐轨',
  sceneUncovered: '未拆镜',
  approvedRatio: '已通过',
  filterAllScenes: '全部场次',
  noShotsForScene: '该场次暂无拆解镜头',
  mediaRolesFilled: '轨就绪',
  assetFilterLabel: '资产就绪筛选',
  assetFilterAll: '全部',
  assetFilterBlocked: '阻塞中',
  assetFilterReady: '就绪',
  noAssetsForFilter: '当前筛选条件下无资产',
  impactedShots: '受影响镜头',
  filterReviewAll: '全部审片状态',
  filterMediaAll: '全部媒体状态',
  filterMissingVisual: '缺少画面',
  filterMissingAudio: '缺少音频',
  filterMissingVideo: '缺少视频',
  animaticOpen: '展开 Animatic 预演',
  animaticClose: '收起 Animatic 预演',
  kbdSwitchShot: '切镜',
  kbdApprove: '通过',
  kbdRevision: '需修改',
  kbdClose: '关闭',
  readinessStripTitle: '全集生产就绪度',
  mediaCompleteness: '6 轨媒体齐套率',
  batchSelected: '已选镜头',
  batchMarkInReview: '批量标为待审',
  batchApprove: '批量通过',
  batchStageAgent: '打包 @ 送入 Agent',
  batchClear: '清空选择',
  batchDone: '批量审片已更新',
  batchPartialConflict: '部分镜头存在版本冲突',
  batchStagedNotice: '已打包选中镜头送入悬浮 Agent',
  selectShot: '选择镜头',
  shotSearchPlaceholder: '搜索镜号 / 场次 / 画面 / 批注…',
  filmstripLabel: '镜头快速跳转胶片条',
  copyReviewMarkdown: '复制审片纪要 (Markdown)',
  reviewMdCopied: '已复制审片纪要 (Markdown)',
  mdSummaryTitle: '分镜审片纪要',
  mdMissingRoles: '缺失轨',
  mdAllRolesReady: '全轨齐套',
  allEpisodes: '全部集',
  episodeFilterLabel: '分集切换',
  cutBannerLabel: '已启用无损粗剪覆写',
  cutModifiedItems: '项微调',
  cutResetBtn: '重置回原序',
  cutResetDone: '已重置本集粗剪覆写',
  cutMoveUp: '上移',
  cutMoveDown: '下移',
  cutOmit: '跳过',
  cutRestore: '恢复',
  cutOmittedBadge: '已跳过',
  cutControlsTitle: '粗剪微调',
  cutDurationLabel: '时长 (秒)',
  cutTransitionLabel: '转场',
  transition_cut: '硬切 (Cut)',
  transition_crossfade: '叠化 (Crossfade)',
  transition_dip_to_black: '黑场 (Dip to Black)',
  exportFcpxml: '导出 FCPXML',
  exportJianying: '导出剪映草稿',
  qcTitle: '交付质检',
  qcReady: '可交付',
  qcBlocked: '待修复',
  qcBlocker: '阻塞',
  qcWarning: '警告',
  qcPass: '通过',
  qcRefresh: '重新质检',
  qcInspectShot: '定位镜头',
  qcExpand: '展开详情',
  qcCollapse: '收起详情',
  exportSrt: '导出 SRT 字幕',
  exportVtt: '导出 WebVTT 字幕',
  exportReviewDeckHtml: '导出审片包 HTML',
  importFeedbackJson: '导入甲方反馈 JSON',
  importFeedbackDone: '已导入甲方反馈',
  importFeedbackSkippedLocked: '跳过锁定',
  importFeedbackInvalid: '无效项',
  importFeedbackParseError: '反馈 JSON 格式无效，请提供包含 items 数组的 JSON 文件',
  viewInfinite: '无限画布',
  copyAgentLink: '复制 Agent 链接',
  copyAgentUriOnly: '仅复制 URI',
  agentLinkCopied: '已复制 Agent 链接',
  agentLinkFallback: '剪贴板不可用，请手动复制下方引用',
  agentLinkBlocked: '脱敏守卫已拦截复制',
  assetBindSuccess: '已将资产主图绑定至镜头',
  assetStagedNotice: '已将资产与受影响镜头注入悬浮 Agent',
  selectBlockedAssets: '选中阻塞项',
  fourAxesTitle: '四轴生产就绪度',
  assetReadyLabel: '就绪',
  assetBlockedLabel: '阻塞中',
  noImpactedShots: '当前未命中受影响分镜',
  masterPreviewMissing: '尚未关联母版主图',
  stageToAgentShort: '@ 注入助手',
  tabScenes: '场次与双时间轴',
  scriptViewLabel: '剧本视图',
  scriptReviewPolicy: 'AI 与面板改动均为草稿/候选，须经 Auctra 审阅后才更新正式剧本',
  tabDualTimeline: '双时间轴',
  tabSceneCards: '场次卡',
  tabGraph: '情境图谱',
  tabDiff: '候选改写',
  trackNarrative: '叙事顺序',
  trackStory: '故事时间',
  goal: '目标',
  obstacle: '阻碍',
  turn: '反转',
  goalPlaceholder: '本场主动目标',
  obstaclePlaceholder: '核心阻碍',
  turnPlaceholder: '本场戏剧转折',
  editCard: '编辑草稿',
  cancelEdit: '取消',
  saveDraft: '保存草稿',
  submitReview: '提交审阅',
  savedReceipt: '草稿已保存（基线 v{rev}）',
  submittedReceipt: '已生成不可变候选并送入 Auctra 审阅队列',
  nodes: '节点',
  edges: '关系',
  canonical: '正式稿',
  candidate: '候选提案',
  staleBlockedWarning: '基线已过期：正式稿版本已前进，禁止直接覆盖，请先在 Auctra 执行重对齐。',
  readingTitle: '剧本',
  viewCardsEdit: '卡片编辑',
  viewLinearRead: '线性阅读',
  sceneViewModeLabel: '场次查看模式',
  estDurationSec: '约 {sec} 秒',
  estEpisodeTotal: '全集估算时长',
}

const en: Record<keyof typeof zh, string> = {
  panelTitle: 'Script & Shots (Auctra · Scaena)',
  roomTitle: 'Script & Shots',
  companionTitle: 'Storyboard & 4-Axis Assets',
  tabStoryboard: 'Storyboard',
  tabAssets: 'Asset Readiness',
  tabTimeline: 'Edit Timeline',
  tabSideBySide: 'Script ↔ Shots',
  colOrder: '#',
  colShot: 'Shot',
  colScene: 'Scene',
  colDuration: 'Duration',
  colCells: 'Shot Fields',
  colAsset: 'Asset',
  colRole: 'Role',
  colVersion: 'Version',
  colReview: 'Review',
  colMedia: '6-Role Media',
  axisAdmission: 'Admission',
  axisFreeze: 'Freeze',
  axisAcceptance: 'Acceptance',
  axisUsability: 'Usability',
  restrictedNote: 'Restricted fields (names only)',
  aspect: 'Aspect',
  shotCount: 'shots',
  clipCount: 'clips',
  scriptSide: 'Script Scene Cards (Auctra)',
  shotSide: 'Breakdown Shots (Scaena)',
  seconds: 's',
  heroEyebrow: 'Scaena · Production',
  heroEmptyTitle: 'No storyboard yet',
  heroLede: 'The episode shot by shot: duration, fields, 6-role media and director review.',
  statDuration: 's total',
  statReady: 'assets ready',
  statApproved: 'approved',
  inspectorTitle: 'Shot Inspector',
  closeInspector: 'Close Inspector',
  inspectShot: 'Inspect',
  reviewSectionTitle: 'Director Review',
  reviewStatusLabel: 'Review Status',
  reviewStatusDraft: 'Draft',
  reviewStatusInReview: 'In Review',
  reviewStatusNeedsRevision: 'Needs Revision',
  reviewStatusApproved: 'Approved',
  reviewStatusLocked: 'Locked',
  reviewTagsLabel: 'Quick Review Tags',
  tagPacing: 'Pacing',
  tagFraming: 'Framing',
  tagLipsync: 'Lipsync',
  tagLighting: 'Lighting',
  tagVoice: 'Voice',
  tagVfx: 'VFX',
  reviewNoteLabel: 'Director Note',
  reviewNotePlaceholder: 'Add revision notes or approval remarks…',
  saveReview: 'Save Review',
  savingReview: 'Saving…',
  reviewSaved: 'Review saved',
  reviewConflictMsg: 'Review revision conflict: reload the latest record before saving.',
  reviewConflictReload: 'Reload Latest',
  mediaSlotsTitle: '6-Role Media Slots',
  role_keyframe: 'Keyframe',
  role_reference: 'Reference',
  role_video: 'Video',
  role_voice: 'Voice',
  role_music: 'Music',
  role_sfx: 'SFX',
  slotEmpty: 'Empty',
  unlinkMedia: 'Unlink',
  bindEikonaSelect: 'Select Eikona Element',
  bindMedia: 'Bind',
  genVisualForRole: 'Generate Visual',
  genAudioForRole: 'Generate Audio',
  exportEdl: 'Export EDL',
  exportCutManifest: 'Export Cut Manifest JSON',
  exportShotlistCsv: 'Export Shotlist CSV',
  exportDone: 'Exported rough-cut package',
  trackVisual: 'Visual / Video Track',
  trackVoice: 'Voice Track',
  trackSfxMusic: 'SFX / Music Track',
  sceneUncovered: 'Uncovered',
  approvedRatio: 'Approved',
  filterAllScenes: 'All Scenes',
  noShotsForScene: 'No breakdown shots for this scene',
  mediaRolesFilled: 'roles ready',
  assetFilterLabel: 'Asset Readiness Filter',
  assetFilterAll: 'All',
  assetFilterBlocked: 'Blocked',
  assetFilterReady: 'Ready',
  noAssetsForFilter: 'No assets match this filter',
  impactedShots: 'Impacted Shots',
  filterReviewAll: 'All Review States',
  filterMediaAll: 'All Media States',
  filterMissingVisual: 'Missing Visual',
  filterMissingAudio: 'Missing Audio',
  filterMissingVideo: 'Missing Video',
  animaticOpen: 'Open Animatic',
  animaticClose: 'Hide Animatic',
  kbdSwitchShot: 'Switch shot',
  kbdApprove: 'Approve',
  kbdRevision: 'Needs rev',
  kbdClose: 'Close',
  readinessStripTitle: 'Episode Production Readiness',
  mediaCompleteness: '6-Track Media Completeness',
  batchSelected: 'selected',
  batchMarkInReview: 'Mark In Review',
  batchApprove: 'Approve Selected',
  batchStageAgent: 'Stage @ to Agent',
  batchClear: 'Clear Selection',
  batchDone: 'Batch review updated',
  batchPartialConflict: 'Some shots had revision conflicts',
  batchStagedNotice: 'Staged selected shots to Floating Agent',
  selectShot: 'Select shot',
  shotSearchPlaceholder: 'Search shot, scene, field, note…',
  filmstripLabel: 'Shot filmstrip navigation',
  copyReviewMarkdown: 'Copy Review Summary (Markdown)',
  reviewMdCopied: 'Copied review summary (Markdown)',
  mdSummaryTitle: 'Storyboard Review Summary',
  mdMissingRoles: 'Missing',
  mdAllRolesReady: 'All roles ready',
  allEpisodes: 'All Episodes',
  episodeFilterLabel: 'Episode Switcher',
  cutBannerLabel: 'Non-destructive cut overrides active',
  cutModifiedItems: 'overrides',
  cutResetBtn: 'Reset to Original',
  cutResetDone: 'Episode cut overrides reset',
  cutMoveUp: 'Move Up',
  cutMoveDown: 'Move Down',
  cutOmit: 'Omit',
  cutRestore: 'Restore',
  cutOmittedBadge: 'Omitted',
  cutControlsTitle: 'Rough-Cut Trim',
  cutDurationLabel: 'Duration (s)',
  cutTransitionLabel: 'Transition',
  transition_cut: 'Cut',
  transition_crossfade: 'Crossfade',
  transition_dip_to_black: 'Dip to Black',
  exportFcpxml: 'Export FCPXML',
  exportJianying: 'Export Jianying Draft',
  qcTitle: 'Delivery QC',
  qcReady: 'Ready for Delivery',
  qcBlocked: 'Blocked',
  qcBlocker: 'Blocker',
  qcWarning: 'Warning',
  qcPass: 'Pass',
  qcRefresh: 'Re-run QC',
  qcInspectShot: 'Inspect Shot',
  qcExpand: 'Show Findings',
  qcCollapse: 'Hide Findings',
  exportSrt: 'Export SRT',
  exportVtt: 'Export WebVTT',
  exportReviewDeckHtml: 'Export Review Deck HTML',
  importFeedbackJson: 'Import Feedback JSON',
  importFeedbackDone: 'Imported feedback',
  importFeedbackSkippedLocked: 'skipped locked',
  importFeedbackInvalid: 'invalid',
  importFeedbackParseError: 'Invalid feedback JSON: expected an array or { items: [...] }',
  viewInfinite: 'Infinite',
  copyAgentLink: 'Copy link for agents',
  copyAgentUriOnly: 'URI only',
  agentLinkCopied: 'Copied agent link(s)',
  agentLinkFallback: 'Clipboard unavailable — copy reference below',
  agentLinkBlocked: 'Redaction guard blocked copy',
  assetBindSuccess: 'Bound asset master to shot',
  assetStagedNotice: 'Staged asset(s) & impacted shots to Floating Agent',
  selectBlockedAssets: 'Select Blocked',
  fourAxesTitle: '4-Axis Production Readiness',
  assetReadyLabel: 'Ready',
  assetBlockedLabel: 'Blocked',
  noImpactedShots: 'No impacted shots matched',
  masterPreviewMissing: 'No master visual linked yet',
  stageToAgentShort: '@ Stage',
  tabScenes: 'Scenes & Timelines',
  scriptViewLabel: 'Script views',
  scriptReviewPolicy: 'AI and panel edits stay drafts/candidates until Auctra review accepts them',
  tabDualTimeline: 'Dual Timeline',
  tabSceneCards: 'Scene Cards',
  tabGraph: 'Context Graph',
  tabDiff: 'Candidate Diff',
  trackNarrative: 'Narrative Order',
  trackStory: 'Story Time',
  goal: 'Goal',
  obstacle: 'Obstacle',
  turn: 'Turn',
  goalPlaceholder: 'Active goal of the scene',
  obstaclePlaceholder: 'Core obstacle',
  turnPlaceholder: 'Dramatic turn',
  editCard: 'Edit Draft',
  cancelEdit: 'Cancel',
  saveDraft: 'Save Draft',
  submitReview: 'Submit for Review',
  savedReceipt: 'Draft saved (baseline v{rev})',
  submittedReceipt: 'Immutable candidate queued for Auctra review',
  nodes: 'Nodes',
  edges: 'Relations',
  canonical: 'Canonical',
  candidate: 'Candidate',
  staleBlockedWarning: 'Stale baseline: canonical manuscript advanced; direct adoption blocked until rebased.',
  readingTitle: 'Screenplay',
  viewCardsEdit: 'Card Edit',
  viewLinearRead: 'Linear Reader',
  sceneViewModeLabel: 'Scene view mode',
  estDurationSec: '~{sec}s',
  estEpisodeTotal: 'Est. Episode Duration',
}

type ViewMode = 'cards' | 'table'
type MissingMediaFilter = 'all' | 'missing_visual' | 'missing_audio' | 'missing_video'

function extractRawRefQueryParam(rawRef: string | undefined, key: string): string | undefined {
  if (!rawRef) return undefined
  const qIdx = rawRef.indexOf('?')
  if (qIdx < 0) return undefined
  const hashIdx = rawRef.indexOf('#', qIdx)
  const query = hashIdx >= 0 ? rawRef.slice(qIdx + 1, hashIdx) : rawRef.slice(qIdx + 1)
  try {
    const val = new URLSearchParams(query).get(key)?.trim()
    return val || undefined
  } catch {
    return undefined
  }
}

function clickDramaStageTab(tabId: string): void {
  if (typeof document === 'undefined') return
  const tab =
    document.querySelector<HTMLButtonElement>(`[data-muweave-workspace-root="true"] #mw-tab-${tabId}`) ??
    document.getElementById(`mw-tab-${tabId}`)
  if (tab instanceof HTMLButtonElement) {
    tab.click()
  }
}

function RoleReadinessDots({
  linked,
  t,
}: {
  linked: StoryboardRow['linkedMedia']
  t: (k: string) => string
}) {
  const summary = shotReadinessSummary(linked)
  return (
    <span className="dr-role-dots mw-row" data-gap="xs" data-role-readiness={`${summary.filledCount}/6`}>
      {SHOT_MEDIA_ROLE_LIST.map((role) => {
        const present = summary.rolesPresent.has(role)
        return (
          <span
            key={role}
            className="dr-role-dot"
            data-role-dot={role}
            data-filled={present ? 'true' : 'false'}
            title={`${t(`role_${role}`)}: ${present ? 'OK' : t('slotEmpty')}`}
          >
            <ToneDot tone={present ? 'ok' : 'neutral'} />
          </span>
        )
      })}
    </span>
  )
}

export function DramaIcon({ size = 16, active = false }: { size?: number; active?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" data-active={active ? 'true' : 'false'}>
      <rect x="2" y="3" width="12" height="10" rx="1.8" stroke="currentColor" strokeWidth="1.4" />
      <path d="M2 6.2h12M6 3v3.2M10 3v3.2" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  )
}

export function DramaMainPage({
  rpc,
  t,
  coreT,
}: {
  rpc: MuweaveRpcClient
  t: (k: string) => string
  coreT: MuweaveTranslator
}) {
  const [dramaElements, setDramaElements] = useState<MuweaveElementSummaryV1[]>([])
  const [eikonaElements, setEikonaElements] = useState<MuweaveElementSummaryV1[]>([])
  const [details, setDetails] = useState<Record<string, MuweaveElementV1>>({})
  const [reviewsByShot, setReviewsByShot] = useState<Record<string, ShotReviewRecordV1>>({})
  const [selectedShotRef, setSelectedShotRef] = useState<string | null>(null)
  const [sceneFilter, setSceneFilter] = useState<string>('all')
  const [reviewFilter, setReviewFilter] = useState<'all' | ShotReviewStatus>('all')
  const [mediaFilter, setMediaFilter] = useState<MissingMediaFilter>('all')
  const [shotSearch, setShotSearch] = useState<string>('')
  const [animaticOpen, setAnimaticOpen] = useState(false)
  const [notice, setNotice] = useState<WorkspaceNotice | null>(null)
  const [selectedShotRefs, setSelectedShotRefs] = useState<Set<string>>(() => new Set())
  const [batchBusy, setBatchBusy] = useState(false)
  const [selectedEpisode, setSelectedEpisode] = useState<string>('all')
  const [cutOverride, setCutOverride] = useState<EpisodeCutOverrideV1 | null>(null)
  const [cutBusy, setCutBusy] = useState(false)
  const [qcReport, setQcReport] = useState<EpisodeQcReportV1 | null>(null)
  const [qcLoading, setQcLoading] = useState(false)
  const [qcExpanded, setQcExpanded] = useState(true)
  const [projectId, setProjectId] = useState<string | undefined>(undefined)
  const [assetsView, setAssetsView] = useState<AssetsViewMode>('cards')
  const [assetsTabActive, setAssetsTabActive] = useState(false)
  const [focusAssetItemId, setFocusAssetItemId] = useState<string | undefined>(undefined)
  const pendingFocus = usePendingFocusRef()

  const loadReviews = useCallback(async () => {
    const revRes = await rpc.call<{ reviews?: ShotReviewRecordV1[] }>('drama.shot.review.list', {})
    if (revRes.ok && Array.isArray(revRes.data?.reviews)) {
      const next: Record<string, ShotReviewRecordV1> = {}
      for (const rec of revRes.data.reviews) {
        next[rec.shotRef] = rec
      }
      setReviewsByShot(next)
    }
  }, [rpc])

  const loadDrama = useCallback(async () => {
    const [dRes, eRes, revRes] = await Promise.all([
      rpc.call<{ projectId?: string; elements: MuweaveElementSummaryV1[] }>('bundle.elements.list', { domain: 'drama' }),
      rpc.call<{ elements: MuweaveElementSummaryV1[] }>('bundle.elements.list', { domain: 'eikona' }),
      rpc.call<{ reviews?: ShotReviewRecordV1[] }>('drama.shot.review.list', {}),
    ])
    const combined: MuweaveElementSummaryV1[] = []
    if (dRes.ok) {
      if (typeof dRes.data.projectId === 'string' && dRes.data.projectId) {
        setProjectId(dRes.data.projectId)
      }
      setDramaElements(dRes.data.elements)
      combined.push(...dRes.data.elements)
    }
    if (eRes.ok) {
      setEikonaElements(eRes.data.elements)
      combined.push(...eRes.data.elements)
    }
    if (revRes.ok && Array.isArray(revRes.data?.reviews)) {
      const next: Record<string, ShotReviewRecordV1> = {}
      for (const rec of revRes.data.reviews) {
        next[rec.shotRef] = rec
      }
      setReviewsByShot(next)
    }
    const entries = await Promise.all(
      combined.map(async (el) => {
        const full = await rpc.call<{ element: MuweaveElementV1 }>('bundle.element.get', { elementId: el.elementId })
        return full.ok ? ([el.elementId, full.data.element] as const) : undefined
      }),
    )
    const map: Record<string, MuweaveElementV1> = {}
    for (const pair of entries) {
      if (pair) map[pair[0]] = pair[1]
    }
    setDetails(map)
  }, [rpc])

  const storyboards = dramaElements.filter((e) => e.kind === 'drama.storyboard_table')
  const assetTables = dramaElements.filter((e) => e.kind === 'drama.asset_readiness')
  const editTimelines = dramaElements.filter((e) => e.kind === 'drama.edit_timeline')
  const lang = coreT('langCode')
  const covers = useProjectCovers(rpc, 3)
  const [view, setView] = useState<ViewMode>('cards')

  const episodeOfBoard = useCallback(
    (sb: MuweaveElementSummaryV1): string => {
      if (sb.episodeRef) return sb.episodeRef
      const pl = (details[sb.elementId]?.payload ?? {}) as { episodeRef?: string }
      if (typeof pl.episodeRef === 'string' && pl.episodeRef) return pl.episodeRef
      return sb.sourceRef || sb.elementId
    },
    [details],
  )

  const storyboardEpisodes = useMemo(() => {
    const episodes = new Set<string>()
    const bySceneRef = new Map<string, string>()
    for (const board of storyboards) {
      const episode = episodeOfBoard(board)
      episodes.add(episode)
      const payload = details[board.elementId]?.payload as { rows?: StoryboardRow[] } | undefined
      for (const row of payload?.rows ?? []) bySceneRef.set(row.sceneRef, episode)
    }
    return { episodes, bySceneRef }
  }, [storyboards, episodeOfBoard, details])

  const scriptRoom = useScriptRoom({ rpc, t, selectedEpisode, storyboardEpisodes: storyboardEpisodes.bySceneRef, onNotice: setNotice })
  const reloadScript = scriptRoom.reload
  const episodes = Array.from(new Set([...storyboardEpisodes.episodes, ...scriptRoom.episodes]))

  const loadAll = useCallback(async () => {
    await Promise.all([loadDrama(), reloadScript()])
  }, [loadDrama, reloadScript])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const visibleStoryboards = useMemo(
    () =>
      selectedEpisode === 'all'
        ? storyboards
        : storyboards.filter((sb) => episodeOfBoard(sb) === selectedEpisode),
    [storyboards, selectedEpisode, episodeOfBoard],
  )

  const firstStoryboardEpisode = storyboardEpisodes.episodes.values().next().value
  const activeCutEpisode = selectedEpisode === 'all' ? firstStoryboardEpisode : selectedEpisode

  const loadCutOverride = useCallback(async () => {
    if (!activeCutEpisode) {
      setCutOverride(null)
      return
    }
    const res = await rpc.call<{ cut?: EpisodeCutOverrideV1 | null }>('drama.cut.get', {
      episodeRef: activeCutEpisode,
    })
    if (res.ok) {
      setCutOverride(res.data?.cut ?? null)
    }
  }, [rpc, activeCutEpisode])

  useEffect(() => {
    void loadCutOverride()
  }, [loadCutOverride])

  const loadQcReport = useCallback(async () => {
    setQcLoading(true)
    try {
      const res = await rpc.call<{ report?: EpisodeQcReportV1 } | EpisodeQcReportV1>('drama.qc.report', {
        ...(activeCutEpisode ? { episodeRef: activeCutEpisode } : {}),
      })
      if (!res.ok) return
      const raw = 'report' in (res.data ?? {}) && (res.data as { report?: EpisodeQcReportV1 }).report
        ? (res.data as { report: EpisodeQcReportV1 }).report
        : (res.data as EpisodeQcReportV1 | undefined)
      if (raw && raw.schema === 'muweave.episode-qc.v1') {
        setQcReport(raw)
      } else {
        setQcReport(null)
      }
    } finally {
      setQcLoading(false)
    }
  }, [rpc, activeCutEpisode])

  useEffect(() => {
    void loadQcReport()
  }, [loadQcReport, reviewsByShot, cutOverride, dramaElements.length])

  const applyCutToRows = useCallback(
    (rows: readonly StoryboardRow[]): StoryboardRow[] => {
      if (!cutOverride) return [...rows]
      const byRef = new Map(rows.map((r) => [r.shotRef, r]))
      const ordered: StoryboardRow[] = []
      const seen = new Set<string>()
      for (const ref of cutOverride.shotOrder ?? []) {
        const hit = byRef.get(ref)
        if (hit && !seen.has(ref)) {
          seen.add(ref)
          ordered.push(hit)
        }
      }
      for (const r of rows) {
        if (!seen.has(r.shotRef)) {
          seen.add(r.shotRef)
          ordered.push(r)
        }
      }
      return ordered.map((r) => {
        const durOverride = cutOverride.durationOverridesMicros?.[r.shotRef]
        return typeof durOverride === 'number' ? { ...r, plannedDurationMicros: durOverride } : r
      })
    },
    [cutOverride],
  )

  const omittedShotSet = useMemo(
    () => new Set(cutOverride?.omittedShotRefs ?? []),
    [cutOverride],
  )

  const shotEntries = useMemo(
    () =>
      visibleStoryboards.flatMap((sb) => {
        const rawRows = ((details[sb.elementId]?.payload ?? {}) as { rows?: StoryboardRow[] }).rows ?? []
        const rows = applyCutToRows(rawRows)
        const epRef = episodeOfBoard(sb)
        return rows.map((row) => ({
          row,
          storyboardElementId: sb.elementId,
          episodeRef: epRef,
        }))
      }),
    [visibleStoryboards, details, applyCutToRows, episodeOfBoard],
  )

  const shotRows = useMemo(() => shotEntries.map((e) => e.row), [shotEntries])
  const activeCutRows = useMemo(
    () => shotRows.filter((r) => !omittedShotSet.has(r.shotRef)),
    [shotRows, omittedShotSet],
  )

  const cutOverrideCount = useMemo(() => {
    if (!cutOverride) return 0
    return (
      (cutOverride.shotOrder?.length ? 1 : 0) +
      (cutOverride.omittedShotRefs?.length ?? 0) +
      Object.keys(cutOverride.durationOverridesMicros ?? {}).length +
      Object.keys(cutOverride.transitions ?? {}).length
    )
  }, [cutOverride])

  const saveCutOverride = useCallback(
    async (next: {
      shotOrder: string[]
      omittedShotRefs: string[]
      durationOverridesMicros: Record<string, number>
      transitions: Record<string, CutTransitionKind>
    }) => {
      if (!activeCutEpisode) return
      setCutBusy(true)
      try {
        const res = await rpc.call<{ cut?: EpisodeCutOverrideV1 }>('drama.cut.set', {
          episodeRef: activeCutEpisode,
          shotOrder: next.shotOrder,
          omittedShotRefs: next.omittedShotRefs,
          durationOverridesMicros: next.durationOverridesMicros,
          transitions: next.transitions,
          expectedRevision: cutOverride?.revision ?? 0,
        })
        if (!res.ok) {
          setNotice({ tone: 'bad', text: res.error.message })
          return
        }
        if (res.data?.cut) {
          setCutOverride(res.data.cut)
        } else {
          await loadCutOverride()
        }
      } finally {
        setCutBusy(false)
      }
    },
    [rpc, activeCutEpisode, cutOverride, loadCutOverride],
  )

  const handleMoveShot = useCallback(
    async (shotRef: string, direction: -1 | 1) => {
      const currentOrder = shotRows.map((r) => r.shotRef)
      const idx = currentOrder.indexOf(shotRef)
      const targetIdx = idx + direction
      if (idx < 0 || targetIdx < 0 || targetIdx >= currentOrder.length) return
      const nextOrder = [...currentOrder]
      const [moved] = nextOrder.splice(idx, 1)
      nextOrder.splice(targetIdx, 0, moved!)
      await saveCutOverride({
        shotOrder: nextOrder,
        omittedShotRefs: cutOverride?.omittedShotRefs ?? [],
        durationOverridesMicros: cutOverride?.durationOverridesMicros ?? {},
        transitions: cutOverride?.transitions ?? {},
      })
    },
    [shotRows, cutOverride, saveCutOverride],
  )

  const handleToggleOmitShot = useCallback(
    async (shotRef: string, forceOmitted?: boolean) => {
      const cur = new Set(cutOverride?.omittedShotRefs ?? [])
      const nextOmitted = forceOmitted ?? !cur.has(shotRef)
      if (nextOmitted) cur.add(shotRef)
      else cur.delete(shotRef)
      await saveCutOverride({
        shotOrder: cutOverride?.shotOrder ?? shotRows.map((r) => r.shotRef),
        omittedShotRefs: Array.from(cur),
        durationOverridesMicros: cutOverride?.durationOverridesMicros ?? {},
        transitions: cutOverride?.transitions ?? {},
      })
    },
    [shotRows, cutOverride, saveCutOverride],
  )

  const handleUpdateShotCut = useCallback(
    async (
      shotRef: string,
      patch: { durationMicros?: number; transition?: CutTransitionKind; omitted?: boolean },
    ) => {
      const nextDurations = { ...(cutOverride?.durationOverridesMicros ?? {}) }
      if (typeof patch.durationMicros === 'number') {
        nextDurations[shotRef] = patch.durationMicros
      }
      const nextTransitions = { ...(cutOverride?.transitions ?? {}) }
      if (patch.transition) {
        nextTransitions[shotRef] = patch.transition
      }
      const nextOmittedSet = new Set(cutOverride?.omittedShotRefs ?? [])
      if (typeof patch.omitted === 'boolean') {
        if (patch.omitted) nextOmittedSet.add(shotRef)
        else nextOmittedSet.delete(shotRef)
      }
      await saveCutOverride({
        shotOrder: cutOverride?.shotOrder ?? shotRows.map((r) => r.shotRef),
        omittedShotRefs: Array.from(nextOmittedSet),
        durationOverridesMicros: nextDurations,
        transitions: nextTransitions,
      })
    },
    [shotRows, cutOverride, saveCutOverride],
  )

  const handleResetCut = useCallback(async () => {
    if (!activeCutEpisode) return
    setCutBusy(true)
    try {
      const res = await rpc.call<{ reset?: boolean }>('drama.cut.reset', { episodeRef: activeCutEpisode })
      if (!res.ok) {
        setNotice({ tone: 'bad', text: res.error.message })
        return
      }
      setCutOverride(null)
      setNotice({ tone: 'ok', text: t('cutResetDone') })
    } finally {
      setCutBusy(false)
    }
  }, [rpc, activeCutEpisode, t])

  const episodeMetrics = useMemo(() => {
    const map = new Map<string, { shotCount: number; totalMicros: number; approvedCount: number }>()
    for (const sb of storyboards) {
      const ep = episodeOfBoard(sb)
      const rows = ((details[sb.elementId]?.payload ?? {}) as { rows?: StoryboardRow[] }).rows ?? []
      const prev = map.get(ep) ?? { shotCount: 0, totalMicros: 0, approvedCount: 0 }
      prev.shotCount += rows.length
      for (const r of rows) {
        prev.totalMicros += r.plannedDurationMicros
        const st = reviewsByShot[r.shotRef]?.status
        if (st === 'approved' || st === 'locked') prev.approvedCount += 1
      }
      map.set(ep, prev)
    }
    return map
  }, [storyboards, details, reviewsByShot, episodeOfBoard])
  const totalMicros = shotRows.reduce((sum, r) => sum + r.plannedDurationMicros, 0)
  const assetRows = assetTables.flatMap(
    (at) => ((details[at.elementId]?.payload ?? {}) as { assets?: AssetRow[] }).assets ?? [],
  )
  const readyCount = assetRows.filter((a) => Object.values(a.axes).every((raw) => statusTone(raw) === 'ok')).length
  const approvedShotCount = shotRows.filter((r) => {
    const st = reviewsByShot[r.shotRef]?.status
    return st === 'approved' || st === 'locked'
  }).length
  const firstBoard = storyboards[0]

  const { eikonaBindableItems, masterBindings } = useMemo(() => {
    const bindables: EikonaBindableItem[] = []
    const masters: EikonaBindableItem[] = []
    for (const el of eikonaElements) {
      const payload = (details[el.elementId]?.payload ?? {}) as Record<string, unknown>
      if (el.kind === 'eikona.candidate_group') {
        const cands = Array.isArray(payload.candidates)
          ? (payload.candidates as Array<{ artifactId?: string; handle?: string; sha256?: string }>)
          : []
        for (const c of cands) {
          const id = `${el.elementId}:${c.artifactId ?? c.handle ?? c.sha256 ?? 'cand'}`
          bindables.push({
            id,
            label: `${c.handle ?? c.artifactId ?? el.title}${c.sha256 ? '' : ` (${el.title})`}`,
            sha256: typeof c.sha256 === 'string' && c.sha256 ? c.sha256 : undefined,
            elementId: el.elementId,
            artifactId: c.artifactId,
            handle: c.handle,
            sourceRef: el.sourceRef,
            kind: 'candidate',
          })
        }
      } else if (el.kind === 'eikona.master_binding') {
        const sha = typeof payload.sha256 === 'string' && payload.sha256 ? payload.sha256 : undefined
        const handle = typeof payload.handle === 'string' ? payload.handle : undefined
        const artifactId = typeof payload.artifactId === 'string' ? payload.artifactId : undefined
        const item: EikonaBindableItem = {
          id: el.elementId,
          label: el.title,
          sha256: sha,
          elementId: el.elementId,
          artifactId,
          handle,
          sourceRef: el.sourceRef,
          kind: 'master',
        }
        masters.push(item)
        bindables.push(item)
      }
    }
    return { eikonaBindableItems: bindables, masterBindings: masters }
  }, [eikonaElements, details])

  const uniqueScenes = useMemo(
    () => Array.from(new Set(shotRows.map((r) => r.sceneRef).filter(Boolean))),
    [shotRows],
  )

  const matchesShotFilters = useCallback(
    (row: StoryboardRow): boolean => {
      if (sceneFilter !== 'all' && row.sceneRef !== sceneFilter) return false
      const reviewRecord = reviewsByShot[row.shotRef]
      const reviewStatus = reviewRecord?.status ?? 'draft'
      if (reviewFilter !== 'all' && reviewStatus !== reviewFilter) return false
      if (mediaFilter !== 'all') {
        const summary = shotReadinessSummary(row.linkedMedia)
        if (mediaFilter === 'missing_visual' && summary.hasVisual) return false
        if (mediaFilter === 'missing_audio' && summary.hasAudio) return false
        if (mediaFilter === 'missing_video' && summary.hasVideo) return false
      }
      const q = shotSearch.trim().toLowerCase()
      if (q) {
        const visibleText = Object.entries(row.cells)
          .filter(([k]) => !row.restrictedFields.includes(k))
          .map(([, v]) => formatCell(v))
          .join(' ')
        const hay = `${row.shotRef} ${row.sceneRef} ${visibleText} ${reviewRecord?.note ?? ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    },
    [sceneFilter, reviewFilter, mediaFilter, shotSearch, reviewsByShot],
  )

  const filteredAllShots = useMemo(
    () => shotRows.filter(matchesShotFilters),
    [shotRows, matchesShotFilters],
  )

  const selectedEntry = useMemo(
    () => (selectedShotRef ? shotEntries.find((e) => e.row.shotRef === selectedShotRef) : undefined),
    [selectedShotRef, shotEntries],
  )

  const navShots = filteredAllShots.length > 0 ? filteredAllShots : shotRows
  const selectedNavIndex = selectedShotRef ? navShots.findIndex((r) => r.shotRef === selectedShotRef) : -1
  const hasPrevShot = selectedNavIndex > 0
  const hasNextShot = selectedNavIndex >= 0 && selectedNavIndex < navShots.length - 1

  const handlePrevShot = useCallback(() => {
    if (selectedNavIndex > 0) {
      const prev = navShots[selectedNavIndex - 1]
      if (prev) setSelectedShotRef(prev.shotRef)
    }
  }, [navShots, selectedNavIndex])

  const handleNextShot = useCallback(() => {
    if (selectedNavIndex >= 0 && selectedNavIndex < navShots.length - 1) {
      const next = navShots[selectedNavIndex + 1]
      if (next) setSelectedShotRef(next.shotRef)
    }
  }, [navShots, selectedNavIndex])

  const readinessStats = useMemo(() => {
    const counts: Record<ShotReviewStatus, number> = {
      locked: 0,
      approved: 0,
      in_review: 0,
      needs_revision: 0,
      draft: 0,
    }
    let totalFilledRoles = 0
    for (const row of shotRows) {
      const st = reviewsByShot[row.shotRef]?.status ?? 'draft'
      counts[st] += 1
      totalFilledRoles += shotReadinessSummary(row.linkedMedia).filledCount
    }
    const maxRoles = shotRows.length * 6
    const mediaCompletenessPct = maxRoles > 0 ? Math.round((totalFilledRoles / maxRoles) * 100) : 0
    return { counts, mediaCompletenessPct }
  }, [shotRows, reviewsByShot])

  useEffect(() => {
    publishTheaterRoomBadges({
      'muweave-drama': {
        count: readinessStats.counts.needs_revision,
        tone: 'warn',
      },
    })
  }, [readinessStats.counts.needs_revision])

  const toggleSelectShot = useCallback((shotRef: string) => {
    setSelectedShotRefs((prev) => {
      const next = new Set(prev)
      if (next.has(shotRef)) next.delete(shotRef)
      else next.add(shotRef)
      return next
    })
  }, [])

  const handleBatchReview = useCallback(
    async (targetStatus: ShotReviewStatus) => {
      const refs = Array.from(selectedShotRefs)
      if (refs.length === 0) return
      setBatchBusy(true)
      try {
        const items: ShotReviewSetInputV1[] = refs.map((shotRef) => {
          const entry = shotEntries.find((e) => e.row.shotRef === shotRef)
          const existing = reviewsByShot[shotRef]
          return {
            shotRef,
            ...(entry?.row.sceneRef ? { sceneRef: entry.row.sceneRef } : {}),
            ...(entry?.episodeRef ? { episodeRef: entry.episodeRef } : {}),
            status: targetStatus,
            ...(existing?.note ? { note: existing.note } : {}),
            ...(existing?.tags ? { tags: existing.tags } : {}),
            expectedRevision: existing?.revision ?? 0,
          }
        })
        const res = await rpc.call<ShotReviewBatchResultV1>('drama.shot.review.batch', { items })
        if (!res.ok) {
          setNotice({ tone: 'bad', text: res.error.message })
          return
        }
        setReviewsByShot((prev) => {
          const next = { ...prev }
          for (const item of res.data.results) {
            if (item.ok && item.record) {
              next[item.shotRef] = item.record
            }
          }
          return next
        })
        if (res.data.failedCount > 0) {
          setNotice({
            tone: 'warn',
            text: `${t('batchDone')}: ${res.data.succeededCount}/${refs.length} (${t('batchPartialConflict')}: ${res.data.failedCount})`,
          })
        } else {
          setNotice({
            tone: 'ok',
            text: `${t('batchDone')}: ${res.data.succeededCount}/${refs.length}`,
          })
          setSelectedShotRefs(new Set())
        }
      } finally {
        setBatchBusy(false)
      }
    },
    [rpc, selectedShotRefs, shotEntries, reviewsByShot, t],
  )

  const handleBatchStageAgent = useCallback(() => {
    const refs = Array.from(selectedShotRefs)
    if (refs.length === 0) return
    const lines: string[] = []
    for (const shotRef of refs) {
      const entry = shotEntries.find((e) => e.row.shotRef === shotRef)
      if (!entry) continue
      lines.push(
        `[ScaenaShot breakdown=${entry.episodeRef ?? 'drama'} scene=${entry.row.sceneRef} shot=${entry.row.shotRef}]`,
      )
    }
    stageItemToFloatingAgent({
      kind: 'element',
      ref: `drama:batch:${refs.join(',')}`,
      label: `${refs.length} ${t('shotCount')}`,
      serializedLine: lines.join('\n'),
    })
    setNotice({ tone: 'info', text: `${t('batchStagedNotice')} (${refs.length})` })
  }, [selectedShotRefs, shotEntries, t])

  // Reverse focus from @ chips or Workbench "Locate on Canvas"
  useEffect(() => {
    if (!pendingFocus) return
    if (pendingFocus.roomId && pendingFocus.roomId !== DRAMA_PANEL_ID) return
    if (dramaElements.length === 0) return

    const rawShot = extractRawRefQueryParam(pendingFocus.rawRef, 'shot')
    const rawAsset = extractRawRefQueryParam(pendingFocus.rawRef, 'asset')
    const subRef = pendingFocus.subRef

    // 1. Check for Drama asset table / assetRef match
    const directAssetTable = assetTables.find((at) => at.elementId === pendingFocus.elementId)
    const targetAssetRef = rawAsset ?? (directAssetTable ? subRef : subRef?.startsWith('asset:') ? subRef : undefined)

    if (directAssetTable || targetAssetRef) {
      const candidateTables = directAssetTable ? [directAssetTable] : assetTables
      if (candidateTables.length === 0) return
      // Wait for element details before consuming so assetRef lookup is accurate
      const loadedTables = candidateTables.filter((at) => Boolean(details[at.elementId]))
      if (loadedTables.length === 0) return

      let matchedTable: MuweaveElementSummaryV1 | undefined
      let matchedAsset: AssetRow | undefined
      for (const tbl of loadedTables) {
        const rows = ((details[tbl.elementId]?.payload ?? {}) as { assets?: AssetRow[] }).assets ?? []
        if (targetAssetRef) {
          const exact = rows.find((a) => a.assetRef === targetAssetRef)
          if (exact) {
            matchedTable = tbl
            matchedAsset = exact
            break
          }
        } else if (rows.length > 0) {
          matchedTable = tbl
          matchedAsset =
            rows.find((a) => !Object.values(a.axes).every((raw) => statusTone(raw) === 'ok')) ?? rows[0]
          break
        }
      }

      if (matchedTable && matchedAsset) {
        const nextFocusId = dramaAssetItemId(matchedTable.elementId, matchedAsset.assetRef)
        clickDramaStageTab('assets')
        setAssetsView('infinite')
        setFocusAssetItemId(undefined)
        queueMicrotask(() => setFocusAssetItemId(nextFocusId))
        consumePendingFocusRef(pendingFocus.nonce)
        return
      }
      if (directAssetTable) {
        clickDramaStageTab('assets')
        setAssetsView('infinite')
        consumePendingFocusRef(pendingFocus.nonce)
        return
      }
    }

    // 2. Check for storyboard / shotRef match
    const directBoard = storyboards.find((sb) => sb.elementId === pendingFocus.elementId)
    const candidateShotRef = rawShot ?? subRef
    const matchedShot = candidateShotRef
      ? shotRows.find((r) => r.shotRef === candidateShotRef)
      : undefined

    if (directBoard && !details[directBoard.elementId]) {
      return
    }

    if (matchedShot) {
      clickDramaStageTab('storyboard')
      setSelectedShotRef(matchedShot.shotRef)
      consumePendingFocusRef(pendingFocus.nonce)
      return
    }

    if (directBoard) {
      const boardRows = ((details[directBoard.elementId]?.payload ?? {}) as { rows?: StoryboardRow[] }).rows ?? []
      clickDramaStageTab('storyboard')
      if (boardRows[0]) {
        setSelectedShotRef(boardRows[0].shotRef)
      }
      consumePendingFocusRef(pendingFocus.nonce)
    }
  }, [assetTables, details, dramaElements.length, pendingFocus, shotRows, storyboards])

  const viewSwitch = (
    <Segmented<ViewMode>
      label={coreT('viewModeLabel')}
      value={view}
      options={[
        { value: 'cards', label: coreT('viewCards') },
        { value: 'table', label: coreT('viewTable') },
      ]}
      onChange={setView}
    />
  )

  const infiniteLabelRaw = t('viewInfinite')
  const infiniteLabel =
    infiniteLabelRaw && infiniteLabelRaw !== 'viewInfinite'
      ? infiniteLabelRaw
      : lang === 'en'
        ? 'Infinite'
        : '无限画布'

  const assetsViewSwitch = (
    <Segmented<AssetsViewMode>
      label={coreT('viewModeLabel')}
      value={assetsView}
      options={[
        { value: 'cards', label: coreT('viewCards') },
        { value: 'table', label: coreT('viewTable') },
        { value: 'infinite', label: infiniteLabel },
      ]}
      onChange={setAssetsView}
    />
  )

  const handleReviewSaved = useCallback((record: ShotReviewRecordV1) => {
    setReviewsByShot((prev) => ({
      ...prev,
      [record.shotRef]: record,
    }))
  }, [])

  const qcStripNode = qcReport ? (
    <section className="dr-qc-strip mw-stack" data-gap="xs" data-drama-qc-strip="true" aria-label={t('qcTitle')}>
      <div className="dr-qc-head mw-spread">
        <div className="mw-row" data-gap="xs">
          <span className="mw-eyebrow">{t('qcTitle')}</span>
          <strong className="dr-qc-score mw-num" data-qc-score={String(qcReport.score)}>
            {qcReport.score}/100
          </strong>
          <StatusTag
            status={qcReport.readyForDelivery ? 'ready' : 'blocked'}
            lang={lang}
            label={qcReport.readyForDelivery ? t('qcReady') : t('qcBlocked')}
          />
          <span className="dr-qc-counts mw-row" data-gap="xs">
            <span className="mw-chip" data-qc-count="blocker">
              {t('qcBlocker')} {qcReport.counts.blocker}
            </span>
            <span className="mw-chip" data-qc-count="warning">
              {t('qcWarning')} {qcReport.counts.warning}
            </span>
            <span className="mw-chip" data-qc-count="pass">
              {t('qcPass')} {qcReport.counts.pass}
            </span>
          </span>
        </div>
        <div className="mw-row" data-gap="xs">
          <button
            type="button"
            className="mw-dsh-btn"
            data-size="sm"
            data-variant="ghost"
            data-qc-refresh="true"
            disabled={qcLoading}
            onClick={() => void loadQcReport()}
          >
            {t('qcRefresh')}
          </button>
          {qcReport.findings.length > 0 ? (
            <button
              type="button"
              className="mw-dsh-btn"
              data-size="sm"
              data-variant="ghost"
              data-qc-toggle="true"
              aria-expanded={qcExpanded}
              onClick={() => setQcExpanded((prev) => !prev)}
            >
              {qcExpanded ? t('qcCollapse') : t('qcExpand')}
            </button>
          ) : null}
        </div>
      </div>

      {qcExpanded && qcReport.findings.length > 0 ? (
        <div className="dr-qc-findings mw-stack" data-gap="xs">
          {qcReport.findings.map((finding, idx) => {
            const tone = finding.severity === 'blocker' ? 'bad' : finding.severity === 'warning' ? 'warn' : 'ok'
            if (finding.shotRef) {
              return (
                <button
                  key={`${finding.code}-${finding.shotRef}-${idx}`}
                  type="button"
                  className="dr-qc-finding mw-row"
                  data-gap="xs"
                  data-severity={finding.severity}
                  data-qc-finding-shot={finding.shotRef}
                  title={finding.suggestion ?? finding.message}
                  onClick={() => setSelectedShotRef(finding.shotRef!)}
                >
                  <ToneDot tone={tone} />
                  <span className="mw-dsh-code">{finding.shotRef}</span>
                  <span>{finding.message}</span>
                  {finding.suggestion ? <span className="mw-dsh-muted">· {finding.suggestion}</span> : null}
                </button>
              )
            }
            return (
              <div
                key={`${finding.code}-${idx}`}
                className="dr-qc-finding mw-row"
                data-gap="xs"
                data-severity={finding.severity}
              >
                <ToneDot tone={tone} />
                <span>{finding.message}</span>
                {finding.suggestion ? <span className="mw-dsh-muted">· {finding.suggestion}</span> : null}
              </div>
            )
          })}
        </div>
      ) : null}
    </section>
  ) : null

  const scriptViewProps = { elements: scriptRoom.views[scriptRoom.subview], details: scriptRoom.details, t, coreT }

  return (
    <WorkspaceShell
      title={t('panelTitle')}
      rpc={rpc}
      t={coreT}
      stage={['script', 'storyboard']}
      immersiveCanvas={assetsTabActive && assetsView === 'infinite'}
      notice={notice}
      onDismissNotice={() => setNotice(null)}
      onSyncRequested={async () => {
        await loadAll()
        await loadCutOverride()
        await loadQcReport()
      }}
      projectBar={
        episodes.length > 0 ? (
          <div
            className="dr-episode-bar mw-row"
            data-gap="xs"
            data-episode-switcher="true"
            role="group"
            aria-label={t('episodeFilterLabel')}
          >
            <button
              type="button"
              className="dr-episode-pill mw-dsh-btn"
              data-size="sm"
              data-variant="ghost"
              data-episode-pill="all"
              aria-pressed={selectedEpisode === 'all'}
              onClick={() => setSelectedEpisode('all')}
            >
              {t('allEpisodes')}
            </button>
            {episodes.map((ep) => {
              const metrics = episodeMetrics.get(ep)
              return (
                <button
                  key={ep}
                  type="button"
                  className="dr-episode-pill mw-dsh-btn"
                  data-size="sm"
                  data-variant="ghost"
                  data-episode-pill={ep}
                  aria-pressed={selectedEpisode === ep}
                  onClick={() => setSelectedEpisode(ep)}
                >
                  {ep}
                  {metrics ? (
                    <>
                      {' · '}{metrics.shotCount}{t('shotCount')} · {formatDurationSec(metrics.totalMicros)}
                      {t('seconds')} · {metrics.approvedCount}/{metrics.shotCount}
                    </>
                  ) : null}
                </button>
              )
            })}
          </div>
        ) : undefined
      }
      rightInspector={
        selectedEntry ? (
          <ShotInspector
            rpc={rpc}
            shot={selectedEntry.row}
            storyboardElementId={selectedEntry.storyboardElementId}
            episodeRef={selectedEntry.episodeRef}
            review={reviewsByShot[selectedEntry.row.shotRef]}
            eikonaItems={eikonaBindableItems}
            onClose={() => setSelectedShotRef(null)}
            onPrevShot={hasPrevShot ? handlePrevShot : undefined}
            onNextShot={hasNextShot ? handleNextShot : undefined}
            hasPrev={hasPrevShot}
            hasNext={hasNextShot}
            allShots={navShots}
            allReviews={reviewsByShot}
            onSelectShot={setSelectedShotRef}
            cutDurationMicros={
              cutOverride?.durationOverridesMicros?.[selectedEntry.row.shotRef] ??
              selectedEntry.row.plannedDurationMicros
            }
            cutTransition={cutOverride?.transitions?.[selectedEntry.row.shotRef] ?? 'cut'}
            cutOmitted={omittedShotSet.has(selectedEntry.row.shotRef)}
            onUpdateCut={(patch) => handleUpdateShotCut(selectedEntry.row.shotRef, patch)}
            onReviewSaved={handleReviewSaved}
            onReloadReviews={loadReviews}
            onMediaChanged={loadAll}
            t={t}
            coreT={coreT}
          />
        ) : undefined
      }
      hero={
        <RoomHero
          eyebrow={t('heroEyebrow')}
          title={firstBoard?.title ?? t('heroEmptyTitle')}
          lede={firstBoard?.subtitle ?? t('heroLede')}
          stats={[
            { icon: 'image', value: shotRows.length, label: t('shotCount') },
            { icon: 'play', value: formatDurationSec(totalMicros), label: t('statDuration') },
            { icon: 'check', value: `${readyCount}/${assetRows.length}`, label: t('statReady') },
            { icon: 'star', value: `${approvedShotCount}/${shotRows.length}`, label: t('statApproved') },
          ]}
          cover={<CoverCollage covers={covers} posterTitle={firstBoard?.title ?? t('roomTitle')} posterMeta="Scaena" />}
        />
      }
      stageTabs={[
        {
          id: 'storyboard',
          label: () => t('tabStoryboard'),
          render: () =>
            storyboards.length === 0 ? (
              <EmptyState>{coreT('emptyElements')}</EmptyState>
            ) : (
              <div className="mw-stack" data-gap="lg">
                {qcStripNode}

                <div className="dr-readiness-strip mw-stack" data-gap="xs" data-drama-readiness-strip="true">
                  <div className="mw-spread">
                    <span className="mw-eyebrow">{t('readinessStripTitle')}</span>
                    <span className="mw-dsh-muted" data-media-completeness={String(readinessStats.mediaCompletenessPct)}>
                      {t('mediaCompleteness')}: <b>{readinessStats.mediaCompletenessPct}%</b>
                    </span>
                  </div>
                  <div className="mw-row" data-gap="xs" role="group" aria-label={t('readinessStripTitle')}>
                    {(['locked', 'approved', 'in_review', 'needs_revision', 'draft'] as const).map((st) => {
                      const count = readinessStats.counts[st]
                      const active = reviewFilter === st
                      return (
                        <button
                          key={st}
                          type="button"
                          className="mw-dsh-btn"
                          data-size="sm"
                          data-variant="ghost"
                          data-readiness-segment={st}
                          aria-pressed={active}
                          onClick={() => setReviewFilter((prev) => (prev === st ? 'all' : st))}
                        >
                          {reviewStatusLabel(st, t)} · {count}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {selectedShotRefs.size > 0 ? (
                  <div className="dr-batch-bar mw-spread" data-drama-batch-bar="true" role="region" aria-label={t('batchSelected')}>
                    <span className="mw-title">
                      {selectedShotRefs.size} {t('batchSelected')}
                    </span>
                    <div className="mw-row" data-gap="xs">
                      <button
                        type="button"
                        className="mw-dsh-btn"
                        data-size="sm"
                        data-variant="quiet"
                        data-batch-action="in_review"
                        disabled={batchBusy}
                        onClick={() => void handleBatchReview('in_review')}
                      >
                        {t('batchMarkInReview')}
                      </button>
                      <button
                        type="button"
                        className="mw-dsh-btn"
                        data-size="sm"
                        data-variant="primary"
                        data-batch-action="approved"
                        disabled={batchBusy}
                        onClick={() => void handleBatchReview('approved')}
                      >
                        {t('batchApprove')}
                      </button>
                      <button
                        type="button"
                        className="mw-dsh-btn"
                        data-size="sm"
                        data-variant="quiet"
                        data-batch-action="stage-agent"
                        disabled={batchBusy}
                        onClick={handleBatchStageAgent}
                      >
                        {t('batchStageAgent')}
                      </button>
                      <button
                        type="button"
                        className="mw-dsh-btn"
                        data-size="sm"
                        data-variant="ghost"
                        data-batch-action="clear"
                        disabled={batchBusy}
                        onClick={() => setSelectedShotRefs(new Set())}
                      >
                        {t('batchClear')}
                      </button>
                    </div>
                  </div>
                ) : null}

                <div className="dr-filter-bar mw-spread" data-storyboard-filter-bar="true">
                  <div className="mw-row" data-gap="xs">
                    <input
                      type="search"
                      className="mw-dsh-input"
                      aria-label={t('shotSearchPlaceholder')}
                      placeholder={t('shotSearchPlaceholder')}
                      data-drama-shot-search="true"
                      value={shotSearch}
                      onChange={(ev) => setShotSearch(ev.target.value)}
                    />
                    <select
                      className="mw-dsh-input"
                      aria-label={t('colScene')}
                      data-filter-scene="true"
                      value={sceneFilter}
                      onChange={(ev) => setSceneFilter(ev.target.value)}
                    >
                      <option value="all">{t('filterAllScenes')}</option>
                      {uniqueScenes.map((sc) => (
                        <option key={sc} value={sc}>
                          {sc}
                        </option>
                      ))}
                    </select>
                    <select
                      className="mw-dsh-input"
                      aria-label={t('reviewStatusLabel')}
                      data-filter-review="true"
                      value={reviewFilter}
                      onChange={(ev) => setReviewFilter(ev.target.value as 'all' | ShotReviewStatus)}
                    >
                      <option value="all">{t('filterReviewAll')}</option>
                      {REVIEW_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {reviewStatusLabel(st, t)}
                        </option>
                      ))}
                    </select>
                    <select
                      className="mw-dsh-input"
                      aria-label={t('colMedia')}
                      data-filter-media="true"
                      value={mediaFilter}
                      onChange={(ev) => setMediaFilter(ev.target.value as MissingMediaFilter)}
                    >
                      <option value="all">{t('filterMediaAll')}</option>
                      <option value="missing_visual">{t('filterMissingVisual')}</option>
                      <option value="missing_audio">{t('filterMissingAudio')}</option>
                      <option value="missing_video">{t('filterMissingVideo')}</option>
                    </select>
                  </div>
                  <div className="mw-row" data-gap="xs">
                    <button
                      type="button"
                      className="mw-dsh-btn"
                      data-size="sm"
                      data-variant="quiet"
                      data-animatic-toggle="true"
                      aria-expanded={animaticOpen}
                      onClick={() => setAnimaticOpen((open) => !open)}
                    >
                      {animaticOpen ? t('animaticClose') : t('animaticOpen')}
                    </button>
                    {viewSwitch}
                  </div>
                </div>

                {cutOverride && cutOverrideCount > 0 ? (
                  <div className="dr-cut-banner mw-spread" data-drama-cut-banner="true" role="status">
                    <span className="mw-dsh-muted">
                      {t('cutBannerLabel')} ({cutOverrideCount} {t('cutModifiedItems')} · v{cutOverride.revision})
                    </span>
                    <button
                      type="button"
                      className="mw-dsh-btn"
                      data-size="sm"
                      data-variant="ghost"
                      data-drama-cut-reset="true"
                      disabled={cutBusy}
                      onClick={() => void handleResetCut()}
                    >
                      {t('cutResetBtn')}
                    </button>
                  </div>
                ) : null}

                {animaticOpen ? (
                  <AnimaticPlayer
                    rpc={rpc}
                    rows={filteredAllShots.filter((r) => !omittedShotSet.has(r.shotRef))}
                    reviews={reviewsByShot}
                    initialShotRef={selectedShotRef ?? undefined}
                    onSelectShot={(ref) => setSelectedShotRef(ref)}
                    t={coreT}
                  />
                ) : null}

                {visibleStoryboards.map((sb) => {
                  const pl = (details[sb.elementId]?.payload ?? {}) as { rows?: StoryboardRow[] }
                  const rows = applyCutToRows(pl.rows ?? []).filter(matchesShotFilters)
                  const restricted = Array.from(new Set(rows.flatMap((r) => r.restrictedFields)))
                  return (
                    <section key={sb.elementId} className="mw-stack" data-gap="sm">
                      <SectionHead
                        title={sb.title}
                        meta={sb.subtitle}
                        actions={<StatusTag status={sb.status} lang={lang} />}
                      />
                      {view === 'cards' ? (
                        <div className="mw-board" data-drama-shot-board="true">
                          {rows.map((row, rowIdx) => {
                            const fields = Object.entries(row.cells)
                              .filter(([k]) => !row.restrictedFields.includes(k))
                              .map(([, v]) => formatCell(v))
                            const review = reviewsByShot[row.shotRef]
                            const reviewStatus = review?.status ?? 'draft'
                            const isOmitted = omittedShotSet.has(row.shotRef)
                            return (
                              <MediaCard
                                key={row.shotRef}
                                ratio="16 / 10"
                                data-muweave-shot-card={row.shotRef}
                                data-shot-omitted={isOmitted ? 'true' : undefined}
                                data-selected={selectedShotRef === row.shotRef ? 'true' : undefined}
                                media={
                                  <ShotMedia
                                    rpc={rpc}
                                    linked={row.linkedMedia}
                                    alt={`${pad2(row.order)} ${row.shotRef}`}
                                    poster={<Poster title={pad2(row.order)} meta={row.sceneRef} />}
                                  />
                                }
                                title={`${pad2(row.order)} · ${formatDurationSec(row.plannedDurationMicros)} ${t('seconds')}`}
                                meta={<span className="mw-dsh-code">{row.shotRef}</span>}
                                actions={
                                  <div className="mw-row" data-gap="xs">
                                    <input
                                      type="checkbox"
                                      aria-label={`${t('selectShot')} ${row.shotRef}`}
                                      data-shot-select={row.shotRef}
                                      checked={selectedShotRefs.has(row.shotRef)}
                                      onChange={() => toggleSelectShot(row.shotRef)}
                                    />
                                    <IconButton
                                      icon="edit"
                                      size="sm"
                                      label={`${t('inspectShot')} ${row.shotRef}`}
                                      data-inspect-shot={row.shotRef}
                                      onClick={() => setSelectedShotRef(row.shotRef)}
                                    />
                                    <IconButton
                                      icon="at"
                                      size="sm"
                                      label={coreT('insertRefChip')}
                                      onClick={() =>
                                        stageItemToFloatingAgent({
                                          kind: 'element',
                                          ref: `${sb.elementId}:${row.shotRef}`,
                                          label: `${row.sceneRef}/${row.shotRef}`,
                                          serializedLine: `[ScaenaShot breakdown=${sb.sourceRef} scene=${row.sceneRef} shot=${row.shotRef}]`,
                                        })
                                      }
                                    />
                                  </div>
                                }
                              >
                                <div className="mw-spread">
                                  <span data-shot-review-badge={reviewStatus}>
                                    <StatusTag
                                      status={reviewStatus}
                                      lang={lang}
                                      label={reviewStatusLabel(reviewStatus, t)}
                                    />
                                  </span>
                                  <RoleReadinessDots linked={row.linkedMedia} t={t} />
                                </div>
                                {fields.length > 0 ? (
                                  <span className="mw-dsh-muted mw-clamp-2" title={fields.join(' · ')}>
                                    {fields.join(' · ')}
                                  </span>
                                ) : null}
                                <div className="mw-spread">
                                  <ShotGenerateButton
                                    t={coreT}
                                    shotRef={row.shotRef}
                                    prompt={shotDescription(row.cells, row.restrictedFields)}
                                    anchor={{ ...(sb.sourceRef ? { episodeRef: sb.sourceRef } : {}), sceneRef: row.sceneRef }}
                                  />
                                  <button
                                    type="button"
                                    className="mw-dsh-btn"
                                    data-size="sm"
                                    data-variant="ghost"
                                    data-inspect-shot-btn={row.shotRef}
                                    onClick={() => setSelectedShotRef(row.shotRef)}
                                  >
                                    {t('inspectShot')}
                                  </button>
                                </div>
                                <div className={`dr-cut-controls mw-row${isOmitted ? ' dr-shot-omitted' : ''}`} data-gap="xs">
                                  <button
                                    type="button"
                                    className="mw-dsh-btn"
                                    data-size="sm"
                                    data-variant="ghost"
                                    data-cut-move-up={row.shotRef}
                                    disabled={cutBusy || rowIdx === 0}
                                    onClick={() => void handleMoveShot(row.shotRef, -1)}
                                  >
                                    ↑
                                  </button>
                                  <button
                                    type="button"
                                    className="mw-dsh-btn"
                                    data-size="sm"
                                    data-variant="ghost"
                                    data-cut-move-down={row.shotRef}
                                    disabled={cutBusy || rowIdx === rows.length - 1}
                                    onClick={() => void handleMoveShot(row.shotRef, 1)}
                                  >
                                    ↓
                                  </button>
                                  <button
                                    type="button"
                                    className="mw-dsh-btn"
                                    data-size="sm"
                                    data-variant="ghost"
                                    data-cut-toggle-omit={row.shotRef}
                                    disabled={cutBusy}
                                    onClick={() => void handleToggleOmitShot(row.shotRef)}
                                  >
                                    {isOmitted ? t('cutRestore') : t('cutOmit')}
                                  </button>
                                  {isOmitted ? <span className="mw-chip">{t('cutOmittedBadge')}</span> : null}
                                </div>
                              </MediaCard>
                            )
                          })}
                        </div>
                      ) : (
                        <div className="mw-table-wrap">
                          <table className="mw-table">
                            <thead>
                              <tr>
                                <th data-num="true">{t('colOrder')}</th>
                                <th>{t('colShot')}</th>
                                <th data-num="true">{t('colDuration')}</th>
                                <th>{t('colReview')}</th>
                                <th>{t('colMedia')}</th>
                                <th>{t('colCells')}</th>
                                <th aria-label={t('inspectShot')} />
                              </tr>
                            </thead>
                            <tbody>
                              {rows.map((row) => {
                                const reviewStatus = reviewsByShot[row.shotRef]?.status ?? 'draft'
                                return (
                                  <tr key={row.shotRef}>
                                    <td data-num="true">
                                      <span className="mw-row" data-gap="xs">
                                        <input
                                          type="checkbox"
                                          aria-label={`${t('selectShot')} ${row.shotRef}`}
                                          data-shot-select={row.shotRef}
                                          checked={selectedShotRefs.has(row.shotRef)}
                                          onChange={() => toggleSelectShot(row.shotRef)}
                                        />
                                        {row.order}
                                      </span>
                                    </td>
                                    <td>
                                      <div className="mw-stack" data-gap="xs">
                                        <span className="mw-dsh-code">{row.shotRef}</span>
                                        <span className="mw-dsh-muted">{row.sceneRef}</span>
                                      </div>
                                    </td>
                                    <td data-num="true">{formatDurationSec(row.plannedDurationMicros)}s</td>
                                    <td>
                                      <span data-shot-review-badge={reviewStatus}>
                                        <StatusTag
                                          status={reviewStatus}
                                          lang={lang}
                                          label={reviewStatusLabel(reviewStatus, t)}
                                        />
                                      </span>
                                    </td>
                                    <td>
                                      <RoleReadinessDots linked={row.linkedMedia} t={t} />
                                    </td>
                                    <td>
                                      <div className="mw-row" data-gap="xs">
                                        {Object.entries(row.cells)
                                          .filter(([k]) => !row.restrictedFields.includes(k))
                                          .map(([k, v]) => (
                                            <span key={k} className="mw-chip" title={k}>
                                              {formatCell(v)}
                                            </span>
                                          ))}
                                      </div>
                                    </td>
                                    <td>
                                      <div className="mw-row" data-gap="xs">
                                        <button
                                          type="button"
                                          className="mw-dsh-btn"
                                          data-size="sm"
                                          data-variant="ghost"
                                          data-inspect-shot-btn={row.shotRef}
                                          onClick={() => setSelectedShotRef(row.shotRef)}
                                        >
                                          {t('inspectShot')}
                                        </button>
                                        <IconButton
                                          icon="at"
                                          size="sm"
                                          label={coreT('insertRefChip')}
                                          onClick={() =>
                                            stageItemToFloatingAgent({
                                              kind: 'element',
                                              ref: `${sb.elementId}:${row.shotRef}`,
                                              label: `${row.sceneRef}/${row.shotRef}`,
                                              serializedLine: `[ScaenaShot breakdown=${sb.sourceRef} scene=${row.sceneRef} shot=${row.shotRef}]`,
                                            })
                                          }
                                        />
                                      </div>
                                    </td>
                                  </tr>
                                )
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                      {restricted.length > 0 ? (
                        <p className="mw-dsh-muted">
                          {t('restrictedNote')}：{restricted.join(', ')}
                        </p>
                      ) : null}
                    </section>
                  )
                })}
              </div>
            ),
        },
        {
          id: 'scenes',
          label: () => t('tabScenes'),
          render: ({ onPinCompare }) => (
            <div className="mw-stack" data-gap="md">
              <Segmented<ScriptSubview>
                label={t('scriptViewLabel')}
                value={scriptRoom.subview}
                options={[
                  { value: 'dual-timeline', label: t('tabDualTimeline') },
                  { value: 'scene-cards', label: t('tabSceneCards') },
                  { value: 'context-graph', label: t('tabGraph') },
                  { value: 'candidate-diff', label: t('tabDiff') },
                ]}
                onChange={scriptRoom.setSubview}
              />
              {scriptRoom.subview === 'dual-timeline' ? (
                <DualTimeline
                  {...scriptViewProps}
                  sceneCardByRef={scriptRoom.sceneCardByRef}
                  episodeBySceneRef={scriptRoom.episodeBySceneRef}
                  selectedEpisode={selectedEpisode}
                  onSelectScene={scriptRoom.selectTimelineScene}
                />
              ) : null}
              {scriptRoom.subview === 'scene-cards' ? (
                <>
                  <p className="mw-dsh-muted">{t('scriptReviewPolicy')}</p>
                  <SceneCards {...scriptViewProps} room={scriptRoom} onPinCompare={onPinCompare} />
                </>
              ) : null}
              {scriptRoom.subview === 'context-graph' ? <ContextGraph {...scriptViewProps} /> : null}
              {scriptRoom.subview === 'candidate-diff' ? <CandidateDiff {...scriptViewProps} /> : null}
            </div>
          ),
        },
        {
          id: 'assets',
          label: () => t('tabAssets'),
          render: () => (
            <AssetsView
              rpc={rpc}
              assetTables={assetTables}
              details={details}
              shotRows={shotRows}
              masterBindings={masterBindings}
              view={assetsView}
              viewSwitch={assetsViewSwitch}
              onViewChange={setAssetsView}
              onInspectShot={setSelectedShotRef}
              onMediaChanged={loadAll}
              onNotice={setNotice}
              onMountedChange={setAssetsTabActive}
              focusItemId={focusAssetItemId}
              episodeRef={activeCutEpisode}
              projectId={projectId}
              t={t}
              coreT={coreT}
            />
          ),
        },
        {
          id: 'handoff',
          label: () => t('tabTimeline'),
          render: () => (
            <div className="mw-stack" data-gap="md">
              {qcStripNode}
              <TimelineView
                rpc={rpc}
                editTimelines={editTimelines}
                details={details}
                shotRows={activeCutRows}
                reviewsByShot={reviewsByShot}
                episodeRef={activeCutEpisode}
                qcReport={qcReport}
                onReviewsImported={async () => {
                  await loadReviews()
                  await loadQcReport()
                }}
                onInspectShot={setSelectedShotRef}
                onNotice={setNotice}
                t={t}
                coreT={coreT}
              />
            </div>
          ),
        },
        {
          id: 'compare',
          label: () => t('tabSideBySide'),
          render: () => (
            <SideBySideView
              scriptCards={scriptRoom.views['scene-cards']}
              shotRows={shotRows}
              reviewsByShot={reviewsByShot}
              storyboards={visibleStoryboards}
              onInspectShot={setSelectedShotRef}
              lang={lang}
              t={t}
              coreT={coreT}
            />
          ),
        },
      ]}
    />
  )
}

export function DramaCompanionPane({
  rpc,
  t,
  coreT,
}: {
  rpc: MuweaveRpcClient
  t: (k: string) => string
  coreT: MuweaveTranslator
}) {
  return <CompanionList rpc={rpc} coreT={coreT} title={t('companionTitle')} domain="drama" companionId="drama" />
}

export function apply(ctx: DshClientContextLike): void {
  const tFn = () => ctx.locale.bind(DRAMA_LOCALE_NS)
  registerMuweaveCreatorPlugin(ctx, {
    pluginNamespace: DRAMA_LOCALE_NS,
    dictionaries: { zh, en },
    pane: {
      pluginId: 'muweave-drama',
      panelId: DRAMA_PANEL_ID,
      order: 44,
      title: () => tFn()('panelTitle'),
      roomTitle: () => tFn()('roomTitle'),
      domains: ['drama', 'script'],
      icon: DramaIcon,
    },
    MainComponent: DramaMainPage,
    CompanionComponent: DramaCompanionPane,
    styleChunks: [DRAMA_CSS_CHUNK, VAULT_CSS_CHUNK],
    sessionView: { id: 'muweave-drama', order: 23, label: () => tFn()('roomTitle'), mode: 'main' },
  })
}
