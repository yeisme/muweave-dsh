import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
  clearFloatingAgentStaged,
  closeGeneration,
  createFallbackTranslator,
  createMuweaveRpcClient,
  getGenerationSnapshot,
  MuweaveSurfaceProvider,
  type JobRecordV1,
  type MuweaveAgentRefV1,
  type MuweaveSurface,
  type StageRefsOptions,
} from '@yeisme/dsh-muweave-core/client'
import {
  CHART_IDS,
  buildProductionIndex,
  deriveChart,
  type ChartDataMap,
  type ChartId,
  type ChartModel,
} from '@yeisme/dsh-muweave-core/projections'
import { ChartsHub } from '../packages/dsh-muweave-workbench/src/charts'
import { WorkbenchMainPage } from '@yeisme/dsh-muweave-workbench/client'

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

afterEach(() => {
  cleanup()
  closeGeneration()
  clearFloatingAgentStaged()
})

function buildPopulatedIndex() {
  return buildProductionIndex({
    bundle: {
      bound: true,
      revision: 5,
      bindings: {
        shotMedia: [
          {
            shotRef: 'shot:01',
            episodeRef: 'episode:01',
            role: 'keyframe',
            elementId: 'eikona-k1',
            artifactId: 'art_k1',
            sha256: 'sha256:1111111111111111111111111111111111111111111111111111111111111111',
            linkedAt: '2026-11-30T00:00:00Z',
          },
        ],
      },
      elements: [
        {
          elementId: 'script-sc1',
          domain: 'script',
          kind: 'script.scene_card',
          title: 'Scene 1',
          sourceOwner: 'auctra',
          sourceRef: 'scene:01',
          episodeRef: 'episode:01',
          sceneRef: 'scene:01',
          status: 'ready',
          digest: 'sha256:2222222222222222222222222222222222222222222222222222222222222222',
          updatedAt: '2026-11-30T00:00:00Z',
          payload: {
            episodeRef: 'episode:01',
            sceneRef: 'scene:01',
            beats: [{ name: 'beat1' }],
          },
        },
        {
          elementId: 'drama-sb',
          domain: 'drama',
          kind: 'drama.storyboard_table',
          title: 'SB',
          sourceOwner: 'scaena',
          sourceRef: 'breakdown:ep01',
          episodeRef: 'episode:01',
          status: 'ready',
          digest: 'sha256:4444444444444444444444444444444444444444444444444444444444444444',
          updatedAt: '2026-11-30T00:00:00Z',
          payload: {
            rows: [
              { shot_ref: 'shot:01', sceneRef: 'scene:01', episodeRef: 'episode:01', order: 0, planned_duration_micros: 2_000_000, characterRefs: ['char:hero'] },
              { shot_ref: 'shot:02', sceneRef: 'scene:01', episodeRef: 'episode:01', order: 1, planned_duration_micros: 12_000_000, characterRefs: ['char:hero'] },
            ],
          },
        },
        {
          elementId: 'drama-assets',
          domain: 'drama',
          kind: 'drama.asset_readiness',
          title: 'Assets',
          sourceOwner: 'scaena',
          sourceRef: 'owner:scaena:assets',
          status: 'ready',
          digest: 'sha256:5555555555555555555555555555555555555555555555555555555555555555',
          updatedAt: '2026-11-30T00:00:00Z',
          payload: {
            assets: [
              {
                assetRef: 'char:hero',
                role: 'character',
                axes: {
                  scaenaAdmission: 'ready',
                  subjectFreeze: 'blocked',
                  productionAcceptance: 'pending',
                  currentUsability: 'blocked',
                },
              },
            ],
          },
        },
        {
          elementId: 'eikona-cg',
          domain: 'eikona',
          kind: 'eikona.candidate_group',
          title: 'CG',
          sourceOwner: 'eikona',
          sourceRef: 'eikona://runs/run_01',
          status: 'waiting_review',
          digest: 'sha256:6666666666666666666666666666666666666666666666666666666666666666',
          updatedAt: '2026-11-30T00:00:00Z',
          payload: {
            runId: 'run_01',
            candidates: [
              { artifactId: 'art_1', shotRef: 'shot:01', capabilityId: 'eikona.image.generate', overallScore: 55, review: 'unreviewed' },
            ],
          },
        },
      ],
    },
    jobs: (
      [
        {
          jobId: 'job_1',
          status: 'completed',
          estimate: { unit: 'usd', amount: 0.2 },
          approvedCeiling: { unit: 'usd', amount: 0.3 },
          actualCost: { unit: 'usd', amount: 0.18 },
          createdAt: '2026-11-30T00:00:00Z',
          updatedAt: '2026-11-30T00:00:05Z',
          approvedAt: '2026-11-30T00:00:01Z',
        },
        {
          jobId: 'job_2',
          status: 'completed',
          estimate: { unit: 'none' },
          approvedCeiling: { unit: 'none' },
          createdAt: '2026-11-30T00:01:00Z',
          updatedAt: '2026-11-30T00:01:04Z',
        },
        {
          jobId: 'job_3',
          status: 'waiting_approval',
          estimate: { unit: 'credits', amount: 12 },
          approvedCeiling: { unit: 'credits', amount: 15 },
          createdAt: '2026-11-30T00:02:00Z',
          updatedAt: '2026-11-30T00:02:02Z',
        },
        {
          jobId: 'job_4',
          status: 'completed',
          estimate: { unit: 'usd', amount: 0.2 },
          approvedCeiling: { unit: 'usd', amount: 0.25 },
          actualCost: { unit: 'usd', amount: 0.2 },
          createdAt: '2026-11-30T00:03:00Z',
          updatedAt: '2026-11-30T00:03:03Z',
        },
      ] as Array<Partial<JobRecordV1> & Pick<JobRecordV1, 'jobId' | 'status' | 'estimate' | 'createdAt' | 'updatedAt'>>
    ).map((j) => ({
      workspaceId: 'ws_1',
      capabilityId: 'eikona.image.generate',
      owner: 'eikona',
      kind: 'image',
      title: `Job ${j.jobId}`,
      promptDigest: 'sha256:0000000000000000',
      requestedBy: 'ui',
      idempotencyKey: `idem_${j.jobId}`,
      nextAction: 'none',
      slots: [],
      anchor: { shotRef: 'shot:01', sceneRef: 'scene:01', episodeRef: 'episode:01' },
      ...j,
    })),
  })
}

