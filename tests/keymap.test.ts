import { describe, expect, it } from 'vitest'
import { formatKeyHint, groupBindings, MUWEAVE_KEYMAP } from '../packages/dsh-muweave-core/src/client/keymap'

describe('formatKeyHint', () => {
  it('uses the Mac command symbol for mod bindings', () => {
    expect(formatKeyHint('mod+k', 'mac')).toBe('⌘K')
  })

  it('uses Ctrl for non-Mac mod bindings', () => {
    expect(formatKeyHint('mod+k', 'other')).toBe('Ctrl+K')
  })

  it('formats shift and alt modifiers for both platforms', () => {
    expect(formatKeyHint('shift+alt+k', 'mac')).toBe('⇧⌥K')
    expect(formatKeyHint('shift+alt+k', 'other')).toBe('Shift+Alt+K')
  })

  it('keeps bindings in the supported scopes without the retired calendar alias', () => {
    expect(Object.keys(groupBindings(MUWEAVE_KEYMAP))).toEqual(['global', 'palette', 'stage', 'spatial', 'vault'])
    expect(MUWEAVE_KEYMAP.some((binding) => binding.id === 'calendar-go')).toBe(false)
  })
})
