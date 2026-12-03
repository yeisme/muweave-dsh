import { useState } from 'react'
export interface BatchBarProps { count: number; onApply: (op: string) => Promise<{ undoable: boolean } | void>; onCompare: (mode: '2up' | '4up') => void; onStage: () => void }
export function BatchBar({ count, onApply, onCompare, onStage }: BatchBarProps) {
  const [busy, setBusy] = useState(false)
  const [receipt, setReceipt] = useState('')
  const apply = async (op: string) => { setBusy(true); const result = await onApply(op); setReceipt(result?.undoable === false ? 'Applied · irreversible' : 'Applied · undo available'); setBusy(false) }
  if (!count) return null
  return <div className="mw-vault-batch-bar" data-mw-batch-bar="true"><strong>{count}</strong><button type="button" onClick={onStage}>@ Agent</button><button type="button" onClick={() => onCompare('2up')}>2-up</button><button type="button" onClick={() => onCompare('4up')}>4-up</button><button type="button" disabled={busy} onClick={() => void apply('archive.set')}>Archive</button><button type="button" disabled={busy} onClick={() => void apply('pocket.assign')}>Pocket</button>{receipt ? <span role="status" data-mw-batch-receipt="true">{receipt}</span> : null}</div>
}
