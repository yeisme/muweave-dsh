import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { containsHostPath, findPlaintextCredential } from '@yeisme/muweave-bundle/consumer'
import { TOOL_CARD_KEYS, TOOL_CARD_COMPONENTS } from '../packages/dsh-muweave-kit/src/toolviews'
import { CostApprovalCard } from '../packages/dsh-muweave-kit/src/toolviews/CostApprovalCard'
import { QcTrafficLightCard } from '../packages/dsh-muweave-kit/src/toolviews/QcTrafficLightCard'
import { RefCapsuleCard } from '../packages/dsh-muweave-kit/src/toolviews/RefCapsuleCard'
import { ShotFilmstripCard } from '../packages/dsh-muweave-kit/src/toolviews/ShotFilmstripCard'
import { SyncStatusBar } from '../packages/dsh-muweave-kit/src/toolviews/SyncStatusBar'
import * as core from '@yeisme/dsh-muweave-core/client'

afterEach(() => { cleanup(); vi.restoreAllMocks() })
const cleanFixture = JSON.stringify({ summary: 'sk-secret Bearer abc /Users/alice/secret promptExcerpt=hidden https://example.test/?token=xyz' })
const base = (phase: 'preparing' | 'start' | 'result', extra: Record<string, unknown> = {}) => ({ phase, toolName: 'muweave_job_request', callId: 'call-1', block: { content: [{ type: 'text', text: cleanFixture }], ...extra } } as const)

describe('native tool.call.toolview cards', () => {
  it('registers all target, compatibility, and Go kernel toolview keys', () => {
    expect(new Set(TOOL_CARD_KEYS)).toEqual(new Set(Object.keys(TOOL_CARD_COMPONENTS)))
    expect(TOOL_CARD_KEYS).toHaveLength(18)
  })
  for (const [name, Card] of [['cost', CostApprovalCard], ['qc', QcTrafficLightCard], ['refs', RefCapsuleCard], ['shots', ShotFilmstripCard], ['sync', SyncStatusBar]] as const) {
    it(name + ' handles all phases and invalid result shapes', () => {
      for (const phase of ['preparing', 'start', 'result'] as const) {
        const view = render(<Card {...base(phase, { isError: true, meta: { v: 2, card: 'job' }, args: { invalid: true }, parentCallId: 'parent-1' })} />)
        expect(view.container.querySelector('[data-mw-toolcard]')).toBeTruthy()
        view.unmount()
      }
    })
  }
  it('sanitizes credentials, prompt excerpts, query tokens and host paths in DOM text', () => {
    const view = render(<CostApprovalCard {...base('result')} />)
    const bodyText = view.container.textContent ?? ''
    expect(findPlaintextCredential(bodyText)).toBeFalsy()
    expect(containsHostPath(bodyText)).toBeFalsy()
    expect(bodyText).not.toContain('promptExcerpt')
    expect(bodyText).not.toContain('token=')
  })
  it('only offers approval for waiting_approval and sends job.approve', async () => {
    const call = vi.fn().mockResolvedValue({ ok: true, generation: 1, data: { job: { status: 'approved' } } })
    vi.spyOn(core, 'getSharedMuweaveRpcClient').mockReturnValue({ call } as never)
    const waiting = render(<CostApprovalCard {...base('result', { meta: { v: 1, card: 'job', status: 'waiting_approval', summary: JSON.stringify({ jobId: 'job-1', status: 'waiting_approval' }) } })} />)
    fireEvent.click(waiting.getByRole('button', { name: '批准' }))
    expect(call).toHaveBeenCalledWith('job.approve', expect.objectContaining({ jobId: 'job-1', idempotencyKey: expect.any(String) }))
    waiting.unmount()
    const approved = render(<CostApprovalCard {...base('result', { meta: { v: 1, card: 'job', status: 'approved', summary: JSON.stringify({ jobId: 'job-1', status: 'approved' }) } })} />)
    expect(approved.queryByRole('button', { name: '批准' })).toBeNull()
  })
  it('renders real ref_resolve, qc.report, and shots_list payload shapes cleanly', () => {
    const refView = render(<RefCapsuleCard phase="result" toolName="muweave_ref_resolve" callId="c-ref" block={{ content: [{ type: 'text', text: JSON.stringify({ resolved: [{ elementId: 'asset:hero', title: '林深', domain: 'eikona', uri: 'muweave://element/asset:hero' }] }) }] }} />)
    expect(refView.container.textContent).toContain('林深')
    refView.unmount()
    const qcView = render(<QcTrafficLightCard phase="result" toolName="muweave_drama_qc_report" callId="c-qc" block={{ content: [{ type: 'text', text: JSON.stringify({ counts: { blocker: 1, warning: 0, pass: 2 }, findings: [{ title: '缺少首帧' }] }) }] }} />)
    expect(qcView.container.querySelector('.mw-toolcard__light[data-tone="bad"]')).toBeTruthy()
    expect(qcView.container.textContent).toContain('缺少首帧')
    qcView.unmount()
    const shotsView = render(<ShotFilmstripCard phase="result" toolName="muweave_drama_shots_list" callId="c-shots" block={{ content: [{ type: 'text', text: JSON.stringify({ shots: [{ shotRef: 'shot_01', plannedDurationMs: 2500, missingRoles: ['keyframe'] }] }) }] }} />)
    expect(shotsView.container.textContent).toContain('2.5s')
    expect(shotsView.container.textContent).toContain('缺 keyframe')
  })
})
