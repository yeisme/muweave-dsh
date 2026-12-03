import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { MuweaveHeroFrame } from '../packages/dsh-muweave-workbench/src/guided/HeroScaffold'
const storage = new Map<string, string>()
if (typeof globalThis.localStorage === 'undefined') Object.defineProperty(globalThis, 'localStorage', { value: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key), clear: () => storage.clear(), get length() { return storage.size } } })
afterEach(() => { cleanup(); localStorage.clear() })
describe('MuweaveHeroFrame', () => {
  it('returns children without a wrapper when gated off', () => { const { container } = render(<MuweaveHeroFrame hero={false}><span>child</span></MuweaveHeroFrame>); expect(container.innerHTML).toBe('<span>child</span>') })
  it('starts all four draft-only paths', () => { const startSession = vi.fn(); const { container } = render(<MuweaveHeroFrame hero retainedBy={{ mainView: 1 }} blank agentPreset="muweave-creator" uiWorkspace={{ startSession }} workspaceId="ws"><span>child</span></MuweaveHeroFrame>); for (const id of ['new-series', 'novel-breakdown', 'next-episode', 'fix-blocker']) fireEvent.click(container.querySelector('[data-path="' + id + '"] button')!); expect(startSession).toHaveBeenCalledTimes(4); expect(startSession).toHaveBeenCalledWith('ws', expect.objectContaining({ agentPreset: 'muweave-creator', whenDraftExists: 'replace', prompt: expect.any(String) })) })
  it('keeps novel source only in memory', () => { const startSession = vi.fn(); const { container } = render(<MuweaveHeroFrame hero retainedBy={{ mainView: 1 }} blank agentPreset="muweave-creator" uiWorkspace={{ startSession }} workspaceId="ws"><span>child</span></MuweaveHeroFrame>); fireEvent.change(container.querySelector('[data-path="novel-breakdown"] textarea')!, { target: { value: 'private draft' } }); expect(localStorage.length).toBe(0) })
})
