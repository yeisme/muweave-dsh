import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Segmented,
  navigateToTheaterRoom,
  openGeneration,
  publishPendingFocusRef,
  useMeasuredTones,
  useOptionalMuweaveSurface,
  type CapabilityKind,
  type CapabilityStage,
  type MuweaveElementSummaryV1,
  type MuweaveRpcClient,
  type MuweaveSurface,
} from '@yeisme/dsh-muweave-core/client'
import { stageAgentRefsToFloatingAgent } from '@yeisme/dsh-muweave-core/client/spatial'
import {
  CHART_IDS,
  chartActionsFor,
  type ChartAction,
  type ChartAnomaly,
  type ChartDataMap,
  type ChartDatumRef,
  type ChartId,
  type ChartModel,
  type GuidedCta,
} from '@yeisme/dsh-muweave-core/projections'
import { C1ColorScript } from './C1ColorScript'
import { C2PacingCurve } from './C2PacingCurve'
import { C3ReadinessMatrix } from './C3ReadinessMatrix'
import { C4AssetHealth } from './C4AssetHealth'
import { C5DualTimeline } from './C5DualTimeline'
import { C6CharacterShare } from './C6CharacterShare'
import { C7TakeQuality } from './C7TakeQuality'
import { C8CostLedger } from './C8CostLedger'

function emptyChartModels(): { [K in ChartId]: ChartModel<ChartDataMap[K]> } {
  const base = { v: 1 as const, revision: '0', status: 'empty' as const, anomalies: [], gaps: [] }
  return {
    c1_color_script: {
      ...base,
      id: 'c1_color_script',
      empty: { reason: 'no_storyboard', guidance: '暂无分镜关键帧色调数据，请先同步分镜与视觉素材。' },
      data: { cells: [], scenes: [], biblePalette: [], paletteRuleEnabled: false, totalShots: 0, measuredCount: 0, unmeasuredCount: 0 },
    },
    c2_pacing: {
      ...base,
      id: 'c2_pacing',
      empty: { reason: 'no_storyboard', guidance: '暂无节奏时长数据，请先补充场次卡与镜头规划时长。' },
      data: { points: [], markers: [], totalDurationMicros: 0, p90DurationMicros: { kind: 'unknown', reason: 'not_measured' }, dullThresholdMicros: { kind: 'unknown', reason: 'not_measured' }, hookWindowMicros: 3_000_000, hasOpeningHook: false, missingDurationCount: 0 },
    },
    c3_readiness: {
      ...base,
      id: 'c3_readiness',
      empty: { reason: 'no_storyboard', guidance: '暂无分镜表，请先前往「剧本与分镜」创建或同步分镜。', cta: { kind: 'open_view', target: { roomId: 'muweave-drama', segment: 'storyboard' } } },
      data: { columns: ['keyframe', 'video', 'voice', 'review', 'qc'], rows: [], sceneAggregates: [], totalShots: 0, recommendSceneAggregation: false, summary: { readyShots: 0, missingMediaShots: 0, pendingReviewShots: 0, qcIssueShots: 0 } },
    },
    c4_asset_health: {
      ...base,
      id: 'c4_asset_health',
      empty: { reason: 'unbound', guidance: '暂无生产资产，请先前往「资产库」入库并锁定母版。', cta: { kind: 'open_view', target: { roomId: 'muweave-assets', segment: 'masters' } } },
      data: { funnel: [], assets: [], totalAssets: 0, lockedCount: 0, highRiskReuseCount: 0, unreferencedCount: 0, archivedCount: 0 },
    },
    c5_dual_timeline: {
      ...base,
      id: 'c5_dual_timeline',
      empty: { reason: 'no_episode', guidance: '暂无双时间轴数据，请先在「剧本与分镜」维护场次卡。', cta: { kind: 'open_view', target: { roomId: 'muweave-drama', segment: 'scenes' } } },
      data: { scenes: [], arcs: [], openArcCount: 0, closedArcCount: 0, hasChronologyShift: false },
    },
    c6_character_share: {
      ...base,
      id: 'c6_character_share',
      empty: { reason: 'no_storyboard', guidance: '暂无角色戏份数据，请先标注场次角色与镜头时长。' },
      data: { characters: [], cooccurrences: [], totalMeasuredDurationMicros: 0, unknownDurationShots: 0 },
    },
    c7_take_quality: {
      ...base,
      id: 'c7_take_quality',
      empty: { reason: 'no_assessment', guidance: '暂无抽卡评估数据，请先生成候选并完成评分。' },
      data: { candidates: [], buckets: [], reworkHotspots: [], scoredCount: 0, lowScoreCount: 0, lowScoreRatio: { kind: 'unknown', reason: 'not_measured' }, unscaledAssessmentCount: 0 },
    },
    c8_cost_ledger: {
      ...base,
      id: 'c8_cost_ledger',
      empty: { reason: 'no_jobs', guidance: '尚无作业记录。' },
      data: { windowLimit: 200, windowNotice: '统计窗口：最近 200 个作业', totalJobsInWindow: 0, byUnit: [], unknownCostCount: 0, unknownCostAmount: { kind: 'unknown', reason: 'not_reported' }, jobs: [] },
    },
  }
}

