import { describe, expect, it } from 'vitest'
import { buildProductionIndex, deriveCandidatePiles, deriveSubjectPockets, deriveTriageCounts } from '@yeisme/dsh-muweave-core/projections'

const index = { revision: '1', bound: true, episodes: [], shotsInOrder: [], assets: [
  { assetRef: 'asset:char:a', kind: 'character', locked: true, fourAxes: { scaenaAdmission: 'ready', subjectFreeze: 'ready', productionAcceptance: 'ready', currentUsability: 'ready' }, episodeRefs: ['ep1', 'ep2'], shotRefs: ['shot1'] },
], candidates: [
  { artifactId: 'a1', groupId: 'g1', score: { kind: 'value', value: 84 }, review: 'unreviewed', spec: { state: 'ok' }, createdAt: '2024-01-01' },
  { artifactId: 'a2', groupId: 'g1', score: { kind: 'value', value: 90 }, review: 'accepted', spec: { state: 'ok' }, createdAt: '2023-01-01' },
], jobsByAnchor: new Map(), gaps: [], handoffReady: false } as any

describe('vault derivations', () => {
  it('prioritizes locked peek and caps at three', () => { expect(deriveSubjectPockets(index)[0]?.peek.length).toBeLessThanOrEqual(3); expect(deriveSubjectPockets(index)[0]?.lockedMasterId).toBe('asset:char:a') })
  it('merges overlay pockets and counts only literal ready axes', () => {
    const pocket = deriveSubjectPockets(index, { revision: '2', pockets: [{ pocketId: 'favorites', label: 'Favorites', itemIds: ['asset:char:a'] }], archived: [] })
    expect(pocket.find((item) => item.pocketId === 'favorites')).toMatchObject({ label: 'Favorites', count: 1, kind: 'custom', axes: { ready: 1, total: 1 } })
    const mixed = { ...index, assets: [{ ...index.assets[0], fourAxes: { scaenaAdmission: 'ready', subjectFreeze: 'frozen', productionAcceptance: 'ready', currentUsability: 'ready' } }] }
    expect(deriveSubjectPockets(mixed).find((item) => item.kind === 'character')?.axes.ready).toBe(0)
  })
  it('uses accepted candidate as cover and reports triage slices', () => { expect(deriveCandidatePiles(index)[0]?.cover).toBe('a2'); expect(deriveTriageCounts(index).slices.highScore85).toBe(1); expect(JSON.stringify(index)).not.toContain('promptExcerpt') })
  it('matches cross-episode media through elementId and sha256', () => {
    const bundle = { bound: true, elements: [
      { elementId: 'storyboard', domain: 'drama', kind: 'drama.storyboard_table', title: 'shots', sourceOwner: 'scaena', sourceRef: 'breakdown', status: 'ready', digest: 'sha256:' + 'b'.repeat(64), updatedAt: '', episodeRef: 'ep1', payload: { rows: [{ shotRef: 'shot1', episodeRef: 'ep1', sceneRef: 'scene1', order: 0, plannedDurationMicros: 1_000_000 }] } },
      { elementId: 'asset-element', domain: 'drama', kind: 'drama.asset_readiness', title: 'assets', sourceOwner: 'scaena', sourceRef: 'assets', status: 'ready', digest: 'sha256:' + 'c'.repeat(64), updatedAt: '', payload: { assets: [{ assetRef: 'asset:scene:cross', role: 'scene', axes: { scaenaAdmission: 'ready', subjectFreeze: 'ready', productionAcceptance: 'ready', currentUsability: 'ready' }, sha256: 'sha256:' + 'd'.repeat(64) }] } },
    ], bindings: { shotMedia: [{ shotRef: 'shot1', elementId: 'asset-element', sha256: 'sha256:' + 'd'.repeat(64), role: 'keyframe', linkedAt: '' }] } } as any
    const built = buildProductionIndex({ bundle, jobs: [] })
    expect(built.assets[0]?.shotRefs).toEqual(['shot1'])
    expect(built.assets[0]?.episodeRefs).toEqual(['ep1'])
  })
})
