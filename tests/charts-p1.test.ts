import { describe, expect, it } from 'vitest'
import type { MuweaveElementV1 } from '@yeisme/muweave-bundle/consumer'
import type { JobRecordV1 } from '@yeisme/dsh-muweave-core'
import {
  CHART_IDS,
  buildProductionIndex,
  deriveChart,
  type ProductionIndexInput,
} from '@yeisme/dsh-muweave-core/projections'

const SHA_A = `sha256:${'a'.repeat(64)}`

function el<T extends Record<string, unknown>>(partial: Partial<MuweaveElementV1<T>> & Pick<MuweaveElementV1<T>, 'elementId' | 'domain' | 'kind' | 'payload'>): MuweaveElementV1<T> {
  return {
    schemaVersion: 'muweave.element.v1',
    title: partial.title ?? partial.elementId,
    sourceOwner: partial.sourceOwner ?? 'auctra',
    sourceRef: partial.sourceRef ?? partial.elementId,
    status: partial.status ?? 'ready',
    digest: partial.digest ?? SHA_A,
    updatedAt: partial.updatedAt ?? '2026-11-30T00:00:00Z',
    ...partial,
  }
}

function makeJob(overrides: Partial<JobRecordV1> & Pick<JobRecordV1, 'jobId' | 'capabilityId'>): JobRecordV1 {
  return {
    workspaceId: 'ws_test',
    owner: 'eikona',
    kind: 'image',
    title: overrides.jobId,
    promptDigest: SHA_A,
    requestedBy: 'ui',
    status: 'completed',
    estimate: { unit: 'usd', amount: 0.1 },
    idempotencyKey: `key_${overrides.jobId}`,
    slots: [],
    createdAt: '2026-11-30T00:00:00Z',
    updatedAt: '2026-11-30T00:00:10Z',
    nextAction: 'none',
    ...overrides,
  }
}

