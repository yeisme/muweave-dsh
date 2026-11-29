import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { containsHostPath, findPlaintextCredential } from '@yeisme/muweave-bundle/consumer'
import {
  clearFloatingAgentStaged,
  consumePendingFocusRef,
  createFallbackTranslator,
  createMuweaveRpcClient,
  getActiveTheaterRoomId,
  getFloatingAgentSnapshot,
  getPendingFocusRef,
  publishPendingFocusRef,
  setActiveTheaterRoom,
  type MuweaveElementSummaryV1,
} from '@yeisme/dsh-muweave-core/client'
import { registerTheaterRoom } from '../packages/dsh-muweave-core/src/client/theater/registry'
import { DramaMainPage } from '@yeisme/dsh-muweave-drama/client'
import { WorkbenchMainPage } from '@yeisme/dsh-muweave-workbench/client'

const originalMatchMedia = window.matchMedia
const originalClipboard = navigator.clipboard

beforeAll(() => {
  if (typeof window.PointerEvent === 'undefined') {
    class JsdomPointerEvent extends MouseEvent {
      readonly pointerId: number
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init)
        this.pointerId = init.pointerId ?? 1
      }
    }
    Object.defineProperty(window, 'PointerEvent', {
      configurable: true,
      writable: true,
      value: JsdomPointerEvent,
    })
  }
})

function mockReducedMotion(enabled: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: enabled && query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  })
}

const DRAMA_ZH_DICT: Record<string, string> = {
  panelTitle: '做剧分镜与生产台 (Scaena)',
  roomTitle: '分镜生产',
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
  restrictedNote: '受保护字段',
  shotCount: '镜',
  seconds: '秒',
  heroEyebrow: 'Scaena · 分镜生产',
  heroEmptyTitle: '还没有分镜',
  heroLede: '一镜一格地看本集',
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
  reviewNotePlaceholder: '记录镜头修改意见…',
  saveReview: '保存审片',
  savingReview: '保存中…',
  reviewSaved: '审片已保存',
  reviewConflictMsg: '版本冲突',
  reviewConflictReload: '重新读取',
  mediaSlotsTitle: '6 轨媒体槽位',
  role_keyframe: '关键帧',
  role_reference: '参考图',
  role_video: '视频',
  role_voice: '配音',
  role_music: '音乐',
  role_sfx: '音效',
  slotEmpty: '未绑定',
  unlinkMedia: '解绑',
  bindEikonaSelect: '选择视觉元件',
  bindMedia: '绑定',
  genVisualForRole: '生成画面',
  genAudioForRole: '生成音效',
  assetFilterLabel: '资产就绪筛选',
  assetFilterAll: '全部',
  assetFilterBlocked: '阻塞中',
  assetFilterReady: '就绪',
  noAssetsForFilter: '当前筛选条件下无资产',
  impactedShots: '受影响镜头',
  filterAllScenes: '全部场次',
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
  selectShot: '选择镜头',
  shotSearchPlaceholder: '搜索镜头…',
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
}

const dramaT = (k: string) => DRAMA_ZH_DICT[k] ?? k

const WB_ZH_DICT: Record<string, string> = {
  panelTitle: '幕织原件总览',
  roomTitle: '总览',
  tabOverview: '原件总览',
  tabPiArtifacts: 'Pi 工件',
  tabDshArtifacts: 'DSH 工件',
  tabBindWizard: '绑定引用',
  filterTitle: '按领域筛选',
  metricTotal: '元件总数',
  metricStale: '基线过期',
  closeInspector: '关闭详情',
  fieldId: '元件 ID',
  fieldOwner: '来源',
  fieldKind: '类型',
  fieldRef: '引用',
  fieldDigest: '摘要',
  payload: '载荷',
  domainAll: '全部元件',
  domainEikona: 'Eikona 视觉元件',
  domainScript: 'Auctra 剧本元件',
  domainDrama: 'Scaena 做剧元件',
  domainHarness: 'Pi & DSH 工件',
  inspectorTitle: '元件结构化详情',
  ownerReadinessTitle: '上游工具连接状态',
  heroEyebrow: '幕织 · 片场总览',
  heroTitle: '今天的片场',
  heroLede: '{total} 个原件{thumb}里，{stale} 个基线过期，{pending} 个还在等你处理。',
  nextStep: '下一步',
  nextStepAllClear: '所有原件都已就绪。',
  openElement: '查看详情',
  viewLabel: '总览视图',
  viewByStage: '按阶段',
  viewAll: '全部',
  groupLabel: '元件分组',
  groupNone: '不分组',
  groupScene: '场次',
  groupCharacter: '角色',
  groupStatus: '状态',
  groupMedia: '素材',
  groupUnlabeled: '未标注',
  copyAgentLink: '复制 Agent 链接',
  copyAgentUriOnly: '仅复制 URI',
  agentLinkCopied: '已复制 Agent 链接',
  agentLinkUriCopied: '已复制 Agent URI',
  agentLinkFallback: '剪贴板不可用，请手动复制下方 Agent 链接',
  agentLinkBlocked: '脱敏守卫已拦截复制',
  locateOnCanvas: '在画布中定位',
  spatialWallToggle: '空间墙视图',
  spatialWallMasonry: '返回卡片流',
  stagedToAgent: '已注入悬浮 Agent',
}