function capabilityKindToStage(kind: CapabilityKind): CapabilityStage {
  if (kind === 'image') return 'visual'
  if (kind === 'video') return 'storyboard'
  if (kind === 'voice' || kind === 'music' || kind === 'sfx') return 'sound'
  if (kind === 'text') return 'script'
  return 'inspiration'
}

export function executeChartActions(
  actions: readonly ChartAction[],
  opts: {
    surface: MuweaveSurface | null
    lang?: string
    onAction?: (action: ChartAction) => void
    onBatchEstimateAction?: (action: Extract<ChartAction, { type: 'batch_estimate' }>) => void
  },
): void {
  const { surface, lang, onAction, onBatchEstimateAction } = opts
  for (const action of actions) {
    onAction?.(action)
    if (action.type === 'locate') {
      if (surface) {
        surface.navigate(action.target)
      } else {
        if (action.target.focus) {
          publishPendingFocusRef({
            roomId: action.target.view,
            elementId: action.target.focus,
            ...(action.target.segment ? { subRef: action.target.segment } : {}),
            rawRef: action.target.focus,
          })
        }
        navigateToTheaterRoom(action.target.view)
      }
    } else if (action.type === 'stage_to_agent') {
      const header = `Chart ${action.context.chart}${action.context.anomalyId ? ` · ${action.context.anomalyId}` : ''} (${action.templateId})`
      if (surface) {
        surface.stageRefs(action.refs, { templateId: action.templateId, header })
      } else {
        stageAgentRefsToFloatingAgent(action.refs, { lang: lang === 'en' ? 'en' : 'zh' })
      }
    } else if (action.type === 'batch_estimate') {
      if (onBatchEstimateAction) {
        onBatchEstimateAction(action)
      } else {
        openGeneration({
          stage: capabilityKindToStage(action.capabilityKind),
          anchors: action.anchors,
        })
      }
    }
  }
}

export interface ChartsHubProps {
  rpc: MuweaveRpcClient
  lang?: string
  elements?: readonly MuweaveElementSummaryV1[]
  initialModels?: Partial<{ [K in ChartId]: ChartModel<ChartDataMap[K]> }>
  onAction?: (action: ChartAction) => void
  onSyncRequested?: () => void
  onBindRequested?: () => void
}