function modelsFromIndex(index: ReturnType<typeof buildProductionIndex>) {
  return Object.fromEntries(CHART_IDS.map((id) => [id, deriveChart(id, index)])) as {
    [K in ChartId]: ChartModel<ChartDataMap[K]>
  }
}

describe('charts actions & compliance UI (WO-4.2 / WO-4.3)', () => {
  it('wires click/Enter -> surface.navigate, @ key/button -> surface.stageRefs, and C3 Shift+drag -> openGeneration({ anchors }) without job.approve', async () => {
    const rpcCalls: string[] = []
    const rpc = createMuweaveRpcClient(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { action: string }
      rpcCalls.push(body.action)
      return Response.json({ ok: true, generation: 1, data: {} })
    })
    const navigate = vi.fn()
    const stageRefs = vi.fn((_refs: readonly MuweaveAgentRefV1[], _o?: StageRefsOptions) => ({
      ok: true as const,
      channel: 'composer' as const,
      count: 1,
      truncated: 0,
    }))
    const surface: MuweaveSurface = {
      kind: 'conversation',
      sessionId: 'sess_charts',
      viewId: 'muweave-workbench',
      navigate,
      stageRefs,
      request: null,
      completeRequest: vi.fn(),
    }

    const models = modelsFromIndex(buildPopulatedIndex())
    const { container } = render(
      <MuweaveSurfaceProvider value={surface}>
        <ChartsHub rpc={rpc} initialModels={models} />
      </MuweaveSurfaceProvider>,
    )

    // 1. Click datum in C1 -> surface.navigate
    const c1Svg = container.querySelector('[data-testid="chart-svg-c1"]')!
    const c1Datum = c1Svg.querySelector('[data-chart-datum="shot:01"]')!
    fireEvent.click(c1Datum)
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(navigate.mock.calls[0]?.[0]).toMatchObject({ view: 'muweave-drama' })

    // 2. Press Enter on datum -> surface.navigate
    fireEvent.keyDown(c1Datum, { key: 'Enter' })
    expect(navigate).toHaveBeenCalledTimes(2)

    // 3. Press '@' on focused datum -> surface.stageRefs with templateId
    fireEvent.keyDown(c1Datum, { key: '@' })
    expect(stageRefs).toHaveBeenCalledTimes(1)
    expect(stageRefs.mock.calls[0]?.[1]).toMatchObject({ templateId: 'chart.c1_color_script.v1' })

    // 3b. Click C4 asset datum -> surface.navigate to muweave-assets masters
    const c4Svg = container.querySelector('[data-testid="chart-svg-c4"]')!
    const c4Datum = c4Svg.querySelector('[data-chart-datum="char:hero"]')!
    fireEvent.click(c4Datum)
    expect(navigate).toHaveBeenCalledTimes(3)
    expect(navigate.mock.calls[2]?.[0]).toMatchObject({ view: 'muweave-assets', segment: 'masters' })

    // 4. Click anomaly '@' button -> surface.stageRefs
    const anomalyStageBtn = container.querySelector('[data-chart-anomaly-stage]')!
    fireEvent.click(anomalyStageBtn)
    expect(stageRefs).toHaveBeenCalledTimes(2)

    // 5. C3 Shift+drag marquee -> floating bar -> 批量估价 -> openGeneration({ anchors }) & never calls job.approve
    const c3Svg = container.querySelector('[data-testid="chart-svg-c3"]')!
    fireEvent.pointerDown(c3Svg, { shiftKey: true, clientX: 5, clientY: 20 })
    fireEvent.pointerMove(c3Svg, { shiftKey: true, clientX: 400, clientY: 80 })
    fireEvent.pointerUp(c3Svg, { shiftKey: true, clientX: 400, clientY: 80 })

    const floatBar = await screen.findByRole('region', { name: '框选操作' })
    expect(floatBar).toBeTruthy()
    expect(floatBar.textContent).toContain('批量估价')
    expect(floatBar.textContent).toContain('@ 发给助手')

    fireEvent.click(container.querySelector('[data-chart-batch-stage="true"]')!)
    expect(stageRefs).toHaveBeenCalledTimes(3)

    fireEvent.click(container.querySelector('[data-chart-batch-estimate="true"]')!)
    const genSnap = getGenerationSnapshot()
    expect(genSnap.open).toBe(true)
    expect(genSnap.request?.anchors?.length).toBeGreaterThan(0)
    expect(rpcCalls).not.toContain('job.approve')
  })

  it('renders C8 200-job window header, unknown cost notice, separate currency columns, and forbids "重试次数" in C7', () => {
    const rpc = createMuweaveRpcClient(async () => Response.json({ ok: true, generation: 1, data: {} }))
    const models = modelsFromIndex(buildPopulatedIndex())
    const { container } = render(<ChartsHub rpc={rpc} initialModels={models} />)

    const c8 = container.querySelector('[data-chart-id="c8_cost_ledger"]')!
    expect(c8.textContent).toContain('统计窗口：最近 200 个作业')
    expect(c8.querySelector('[data-chart-unknown-cost="true"]')).toBeTruthy()
    expect(c8.querySelector('[data-c8-unit="usd"]')).toBeTruthy()
    expect(c8.querySelector('[data-c8-unit="credits"]')).toBeTruthy()
    const unknownCol = c8.querySelector('[data-c8-col="unknown"]')!
    expect(unknownCol.getAttribute('data-measured')).toBe('unknown')
    expect(unknownCol.textContent).not.toBe('0')

    const c7 = container.querySelector('[data-chart-id="c7_take_quality"]')!
    expect(c7.textContent).not.toContain('重试次数')
    expect(c7.textContent).toContain('同镜同能力重复作业')
  })

  it('mounts ChartsHub inside WorkbenchMainPage "决策图表" stage tab and queries charts.projection', async () => {
    const actions: string[] = []
    const rpc = createMuweaveRpcClient(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { action: string }
      actions.push(body.action)
      if (body.action === 'bundle.elements.list') {
        return Response.json({
          ok: true,
          generation: 1,
          data: { projectId: 'proj_1', title: 'Test', revision: 1, ownerStates: {}, elements: [] },
        })
      }
      return Response.json({ ok: true, generation: 1, data: {} })
    })
    const { container } = render(
      <WorkbenchMainPage rpc={rpc} t={(k) => k} coreT={createFallbackTranslator('zh')} />,
    )
    const chartsTab = await screen.findByRole('tab', { name: '决策图表' })
    fireEvent.click(chartsTab)
    expect(container.querySelector('[data-muweave-charts-hub="true"]')).toBeTruthy()
    expect(actions).toContain('charts.projection')
  })
})