const wbT = (k: string) => WB_ZH_DICT[k] ?? k

interface RpcCallRecord {
  action: string
  payload: Record<string, unknown>
}

function createDramaSpatialRpc() {
  const calls: RpcCallRecord[] = []
  let gen = 1
  const shaMasterLinwu = `sha256:${'4'.repeat(64)}`
  const shaShot01 = `sha256:${'1'.repeat(64)}`
  const shaAssets = `sha256:${'5'.repeat(64)}`

  const elements: MuweaveElementSummaryV1[] = [
    {
      elementId: 'eikona-master-linwu',
      domain: 'eikona',
      kind: 'eikona.master_binding',
      title: '角色母版 · linwu',
      subtitle: '林雾主视觉',
      sourceOwner: 'eikona',
      sourceRef: 'asset:linwu',
      status: 'ready',
      digest: shaMasterLinwu,
      updatedAt: '2026-11-28T00:00:00Z',
      mediaBlobs: [
        {
          blobDigest: shaMasterLinwu,
          mimeType: 'image/png',
          role: 'master',
          width: 900,
          height: 1200,
          aspectRatio: 0.75,
        },
      ],
    },
    {
      elementId: 'drama-sb-ep01',
      domain: 'drama',
      kind: 'drama.storyboard_table',
      title: '分镜摘要表 · ep01',
      subtitle: '共 2 镜',
      sourceOwner: 'scaena',
      sourceRef: 'breakdown:ep01',
      episodeRef: 'ep01',
      status: 'ready',
      digest: shaShot01,
      updatedAt: '2026-11-28T00:00:00Z',
    },
    {
      elementId: 'drama-assets-01',
      domain: 'drama',
      kind: 'drama.asset_readiness',
      title: '生产资产四轴就绪台账',
      subtitle: '3 项资产',
      sourceOwner: 'scaena',
      sourceRef: 'owner:scaena:assets',
      status: 'ready',
      digest: shaAssets,
      updatedAt: '2026-11-28T00:00:00Z',
    },
  ]

  const rpc = createMuweaveRpcClient(async (_url, init) => {
    gen += 1
    const body = JSON.parse(String(init?.body ?? '{}')) as { action: string; payload?: Record<string, unknown> }
    const payload = body.payload ?? {}
    calls.push({ action: body.action, payload })

    if (body.action === 'bundle.elements.list') {
      const dom = payload.domain
      const kind = payload.kind
      const filtered = elements.filter((e) => (!dom || e.domain === dom) && (!kind || e.kind === kind))
      return Response.json({
        ok: true,
        generation: gen,
        data: {
          projectId: 'proj_spatial_drama',
          title: 'Rainy Night',
          revision: 7,
          ownerStates: { eikona: 'ready', scaena: 'ready' },
          elements: filtered,
        },
      })
    }

    if (body.action === 'bundle.element.get') {
      const id = String(payload.elementId)
      const base = elements.find((e) => e.elementId === id)!
      let elPayload: Record<string, unknown> = {}
      if (id === 'eikona-master-linwu') {
        elPayload = { handle: 'linwu-master', sha256: shaMasterLinwu, artifactId: 'art_linwu_master' }
      } else if (id === 'drama-sb-ep01') {
        elPayload = {
          episodeRef: 'ep01',
          rows: [
            {
              sceneRef: 'scene:01',
              shotRef: 'shot:01',
              order: 1,
              plannedDurationMicros: 3_000_000,
              cells: { camera: '近景', subject: 'asset:linwu 雨中回眸' },
              restrictedFields: [],
              linkedMedia: [],
            },
            {
              sceneRef: 'scene:01',
              shotRef: 'shot:02',
              order: 2,
              plannedDurationMicros: 2_500_000,
              cells: { camera: '特写', prop: 'asset:watch 怀表特写' },
              restrictedFields: [],
              linkedMedia: [],
            },
          ],
        }
      } else if (id === 'drama-assets-01') {
        elPayload = {
          assets: [
            {
              assetRef: 'asset:linwu',
              role: 'character',
              parsedVersion: 2,
              axes: {
                scaenaAdmission: 'admitted',
                subjectFreeze: 'frozen',
                productionAcceptance: 'accepted',
                currentUsability: 'ready',
              },
            },
            {
              assetRef: 'asset:watch',
              role: 'prop',
              parsedVersion: 1,
              axes: {
                scaenaAdmission: 'admitted',
                subjectFreeze: 'unfrozen',
                productionAcceptance: 'not_accepted',
                currentUsability: 'blocked',
              },
            },
            {
              assetRef: 'asset:alley',
              role: 'scene',
              parsedVersion: 1,
              axes: {
                scaenaAdmission: 'admitted',
                subjectFreeze: 'frozen',
                productionAcceptance: 'not_accepted',
                currentUsability: 'blocked',
              },
            },
          ],
        }
      }
      return Response.json({
        ok: true,
        generation: gen,
        data: { element: { ...base, schemaVersion: 'muweave.element.v1', payload: elPayload } },
      })
    }

    if (body.action === 'drama.shot.review.list') {
      return Response.json({ ok: true, generation: gen, data: { reviews: [] } })
    }

    if (body.action === 'shot.media.link') {
      return Response.json({ ok: true, generation: gen, data: { ok: true } })
    }

    if (body.action === 'media.token.issue_batch') {
      const items = (payload.items ?? []) as Array<{ blobDigest: string }>
      const grants: Record<string, { token: string; url: string; expiresInMs: number }> = {}
      for (const it of items) {
        grants[it.blobDigest] = {
          token: 'tok_drama_batch',
          url: `/api/muweave-dsh/media?token=tok_drama_batch`,
          expiresInMs: 60_000,
        }
      }
      return Response.json({ ok: true, generation: gen, data: { grants, missing: [] } })
    }

    if (body.action === 'media.token.issue') {
      return Response.json({
        ok: true,
        generation: gen,
        data: { token: 'tok_drama_single', url: '/api/muweave-dsh/media?token=tok_drama_single', expiresInMs: 60_000 },
      })
    }

    if (body.action === 'timing.projection') {
      return Response.json({
        ok: true,
        generation: gen,
        data: { capturedAt: '2026-11-28T00:00:00Z', activeCount: 0, waitingHumanCount: 0, reconcileRequiredCount: 0, spans: [] },
      })
    }

    return Response.json({ ok: true, generation: gen, data: {} })
  })

  return { rpc, calls, shaMasterLinwu }
}