export function ChartsHub({
  rpc,
  lang = 'zh',
  elements = [],
  initialModels,
  onAction,
  onSyncRequested,
  onBindRequested,
}: ChartsHubProps) {
  const isEn = lang === 'en'
  const surface = useOptionalMuweaveSurface()
  const [group, setGroup] = useState<'all' | 'p0' | 'p1'>('all')
  const [episodeFilter, setEpisodeFilter] = useState<string>('')
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined)
  const [rpcModels, setRpcModels] = useState<Partial<{ [K in ChartId]: ChartModel<ChartDataMap[K]> }> | null>(
    initialModels ?? null,
  )
  const [loading, setLoading] = useState(false)

  const toneTargets = useMemo(() => {
    const out: Array<{
      sha256: string
      mimeType?: string
      dominantTone?: { l: number; c: number; h: number }
      toneSource?: 'owner' | 'digest_placeholder'
    }> = []
    for (const el of elements) {
      for (const blob of el.mediaBlobs ?? []) {
        if (!blob.blobDigest) continue
        out.push({
          sha256: blob.blobDigest,
          ...(blob.mimeType ? { mimeType: blob.mimeType } : {}),
          ...(blob.dominantTone ? { dominantTone: blob.dominantTone } : {}),
          ...(blob.toneSource ? { toneSource: blob.toneSource } : {}),
        })
      }
    }
    return out
  }, [elements])

  const measuredTones = useMeasuredTones(rpc, toneTargets)

  const fetchCharts = useCallback(async () => {
    if (initialModels) return
    setLoading(true)
    try {
      const measuredObj = measuredTones.size > 0 ? Object.fromEntries(measuredTones.entries()) : undefined
      const res = await rpc.call<{
        unchanged?: boolean
        revision?: string
        models?: Partial<{ [K in ChartId]: ChartModel<ChartDataMap[K]> }>
      }>('charts.projection', {
        charts: [...CHART_IDS],
        ...(episodeFilter ? { episodeRef: episodeFilter } : {}),
        ...(measuredObj ? { measuredTones: measuredObj } : {}),
      })
      if (res.ok && res.data?.models) {
        setRpcModels(res.data.models)
      }
    } catch {
      // Fall back cleanly to empty models.
    } finally {
      setLoading(false)
    }
  }, [episodeFilter, initialModels, measuredTones, rpc])

  useEffect(() => {
    void fetchCharts()
  }, [fetchCharts])

  const fallbackModels = useMemo(() => emptyChartModels(), [])

  const models = useMemo(() => {
    const source = initialModels ?? rpcModels
    return {
      c1_color_script: source?.c1_color_script ?? fallbackModels.c1_color_script,
      c2_pacing: source?.c2_pacing ?? fallbackModels.c2_pacing,
      c3_readiness: source?.c3_readiness ?? fallbackModels.c3_readiness,
      c4_asset_health: source?.c4_asset_health ?? fallbackModels.c4_asset_health,
      c5_dual_timeline: source?.c5_dual_timeline ?? fallbackModels.c5_dual_timeline,
      c6_character_share: source?.c6_character_share ?? fallbackModels.c6_character_share,
      c7_take_quality: source?.c7_take_quality ?? fallbackModels.c7_take_quality,
      c8_cost_ledger: source?.c8_cost_ledger ?? fallbackModels.c8_cost_ledger,
    }
  }, [fallbackModels, initialModels, rpcModels])

  const dispatchFor = useCallback(
    (
      chart: ChartId,
      target: ChartDatumRef | ChartAnomaly | readonly ChartDatumRef[],
      filterTypes?: readonly ChartAction['type'][],
    ) => {
      const actions = chartActionsFor(chart, target)
      const filtered = filterTypes ? actions.filter((a) => filterTypes.includes(a.type)) : actions
      executeChartActions(filtered, { surface, lang, onAction })
    },
    [lang, onAction, surface],
  )

  const handleEmptyCta = useCallback(
    (cta: GuidedCta) => {
      if (cta.kind === 'open_view') {
        const view = cta.target.roomId as 'muweave-workbench' | 'muweave-canvas' | 'muweave-assets' | 'muweave-drama'
        if (surface) {
          surface.navigate({ view, ...(cta.target.segment ? { segment: cta.target.segment } : {}), ...(cta.target.focus ? { focus: cta.target.focus } : {}) })
        } else {
          navigateToTheaterRoom(view)
        }
      } else if (cta.kind === 'estimate_batch') {
        openGeneration({
          stage: capabilityKindToStage(cta.capabilityKind),
          anchors: cta.anchors,
        })
      } else if (cta.kind === 'sync') {
        onSyncRequested?.()
      } else if (cta.kind === 'bind') {
        onBindRequested?.()
      } else if (cta.kind === 'agent_prompt') {
        openGeneration({ input: { prompt: cta.templateId } })
      }
    },
    [onBindRequested, onSyncRequested, surface],
  )

  const episodeOptions = useMemo(() => {
    const eps = new Set<string>()
    for (const c of models.c1_color_script.data.cells ?? []) if (c.episodeRef) eps.add(c.episodeRef)
    for (const r of models.c3_readiness.data.rows ?? []) if (r.episodeRef) eps.add(r.episodeRef)
    return [...eps].sort()
  }, [models.c1_color_script.data.cells, models.c3_readiness.data.rows])

  const showP0 = group === 'all' || group === 'p0'
  const showP1 = group === 'all' || group === 'p1'

  return (
    <div className="mw-ch-hub" data-muweave-charts-hub="true">
      <div className="mw-ch-toolbar">
        <Segmented<'all' | 'p0' | 'p1'>
          label={isEn ? 'Chart Group' : '图表分组'}
          value={group}
          onChange={setGroup}
          options={[
            { value: 'all', label: isEn ? 'All 8 Charts' : '全部 8 图' },
            { value: 'p0', label: isEn ? 'P0 Core (C1–C4)' : '核心诊断 (C1–C4)' },
            { value: 'p1', label: isEn ? 'P1 Deep (C5–C8)' : '深度复盘 (C5–C8)' },
          ]}
        />
        <div className="mw-row" data-gap="xs">
          {episodeOptions.length > 0 ? (
            <select
              className="mw-input"
              aria-label={isEn ? 'Filter by episode' : '按集筛选'}
              value={episodeFilter}
              onChange={(ev) => setEpisodeFilter(ev.target.value)}
            >
              <option value="">{isEn ? 'All Episodes' : '全部集'}</option>
              {episodeOptions.map((ep) => (
                <option key={ep} value={ep}>
                  {ep}
                </option>
              ))}
            </select>
          ) : null}
          {!initialModels ? (
            <button
              type="button"
              className="mw-dsh-btn"
              data-variant="quiet"
              data-size="sm"
              disabled={loading}
              onClick={() => void fetchCharts()}
            >
              {loading ? (isEn ? 'Refreshing…' : '刷新中…') : isEn ? 'Refresh Charts' : '刷新图表'}
            </button>
          ) : null}
        </div>
      </div>

      <div className="mw-ch-grid">
        {showP0 ? (
          <>
            <C1ColorScript
              model={models.c1_color_script}
              lang={lang}
              selectedId={selectedId}
              onSelectDatum={(ref) => setSelectedId(ref.id)}
              onLocate={(target) => dispatchFor('c1_color_script', target, ['locate'])}
              onStage={(target) => dispatchFor('c1_color_script', target, ['stage_to_agent'])}
              onEmptyCta={handleEmptyCta}
            />
            <C2PacingCurve
              model={models.c2_pacing}
              lang={lang}
              selectedId={selectedId}
              onSelectDatum={(ref) => setSelectedId(ref.id)}
              onLocate={(target) => dispatchFor('c2_pacing', target, ['locate'])}
              onStage={(target) => dispatchFor('c2_pacing', target, ['stage_to_agent'])}
              onEmptyCta={handleEmptyCta}
            />
            <C3ReadinessMatrix
              model={models.c3_readiness}
              lang={lang}
              selectedId={selectedId}
              onSelectDatum={(ref) => setSelectedId(ref.id)}
              onLocate={(target) => dispatchFor('c3_readiness', target, ['locate'])}
              onStage={(target) => dispatchFor('c3_readiness', target, ['stage_to_agent'])}
              onBatchEstimate={(refs) => dispatchFor('c3_readiness', refs, ['batch_estimate'])}
              onEmptyCta={handleEmptyCta}
            />
            <C4AssetHealth
              model={models.c4_asset_health}
              lang={lang}
              selectedId={selectedId}
              onSelectDatum={(ref) => setSelectedId(ref.id)}
              onLocate={(target) => dispatchFor('c4_asset_health', target, ['locate'])}
              onStage={(target) => dispatchFor('c4_asset_health', target, ['stage_to_agent'])}
              onEmptyCta={handleEmptyCta}
            />
          </>
        ) : null}
        {showP1 ? (
          <>
            <C5DualTimeline
              model={models.c5_dual_timeline}
              lang={lang}
              selectedId={selectedId}
              onSelectDatum={(ref) => setSelectedId(ref.id)}
              onLocate={(target) => dispatchFor('c5_dual_timeline', target, ['locate'])}
              onStage={(target) => dispatchFor('c5_dual_timeline', target, ['stage_to_agent'])}
              onEmptyCta={handleEmptyCta}
            />
            <C6CharacterShare
              model={models.c6_character_share}
              lang={lang}
              selectedId={selectedId}
              onSelectDatum={(ref) => setSelectedId(ref.id)}
              onLocate={(target) => dispatchFor('c6_character_share', target, ['locate'])}
              onStage={(target) => dispatchFor('c6_character_share', target, ['stage_to_agent'])}
              onEmptyCta={handleEmptyCta}
            />
            <C7TakeQuality
              model={models.c7_take_quality}
              lang={lang}
              selectedId={selectedId}
              onSelectDatum={(ref) => setSelectedId(ref.id)}
              onLocate={(target) => dispatchFor('c7_take_quality', target, ['locate'])}
              onStage={(target) => dispatchFor('c7_take_quality', target, ['stage_to_agent'])}
              onEmptyCta={handleEmptyCta}
            />
            <C8CostLedger
              model={models.c8_cost_ledger}
              lang={lang}
              selectedId={selectedId}
              onSelectDatum={(ref) => setSelectedId(ref.id)}
              onLocate={(target) => dispatchFor('c8_cost_ledger', target, ['locate'])}
              onStage={(target) => dispatchFor('c8_cost_ledger', target, ['stage_to_agent'])}
              onEmptyCta={handleEmptyCta}
            />
          </>
        ) : null}
      </div>
    </div>
  )
}
