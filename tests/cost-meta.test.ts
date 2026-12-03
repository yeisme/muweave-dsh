import { describe, expect, it } from 'vitest'
import { costMetaOf, sumCostMeta } from '@yeisme/dsh-muweave-core/projections'
import type { JobRecordV1 } from '@yeisme/dsh-muweave-core/protocol'

const job = (id: string, estimate: JobRecordV1['estimate'], extra: Partial<JobRecordV1> = {}): JobRecordV1 => ({ jobId: id, workspaceId: 'ws', capabilityId: 'image', owner: 'eikona', kind: 'image', title: id, promptDigest: 'sha256:' + id, requestedBy: 'ui', status: 'completed', estimate, idempotencyKey: id, slots: [], createdAt: '', updatedAt: '', nextAction: 'none', ...extra })

describe('cost metadata', () => {
  it('keeps absent amount unknown without amount field', () => {
    const meta = costMetaOf(job('unknown', { unit: 'usd' }))
    expect(meta.state).toBe('unknown')
    expect('amount' in meta).toBe(false)
  })
  it('keeps currencies in separate columns', () => {
    const result = sumCostMeta([costMetaOf(job('usd', { unit: 'usd', amount: 2 })), costMetaOf(job('credits', { unit: 'credits', amount: 9 }))])
    expect(result.byUnit.usd.estimated).toBe(2)
    expect(result.byUnit.credits.estimated).toBe(9)
  })
})
