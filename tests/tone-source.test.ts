import { describe, expect, it } from 'vitest'
import { computeDominantToneFromDigest, normalizeEikonaPayload } from '@yeisme/muweave-bundle'
import { isDigestPlaceholderTone, plannedDurationOf, shotState } from '@yeisme/muweave-bundle/consumer'

const digest = `sha256:${'b'.repeat(64)}`

describe('tone provenance and consumer projections', () => {
  it('marks digest-derived and owner tones distinctly during compilation', () => {
    const fallback = normalizeEikonaPayload({ schema_version: 'eikona.review_packet.v1', run_id: 'run-fallback', candidates: [{ sha256: digest, artifact_id: 'candidate-fallback', width: 64, height: 64 }] })[0]?.mediaBlobs?.[0]
    expect(fallback?.toneSource).toBe('digest_placeholder')
    expect(isDigestPlaceholderTone(fallback!)).toBe(true)
    const ownerTone = { l: 0.7, c: 0.08, h: 212 }
    const owner = normalizeEikonaPayload({ schema_version: 'eikona.review_packet.v1', run_id: 'run-owner', candidates: [{ sha256: digest, artifact_id: 'candidate-owner', width: 64, height: 64, dominantTone: ownerTone }] })[0]?.mediaBlobs?.[0]
    expect(owner?.toneSource).toBe('owner')
    expect(isDigestPlaceholderTone(owner!)).toBe(false)
  })

  it('recognizes legacy digest tones while preserving real owner tones', () => {
    const legacy = { blobDigest: digest, mimeType: 'image/png', role: 'candidate', dominantTone: computeDominantToneFromDigest(digest) }
    expect(isDigestPlaceholderTone(legacy)).toBe(true)
    expect(isDigestPlaceholderTone({ ...legacy, dominantTone: { l: 0.7, c: 0.08, h: 212 } })).toBe(false)
  })

  it('derives shot state and keeps missing duration unknown', () => {
    expect(shotState({ media: [], review: { kind: 'value', value: 'approved' }, qc: { kind: 'value', value: 'green' } })).toBe('missing_media')
    expect(shotState({ media: [{ sha256: digest }], review: { kind: 'value', value: 'in_review' }, qc: { kind: 'value', value: 'green' } })).toBe('pending_review')
    expect(shotState({ media: [{ sha256: digest }], review: { kind: 'value', value: 'approved' }, qc: { kind: 'value', value: 'red' } })).toBe('qc_red')
    expect(shotState({ media: [{ sha256: digest }], review: { kind: 'value', value: 'approved' }, qc: { kind: 'value', value: 'green' } })).toBe('ready')
    expect(plannedDurationOf({})).toEqual({ kind: 'unknown', reason: 'field_absent' })
    expect(plannedDurationOf({ plannedDurationMicros: { kind: 'value', value: 2_000_000 } })).toEqual({ kind: 'value', value: 2_000_000 })
  })
})
