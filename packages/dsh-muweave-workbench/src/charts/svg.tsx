import { useId, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'

export const SVG_NODE_BUDGET = 2000

/** Returns a finite number; never emits NaN or Infinity into SVG geometry. */
export function safeNum(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

export function clamp(value: number, min: number, max: number): number {
  const n = safeNum(value, min)
  return Math.max(min, Math.min(max, n))
}

export function scaleLinear(
  value: number,
  domainMin: number,
  domainMax: number,
  rangeMin: number,
  rangeMax: number,
): number {
  const v = safeNum(value, domainMin)
  const d0 = safeNum(domainMin, 0)
  const d1 = safeNum(domainMax, d0 + 1)
  const r0 = safeNum(rangeMin, 0)
  const r1 = safeNum(rangeMax, r0)
  const span = d1 - d0
  if (!Number.isFinite(span) || Math.abs(span) < 1e-9) return r0
  return r0 + ((v - d0) / span) * (r1 - r0)
}

export function formatDurationMicros(micros: number): string {
  const safe = Math.max(0, safeNum(micros, 0))
  const sec = safe / 1_000_000
  if (sec < 60) return `${sec.toFixed(1)}s`
  const m = Math.floor(sec / 60)
  const rem = sec - m * 60
  return `${m}m ${rem.toFixed(0)}s`
}

export function formatShortLabel(text: string, maxLen = 14): string {
  if (!text) return ''
  return text.length <= maxLen ? text : `${text.slice(0, maxLen - 1)}…`
}

export interface SvgCanvasProps {
  width: number
  height: number
  ariaLabel: string
  className?: string
  testId?: string
  onPointerDown?: (ev: React.PointerEvent<SVGSVGElement>) => void
  onPointerMove?: (ev: React.PointerEvent<SVGSVGElement>) => void
  onPointerUp?: (ev: React.PointerEvent<SVGSVGElement>) => void
  children: (ids: { hatchPatternId: string }) => ReactNode
}

export function SvgCanvas({
  width,
  height,
  ariaLabel,
  className,
  testId,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  children,
}: SvgCanvasProps) {
  const uid = useId().replace(/:/g, '')
  const hatchPatternId = `mw-ch-hatch-${uid}`
  const w = Math.max(1, safeNum(width, 640))
  const h = Math.max(1, safeNum(height, 220))
  return (
    <svg
      className={className ? `mw-ch-svg ${className}` : 'mw-ch-svg'}
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={ariaLabel}
      data-testid={testId}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    >
      <defs>
        <pattern
          id={hatchPatternId}
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width="6" height="6" className="mw-ch-fill-soft" />
          <line x1="0" y1="0" x2="0" y2="6" className="mw-ch-stroke-na" strokeWidth="1.5" />
        </pattern>
      </defs>
      {children({ hatchPatternId })}
    </svg>
  )
}

export interface SvgDatumProps {
  datumId: string
  ariaLabel: string
  selected?: boolean
  measured?: 'value' | 'unknown'
  className?: string
  onLocate?: () => void
  onStage?: () => void
  onSelect?: (ev: MouseEvent<SVGGElement> | KeyboardEvent<SVGGElement>) => void
  children: ReactNode
}

export function SvgDatum({
  datumId,
  ariaLabel,
  selected = false,
  measured,
  className,
  onLocate,
  onStage,
  onSelect,
  children,
}: SvgDatumProps) {
  const handleClick = (ev: MouseEvent<SVGGElement>) => {
    onSelect?.(ev)
    if (!ev.shiftKey && !ev.metaKey && !ev.ctrlKey) {
      onLocate?.()
    }
  }
  const handleKeyDown = (ev: KeyboardEvent<SVGGElement>) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault()
      ev.stopPropagation()
      onSelect?.(ev)
      onLocate?.()
      return
    }
    if (ev.key === '@') {
      ev.preventDefault()
      ev.stopPropagation()
      onStage?.()
    }
  }
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-selected={selected ? 'true' : undefined}
      data-selected={selected ? 'true' : 'false'}
      data-measured={measured}
      data-chart-datum={datumId}
      className={className ? `mw-ch-datum ${className}` : 'mw-ch-datum'}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      {children}
    </g>
  )
}

export function SvgHorizontalGrid({
  x1,
  x2,
  ticks,
}: {
  x1: number
  x2: number
  ticks: readonly { y: number; label: string }[]
}) {
  return (
    <g aria-hidden="true">
      {ticks.map((tick, idx) => {
        const y = safeNum(tick.y, 0)
        return (
          <g key={`${idx}-${tick.label}`}>
            <line x1={safeNum(x1)} y1={y} x2={safeNum(x2)} y2={y} className="mw-ch-gridline" />
            <text x={safeNum(x1) - 6} y={y + 3} textAnchor="end" fontSize={10} className="mw-ch-tick">
              {tick.label}
            </text>
          </g>
        )
      })}
    </g>
  )
}
