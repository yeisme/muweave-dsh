export const CHARTS_CSS = `
.mw-ch-hub {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-4);
  min-width: 0;
}

.mw-ch-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--mw-s-2);
}

.mw-ch-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(26rem, 1fr));
  gap: var(--mw-s-4);
  min-width: 0;
}

.mw-ch-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-3);
  padding: var(--mw-s-4);
  border: 1px solid var(--mw-line);
  border-radius: var(--mw-r-xl);
  background: var(--mw-card);
  box-shadow: var(--mw-elev-1);
  min-width: 0;
}

.mw-ch-card[data-selected="true"],
.mw-ch-card[aria-selected="true"] {
  border-color: var(--mw-line-strong);
  background: var(--mw-selected);
}

.mw-ch-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--mw-s-2);
}

.mw-ch-title-group {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  min-width: 0;
}

.mw-ch-title {
  margin: 0;
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--mw-ch-ink);
}

.mw-ch-subtitle {
  margin: 0;
  font-size: 0.75rem;
  color: var(--mw-label-2);
}

.mw-ch-badges {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--mw-s-1);
}

.mw-ch-badge {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.125rem 0.5rem;
  border: 1px solid var(--mw-line);
  border-radius: var(--mw-r-pill);
  background: var(--mw-fill-1);
  color: var(--mw-label-2);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}

.mw-ch-badge[data-tone="ok"] {
  border-color: color-mix(in oklch, var(--mw-ch-ok) 45%, transparent);
  background: color-mix(in oklch, var(--mw-ch-ok) 14%, transparent);
  color: var(--mw-ch-ink);
}

.mw-ch-badge[data-tone="warn"] {
  border-color: color-mix(in oklch, var(--mw-ch-warn) 45%, transparent);
  background: color-mix(in oklch, var(--mw-ch-warn) 14%, transparent);
  color: var(--mw-ch-ink);
}

.mw-ch-badge[data-tone="bad"] {
  border-color: color-mix(in oklch, var(--mw-ch-bad) 45%, transparent);
  background: color-mix(in oklch, var(--mw-ch-bad) 14%, transparent);
  color: var(--mw-ch-ink);
}

.mw-ch-badge[data-tone="na"] {
  border-color: var(--mw-line);
  background: var(--mw-fill-2);
  color: var(--mw-ch-na);
}

.mw-ch-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--mw-s-2);
  padding: var(--mw-s-2) var(--mw-s-3);
  border: 1px solid var(--mw-line);
  border-radius: var(--mw-r-2);
  background: var(--mw-fill-1);
  color: var(--mw-label-2);
  font-size: 0.75rem;
}

.mw-ch-notice[data-tone="warn"] {
  border-color: color-mix(in oklch, var(--mw-ch-warn) 40%, transparent);
  background: color-mix(in oklch, var(--mw-ch-warn) 10%, transparent);
}

.mw-ch-notice[data-tone="bad"] {
  border-color: color-mix(in oklch, var(--mw-ch-bad) 40%, transparent);
  background: color-mix(in oklch, var(--mw-ch-bad) 10%, transparent);
}

.mw-ch-svg-wrap {
  position: relative;
  width: 100%;
  min-width: 0;
  overflow: hidden;
  user-select: none;
}

.mw-ch-svg {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
  font-family: var(--mw-font);
}

.mw-ch-axis {
  stroke: var(--mw-ch-grid);
  stroke-width: 1;
}

.mw-ch-gridline {
  stroke: var(--mw-ch-grid);
  stroke-width: 1;
  stroke-dasharray: 2 3;
}

.mw-ch-tick {
  fill: var(--mw-label-3);
  font-family: var(--mw-font);
  font-variant-numeric: tabular-nums;
}

.mw-ch-label {
  fill: var(--mw-ch-ink);
  font-family: var(--mw-font);
}

.mw-ch-muted {
  fill: var(--mw-label-2);
  font-family: var(--mw-font);
}

.mw-ch-datum {
  cursor: pointer;
  transition: opacity var(--mw-dur-fast) var(--mw-ease-out);
}

.mw-ch-datum:hover {
  opacity: 0.88;
}

.mw-ch-datum:focus-visible {
  outline: 2px solid var(--mw-accent);
  outline-offset: 2px;
}

.mw-ch-datum[data-selected="true"],
.mw-ch-datum[aria-selected="true"] {
  opacity: 1;
  stroke: var(--mw-ch-ink);
  stroke-width: 2;
}

.mw-ch-datum[data-measured="unknown"] {
  opacity: 0.72;
}

.mw-ch-fill-ok { fill: var(--mw-ch-ok); }
.mw-ch-fill-warn { fill: var(--mw-ch-warn); }
.mw-ch-fill-bad { fill: var(--mw-ch-bad); }
.mw-ch-fill-na { fill: var(--mw-ch-na); }
.mw-ch-fill-ink { fill: var(--mw-ch-ink); }
.mw-ch-fill-soft { fill: var(--mw-fill-2); }
.mw-ch-fill-tone { fill: var(--mw-ch-tone, var(--mw-ch-na)); }

.mw-ch-stroke-ok { stroke: var(--mw-ch-ok); }
.mw-ch-stroke-warn { stroke: var(--mw-ch-warn); }
.mw-ch-stroke-bad { stroke: var(--mw-ch-bad); }
.mw-ch-stroke-na { stroke: var(--mw-ch-na); }
.mw-ch-stroke-ink { stroke: var(--mw-ch-ink); }

.mw-ch-curve {
  fill: none;
  stroke: var(--mw-ch-ink);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.mw-ch-arc {
  fill: none;
  stroke-width: 1.5;
  stroke-linecap: round;
}

.mw-ch-marquee {
  fill: color-mix(in oklab, var(--mw-label) 10%, transparent);
  stroke: var(--mw-ch-ink);
  stroke-width: 1.5;
  stroke-dasharray: 4 2;
  pointer-events: none;
}

.mw-ch-float-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--mw-s-2);
  padding: var(--mw-s-2) var(--mw-s-3);
  border: 1px solid var(--mw-line-strong);
  border-radius: var(--mw-r-2);
  background: var(--mw-glass-solid);
  box-shadow: var(--mw-elev-2);
}

.mw-ch-anomalies {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-1);
  margin: 0;
  padding: 0;
  list-style: none;
}

.mw-ch-anomaly-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--mw-s-2);
  padding: var(--mw-s-1) var(--mw-s-2);
  border: 1px solid var(--mw-line);
  border-radius: var(--mw-r-1);
  background: var(--mw-fill-1);
  font-size: 0.75rem;
}

.mw-ch-anomaly-row[data-selected="true"] {
  border-color: var(--mw-line-strong);
  background: var(--mw-selected);
}

.mw-ch-anomaly-msg {
  flex: 1 1 auto;
  min-width: 0;
  color: var(--mw-ch-ink);
}

.mw-ch-anomaly-actions {
  display: flex;
  align-items: center;
  gap: var(--mw-s-1);
  flex-shrink: 0;
}

.mw-ch-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--mw-s-2);
  padding: var(--mw-s-5) var(--mw-s-4);
  border: 1px dashed var(--mw-line-strong);
  border-radius: var(--mw-r-3);
  background: var(--mw-fill-1);
  color: var(--mw-label-2);
  text-align: center;
  font-size: 0.8125rem;
}

.mw-ch-ledger-cols {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--mw-s-2);
}

.mw-ch-ledger-col {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  padding: var(--mw-s-2) var(--mw-s-3);
  border: 1px solid var(--mw-line);
  border-radius: var(--mw-r-2);
  background: var(--mw-fill-1);
  min-width: 0;
}

.mw-ch-ledger-label {
  font-size: 0.75rem;
  color: var(--mw-label-2);
}

.mw-ch-ledger-val {
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--mw-ch-ink);
  font-variant-numeric: tabular-nums;
}

.mw-ch-card :is(button, [tabindex]):focus-visible {
  outline: 2px solid var(--mw-accent);
  outline-offset: 2px;
}

@media (max-width: 48rem) {
  .mw-ch-grid,
  .mw-ch-ledger-cols {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (prefers-reduced-motion: reduce) {
  .mw-ch-datum {
    transition: none;
  }
}
`
export const CHARTS_CSS_CHUNK = { id: "charts", css: CHARTS_CSS } as const