describe('P1 charts (C5-C8) projections', () => {
  it('derives C5 dual timeline (chronology shift + closed/open setupPayoff arcs + partial storyTime gaps)', () => {
    const bundle = {
      bound: true,
      elements: [
        el({
          elementId: 'tl_1',
          domain: 'script',
          kind: 'script.timeline',
          payload: {
            scenes: [
              { scene_ref: 'sc1', episode_ref: 'ep1', heading: 'Flashforward', order: 1, story_time: '23:50' },
              { scene_ref: 'sc2', episode_ref: 'ep1', heading: 'Origin', order: 2, story_time: '22:00' },
              { scene_ref: 'sc3', episode_ref: 'ep1', heading: 'MissingTime', order: 3, story_time: 'unknown' },
            ],
            storyTimeAnchors: [{ scene_ref: 'sc1', label: 'Climax Night' }],
          },
        }),
        el({
          elementId: 'card_1',
          domain: 'script',
          kind: 'script.scene_card',
          episodeRef: 'ep1',
          sceneRef: 'sc1',
          payload: {
            sceneRef: 'sc1',
            episodeRef: 'ep1',
            setupPayoff: ['watch_clue', { id: 'secret_door', label: '暗门机关', kind: 'setup' }],
          },
        }),
        el({
          elementId: 'card_2',
          domain: 'script',
          kind: 'script.scene_card',
          episodeRef: 'ep1',
          sceneRef: 'sc2',
          payload: {
            sceneRef: 'sc2',
            episodeRef: 'ep1',
            setupPayoff: ['watch_clue'],
          },
        }),
      ],
    }
    const index = buildProductionIndex({ bundle, jobs: [] })
    const c5 = deriveChart('c5_dual_timeline', index, { bundle })
    expect(c5.status).toBe('partial')
    expect(c5.data.scenes).toHaveLength(3)
    expect(c5.data.hasChronologyShift).toBe(true)
    expect(c5.data.closedArcCount).toBe(1)
    expect(c5.data.openArcCount).toBe(1)
    expect(c5.anomalies.some((a) => a.rule === 'unclosed_payoff')).toBe(true)
    expect(c5.gaps.some((g) => g.reason === 'field_absent')).toBe(true)
  })

  it('derives C6 character screen-time share, co-occurrence edges, and unknown duration gaps', () => {
    const bundle = {
      bound: true,
      elements: [
        el({
          elementId: 'cg_1',
          domain: 'script',
          kind: 'script.context_graph',
          payload: {
            nodes: [
              { id: 'c_lead', label: '林深', role: 'protagonist' },
              { id: 'c_side', label: '顾岚', role: 'supporting' },
            ],
            edges: [{ from: 'c_lead', to: 'c_side', relation: '对峙' }],
          },
        }),
        el({
          elementId: 'sb_1',
          domain: 'drama',
          kind: 'drama.storyboard_table',
          sourceOwner: 'scaena',
          episodeRef: 'ep1',
          payload: {
            rows: [
              { shotRef: 's1', sceneRef: 'sc1', episodeRef: 'ep1', order: 1, plannedDurationMicros: 1_000_000, characterRefs: ['c_lead'] },
              { shotRef: 's2', sceneRef: 'sc1', episodeRef: 'ep1', order: 2, plannedDurationMicros: 9_000_000, characterRefs: ['c_side'] },
              { shotRef: 's3', sceneRef: 'sc1', episodeRef: 'ep1', order: 3, plannedDurationMicros: 2_000_000, characterRefs: ['c_lead', 'c_side'] },
              { shotRef: 's4', sceneRef: 'sc1', episodeRef: 'ep1', order: 4, characterRefs: ['c_lead'] }, // unknown duration
            ],
          },
        }),
      ],
    }
    const index = buildProductionIndex({ bundle, jobs: [] })
    const c6 = deriveChart('c6_character_share', index, { bundle })
    expect(c6.status).toBe('partial')
    expect(c6.data.unknownDurationShots).toBe(1)
    expect(c6.data.cooccurrences).toEqual([{ from: 'c_lead', to: 'c_side', sharedShotCount: 1, relation: '对峙' }])
    expect(c6.anomalies.some((a) => a.rule === 'supporting_exceeds_protagonist')).toBe(true)

    // Protagonist under 15%
    const underBundle = {
      bound: true,
      elements: [
        bundle.elements[0]!,
        el({
          elementId: 'sb_under',
          domain: 'drama',
          kind: 'drama.storyboard_table',
          sourceOwner: 'scaena',
          episodeRef: 'ep1',
          payload: {
            rows: [
              { shotRef: 's1', sceneRef: 'sc1', episodeRef: 'ep1', order: 1, plannedDurationMicros: 1_000_000, characterRefs: ['c_lead'] },
              { shotRef: 's2', sceneRef: 'sc1', episodeRef: 'ep1', order: 2, plannedDurationMicros: 9_000_000, characterRefs: ['c_side'] },
            ],
          },
        }),
      ],
    }
    const c6Under = deriveChart('c6_character_share', buildProductionIndex({ bundle: underBundle, jobs: [] }), { bundle: underBundle })
    expect(c6Under.status).toBe('ready')
    expect(c6Under.anomalies.some((a) => a.rule === 'protagonist_under_share')).toBe(true)
  })

  it('derives C7 quality distribution, guards unscaled assessment_card arrays, labels repeated jobs & parentJobId lineage without saying 重试次数', () => {
    const bundle = {
      bound: true,
      elements: [
        el({
          elementId: 'cg_c7',
          domain: 'eikona',
          kind: 'eikona.candidate_group',
          sourceOwner: 'eikona',
          payload: {
            runId: 'r1',
            candidates: [
              { artifactId: 'a1', shotRef: 'shot_1', overallScore: 0.55 },
              { artifactId: 'a2', shotRef: 'shot_1', overallScore: 60 },
              { artifactId: 'a3', shotRef: 'shot_1', overallScore: 92 },
            ],
          },
        }),
        el({
          elementId: 'assess_c7',
          domain: 'eikona',
          kind: 'eikona.assessment_card',
          sourceOwner: 'eikona',
          payload: {
            scores: [
              { artifactId: 'a_unscaled', shotRef: 'shot_1', score: 4 }, // no scale declared -> must stay unknown!
              { artifactId: 'a_scaled', shotRef: 'shot_1', score: 8.5, maxScore: 10 }, // declared scale -> 85
            ],
          },
        }),
      ],
    }

    const jobs: JobRecordV1[] = [
      makeJob({ jobId: 'job_1', capabilityId: 'eikona.image', anchor: { shotRef: 'shot_1' } }),
      makeJob({ jobId: 'job_2', capabilityId: 'eikona.image', anchor: { shotRef: 'shot_1' }, requester: { parentJobId: 'job_1' } }),
      makeJob({ jobId: 'job_3', capabilityId: 'eikona.image', anchor: { shotRef: 'shot_1' }, requester: { parentJobId: 'job_2' } }),
      makeJob({ jobId: 'job_4', capabilityId: 'eikona.image', anchor: { shotRef: 'shot_1' }, requester: { parentJobId: 'job_3' } }),
    ]

    const index = buildProductionIndex({ bundle, jobs })
    const c7 = deriveChart('c7_take_quality', index, { bundle, jobs })
    expect(c7.status).toBe('partial')
    expect(c7.data.unscaledAssessmentCount).toBe(1)
    const unscaled = c7.data.candidates.find((c) => c.artifactId === 'a_unscaled')
    expect(unscaled?.score).toEqual({ kind: 'unknown', reason: 'unit_mismatch' })
    const scaled = c7.data.candidates.find((c) => c.artifactId === 'a_scaled')
    expect(scaled?.score).toEqual({ kind: 'value', value: 85 })

    expect(c7.data.lowScoreCount).toBe(2)
    expect(c7.data.scoredCount).toBe(4)
    expect(c7.data.lowScoreRatio).toEqual({ kind: 'value', value: 0.5 })
    expect(c7.anomalies.some((a) => a.rule === 'low_score_ratio')).toBe(true)

    expect(c7.data.reworkHotspots).toHaveLength(1)
    expect(c7.data.reworkHotspots[0]).toMatchObject({
      shotRef: 'shot_1',
      capabilityId: 'eikona.image',
      jobCount: 4,
      repeatedJobCount: 3,
      basisLabel: '同镜同能力重复作业',
      lineageChains: [['job_1', 'job_2', 'job_3', 'job_4']],
    })
    expect(c7.anomalies.some((a) => a.rule === 'high_rework')).toBe(true)
    expect(JSON.stringify(c7)).not.toContain('重试次数')
  })

  it('derives C8 cost ledger with confirmed/estimated/unknown separation, multi-unit isolation, and 200-job window', () => {
    const jobs: JobRecordV1[] = [
      makeJob({
        jobId: 'j_usd_conf',
        capabilityId: 'eikona.image',
        status: 'completed',
        actualCost: { unit: 'usd', amount: 1.25 },
        estimate: { unit: 'usd', amount: 1.5 },
        createdAt: '2026-11-30T10:00:00Z',
        approvedAt: '2026-11-30T10:00:01Z',
        updatedAt: '2026-11-30T10:00:06Z',
      }),
      makeJob({
        jobId: 'j_usd_est',
        capabilityId: 'eikona.image',
        status: 'running',
        approvedCeiling: { unit: 'usd', amount: 2.5 },
        estimate: { unit: 'usd', amount: 2.0 },
        createdAt: '2026-11-30T10:01:00Z',
      }),
      makeJob({
        jobId: 'j_cred_conf',
        capabilityId: 'scaena.video',
        status: 'completed',
        actualCost: { unit: 'credits', amount: 40 },
        estimate: { unit: 'credits', amount: 50 },
        createdAt: '2026-11-30T10:02:00Z',
      }),
      makeJob({
        jobId: 'j_unknown',
        capabilityId: 'custom.gen',
        status: 'completed',
        estimate: { unit: 'usd' }, // no amount -> unknown!
        createdAt: '2026-11-30T10:03:00Z',
      }),
    ]

    const index = buildProductionIndex({ bundle: { bound: true, elements: [] }, jobs })
    const c8 = deriveChart('c8_cost_ledger', index, {
      jobs,
      timingSpans: [
        {
          spanId: 'span_j_usd_est',
          operationRef: 'j_usd_est',
          owner: 'dsh',
          stageLabel: 'eikona.image',
          status: 'running',
          startedAt: '2026-11-30T10:01:00Z',
          updatedAt: '2026-11-30T10:01:05Z',
          elapsedMs: 5000,
          jobRef: 'j_usd_est',
        },
      ],
    })

    expect(c8.status).toBe('partial')
    expect(c8.data.windowLimit).toBe(200)
    expect(c8.data.windowNotice).toBe('统计窗口：最近 200 个作业')
    expect(c8.data.totalJobsInWindow).toBe(4)
    expect(c8.data.byUnit).toEqual([
      {
        unit: 'usd',
        confirmed: { kind: 'value', value: 1.25 },
        estimated: { kind: 'value', value: 2.5 },
        confirmedJobCount: 1,
        estimatedJobCount: 1,
      },
      {
        unit: 'credits',
        confirmed: { kind: 'value', value: 40 },
        estimated: { kind: 'value', value: 0 },
        confirmedJobCount: 1,
        estimatedJobCount: 0,
      },
    ])
    expect(c8.data.unknownCostCount).toBe(1)
    expect(c8.data.unknownCostAmount).toEqual({ kind: 'unknown', reason: 'not_reported' })
    expect(c8.data.unknownCostNotice).toContain('1 个未知费用作业')

    const unknownRow = c8.data.jobs.find((j) => j.jobId === 'j_unknown')
    expect(unknownRow?.cost.state).toBe('unknown')
    expect(unknownRow?.cost.amount).toBeUndefined()

    const estRow = c8.data.jobs.find((j) => j.jobId === 'j_usd_est')
    expect(estRow?.elapsedSource).toBe('timing_projection')
    expect(estRow?.elapsedMs).toEqual({ kind: 'value', value: 5000 })

    const approxRow = c8.data.jobs.find((j) => j.jobId === 'j_usd_conf')
    expect(approxRow?.elapsedSource).toBe('approved_to_updated')
    expect(approxRow?.elapsedNote).toBe('近似（批准→结束）')
    expect(approxRow?.elapsedMs).toEqual({ kind: 'value', value: 5000 })

    // >200 jobs capped at 200 window
    const manyJobs = Array.from({ length: 215 }, (_, i) =>
      makeJob({
        jobId: `j_${String(i).padStart(3, '0')}`,
        capabilityId: 'eikona.image',
        actualCost: { unit: 'usd', amount: 1 },
        createdAt: new Date(Date.UTC(2026, 10, 30, 0, i)).toISOString(),
      }),
    )
    const c8Capped = deriveChart('c8_cost_ledger', buildProductionIndex({ bundle: null, jobs: manyJobs }), { jobs: manyJobs })
    expect(c8Capped.data.totalJobsInWindow).toBe(200)
    expect(c8Capped.data.byUnit[0]?.confirmed).toEqual({ kind: 'value', value: 200 })
  })

  it('produces empty states with zero NaN across C5-C8 on empty ProductionIndex', () => {
    const emptyIndex = buildProductionIndex({ bundle: null, jobs: [] } as ProductionIndexInput)
    for (const id of CHART_IDS.slice(4)) {
      const model = deriveChart(id, emptyIndex)
      expect(model.status).toBe('empty')
      expect(model.empty).toBeDefined()
      expect(JSON.stringify(model)).not.toContain('NaN')
    }
  })
})
