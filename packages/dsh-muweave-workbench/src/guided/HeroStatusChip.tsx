import type { ReactNode } from 'react'
export function HeroStatusChip({ children, tone = 'neutral', onClick }: { children: ReactNode; tone?: 'neutral' | 'ok' | 'warn' | 'bad'; onClick?: () => void }) {
  const content = <span className="mw-guided-status-chip" data-tone={tone} role="status">{children}</span>
  return onClick ? <button type="button" className="mw-guided-status-button" onClick={onClick}>{content}</button> : content
}
