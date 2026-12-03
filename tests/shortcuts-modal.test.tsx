import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ShortcutsHelpModal } from '../packages/dsh-muweave-core/src/client/shortcuts-modal'
import { formatKeyHint, groupBindings, MUWEAVE_KEYMAP } from '../packages/dsh-muweave-core/src/client/keymap'

const t = (key: string): string => (key === 'langCode' ? 'zh' : key)

afterEach(() => {
  cleanup()
})

describe('ShortcutsHelpModal', () => {
  it('renders every keymap binding exactly once with the binding labels and hints', () => {
    render(<ShortcutsHelpModal open onClose={() => undefined} t={t} />)

    const expected = MUWEAVE_KEYMAP.map((binding) => ({
      id: binding.id,
      keys: binding.keys.map((key) => formatKeyHint(key, 'other')),
      label: binding.labelZh,
    }))
    const rendered = [...document.querySelectorAll<HTMLElement>('[data-shortcut-id]')].map((row) => ({
      id: row.dataset.shortcutId,
      keys: [...row.querySelectorAll('kbd')].map((kbd) => kbd.textContent),
      label: row.querySelector('dd')?.textContent,
    }))

    expect(rendered).toEqual(expected)
    expect(document.querySelectorAll('[data-shortcuts-group]').length).toBe(Object.keys(groupBindings(MUWEAVE_KEYMAP)).length)
  })
})
