import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, waitFor } from '@testing-library/react'
import { clusterNodes } from '@yeisme/dsh-muweave-core/client/spatial'
import { deriveCanvasEdges, type CanvasNode } from '@yeisme/dsh-muweave-core/client/spatial'
import { filterVisibleEdges } from '@yeisme/dsh-muweave-core/client/spatial'
import { lanesLayoutEngine } from '@yeisme/dsh-muweave-core/client/spatial'
import { pinnedLayoutEngine } from '@yeisme/dsh-muweave-core/client/spatial'
import { radialLayoutEngine } from '@yeisme/dsh-muweave-core/client/spatial'
import { OverviewCanvas, SpatialCanvas, SpatialIndex, SpatialMediaQueue, computeDensityMetrics } from '@yeisme/dsh-muweave-core/client/spatial'
import { createFallbackTranslator, createMuweaveRpcClient } from '@yeisme/dsh-muweave-core/client'
import type { ProductionIndex } from '../packages/dsh-muweave-core/src/projections/production-index'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function node(id: string, extra: Partial<CanvasNode> = {}): CanvasNode {
  return { id, title: id, aspectRatio: 0.75, kind: 'media', agentRef: { elementId: id, owner: 'muweave', sourceRef: id, title: id }, data: {}, ...extra } as CanvasNode
}