function createWorkbenchSpatialRpc() {
  const shaEikona = `sha256:${'a'.repeat(64)}`
  const shaScript = `sha256:${'b'.repeat(64)}`
  const shaDrama = `sha256:${'c'.repeat(64)}`
  const shaPi = `sha256:${'d'.repeat(64)}`
  const shaDsh = `sha256:${'e'.repeat(64)}`

  const elements: MuweaveElementSummaryV1[] = [
    {
      elementId: 'eikona-candidates-run_09',
      domain: 'eikona',
      kind: 'eikona.candidate_group',
      title: '雨夜定妆候选 · run_09',
      subtitle: '12 张候选',
      sourceOwner: 'eikona',
      sourceRef: 'eikona://runs/run_09',
      status: 'waiting_review',
      digest: shaEikona,
      updatedAt: '2026-11-28T00:00:00Z',
      mediaBlobs: [
        {
          blobDigest: shaEikona,
          mimeType: 'image/png',
          role: 'candidate',
          width: 1152,
          height: 2048,
          aspectRatio: 0.5625,
        },
      ],
    },
    {
      elementId: 'script-scene-01',
      domain: 'script',
      kind: 'script.scene_card',
      title: '场次 01 · 雨夜街口',
      sourceOwner: 'auctra',
      sourceRef: 'scene:01',
      sceneRef: 'scene:01',
      status: 'draft',
      digest: shaScript,
      updatedAt: '2026-11-28T00:00:00Z',
    },
    {
      elementId: 'drama-assets-01',
      domain: 'drama',
      kind: 'drama.asset_readiness',
      title: '生产资产四轴就绪台账',
      sourceOwner: 'scaena',
      sourceRef: 'owner:scaena:assets',
      status: 'ready',
      digest: shaDrama,
      updatedAt: '2026-11-28T00:00:00Z',
    },
    {
      elementId: 'pi-goal-ep01',
      domain: 'harness',
      kind: 'harness.pi_goal',
      title: 'Pi Goal · 第一集分镜验收',
      sourceOwner: 'pi',
      sourceRef: 'pi://goals/ep01.md',
      status: 'active',
      digest: shaPi,
      updatedAt: '2026-11-28T00:00:00Z',
    },
    {
      elementId: 'dsh-tool-run-01',
      domain: 'harness',
      kind: 'harness.dsh_tool_artifact',
      title: 'DSH 工具产物 · 审片摘要',
      sourceOwner: 'dsh',
      sourceRef: 'dsh://artifacts/run_01',
      status: 'completed',
      digest: shaDsh,
      updatedAt: '2026-11-28T00:00:00Z',
    },
  ]

  const rpc = createMuweaveRpcClient(async (_url, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as { action: string; payload?: Record<string, unknown> }
    const payload = body.payload ?? {}

    if (body.action === 'project.list') {
      return Response.json({
        ok: true,
        generation: 1,
        data: {
          projects: [
            {
              id: 'proj_wb_demo',
              title: '霓虹雨夜',
              status: 'in_production',
              archived: false,
              workspaceRefs: ['ws_demo'],
              ownerBindings: [],
              createdAt: '2026-11-28T00:00:00Z',
              updatedAt: '2026-11-28T00:00:00Z',
            },
          ],
          activeProjectId: 'proj_wb_demo',
        },
      })
    }

    if (body.action === 'bundle.elements.list') {
      const dom = payload.domain
      const filtered = elements.filter((e) => !dom || e.domain === dom)
      return Response.json({
        ok: true,
        generation: 1,
        data: {
          projectId: 'proj_wb_demo',
          elements: filtered,
          ownerStates: { eikona: 'ready', auctra: 'ready', scaena: 'ready', pi: 'ready', dsh: 'ready' },
        },
      })
    }

    if (body.action === 'bundle.element.get') {
      const id = String(payload.elementId)
      const base = elements.find((e) => e.elementId === id) ?? elements[0]!
      return Response.json({
        ok: true,
        generation: 1,
        data: { element: { ...base, schemaVersion: 'muweave.element.v1', payload: { summary: base.title } } },
      })
    }

    if (body.action === 'media.token.issue_batch') {
      const items = (payload.items ?? []) as Array<{ blobDigest: string }>
      const grants: Record<string, { token: string; url: string; expiresInMs: number }> = {}
      for (const it of items) {
        grants[it.blobDigest] = {
          token: 'tok_wb_batch',
          url: '/api/muweave-dsh/media?token=tok_wb_batch',
          expiresInMs: 60_000,
        }
      }
      return Response.json({ ok: true, generation: 1, data: { grants, missing: [] } })
    }

    if (body.action === 'job.list') {
      return Response.json({ ok: true, generation: 1, data: { jobs: [] } })
    }

    if (body.action === 'cli.catalog') {
      return Response.json({ ok: true, generation: 1, data: { entries: [] } })
    }

    if (body.action === 'timing.projection') {
      return Response.json({
        ok: true,
        generation: 1,
        data: { capturedAt: '2026-11-28T00:00:00Z', activeCount: 0, waitingHumanCount: 0, reconcileRequiredCount: 0, spans: [] },
      })
    }

    return Response.json({ ok: true, generation: 1, data: {} })
  })

  return { rpc, elements }
}

