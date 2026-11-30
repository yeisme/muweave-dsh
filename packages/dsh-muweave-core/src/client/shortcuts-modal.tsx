/**
 * Global keyboard shortcuts help modal (`?` or topbar button).
 * Zero inline styles; uses `--mw-*` tokens via `.mw-shortcuts-modal` / `.mw-shortcuts-grid`.
 */

import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { MuweaveDictKey, MuweaveTranslator } from './i18n'
import { Icon } from './ui'
import { formatKeyHint, groupBindings, MUWEAVE_KEYMAP, type KeymapScope } from './keymap'

export interface ShortcutsHelpModalProps {
  open: boolean
  onClose: () => void
  t: MuweaveTranslator | ((key: string) => string)
}

const SHORTCUT_GROUP_META: Record<KeymapScope, { titleZh: string; titleEn: string }> = {
  global: { titleZh: '全局与剧场', titleEn: 'Global & Theater' },
  palette: { titleZh: '命令面板', titleEn: 'Command Palette' },
  stage: { titleZh: '工作台阶段', titleEn: 'Workbench Stage' },
  spatial: { titleZh: '空间画布', titleEn: 'Spatial Canvas' },
  vault: { titleZh: '资产库审阅', titleEn: 'Vault Review' },
}

function isEnglish(t: ShortcutsHelpModalProps['t']): boolean {
  try {
    return t('langCode' as MuweaveDictKey) === 'en'
  } catch {
    return false
  }
}

export function ShortcutsHelpModal({ open, onClose, t }: ShortcutsHelpModalProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null)
  const restoreRef = useRef<Element | null>(null)
  const isEn = isEnglish(t)

  useEffect(() => {
    if (!open) return undefined
    restoreRef.current = typeof document === 'undefined' ? null : document.activeElement
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => closeBtnRef.current?.focus()) : 0
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault()
        ev.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      if (typeof cancelAnimationFrame === 'function' && raf) cancelAnimationFrame(raf)
      window.removeEventListener('keydown', onKey, true)
      const prev = restoreRef.current
      if (prev instanceof HTMLElement && prev.isConnected) prev.focus()
    }
  }, [open, onClose])

  if (!open) return null

  const title = isEn ? 'Keyboard Shortcuts' : '键盘快捷键总览'
  const closeLabel = isEn ? 'Close shortcuts help' : '关闭快捷键总览'
  const grouped = groupBindings(MUWEAVE_KEYMAP)

  const modal = (
    <div className="mw-dsh-root mw-shortcuts-modal" role="presentation">
      <div className="mw-shortcuts-scrim" role="presentation" onClick={onClose} />
      <div
        className="mw-shortcuts-panel"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-muweave-shortcuts-modal="true"
      >
        <div className="mw-spread">
          <h2 className="mw-dsh-title">{title}</h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="mw-dsh-btn"
            data-icon="true"
            data-variant="ghost"
            data-size="sm"
            aria-label={closeLabel}
            title={closeLabel}
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="mw-shortcuts-grid">
          {(Object.keys(SHORTCUT_GROUP_META) as KeymapScope[]).map((scope) => {
            const group = SHORTCUT_GROUP_META[scope]
            const bindings = grouped[scope]
            return (
            <section key={scope} className="mw-shortcuts-group" data-shortcuts-group={scope}>
              <h3 className="mw-eyebrow">{isEn ? group.titleEn : group.titleZh}</h3>
              <dl className="mw-shortcuts-list">
                {bindings.map((binding) => (
                  <div key={binding.id} className="mw-shortcuts-row" data-shortcut-id={binding.id}>
                    <dt className="mw-shortcuts-keys">
                      {binding.keys.map((key) => (
                        <kbd key={key}>{formatKeyHint(key)}</kbd>
                      ))}
                    </dt>
                    <dd>{isEn ? binding.labelEn : binding.labelZh}</dd>
                  </div>
                ))}
              </dl>
            </section>
            )
          })}
        </div>
      </div>
    </div>
  )

  return typeof document !== 'undefined' && document.body ? createPortal(modal, document.body) : modal
}
