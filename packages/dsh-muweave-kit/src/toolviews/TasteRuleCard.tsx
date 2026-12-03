import { useState } from 'react'
import { publishCardChange, readToolCardContext, rpcClient, text, withBoundary, type ToolCallOwnerProps } from './ToolCardBoundary'

interface TasteRuleRow {
  id: string
  kind: string
  domain: string
  summary: string
  status: string
  source_tag?: string
}

function parseRules(payload: Record<string, unknown>): TasteRuleRow[] {
  const raw = Array.isArray(payload.rules)
    ? payload.rules
    : Array.isArray(payload.taste_rules)
      ? payload.taste_rules
      : Array.isArray(payload.items)
        ? payload.items
        : []
  return raw.filter((item): item is TasteRuleRow => Boolean(item && typeof item === 'object' && typeof (item as Record<string, unknown>).id === 'string'))
}

function TasteRuleBody(props: ToolCallOwnerProps): JSX.Element {
  const ctx = readToolCardContext(props, 'taste')
  const [statusMap, setStatusMap] = useState<Record<string, string>>({})
  const [busyId, setBusyId] = useState<string | null>(null)
  const rules = parseRules(ctx.payload).map((r) => ({ ...r, status: statusMap[r.id] ?? r.status }))
  const activeCount = rules.filter((r) => r.status === 'active').length
  const candidateCount = rules.filter((r) => r.status === 'candidate').length

  const toggleRule = async (id: string, status: 'active' | 'dismissed') => {
    setBusyId(id)
    try {
      const res = await rpcClient().call<{ rule?: { status?: string } }>('closure.taste_rule.toggle' as never, { id, status })
      if (res.ok) {
        setStatusMap((prev) => ({ ...prev, [id]: res.data.rule?.status ?? status }))
        publishCardChange()
      }
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="mw-dsh-root mw-toolcard" data-mw-toolcard="taste-rules" data-density={ctx.compact ? 'compact' : undefined}>
      <div className="mw-toolcard__header">
        <span className="mw-toolcard__title">跨集品味规则 (Taste Rules)</span>
        <span className="mw-toolcard__badge">生效 {activeCount} · 候选 {candidateCount}</span>
      </div>

      {rules.length === 0 ? (
        <div className="mw-toolcard__muted">
          {props.phase === 'result' ? '当前暂无品味规则条目' : '正在读取跨集品味规则…'}
        </div>
      ) : (
        <ul className="mw-toolcard__list">
          {rules.slice(0, 6).map((rule) => (
            <li key={rule.id} className="mw-toolcard__capsule" data-taste-rule={rule.id} data-taste-status={rule.status}>
              <div className="mw-toolcard__trace-step-body">
                <div className="mw-toolcard__row">
                  <span className="mw-toolcard__badge">{text(rule.domain)}</span>
                  <span className="mw-toolcard__badge" data-tone={rule.status === 'active' ? 'ok' : rule.status === 'candidate' ? 'warn' : undefined}>
                    {rule.status === 'active' ? '已注入后续集次' : rule.status === 'candidate' ? '待采纳候选' : '已忽略'}
                  </span>
                  {rule.source_tag ? <span className="mw-toolcard__muted">来源：{text(rule.source_tag)}</span> : null}
                </div>
                <div>{text(rule.summary)}</div>
              </div>
              {rule.status === 'candidate' ? (
                <div className="mw-toolcard__actions">
                  <button
                    type="button"
                    className="mw-toolcard__button"
                    data-primary="true"
                    disabled={busyId === rule.id}
                    data-taste-adopt={rule.id}
                    onClick={() => void toggleRule(rule.id, 'active')}
                  >
                    采纳
                  </button>
                  <button
                    type="button"
                    className="mw-toolcard__button"
                    disabled={busyId === rule.id}
                    data-taste-dismiss={rule.id}
                    onClick={() => void toggleRule(rule.id, 'dismissed')}
                  >
                    忽略
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function TasteRuleCard(props: ToolCallOwnerProps): JSX.Element {
  return withBoundary('taste-rules', props, <TasteRuleBody {...props} />)
}
