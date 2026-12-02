import { useState } from 'react'
import { DEFAULT_VAULT_PREFS, type VaultLayout, type VaultViewPrefsV1 } from './state'

const copy = {
  zh: { view: '视图', layout: '布局', grid: '网格', masonry: '瀑布流', infinite: '无限墙', matrix: '矩阵', size: '尺寸', spacing: '间距', reset: '重置' },
  en: { view: 'View', layout: 'Layout', grid: 'Grid', masonry: 'Masonry', infinite: 'Infinite Wall', matrix: 'Matrix', size: 'Size', spacing: 'Spacing', reset: 'Reset' },
}

interface VaultViewPopoverProps {
  value: VaultViewPrefsV1
  onChange: (next: VaultViewPrefsV1) => void
  lang?: 'zh' | 'en'
}

export function VaultViewPopover({ value, onChange, lang = 'zh' }: VaultViewPopoverProps) {
  const [open, setOpen] = useState(false)
  const labels = copy[lang]
  return (
    <div className="mw-vault-view" data-mw-view-popover="true">
      <button type="button" className="mw-dsh-btn" data-variant="ghost" data-mw-view-trigger="true"
        aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((v) => !v)}>
        {labels.view}
      </button>
      {open && (
        <div role="dialog" aria-label={labels.view} className="mw-vault-view-panel">
          <label>{labels.layout}
            <select value={value.layout} onChange={(e) => onChange({ ...value, layout: e.target.value as VaultLayout })}>
              {(['grid', 'masonry', 'infinite', 'matrix'] as const).map((layout) => (
                <option key={layout} value={layout}>{labels[layout]}</option>
              ))}
            </select>
          </label>
          <label>{labels.size}
            <input type="range" min="120" max="360" value={value.size} onChange={(e) => onChange({ ...value, size: Number(e.target.value) })} />
          </label>
          <label>{labels.spacing}
            <input type="range" min="0" max="48" value={value.spacing} onChange={(e) => onChange({ ...value, spacing: Number(e.target.value) })} />
          </label>
          <button type="button" className="mw-dsh-btn" data-variant="quiet" onClick={() => onChange(DEFAULT_VAULT_PREFS)}>{labels.reset}</button>
        </div>
      )}
    </div>
  )
}
