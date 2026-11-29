import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearFloatingAgentStaged, getFloatingAgentSnapshot, stageRefsForSurface, type MuweaveSurface } from '@yeisme/dsh-muweave-core/client'
const ref = (n: number) => ({ elementId: 'el_' + n, owner: 'muweave' as const, sourceRef: 'source:' + n, title: 'Element ' + n })
afterEach(() => clearFloatingAgentStaged())
describe('MuweaveSurface staging', () => {
  it('inserts references into a conversation composer without submitting', () => {
    const insertText = vi.fn(() => true); const submit = vi.fn()
    const surface = { kind: 'conversation', sessionId: 's', viewId: 'muweave-canvas', navigate: vi.fn(), request: null, completeRequest: vi.fn(), inputActions: { captureInsertion: vi.fn(() => ({})), insertText, submit } } as unknown as MuweaveSurface
    const result = stageRefsForSurface(surface, [ref(1)])
    expect(result).toMatchObject({ ok: true, channel: 'composer', count: 1 }); expect(insertText).toHaveBeenCalledTimes(1); expect(submit).not.toHaveBeenCalled()
  })
  it('retries once, then falls back to the floating agent', () => {
    const insertText = vi.fn(() => false)
    const surface = { kind: 'conversation', sessionId: 's', viewId: 'muweave-canvas', navigate: vi.fn(), request: null, completeRequest: vi.fn(), inputActions: { captureInsertion: vi.fn(() => ({})), insertText } } as unknown as MuweaveSurface
    const result = stageRefsForSurface(surface, [ref(1)])
    expect(insertText).toHaveBeenCalledTimes(2); expect(result).toMatchObject({ ok: true, channel: 'floating-agent' }); expect(getFloatingAgentSnapshot().staged.length).toBe(1)
  })
  it('keeps the clipboard payload within 32 KiB and reports truncation', () => {
    const insertText = vi.fn(() => true)
    const surface = { kind: 'conversation', sessionId: 's', viewId: 'muweave-canvas', navigate: vi.fn(), request: null, completeRequest: vi.fn(), inputActions: { captureInsertion: vi.fn(() => ({})), insertText } } as unknown as MuweaveSurface
    const result = stageRefsForSurface(surface, Array.from({ length: 400 }, (_, i) => ({ ...ref(i), title: 'x'.repeat(2000) })))
    expect(result.ok).toBe(true); if (result.ok) expect(result.truncated).toBeGreaterThan(0); const calls = insertText.mock.calls as unknown as unknown[][]; expect(new TextEncoder().encode(String(calls[0]?.[0] ?? '')).byteLength).toBeLessThanOrEqual(32_768)
  })
})