beforeEach(() => {
  globalThis.localStorage?.clear()
  clearFloatingAgentStaged()
  consumePendingFocusRef()
  mockReducedMotion(true)
})

afterEach(() => {
  cleanup()
  globalThis.localStorage?.clear()
  clearFloatingAgentStaged()
  consumePendingFocusRef()
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: originalMatchMedia,
  })
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    writable: true,
    value: originalClipboard,
  })
  vi.restoreAllMocks()
})

describe('Drama AssetsView 4-Axis Spatial Asset Readiness Wall', () => {
  it('switches cards | table | infinite, toggles immersiveCanvas, filters blocked/ready, enters <55% Overview LOD, and supports Hero Zoom -> ShotInspector + drag-bind shot.media.link + batch Agent export', async () => {
    const copiedTexts: string[] = []
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi.fn(async (text: string) => {
          copiedTexts.push(text)
        }),
      },
    })

    const { rpc, calls, shaMasterLinwu } = createDramaSpatialRpc()
    const coreT = createFallbackTranslator('zh')

    const { container } = render(<DramaMainPage rpc={rpc} t={dramaT} coreT={coreT} />)
    await waitFor(() => {
      expect(container.querySelector('[data-muweave-shot-card="shot:01"]')).toBeTruthy()
    })

    // Switch to Assets tab: default is `cards` with RoomHero intact (immersiveCanvas=false)
    fireEvent.click(screen.getByRole('tab', { name: '资产就绪' }))
    await waitFor(() => {
      expect(container.querySelector('[data-drama-assets-view="true"]')).toBeTruthy()
      expect(container.querySelector('[data-drama-asset-board="true"]')).toBeTruthy()
      expect(container.querySelector('[data-asset-card="asset:linwu"]')).toBeTruthy()
      expect(container.querySelector('[data-asset-card="asset:watch"]')).toBeTruthy()
    })
    expect(container.querySelector('.mw-dsh-root')?.getAttribute('data-immersive-canvas')).toBeNull()

    // Cards mode also exposes Copy link for agents & @ stage
    fireEvent.click(container.querySelector('[data-asset-copy-link="asset:linwu"]') as HTMLButtonElement)
    await waitFor(() => expect(copiedTexts).toHaveLength(1))
    expect(copiedTexts[0]).toContain('[MuWeaveRef uri=muweave://element/drama-assets-01?asset=asset:linwu')
    expect(copiedTexts[0]).toContain('owner=scaena')
    expect(containsHostPath(copiedTexts[0]!)).toBe(false)
    expect(findPlaintextCredential(copiedTexts[0]!)).toBeUndefined()
    expect(copiedTexts[0]).not.toContain('token=')

    // Switch to Table mode
    const switchWrap = container.querySelector('[data-drama-assets-view-switch="true"]') as HTMLElement
    fireEvent.click(switchWrap.querySelectorAll('button')[1]!)
    expect(container.querySelector('table.mw-table')).toBeTruthy()
    expect(container.querySelector('.mw-dsh-root')?.getAttribute('data-immersive-canvas')).toBeNull()

    // Switch to Infinite Spatial Wall -> immersiveCanvas becomes true & SpatialCanvas mounts
    fireEvent.click(switchWrap.querySelectorAll('button')[2]!)
    await waitFor(() => {
      expect(container.querySelector('[data-drama-assets-spatial="true"]')).toBeTruthy()
      expect(container.querySelector('[data-spatial-canvas="true"][data-spatial-mode="infinite"]')).toBeTruthy()
    })
    expect(container.querySelector('.mw-dsh-root')?.getAttribute('data-immersive-canvas')).toBe('true')
    expect(container.querySelector('[data-spatial-card-id="drama-assets-01:asset:linwu"] .mw-sc-badge-dot')?.getAttribute('data-tone')).toBe('ok')
    expect(container.querySelector('[data-spatial-card-id="drama-assets-01:asset:watch"] .mw-sc-badge-dot')?.getAttribute('data-tone')).toBe('warn')

    // Filter to Blocked only -> linwu hidden, watch & alley remain
    fireEvent.click(screen.getByRole('button', { name: '阻塞中' }))
    await waitFor(() => {
      expect(container.querySelector('[data-spatial-card-id="drama-assets-01:asset:linwu"]')).toBeNull()
      expect(container.querySelector('[data-spatial-card-id="drama-assets-01:asset:watch"]')).toBeTruthy()
      expect(container.querySelector('[data-spatial-card-id="drama-assets-01:asset:alley"]')).toBeTruthy()
    })

    // Batch select all blocked assets -> Copy link for agents & Stage to Floating Agent
    fireEvent.click(container.querySelector('[data-drama-select-blocked="true"]') as HTMLButtonElement)
    await waitFor(() => {
      const selBar = container.querySelector('[data-spatial-selection-bar="true"]')
      expect(selBar?.querySelector('[data-selected-count="2"]')).toBeTruthy()
    })

    fireEvent.click(container.querySelector('[data-spatial-action="copy-agent-links"]') as HTMLButtonElement)
    await waitFor(() => expect(copiedTexts).toHaveLength(2))
    expect(copiedTexts[1]).toContain('# MuWeave Agent References (2 items · project proj_spatial_drama)')
    expect(copiedTexts[1]).toContain('muweave://element/drama-assets-01?asset=asset:watch')
    expect(copiedTexts[1]).toContain('muweave://element/drama-assets-01?asset=asset:alley')
    expect(containsHostPath(copiedTexts[1]!)).toBe(false)
    expect(findPlaintextCredential(copiedTexts[1]!)).toBeUndefined()

    fireEvent.click(container.querySelector('[data-spatial-action="stage-agent"]') as HTMLButtonElement)
    const staged = getFloatingAgentSnapshot().staged
    expect(staged).toHaveLength(2)
    expect(staged.some((item) => item.ref.includes('asset=asset:watch') && item.serializedLine.includes('shot:02'))).toBe(true)

    // Zoom out below 55% -> Overview LOD Canvas2D activates
    const zoomOutBtn = container.querySelector('[data-spatial-zoom-out="true"]') as HTMLButtonElement
    fireEvent.click(zoomOutBtn) // 80%
    fireEvent.click(zoomOutBtn) // 64%
    fireEvent.click(zoomOutBtn) // 51% (<55%)
    await waitFor(() => {
      expect(container.querySelector('[data-spatial-canvas="true"]')?.getAttribute('data-spatial-lod')).toBe('overview')
      expect(container.querySelector('canvas.mw-sc-overview-canvas[data-spatial-lod="overview"]')).toBeTruthy()
      expect(container.querySelectorAll('[data-spatial-card-id]')).toHaveLength(0)
    })

    // Clear selection & mod+0 reset returns to 100% Detail LOD
    fireEvent.click(container.querySelector('[data-spatial-action="clear-selection"]') as HTMLButtonElement)
    fireEvent.keyDown(window, { key: '0', metaKey: true })
    await waitFor(() => {
      expect(container.querySelector('[data-spatial-canvas="true"]')?.getAttribute('data-spatial-lod')).toBe('detail')
      expect(container.querySelector('[data-spatial-card-id="drama-assets-01:asset:watch"]')).toBeTruthy()
    })

    // Double-click asset:watch -> Hero Zoom Portal -> click impacted shot:02 -> closes Hero Zoom & opens ShotInspector
    const watchCard = container.querySelector('[data-spatial-card-id="drama-assets-01:asset:watch"]') as HTMLElement
    fireEvent.doubleClick(watchCard)
    await waitFor(() => {
      expect(container.querySelector('[data-muweave-hero-zoom="true"]')).toBeTruthy()
      expect(container.querySelector('[data-hero-asset-axes="asset:watch"]')).toBeTruthy()
      expect(container.querySelector('[data-hero-impacted-shot="shot:02"]')).toBeTruthy()
    })
    fireEvent.click(container.querySelector('[data-hero-impacted-shot="shot:02"]') as HTMLButtonElement)
    await waitFor(() => {
      expect(container.querySelector('[data-muweave-hero-zoom="true"]')).toBeNull()
      expect(container.querySelector('[data-muweave-shot-inspector="shot:02"]')).toBeTruthy()
    })

    // Show all assets and bind asset:linwu (has master sha256) to shot:01 via Bind menu -> shot.media.link RPC
    fireEvent.click(screen.getByRole('button', { name: '全部' }))
    await waitFor(() => {
      expect(container.querySelector('[data-spatial-card-id="drama-assets-01:asset:linwu"]')).toBeTruthy()
    })
    const linwuCard = container.querySelector('[data-spatial-card-id="drama-assets-01:asset:linwu"]') as HTMLElement
    fireEvent.click(linwuCard)
    fireEvent.click(container.querySelector('[data-spatial-action="toggle-bind-menu"]') as HTMLButtonElement)
    fireEvent.click(container.querySelector('[data-bind-menu-target="shot:shot:01"]') as HTMLButtonElement)

    await waitFor(() => {
      const linkCall = calls.find((c) => c.action === 'shot.media.link')
      expect(linkCall).toBeDefined()
      expect(linkCall?.payload.shotRef).toBe('shot:01')
      expect(linkCall?.payload.role).toBe('reference')
      expect(linkCall?.payload.sha256).toBe(shaMasterLinwu)
      expect(linkCall?.payload.elementId).toBeUndefined()
    })

    // Also test pointer drag-to-bind Dock (>6px) on asset:watch (no master -> binds elementId) onto shot:02
    fireEvent.pointerDown(watchCard, { button: 0, pointerId: 2, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(window, { clientX: 120, clientY: 120 })
    const dock = container.querySelector('[data-spatial-bind-dock="true"]') as HTMLElement
    expect(dock).toBeTruthy()
    const shot02Slot = dock.querySelector('[data-bind-target-id="shot:shot:02"]') as HTMLElement
    vi.spyOn(shot02Slot, 'getBoundingClientRect').mockReturnValue({
      left: 300,
      top: 500,
      width: 140,
      height: 52,
      right: 440,
      bottom: 552,
      x: 300,
      y: 500,
      toJSON: () => ({}),
    })
    fireEvent.pointerMove(window, { clientX: 340, clientY: 520 })
    fireEvent.pointerUp(window, { clientX: 340, clientY: 520 })

    await waitFor(() => {
      const linkCalls = calls.filter((c) => c.action === 'shot.media.link')
      expect(linkCalls).toHaveLength(2)
      expect(linkCalls[1]?.payload.shotRef).toBe('shot:02')
      expect(linkCalls[1]?.payload.elementId).toBe('drama-assets-01')
      expect(linkCalls[1]?.payload.sha256).toBeUndefined()
    })
  })

  it('handles usePendingFocusRef in DramaMainPage for both asset focus and shot inspector jump', async () => {
    const { rpc } = createDramaSpatialRpc()
    const coreT = createFallbackTranslator('zh')

    const { container } = render(<DramaMainPage rpc={rpc} t={dramaT} coreT={coreT} />)
    await waitFor(() => {
      expect(container.querySelector('[data-muweave-shot-card="shot:01"]')).toBeTruthy()
    })

    // 1. Focus a Drama asset via pendingFocusRef -> switches to Assets tab in infinite mode and selects target card
    act(() => {
      publishPendingFocusRef({
        roomId: 'muweave-drama',
        elementId: 'drama-assets-01',
        subRef: 'asset:watch',
      })
    })
    await waitFor(() => {
      expect(container.querySelector('[data-drama-assets-spatial="true"]')).toBeTruthy()
      const focusedCard = container.querySelector('[data-spatial-card-id="drama-assets-01:asset:watch"]')
      expect(focusedCard?.getAttribute('data-selected')).toBe('true')
      expect(getPendingFocusRef()).toBeUndefined()
    })

    // 2. Focus a Drama shot via pendingFocusRef -> switches back to Storyboard tab and opens ShotInspector
    act(() => {
      publishPendingFocusRef({
        roomId: 'muweave-drama',
        elementId: 'drama-sb-ep01',
        subRef: 'shot:01',
      })
    })
    await waitFor(() => {
      expect(container.querySelector('[data-muweave-shot-inspector="shot:01"]')).toBeTruthy()
      expect(getPendingFocusRef()).toBeUndefined()
    })
  })
})

