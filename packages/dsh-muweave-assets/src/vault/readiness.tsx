import type { ReactNode } from 'react'
import type { FourAxis } from './state'
export const READINESS_AXES: readonly FourAxis[] = ['scaenaAdmission', 'subjectFreeze', 'productionAcceptance', 'currentUsability']
export function ReadinessBadge({ axes, compact = false }: { axes?: Partial<Record<FourAxis, string>>; compact?: boolean }): ReactNode {
  return <span className="mw-vault-readiness" data-mw-readiness="true" data-mw-compact-gap={compact ? 'true' : undefined} aria-label="4-axis readiness">{READINESS_AXES.map((axis) => <i key={axis} data-axis={axis} data-state={axes?.[axis] ?? 'unknown'} />)}</span>
}
