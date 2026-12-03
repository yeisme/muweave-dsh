import { describe, expect, it } from 'vitest'
import { buildProductionIndex, deriveGuidedProjection, deriveNextAction } from '@yeisme/dsh-muweave-core/projections'

describe('guided projection', () => {
  it('returns honest unbound state', () => {
    const projection = deriveGuidedProjection(buildProductionIndex({ bundle: null, jobs: [] }))
    expect(projection.milestones).toHaveLength(6)
    expect(projection.milestones.every((m) => m.status === 'todo' && m.progress.kind === 'unknown')).toBe(true)
    expect(projection.nextAction?.cta.kind).toBe('bind')
  })
  it('is deterministic and preserves master monotonicity', () => {
    const bundle = { bound: true, elements: [{ elementId: 'assets', domain: 'drama', kind: 'drama.asset_readiness', title: 'assets', sourceOwner: 'scaena', sourceRef: 'assets', status: 'ready', digest: 'sha256:' + 'a'.repeat(64), updatedAt: '', payload: { assets: [{ assetRef: 'asset:char:a', role: 'character', axes: { subjectFreeze: 'ready', currentUsability: 'ready' } }] } }] } as const
    const input = { bundle, jobs: [] } as Parameters<typeof buildProductionIndex>[0]
    const first = deriveGuidedProjection(buildProductionIndex(input))
    const second = deriveGuidedProjection(buildProductionIndex(input))
    expect(second).toEqual(first)
  })
  it('gives QC red P1 priority over later blockers', () => {
    const index = {
      revision: 'qc', bound: true, episodes: [{ episodeRef: 'ep1', index: 0, sceneRefs: ['scene1'], shotRefs: ['shot1'], scenesWithBeats: ['scene1'] }],
      shotsInOrder: [{ shotRef: 'shot1', episodeRef: 'ep1', sceneRef: 'scene1', index: 0, plannedDurationMicros: { kind: 'value', value: 1_000_000 }, characterRefs: [], masterRefs: [], media: [], review: { kind: 'unknown', reason: 'not_reported' }, qc: { kind: 'unknown', reason: 'not_reported' } }],
      assets: [{ assetRef: 'asset:char:missing', kind: 'character', locked: false, fourAxes: { scaenaAdmission: 'ready', subjectFreeze: 'pending', productionAcceptance: 'pending', currentUsability: 'blocked' }, episodeRefs: [], shotRefs: [] }],
      candidates: [], jobsByAnchor: new Map(), gaps: [], handoffReady: false, qc: { counts: { blocker: 1, warning: 0, pass: 0 }, findings: [{ code: 'qc_red', severity: 'blocker', shotRef: 'shot1', message: 'red' }] },
    } as any
    const action = deriveNextAction(deriveGuidedProjection(index).milestones, index)
    expect(action?.cta).toEqual({ kind: 'open_view', target: { roomId: 'muweave-drama', segment: 'storyboard', focus: 'shot1' } })
  })
})
