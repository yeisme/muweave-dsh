import { useCallback, useEffect, useMemo, useState } from 'react'
import { subscribeGoClosureEvents } from '../closure-events'
import { subscribeMuweaveDataChanged } from '../data-events'
import type { MuweaveTranslator } from '../i18n'
import { formatKeyHint } from '../keymap'
import { getSharedMuweaveRpcClient, type MuweaveRpcClient } from '../rpc-client'
import { Icon } from '../ui'

export interface InboxCountsSummary {
  total: number
  approval: number
  info: number
  reconcile: number
  circuit: number
  snoozed: number
  goGates?: number
}

export interface NeedsYouPillProps {
  rpc?: MuweaveRpcClient
  t: MuweaveTranslator
  open: boolean
  onToggle: () => void
  refreshKey?: number
  workspaceId?: string
}

export function NeedsYouPill({ rpc, t, open, onToggle, workspaceId }: NeedsYouPillProps) {
  const client = useMemo(() => rpc ?? getSharedMuweaveRpcClient(), [rpc])
  const [c, setC] = useState<InboxCountsSummary | null>(null)
  const en = t('langCode') === 'en'

  const load = useCallback(async () => {
    try {
      const r = await client.call<{ items?: Array<{ kind?: string }>; counts?: Partial<InboxCountsSummary> }>('inbox.list' as never, workspaceId ? { workspaceId } : {})
      const x = r?.ok && r.data && typeof r.data === 'object' ? r.data.counts : undefined
      const items = r?.ok && Array.isArray(r.data?.items) ? r.data.items : []
      const total = typeof x?.total === 'number' && Number.isFinite(x.total) ? Math.max(0, x.total) : r?.ok && Array.isArray(r.data?.items) ? items.length : null
      const goGates = items.filter((it) => it?.kind === 'go_gate_bible' || it?.kind === 'go_gate_spend').length
      setC(total === null ? null : { total, approval: x?.approval ?? 0, info: x?.info ?? 0, reconcile: x?.reconcile ?? 0, circuit: x?.circuit ?? 0, snoozed: x?.snoozed ?? 0, goGates })
    } catch { setC(null) }
  }, [client, workspaceId])

  useEffect(() => {
    void load()
    const u1 = subscribeMuweaveDataChanged(() => { void load() })
    const u2 = subscribeGoClosureEvents(() => undefined, client)
    return () => { u1(); u2() }
  }, [client, load])

  const k = c !== null, n = c?.total ?? 0
  const tone = !k ? 'neutral' : c.reconcile > 0 || (c.goGates ?? 0) > 0 ? 'bad' : n > 0 || c.circuit > 0 ? 'warn' : 'ok'
  const lbl = en ? 'Needs You' : '待处理'

  return (
    <button type="button" className="mw-ac-pill" data-muweave-needs-you-pill="true" data-state={k ? 'ready' : 'unknown'} data-tone={tone} aria-haspopup="dialog" aria-expanded={open} aria-label={`${lbl}: ${k ? n : en ? 'unknown' : '未知'}`} title={`${en ? 'Agent Control' : 'Agent 控制'} (${formatKeyHint('mod+shift+a')})`} onClick={onToggle}>
      <Icon name="inbox" /><span>{lbl}</span>
      <span className="mw-ac-pill-badge" data-muweave-needs-you-count={k ? String(n) : 'unknown'}>{k ? n : '—'}</span>
    </button>
  )
}