describe('Workbench Agent Links, Overview Spatial Toggle & Locate on Canvas', () => {
  it('copies sanitized Agent Links across domains (cards + Inspector structured/URI-only + clipboard fallback), toggles Overview all spatial wall, and publishes pendingFocusRef + room navigation on Locate on Canvas', async () => {
    const copiedTexts: string[] = []
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi.fn(async (text: string) => {
          copiedTexts.push(text)
        }),
      },
    })

    // Register rooms in theater registry so navigateToTheaterRoom reflects real room IDs
    const disposers = [
      registerTheaterRoom({
        id: 'muweave-workbench',
        order: 41,
        title: () => '总览',
        description: () => '总览',
        icon: () => null,
        domains: [],
        Main: () => null,
        Companion: () => null,
      }),
      registerTheaterRoom({
        id: 'muweave-eikona',
        order: 42,
        title: () => '视觉',
        description: () => '视觉',
        icon: () => null,
        domains: ['eikona'],
        Main: () => null,
        Companion: () => null,
      }),
      registerTheaterRoom({
        id: 'muweave-drama',
        order: 44,
        title: () => '分镜生产',
        description: () => '分镜生产',
        icon: () => null,
        domains: ['drama'],
        Main: () => null,
        Companion: () => null,
      }),
    ]
    setActiveTheaterRoom('muweave-workbench')

    try {
      const { rpc } = createWorkbenchSpatialRpc()
      const coreT = createFallbackTranslator('zh')
      const { container } = render(<WorkbenchMainPage rpc={rpc} t={wbT} coreT={coreT} />)

      await waitFor(() => {
        expect(container.querySelector('[data-muweave-overview-mode="stage"]')).toBeTruthy()
      })

      // Switch Overview to `all` mode: default stays masonry (no spatial wall yet)
      fireEvent.click(screen.getByRole('button', { name: '全部' }))
      await waitFor(() => {
        expect(container.querySelector('[data-muweave-overview-mode="all"]')).toBeTruthy()
        expect(container.querySelector('[data-workbench-copy-link="eikona-candidates-run_09"]')).toBeTruthy()
        expect(container.querySelector('[data-workbench-copy-link="pi-goal-ep01"]')).toBeTruthy()
        expect(container.querySelector('[data-workbench-copy-link="dsh-tool-run-01"]')).toBeTruthy()
      })
      expect(container.querySelector('[data-workbench-spatial-wall="true"]')).toBeNull()

      // Copy link for agents on a Pi harness card -> structured sanitized output + notice
      fireEvent.click(container.querySelector('[data-workbench-copy-link="pi-goal-ep01"]') as HTMLButtonElement)
      await waitFor(() => expect(copiedTexts).toHaveLength(1))
      expect(copiedTexts[0]).toContain('[MuWeaveRef uri=muweave://element/pi-goal-ep01')
      expect(copiedTexts[0]).toContain('owner=pi')
      expect(containsHostPath(copiedTexts[0]!)).toBe(false)
      expect(findPlaintextCredential(copiedTexts[0]!)).toBeUndefined()
      expect(copiedTexts[0]).not.toContain('token=')

      // Toggle Overview `all` spatial wall on and back off cleanly
      const spatialToggle = container.querySelector('[data-workbench-spatial-toggle="true"]') as HTMLButtonElement
      expect(spatialToggle).toBeTruthy()
      fireEvent.click(spatialToggle)
      await waitFor(() => {
        expect(container.querySelector('[data-workbench-spatial-wall="true"]')).toBeTruthy()
        expect(container.querySelector('[data-spatial-canvas="true"]')).toBeTruthy()
      })
      fireEvent.click(spatialToggle)
      await waitFor(() => {
        expect(container.querySelector('[data-workbench-spatial-wall="true"]')).toBeNull()
        expect(container.querySelector('[data-element-group-bar="true"]')).toBeTruthy()
      })

      // Select an Eikona element -> Element Inspector opens with Copy (structured + URI only) & Locate on Canvas
      fireEvent.click(screen.getByRole('button', { name: '雨夜定妆候选 · run_09' }))
      await waitFor(() => {
        expect(container.querySelector('[data-workbench-inspector-actions="true"]')).toBeTruthy()
        expect(container.querySelector('[data-workbench-locate-canvas="muweave-eikona"]')).toBeTruthy()
      })

      // URI-only copy in Inspector
      fireEvent.click(container.querySelector('[data-workbench-inspector-copy="uri_only"]') as HTMLButtonElement)
      await waitFor(() => expect(copiedTexts).toHaveLength(2))
      expect(copiedTexts[1]).toBe(
        `muweave://element/eikona-candidates-run_09?sha256=sha256:${'a'.repeat(64)}`,
      )
      expect(copiedTexts[1]).not.toContain('[MuWeaveRef')
      expect(containsHostPath(copiedTexts[1]!)).toBe(false)

      // Locate on Canvas -> publishes pendingFocusRef & switches theater room to muweave-eikona
      fireEvent.click(container.querySelector('[data-workbench-locate-canvas="muweave-eikona"]') as HTMLButtonElement)
      expect(getPendingFocusRef()).toMatchObject({
        roomId: 'muweave-eikona',
        elementId: 'eikona-candidates-run_09',
      })
      expect(getActiveTheaterRoomId()).toBe('muweave-eikona')

      // Select a Drama element -> Locate on Canvas targets muweave-drama
      setActiveTheaterRoom('muweave-workbench')
      fireEvent.click(screen.getByRole('button', { name: '生产资产四轴就绪台账' }))
      await waitFor(() => {
        expect(container.querySelector('[data-workbench-locate-canvas="muweave-drama"]')).toBeTruthy()
      })
      fireEvent.click(container.querySelector('[data-workbench-locate-canvas="muweave-drama"]') as HTMLButtonElement)
      expect(getPendingFocusRef()).toMatchObject({
        roomId: 'muweave-drama',
        elementId: 'drama-assets-01',
      })
      expect(getActiveTheaterRoomId()).toBe('muweave-drama')

      // Select a Script element -> Locate on Canvas is NOT shown, and clipboard denial shows fallback textarea
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
      })
      fireEvent.click(screen.getByRole('button', { name: '场次 01 · 雨夜街口' }))
      await waitFor(() => {
        expect(container.querySelector('[data-workbench-inspector-copy="structured"]')).toBeTruthy()
      })
      expect(container.querySelector('[data-workbench-locate-canvas]')).toBeNull()
      fireEvent.click(container.querySelector('[data-workbench-inspector-copy="structured"]') as HTMLButtonElement)
      await waitFor(() => {
        const fb = container.querySelector('[data-workbench-copy-fallback="true"]')
        expect(fb).toBeTruthy()
        expect((fb?.querySelector('textarea') as HTMLTextAreaElement)?.value).toContain(
          'muweave://element/script-scene-01',
        )
      })
    } finally {
      for (const dispose of disposers) dispose()
    }
  })

  it('deduplicates repeated @ staging clicks and fails closed on unsafe elements containing credentials or host paths', async () => {
    const unsafeElements: MuweaveElementSummaryV1[] = [
      {
        elementId: 'pi-goal-clean',
        domain: 'harness',
        kind: 'harness.pi_goal',
        title: 'Pi Goal · 干净元件',
        sourceOwner: 'pi',
        sourceRef: 'pi://goals/clean.md',
        status: 'active',
        digest: `sha256:${'d'.repeat(64)}`,
        updatedAt: '2026-11-28T00:00:00Z',
      },
      {
        elementId: 'dsh-tool-unsafe',
        domain: 'harness',
        kind: 'harness.dsh_tool_artifact',
        title: 'Leak sk-1234567890abcdefghijklmnop in /Users/alice/secret.png',
        sourceOwner: 'dsh',
        sourceRef: '/Users/alice/secret.png',
        status: 'completed',
        digest: `sha256:${'e'.repeat(64)}`,
        updatedAt: '2026-11-28T00:00:00Z',
      },
    ]

    const rpc = createMuweaveRpcClient(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { action: string }
      if (body.action === 'bundle.elements.list') {
        return Response.json({
          ok: true,
          generation: 1,
          data: { elements: unsafeElements, ownerStates: {} },
        })
      }
      if (body.action === 'project.list') {
        return Response.json({ ok: true, generation: 1, data: { projects: [] } })
      }
      if (body.action === 'job.list') {
        return Response.json({ ok: true, generation: 1, data: { jobs: [] } })
      }
      if (body.action === 'cli.catalog') {
        return Response.json({ ok: true, generation: 1, data: { entries: [] } })
      }
      return Response.json({ ok: true, generation: 1, data: {} })
    })

    const coreT = createFallbackTranslator('zh')
    const { container } = render(<WorkbenchMainPage rpc={rpc} t={wbT} coreT={coreT} />)
    await waitFor(() => {
      expect(container.querySelector('[data-muweave-overview-mode="stage"]')).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: '全部' }))
    await waitFor(() => {
      expect(container.querySelector('[data-workbench-stage-agent="pi-goal-clean"]')).toBeTruthy()
      expect(container.querySelector('[data-workbench-stage-agent="dsh-tool-unsafe"]')).toBeTruthy()
    })

    // Clicking @ twice on the same clean element must NOT duplicate the chip
    const cleanStageBtn = container.querySelector('[data-workbench-stage-agent="pi-goal-clean"]') as HTMLButtonElement
    fireEvent.click(cleanStageBtn)
    expect(getFloatingAgentSnapshot().staged).toHaveLength(1)
    fireEvent.click(cleanStageBtn)
    expect(getFloatingAgentSnapshot().staged).toHaveLength(1)

    // Clicking @ on an unsafe element (credential + host path) MUST fail closed and never stage it
    const unsafeStageBtn = container.querySelector('[data-workbench-stage-agent="dsh-tool-unsafe"]') as HTMLButtonElement
    fireEvent.click(unsafeStageBtn)
    expect(getFloatingAgentSnapshot().staged).toHaveLength(1)
    expect(getFloatingAgentSnapshot().staged[0]?.ref).toContain('pi-goal-clean')
    await waitFor(() => {
      expect(container.querySelector('.mw-dsh-notice[data-tone="bad"]')).toBeTruthy()
    })
  })
})