describe('spatial canvas v2', () => {
  it('builds 1,000 lane nodes in under 30ms', () => {
    const nodes = Array.from({ length: 1000 }, (_, i) => node(`shot-${i}`, { kind: 'shot', sceneRef: `scene-${i % 20}`, shotIndex: i }))
    const start = performance.now()
    const topology = lanesLayoutEngine.build(nodes)
    const elapsed = performance.now() - start
    expect(topology.count).toBe(1000)
    expect(topology.boundsAt(8).width).toBeGreaterThan(0)
    expect(elapsed).toBeLessThan(30)
  })

  it('keeps radial construction and indexed viewport queries within budget', () => {
    const nodes = Array.from({ length: 1000 }, (_, i) => node(`card-${i}`))
    const start = performance.now()
    const topology = radialLayoutEngine.build(nodes)
    const index = new SpatialIndex(topology, 8)
    for (let i = 0; i < 100; i += 1) index.queryViewport({ minX: -1000 + i, minY: -700, maxX: 1000 + i, maxY: 700 })
    expect(topology.count).toBe(1000)
    expect(performance.now() - start).toBeLessThan(50)
  })

  it('keeps pinned rectangles fixed across gap changes', () => {
    const fixed = { x: 17, y: 29, width: 90, height: 120 }
    const topology = pinnedLayoutEngine.build([node('fixed', { pinned: fixed }), node('base')])
    expect(topology.rectAt(0, 0)).toEqual(fixed)
    expect(topology.rectAt(0, 48)).toEqual(fixed)
  })

  it('filters edges when at least one endpoint is visible', () => {
    const topology = radialLayoutEngine.build([node('a'), node('b'), node('c')])
    const index = new SpatialIndex(topology, 8)
    const idToIndex = new Map([['a', 0], ['b', 1], ['c', 2], ['missing', 99]])
    const edges = [
      { id: 'ab', from: 'a', to: 'b', kind: 'relation' as const, source: 'board' as const },
      { id: 'bc', from: 'b', to: 'c', kind: 'relation' as const, source: 'board' as const },
      { id: 'bad', from: 'missing', to: 'a', kind: 'relation' as const, source: 'board' as const },
    ]
    expect(filterVisibleEdges(edges, idToIndex, index, new Set([1])).map((edge) => edge.id)).toEqual(['ab', 'bc'])
  })

  it('clusters hue, score, and character values', () => {
    const a = node('a', { dominantTone: { l: 0.5, c: 0.2, h: 15 }, data: { score: 90, characterRefs: ['Ada'] } })
    const b = node('b', { dominantTone: { l: 0.5, c: 0.2, h: 45 }, data: { score: { kind: 'value', value: 75 }, characterRefs: ['Bob'] } })
    const c = node('c', { dominantTone: { l: 0.5, c: 0, h: 120 }, data: {}, toneSource: 'digest_placeholder' } as never)
    expect(clusterNodes([a, b, c], 'hue').clusters.map((group) => group.key)).toEqual(['hue:0', 'hue:1', 'unmeasured'])
    expect(clusterNodes([a, b, node('d')], 'score').clusters.map((group) => group.key)).toEqual(['85_plus', '70_84', 'none'])
    expect(clusterNodes([a, b, node('d')], 'character').clusters.map((group) => group.key)).toEqual(['Ada', 'Bob', 'unassigned'])
  })

  it('derives four edge kinds and preserves board labels', () => {
    const index = {
      revision: '1', bound: true, episodes: [], candidates: [], jobsByAnchor: new Map(), gaps: [],
      shotsInOrder: [
        { shotRef: 's1', sceneRef: 'scene', index: 0, plannedDurationMicros: { kind: 'unknown', reason: 'field_absent' }, characterRefs: [], masterRefs: ['m1'], media: [], review: { kind: 'unknown', reason: 'field_absent' }, qc: { kind: 'unknown', reason: 'field_absent' } },
        { shotRef: 's2', sceneRef: 'scene', index: 1, plannedDurationMicros: { kind: 'unknown', reason: 'field_absent' }, characterRefs: [], masterRefs: [], media: [], review: { kind: 'unknown', reason: 'field_absent' }, qc: { kind: 'unknown', reason: 'field_absent' } },
      ],
      assets: [{ assetRef: 'm1', kind: 'character', fourAxes: { scaenaAdmission: 'ready', subjectFreeze: 'ready', productionAcceptance: 'ready', currentUsability: 'ready' }, locked: true, episodeRefs: [], shotRefs: ['s1'] }],
    } as unknown as ProductionIndex
    const edges = deriveCanvasEdges(index, [{ id: 'board', from: 'master:m1', to: 'shot:s2', kind: 'relation', label: 'link', source: 'board' }], { selectedMasterRefs: new Set(['m1']) })
    expect(new Set(edges.map((edge) => edge.kind))).toEqual(new Set(['inherits_master', 'first_last_frame', 'impact', 'relation']))
    expect(edges.find((edge) => edge.id === 'board')?.label).toBe('link')
  })

  it('bounds OverviewCanvas single-frame draw calls for 1,000 items and 2,500 bundled edges', () => {
    const nodes = Array.from({ length: 1000 }, (_, i) => node(`ov-${i}`, { kind: 'shot', sceneRef: `scene-${i % 10}` }))
    const topologyV2 = lanesLayoutEngine.build(nodes)
    const index = new SpatialIndex(topologyV2, 8)
    const idToIndex = new Map(nodes.map((n, i) => [n.id, i]))
    const edges = Array.from({ length: 2500 }, (_, i) => ({
      id: `e-${i}`,
      from: nodes[i % 1000]!.id,
      to: nodes[(i * 7 + 1) % 1000]!.id,
      kind: 'first_last_frame' as const,
      source: 'derived' as const,
    }))
    const counts = { fill: 0, stroke: 0, strokeRect: 0 }
    const origGetContext = HTMLCanvasElement.prototype.getContext
    const origUaDesc = Object.getOwnPropertyDescriptor(Navigator.prototype, 'userAgent')
    Object.defineProperty(Navigator.prototype, 'userAgent', { value: 'Mozilla/5.0 Chrome/120', configurable: true })
    HTMLCanvasElement.prototype.getContext = (function getMockContext() {
      return {
        setTransform() {},
        clearRect() {},
        save() {},
        restore() {},
        beginPath() {},
        closePath() {},
        rect() {},
        roundRect() {},
        moveTo() {},
        lineTo() {},
        quadraticCurveTo() {},
        arc() {},
        clip() {},
        drawImage() {},
        setLineDash() {},
        fill() { counts.fill += 1 },
        stroke() { counts.stroke += 1 },
        strokeRect() { counts.strokeRect += 1 },
        fillRect() {},
        strokeStyle: '',
        fillStyle: '',
        lineWidth: 1,
      }
    }) as unknown as typeof HTMLCanvasElement.prototype.getContext
    try {
      const rpc = createMuweaveRpcClient(async () => Response.json({ ok: true, data: {} }))
      const mediaQueue = new SpatialMediaQueue(rpc)
      render(
        <OverviewCanvas
          items={nodes as never}
          topology={[]}
          topologyV2={topologyV2}
          edges={edges}
          idToIndex={idToIndex}
          index={index}
          camera={{ panX: 400, panY: 200, zoom: 0.25 }}
          density={computeDensityMetrics(8, 0.25)}
          viewportWidth={1440}
          viewportHeight={900}
          selectedIds={new Set()}
          mediaQueue={mediaQueue}
          mediaVersion={0}
          label="overview-test"
        />,
      )
      expect(counts.fill).toBeGreaterThan(0)
      expect(counts.stroke).toBeLessThan(1200)
      expect(counts.fill + counts.stroke + counts.strokeRect).toBeLessThan(2200)
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext
      if (origUaDesc) Object.defineProperty(Navigator.prototype, 'userAgent', origUaDesc)
    }
  })

  it('anchors positive-quadrant lanesLayoutEngine top-left after async items hydration', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 1200,
      bottom: 600,
      width: 1200,
      height: 600,
      toJSON: () => ({}),
    } as DOMRect)

    const rpc = createMuweaveRpcClient(async () => Response.json({ ok: true, generation: 1, data: {} }))
    const t = createFallbackTranslator('zh')
    const hydrated: CanvasNode[] = [
      node('master:char:linwu', { kind: 'master', laneId: 'masters' }),
      node('shot:ep01:s01:01', { kind: 'shot', sceneRef: 'scene:ep01:s01', shotIndex: 1 }),
    ]

    const { rerender } = render(
      <SpatialCanvas
        items={[]}
        rpc={rpc}
        t={t}
        storageKey="test.spatial.positive-quadrant.v1"
        mode="infinite"
        onModeChange={() => undefined}
        selectedIds={new Set()}
        onSelectionChange={() => undefined}
        engine={lanesLayoutEngine}
        initialZoom={0.68}
      />,
    )

    rerender(
      <SpatialCanvas
        items={hydrated}
        rpc={rpc}
        t={t}
        storageKey="test.spatial.positive-quadrant.v1"
        mode="infinite"
        onModeChange={() => undefined}
        selectedIds={new Set()}
        onSelectionChange={() => undefined}
        engine={lanesLayoutEngine}
        initialZoom={0.68}
      />,
    )

    await waitFor(() => {
      const world = document.querySelector('[data-spatial-world="true"]') as HTMLElement | null
      expect(world).not.toBeNull()
      expect(world!.style.getPropertyValue('--mw-sc-pan-x')).toBe('2.2500rem')
      expect(world!.style.getPropertyValue('--mw-sc-pan-y')).toBe('2.2500rem')
      expect(document.querySelector('[data-spatial-card-id="shot:ep01:s01:01"]')).not.toBeNull()
    })
  })
})
