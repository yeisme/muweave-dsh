import { afterEach, describe, expect, it } from 'vitest'
import { mountMuweaveStyleChunks } from '../packages/dsh-muweave-core/src/client/styles/mount'

afterEach(() => {
  document.querySelectorAll('style[data-mw-style-chunk]').forEach((el) => el.remove())
})

describe('muweave style chunk mounting', () => {
  it('replaces a same-id chunk when its hash changes', () => {
    const releaseOld = mountMuweaveStyleChunks([{ id: 'alpha', css: '.alpha{color:red}' }])
    const old = document.querySelector('style[data-mw-style-chunk="alpha"]')
    expect(old?.textContent).toContain('red')
    const releaseNew = mountMuweaveStyleChunks([{ id: 'alpha', css: '.alpha{color:blue}' }])
    expect(document.querySelectorAll('style[data-mw-style-chunk="alpha"]')).toHaveLength(1)
    expect(document.querySelector('style[data-mw-style-chunk="alpha"]')?.textContent).toContain('blue')
    expect(old?.isConnected).toBe(false)
    releaseOld()
    expect(document.querySelector('style[data-mw-style-chunk="alpha"]')?.textContent).toContain('blue')
    releaseNew()
    expect(document.querySelector('style[data-mw-style-chunk="alpha"]')).toBeNull()
  })

  it('reuses an identical hash and removes after the final release', () => {
    const chunk = { id: 'beta', css: '.beta{display:block}' }
    const releaseFirst = mountMuweaveStyleChunks([chunk])
    const releaseSecond = mountMuweaveStyleChunks([chunk])
    expect(document.querySelectorAll('style[data-mw-style-chunk="beta"]')).toHaveLength(1)
    releaseFirst()
    expect(document.querySelector('style[data-mw-style-chunk="beta"]')).not.toBeNull()
    releaseSecond()
    expect(document.querySelector('style[data-mw-style-chunk="beta"]')).toBeNull()
  })
})
