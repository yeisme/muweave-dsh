import { useState } from 'react'
import { DEFAULT_VAULT_PREFS, type VaultLayout, type VaultViewPrefsV1 } from './state'
export function VaultViewPopover({ value, onChange }: { value: VaultViewPrefsV1; onChange: (next: VaultViewPrefsV1) => void }) {
  const [open, setOpen] = useState(false)
  return <div className="mw-vault-view" data-mw-view-popover="true"><button type="button" className="mw-dsh-btn" data-variant="ghost" aria-expanded={open} onClick={() => setOpen((v) => !v)}>View</button>{open ? <div role="dialog" className="mw-vault-view-panel"><label>Layout<select value={value.layout} onChange={(e) => onChange({ ...value, layout: e.target.value as VaultLayout })}>{(['grid', 'masonry', 'infinite', 'matrix'] as const).map((x) => <option key={x}>{x}</option>)}</select></label><label>Size<input type="range" min="120" max="360" value={value.size} onChange={(e) => onChange({ ...value, size: Number(e.target.value) })} /></label><label>Spacing<input type="range" min="0" max="48" value={value.spacing} onChange={(e) => onChange({ ...value, spacing: Number(e.target.value) })} /></label><button type="button" onClick={() => onChange(DEFAULT_VAULT_PREFS)}>Reset</button></div> : null}</div>
}
