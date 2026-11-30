import { describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { computeDominantToneFromDigest, normalizeEikonaPayload } from '@yeisme/muweave-bundle'
import { isDigestPlaceholderTone, type MuweaveElementV1, type MuweaveOklchToneV1 } from '@yeisme/muweave-bundle/consumer'
import { CreatorHostService, seedDemoWorkspace } from '@yeisme/dsh-muweave-core'
import { measureRgbaAverageOklch } from '@yeisme/dsh-muweave-core/client'
import {
  CHART_IDS,
  buildProductionIndex,
  chartActionsFor,
  deriveChart,
  type ProductionIndexInput,
} from '@yeisme/dsh-muweave-core/projections'

const SHA_A = `sha256:${'a'.repeat(64)}`
const SHA_B = `sha256:${'b'.repeat(64)}`
const SHA_C = `sha256:${'c'.repeat(64)}`
const DIGEST_PLACEHOLDER = `sha256:${'1'.repeat(64)}`

function el<T extends Record<string, unknown>>(partial: Partial<MuweaveElementV1<T>> & Pick<MuweaveElementV1<T>, 'elementId' | 'domain' | 'kind' | 'payload'>): MuweaveElementV1<T> {
  return {
    schemaVersion: 'muweave.element.v1',
    title: partial.title ?? partial.elementId,
    sourceOwner: partial.sourceOwner ?? 'scaena',
    sourceRef: partial.sourceRef ?? partial.elementId,
    status: partial.status ?? 'ready',
    digest: partial.digest ?? SHA_A,
    updatedAt: partial.updatedAt ?? '2026-11-30T00:00:00Z',
    ...partial,
  }
}

describe('P0 charts (C1-C4) projections, RPC & tone guard', () => {
  it('excludes digest placeholder tones from C1 and prioritizes owner tones over client measuredTones', () => {
    const ownerBlob = normalizeEikonaPayload({
      schema_version: 'eikona.review_packet.v1',
      run_id: 'run_owner',
      candidates: [{ artifact_id: 'cand_owner', sha256: SHA_A, dominantTone: { l: 0.65, c: 0.11, h: 210 } }],
    })[0]!
    const placeholderBlob = normalizeEikonaPayload({
      schema_version: 'eikona.review_packet.v1',
      run_id: 'run_placeholder',
      candidates: [{ artifact_id: 'cand_ph', sha256: SHA_B }],
    })[0]!
    const legacyPlaceholderEl = el({
      elementId: 'eikona-legacy',
      domain: 'eikona',
      kind: 'eikona.handoff',
      sourceOwner: 'eikona',
      mediaBlobs: [{
        blobDigest: SHA_C,
        mimeType: 'image/png',
        role: 'keyframe',
        dominantTone: computeDominantToneFromDigest(SHA_C),
      }],
      payload: {},
    })

    // 1. Digest-placeholder-only fixture (no client measuredTones) -> ALL cells unmeasured
    const placeholderBundle = {
      bound: true,
      bindings: {
        shotMedia: [
          { shotRef: 'shot_1', sceneRef: 'scene_1', episodeRef: 'ep1', role: 'keyframe' as const, sha256: SHA_B, linkedAt: '2026-11-30T00:00:00Z' },
          { shotRef: 'shot_2', sceneRef: 'scene_1', episodeRef: 'ep1', role: 'keyframe' as const, sha256: SHA_C, linkedAt: '2026-11-30T00:00:00Z' },
        ],
      },
      elements: [
        placeholderBlob,
        legacyPlaceholderEl,
        el({
          elementId: 'sb_ph',
          domain: 'drama',
          kind: 'drama.storyboard_table',
          episodeRef: 'ep1',
          shotRefs: ['shot_1', 'shot_2'],
          payload: {
            rows: [
              { shotRef: 'shot_1', sceneRef: 'scene_1', episodeRef: 'ep1', order: 1, plannedDurationMicros: 2_000_000 },
              { shotRef: 'shot_2', sceneRef: 'scene_1', episodeRef: 'ep1', order: 2, plannedDurationMicros: 2_000_000 },
            ],
          },
        }),
      ],
    }
    const phIndex = buildProductionIndex({ bundle: placeholderBundle, jobs: [] })
    const c1Ph = deriveChart('c1_color_script', phIndex, { bundle: placeholderBundle })
    expect(c1Ph.status).toBe('partial')
    expect(c1Ph.data.measuredCount).toBe(0)
    expect(c1Ph.data.unmeasuredCount).toBe(2)
    expect(c1Ph.data.cells.every((c) => c.tone === null && c.toneStatus === 'unmeasured')).toBe(true)
    expect(c1Ph.data.paletteRuleEnabled).toBe(false)
    expect(c1Ph.gaps.some((g) => g.reason === 'not_measured' && g.count === 2)).toBe(true)

    // 2. Full fixture: owner tone overrides measuredTones; measuredTones fills SHA_B; ΔE_OK > 0.12 & Bible drift trigger anomalies
    const fullBundle = {
      bound: true,
      bindings: {
        shotMedia: [
          { shotRef: 'shot_1', sceneRef: 'scene_1', episodeRef: 'ep1', role: 'keyframe' as const, sha256: SHA_A, linkedAt: '2026-11-30T00:00:00Z' },
          { shotRef: 'shot_2', sceneRef: 'scene_1', episodeRef: 'ep1', role: 'keyframe' as const, sha256: SHA_B, linkedAt: '2026-11-30T00:00:00Z' },
        ],
      },
      elements: [ownerBlob, placeholderBlob, placeholderBundle.elements[2]!],
    }
    const clientTones = new Map<string, MuweaveOklchToneV1>([
      [SHA_A, { l: 0.9, c: 0.01, h: 10 }], // should be shadowed by owner tone
      [SHA_B, { l: 0.4, c: 0.18, h: 25 }], // warm jump from blue (h=210)
    ])
    const fullIndex = buildProductionIndex({
      bundle: fullBundle,
      jobs: [],
      measuredTones: clientTones,
      bible: {
        schema: 'muweave.continuity-bible.v1',
        workspaceId: 'ws',
        visualGrammar: { aspectRatio: '9:16', lensStyle: '35mm', lightingRule: 'neon', styleDirective: 'cinematic' },
        colorPalette: [{ name: 'Deep Blue', hex: '#1c2a44' }],
        characterAnchors: [],
        negativeGuardrails: [],
        complianceDisclosure: 'AI',
        revision: '1',
        updatedAt: '2026-11-30T00:00:00Z',
      },
    })
    const c1Full = deriveChart('c1_color_script', fullIndex, { bundle: fullBundle, measuredTones: clientTones })
    expect(c1Full.status).toBe('ready')
    expect(c1Full.data.cells[0]).toMatchObject({ toneStatus: 'owner', tone: { l: 0.65, c: 0.11, h: 210 } })
    expect(c1Full.data.cells[1]).toMatchObject({ toneStatus: 'measured', isJump: true })
    expect(c1Full.anomalies.some((a) => a.rule === 'color_jump')).toBe(true)
    expect(c1Full.anomalies.some((a) => a.rule === 'palette_drift')).toBe(true)

    // 3. Pixel average helper + placeholder exclusion sanity check
    const rgba = new Uint8ClampedArray([255, 0, 0, 255, 255, 0, 0, 255])
    const avg = measureRgbaAverageOklch(rgba)
    expect(avg).toBeDefined()
    expect(avg!.l).toBeGreaterThan(0.5)
    expect(isDigestPlaceholderTone({ dominantTone: computeDominantToneFromDigest(DIGEST_PLACEHOLDER), sha256: DIGEST_PLACEHOLDER })).toBe(true)
  })

  it('derives C2 pacing curve with opening hook, middle dull shot, and missing duration gaps', () => {
    const bundle = {
      bound: true,
      elements: [
        el({
          elementId: 'sc_1',
          domain: 'script',
          kind: 'script.scene_card',
          sourceOwner: 'auctra',
          episodeRef: 'ep1',
          sceneRef: 'scene_1',
          payload: { sceneRef: 'scene_1', episodeRef: 'ep1', beats: ['intro'], turn: 'reveal' },
        }),
        el({
          elementId: 'sc_2',
          domain: 'script',
          kind: 'script.scene_card',
          sourceOwner: 'auctra',
          episodeRef: 'ep1',
          sceneRef: 'scene_2',
          payload: { sceneRef: 'scene_2', episodeRef: 'ep1', beats: [] },
        }),
        el({
          elementId: 'sb_1',
          domain: 'drama',
          kind: 'drama.storyboard_table',
          episodeRef: 'ep1',
          shotRefs: ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11'],
          payload: {
            rows: [
              { shotRef: 's1', sceneRef: 'scene_1', episodeRef: 'ep1', order: 1, plannedDurationMicros: 2_000_000 },
              { shotRef: 's2', sceneRef: 'scene_1', episodeRef: 'ep1', order: 2, plannedDurationMicros: 2_000_000 },
              { shotRef: 's3', sceneRef: 'scene_1', episodeRef: 'ep1', order: 3, plannedDurationMicros: 2_000_000 },
              { shotRef: 's4', sceneRef: 'scene_1', episodeRef: 'ep1', order: 4, plannedDurationMicros: 2_000_000 },
              { shotRef: 's5', sceneRef: 'scene_1', episodeRef: 'ep1', order: 5, plannedDurationMicros: 2_000_000 },
              { shotRef: 's6', sceneRef: 'scene_2', episodeRef: 'ep1', order: 6, plannedDurationMicros: 14_000_000 }, // dull shot in middle without beats
              { shotRef: 's7', sceneRef: 'scene_1', episodeRef: 'ep1', order: 7 }, // missing duration
              { shotRef: 's8', sceneRef: 'scene_1', episodeRef: 'ep1', order: 8, plannedDurationMicros: 2_000_000 },
              { shotRef: 's9', sceneRef: 'scene_1', episodeRef: 'ep1', order: 9, plannedDurationMicros: 2_000_000 },
              { shotRef: 's10', sceneRef: 'scene_1', episodeRef: 'ep1', order: 10, plannedDurationMicros: 2_000_000 },
              { shotRef: 's11', sceneRef: 'scene_1', episodeRef: 'ep1', order: 11, plannedDurationMicros: 2_000_000 },
            ],
          },
        }),
      ],
    }
    const index = buildProductionIndex({ bundle, jobs: [] })
    const c2 = deriveChart('c2_pacing', index, { bundle })
    expect(c2.status).toBe('partial')
    expect(c2.data.points).toHaveLength(10)
    expect(c2.data.missingDurationCount).toBe(1)
    expect(c2.data.hasOpeningHook).toBe(false)
    expect(c2.anomalies.some((a) => a.rule === 'missing_hook' && a.severity === 'blocking')).toBe(true)
    expect(c2.anomalies.some((a) => a.rule === 'dull_shot')).toBe(true)

    // Full with hook beat
    const fullBundle = {
      bound: true,
      elements: [
        el({
          elementId: 'sc_1',
          domain: 'script',
          kind: 'script.scene_card',
          sourceOwner: 'auctra',
          episodeRef: 'ep1',
          sceneRef: 'scene_1',
          payload: { sceneRef: 'scene_1', episodeRef: 'ep1', beats: [{ text: '开场钩子', hook: true }] },
        }),
        el({
          elementId: 'sb_1',
          domain: 'drama',
          kind: 'drama.storyboard_table',
          episodeRef: 'ep1',
          shotRefs: ['s1', 's2'],
          payload: {
            rows: [
              { shotRef: 's1', sceneRef: 'scene_1', episodeRef: 'ep1', order: 1, plannedDurationMicros: 2_000_000 },
              { shotRef: 's2', sceneRef: 'scene_1', episodeRef: 'ep1', order: 2, plannedDurationMicros: 3_000_000 },
            ],
          },
        }),
      ],
    }
    const c2Full = deriveChart('c2_pacing', buildProductionIndex({ bundle: fullBundle, jobs: [] }), { bundle: fullBundle })
    expect(c2Full.status).toBe('ready')
    expect(c2Full.data.hasOpeningHook).toBe(true)
    expect(c2Full.anomalies).toEqual([])
  })

  it('derives C3 readiness matrix (full, partial, >400 scene aggregation) and C4 asset 4-axis funnel', () => {
    const bundle = {
      bound: true,
      bindings: {
        shotMedia: [
          { shotRef: 's1', sceneRef: 'sc1', episodeRef: 'ep1', role: 'keyframe' as const, sha256: SHA_A, linkedAt: '2026-11-30T00:00:00Z' },
          { shotRef: 's1', sceneRef: 'sc1', episodeRef: 'ep1', role: 'video' as const, sha256: SHA_B, linkedAt: '2026-11-30T00:00:00Z' },
          { shotRef: 's1', sceneRef: 'sc1', episodeRef: 'ep1', role: 'voice' as const, sha256: SHA_C, linkedAt: '2026-11-30T00:00:00Z' },
          { shotRef: 's1', sceneRef: 'sc1', episodeRef: 'ep1', role: 'reference' as const, artifactId: 'art_risky', linkedAt: '2026-11-30T00:00:00Z' },
          { shotRef: 's2', sceneRef: 'sc1', episodeRef: 'ep2', role: 'reference' as const, artifactId: 'art_risky', linkedAt: '2026-11-30T00:00:00Z' },
        ],
      },
      elements: [
        el({
          elementId: 'sb_1',
          domain: 'drama',
          kind: 'drama.storyboard_table',
          shotRefs: ['s1', 's2'],
          payload: {
            rows: [
              { shotRef: 's1', sceneRef: 'sc1', episodeRef: 'ep1', order: 1, plannedDurationMicros: 3_000_000 },
              { shotRef: 's2', sceneRef: 'sc1', episodeRef: 'ep2', order: 2, plannedDurationMicros: 3_000_000 },
            ],
          },
        }),
        el({
          elementId: 'assets_1',
          domain: 'drama',
          kind: 'drama.asset_readiness',
          payload: {
            assets: [
              {
                assetRef: 'asset:risky',
                role: 'character',
                artifactId: 'art_risky',
                axes: { scaenaAdmission: 'ready', subjectFreeze: 'pending', productionAcceptance: 'pending', currentUsability: 'blocked' },
              },
              {
                assetRef: 'asset:unused',
                role: 'prop',
                artifactId: 'art_unused',
                axes: { scaenaAdmission: 'ready', subjectFreeze: 'ready', productionAcceptance: 'ready', currentUsability: 'ready' },
              },
            ],
          },
        }),
      ],
    }

    const index = buildProductionIndex({
      bundle,
      jobs: [],
      qc: {
        schema: 'muweave.episode-qc.v1',
        score: 70,
        readyForDelivery: false,
        counts: { blocker: 1, warning: 0, pass: 1 },
        shotCount: 2,
        totalDurationMs: 6000,
        findings: [{ code: 'MISSING_KEYFRAME', severity: 'blocker', shotRef: 's2', message: 's2 blocker' }],
        generatedAt: '2026-11-30T00:00:00Z',
      },
    })

    const c3 = deriveChart('c3_readiness', index, {
      bundle,
      reviews: [
        { workspaceId: 'ws', shotRef: 's1', status: 'approved', tags: [], revision: 1, updatedAt: '2026-11-30T00:00:00Z' },
        { workspaceId: 'ws', shotRef: 's2', status: 'in_review', tags: [], revision: 1, updatedAt: '2026-11-30T00:00:00Z' },
      ],
    })
    expect(c3.status).toBe('ready')
    expect(c3.data.rows[0]!.cells.keyframe.state).toBe('ready')
    expect(c3.data.rows[0]!.cells.review.state).toBe('ready')
    expect(c3.data.rows[1]!.cells.qc.state).toBe('blocked')
    expect(c3.data.summary.readyShots).toBe(1)
    expect(c3.data.summary.qcIssueShots).toBe(1)

    const c4 = deriveChart('c4_asset_health', index)
    expect(c4.status).toBe('ready')
    expect(c4.data.funnel).toHaveLength(4)
    expect(c4.data.highRiskReuseCount).toBe(1)
    expect(c4.data.unreferencedCount).toBe(1)
    expect(c4.anomalies.some((a) => a.rule === 'unfrozen_cross_episode' && a.severity === 'blocking')).toBe(true)
    expect(c4.anomalies.some((a) => a.rule === 'unreferenced_asset' && a.severity === 'warning')).toBe(true)

    // >400 shots recommendation
    const manyRows = Array.from({ length: 405 }, (_, i) => ({
      shotRef: `shot_${i}`,
      sceneRef: `scene_${Math.floor(i / 20)}`,
      episodeRef: 'ep1',
      order: i,
      plannedDurationMicros: 2_000_000,
    }))
    const manyIndex = buildProductionIndex({
      bundle: {
        bound: true,
        elements: [el({ elementId: 'sb_many', domain: 'drama', kind: 'drama.storyboard_table', payload: { rows: manyRows } })],
      },
      jobs: [],
    })
    const c3Many = deriveChart('c3_readiness', manyIndex)
    expect(c3Many.data.recommendSceneAggregation).toBe(true)
    expect(c3Many.data.sceneAggregates.length).toBeGreaterThan(1)
  })

  it('produces empty states with zero NaN across C1-C4 on empty ProductionIndex and valid ChartActions', () => {
    const emptyIndex = buildProductionIndex({ bundle: null, jobs: [] } as ProductionIndexInput)
    for (const id of CHART_IDS.slice(0, 4)) {
      const model = deriveChart(id, emptyIndex)
      expect(model.status).toBe('empty')
      expect(model.empty).toBeDefined()
      expect(JSON.stringify(model)).not.toContain('NaN')
    }

    const actions = chartActionsFor('c3_readiness', [
      { kind: 'shot', id: 'shot_01', label: 'shot_01', anchor: { shotRef: 'shot_01', episodeRef: 'ep1' } },
      { kind: 'shot', id: 'shot_02', label: 'shot_02', anchor: { shotRef: 'shot_02', episodeRef: 'ep1' } },
    ])
    expect(actions.some((a) => a.type === 'locate' && a.target.view === 'muweave-drama')).toBe(true)
    expect(actions.some((a) => a.type === 'stage_to_agent')).toBe(true)
    const batch = actions.find((a) => a.type === 'batch_estimate')
    expect(batch).toEqual({
      type: 'batch_estimate',
      capabilityKind: 'image',
      anchors: [
        { shotRef: 'shot_01', episodeRef: 'ep1' },
        { shotRef: 'shot_02', episodeRef: 'ep1' },
      ],
    })
  })

  it('enforces <=8 batch limit and sinceRevision cache on charts.projection host RPC', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'muweave-charts-rpc-'))
    const ws = path.join(root, 'workspace')
    const data = path.join(root, 'data')
    await seedDemoWorkspace(ws, { pluginDataDir: data })
    const host = new CreatorHostService({ defaultWorkspaceDir: ws, pluginDataDir: data, workspaceRoots: [ws] })
    try {
      const tooMany = await host.handleRpcAction('charts.projection', {
        charts: [...CHART_IDS, 'c1_color_script'],
      })
      expect(tooMany).toMatchObject({ ok: false, error: { code: 'muweave/batch_limit_exceeded' } })

      const okRes = await host.handleRpcAction('charts.projection', { charts: [...CHART_IDS] })
      expect(okRes.ok).toBe(true)
      if (!okRes.ok) return
      const dataObj = okRes.data as { revision: string; models: Record<string, unknown> }
      expect(Object.keys(dataObj.models)).toHaveLength(8)

      const hit = await host.handleRpcAction('charts.projection', {
        charts: ['c1_color_script'],
        sinceRevision: dataObj.revision,
      })
      expect(hit).toMatchObject({ ok: true, data: { unchanged: true, revision: dataObj.revision } })
    } finally {
      host.dispose()
      await rm(root, { recursive: true, force: true })
    }
  })
})
