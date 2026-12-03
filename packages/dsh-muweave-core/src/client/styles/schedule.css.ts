export const SCHEDULE_CSS = `


.mw-sched-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-2) var(--mw-s-4);
  margin-block-start: var(--mw-s-2);
  padding-block-end: var(--mw-s-2);
  border-block-end: 1px solid var(--mw-line);
}




.mw-sched-toolbar-nav {
  display: flex;
  align-items: center;
  gap: var(--mw-s-2);
  min-width: 0;
  flex: 1 1 auto;
}




.mw-sched-month {
  margin: 0;
  color: var(--mw-label);
  font-size: 1.0625rem;
  font-weight: 600;
  letter-spacing: -0.01em;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}




.mw-sched-monthnav {
  display: inline-flex;
  align-items: center;
  gap: 0.125rem;
}




.mw-sched-next .mw-ic {
  transform: scaleX(-1);
}




.mw-sched-count {
  min-width: 1.25rem;
  padding: 0 0.3125rem;
  border-radius: var(--mw-r-pill);
  background: var(--mw-fill-2);
  color: var(--mw-label-2);
  font-family: var(--mw-mono);
  font-size: 0.6875rem;
  font-variant-numeric: tabular-nums;
  text-align: center;
}




.mw-sched-backlog-toggle[aria-expanded="true"] {
  background: var(--mw-fill-2);
}




.mw-sched-stats {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--mw-s-1) var(--mw-s-3);
  margin: 0;
}




.mw-sched-stat {
  display: inline-flex;
  align-items: baseline;
  gap: 0.3125rem;
}




.mw-sched-stat + .mw-sched-stat {
  padding-inline-start: var(--mw-s-3);
  border-inline-start: 1px solid var(--mw-line);
}




.mw-sched-stat dt {
  color: var(--mw-label-3);
  font-size: 0.6875rem;
}




.mw-sched-stat dd {
  margin: 0;
  color: var(--mw-label);
  font-family: var(--mw-mono);
  font-size: 0.8125rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}




.mw-sched-stat[data-tone="warn"] dd {
  color: var(--mw-tone);
}




.mw-sched-others-toggle[aria-pressed="true"] {
  box-shadow: inset 0 0 0 1px var(--mw-line-strong);
}




.mw-sched-layout {
  position: relative;
  display: grid;
  gap: var(--mw-s-4);
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
}




.mw-sched-layout[data-backlog="open"]:not([data-narrow="true"]) {
  grid-template-columns: minmax(13rem, 16.5rem) minmax(0, 1fr);
}




/* Side column: no card, smaller type, hairline divider; the calendar card carries the weight. */
.mw-sched-side {
  min-width: 0;
  padding-inline-end: var(--mw-s-3);
  border-inline-end: 1px solid var(--mw-line);
}




.mw-sched-side .mw-card-title {
  font-size: 0.8125rem;
}




.mw-sched-side > .mw-dsh-muted {
  font-size: 0.75rem;
}




/* Narrow stages: the backlog becomes an overlay drawer over the calendar. */
.mw-sched-side[data-drawer="true"] {
  position: absolute;
  inset-block-start: 0;
  inset-inline-start: 0;
  z-index: var(--mw-z-drawer);
  width: min(20rem, 88%);
  max-height: min(36rem, 80vh);
  overflow-y: auto;
  padding: var(--mw-s-3);
  border: 0;
  border-radius: var(--mw-r-xl);
  background: var(--mw-glass-solid);
  box-shadow: var(--mw-elev-3), var(--mw-bevel);
  animation: mw-sched-drawer-in var(--mw-dur-base) var(--mw-ease);
}




@supports (backdrop-filter: blur(1rem)) {
  .mw-sched-side[data-drawer="true"] {
    background: var(--mw-glass);
    backdrop-filter: blur(1.5rem) saturate(1.6);
  }
}




@keyframes mw-sched-drawer-in {
  from {
    opacity: 0;
    transform: translateX(-0.75rem);
  }
  to {
    opacity: 1;
    transform: none;
  }
}




.mw-sched-main {
  min-width: 0;
  padding: var(--mw-s-3);
  border-radius: var(--mw-r-3);
  background: var(--mw-card);
  box-shadow: var(--mw-elev-1), var(--mw-bevel);
}




.mw-sched-backlog {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  margin: 0;
  padding: 0;
  list-style: none;
  max-height: 30rem;
  overflow-y: auto;
}




.mw-sched-group {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  margin-block-start: var(--mw-s-2);
  padding: var(--mw-s-2) var(--mw-s-2) 0.25rem;
  border-block-start: 1px solid var(--mw-line);
}




.mw-sched-group-title {
  color: var(--mw-label-2);
  font-size: 0.6875rem;
  font-weight: 600;
}




.mw-sched-group .mw-dsh-muted {
  font-size: 0.6875rem;
}




.mw-sched-row {
  display: flex;
  align-items: center;
  gap: var(--mw-s-2);
  width: 100%;
  padding: 0.4375rem var(--mw-s-2);
  border: 0;
  border-radius: var(--mw-r-2);
  background: transparent;
  color: var(--mw-label);
  font: inherit;
  text-align: start;
  cursor: grab;
  transition: background-color var(--mw-dur-fast) var(--mw-ease);
}




.mw-sched-row:hover {
  background: var(--mw-fill-1);
}




.mw-sched-row[data-selected="true"] {
  background: var(--mw-selected);
  box-shadow: inset 0 0 0 1px var(--mw-line-strong);
}




.mw-sched-row[data-ownership="unknown"] .mw-sched-row-title {
  color: var(--mw-label-2);
}




.mw-sched-row[data-ownership="others"] {
  border: 1px dashed var(--mw-line-strong);
}




.mw-sched-row-main {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  min-width: 0;
  flex: 1;
}




.mw-sched-row-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.8125rem;
}




.mw-sched-row-meta {
  color: var(--mw-label-3);
  font-size: 0.6875rem;
}




.mw-sched-row-dot {
  width: 0.375rem;
  height: 0.375rem;
  border-radius: var(--mw-r-pill);
  background: var(--mw-tone, var(--mw-neutral));
  flex-shrink: 0;
}




.mw-sched-weekhead {
  display: grid;
  gap: 0.25rem;
  padding-block-end: 0.125rem;
  color: var(--mw-label-3);
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.02em;
  text-align: center;
}




.mw-sched-grid {
  /* Rows for the a11y tree: one week per row, one day per gridcell. */
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}




.mw-sched-week {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 0.25rem;
}




/* Cell layers, weakest to strongest: other month, empty day, scheduled day, today. */
.mw-sched-cell {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0.1875rem;
  min-height: 4.75rem;
  padding: 0.375rem;
  border-radius: var(--mw-r-2);
  background: var(--mw-fill-1);
  box-shadow: inset 0 0 0 1px transparent;
  overflow: hidden;
  opacity: 0.48;
  transition: background-color var(--mw-dur-fast) var(--mw-ease), box-shadow var(--mw-dur-fast) var(--mw-ease), opacity var(--mw-dur-fast) var(--mw-ease);
}




.mw-sched-cell[data-in-month="true"] {
  background: var(--mw-card);
  box-shadow: inset 0 0 0 1px var(--mw-line);
  opacity: 1;
}




/* Same specificity as the layers below, so scheduled/today/drop states still win by order. */
.mw-sched-cell[data-weekend="true"]:where([data-in-month="true"]) {
  background: color-mix(in oklab, var(--mw-label) 2%, var(--mw-card));
}




.mw-sched-cell[data-has-entries="true"] {
  background: color-mix(in oklab, var(--mw-label) 6%, var(--mw-card));
  box-shadow: inset 0 0 0 1px var(--mw-line-strong);
}




.mw-sched-cell[data-today="true"] {
  background: color-mix(in oklab, var(--mw-accent) 8%, var(--mw-card));
  box-shadow: inset 0 0 0 1px var(--mw-accent);
  opacity: 1;
}




.mw-sched-cell[data-drop-ready="true"]:hover {
  background: var(--mw-fill-2);
}




.mw-sched-cell[data-drop-active="true"] {
  background: color-mix(in oklab, var(--mw-accent) 12%, var(--mw-card));
  box-shadow: inset 0 0 0 2px var(--mw-accent);
  transform: translateY(-0.0625rem);
}




.mw-sched-day {
  align-self: flex-start;
  min-width: 1.375rem;
  padding: 0 0.25rem;
  border-radius: var(--mw-r-pill);
  color: var(--mw-label-2);
  font-family: var(--mw-mono);
  font-size: 0.6875rem;
  font-weight: 500;
  line-height: 1.375rem;
  text-align: center;
  font-variant-numeric: tabular-nums;
}




.mw-sched-cell[data-in-month="true"][data-past="true"] .mw-sched-day {
  color: var(--mw-label-3);
}




.mw-sched-cell[data-today="true"] .mw-sched-day {
  background: var(--mw-accent);
  color: var(--mw-on-accent);
  font-weight: 600;
}




.mw-sched-chips {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  margin: 0;
  padding: 0;
  list-style: none;
  min-height: 0;
}




/* Chips tint with a status tone only (12% wash, neutral text, 2px tone edge); never a per-project hue. */
.mw-sched-chip {
  display: block;
  width: 100%;
  padding: 0.125rem 0.3125rem;
  border: 1px solid transparent;
  border-radius: var(--mw-r-1);
  background: color-mix(in oklab, var(--mw-tone, var(--mw-neutral)) 12%, var(--mw-card));
  box-shadow: inset 2px 0 0 var(--mw-tone, var(--mw-neutral));
  color: var(--mw-label);
  font: inherit;
  font-size: 0.6875rem;
  text-align: start;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color var(--mw-dur-fast) var(--mw-ease);
}




.mw-sched-chip:hover {
  background: color-mix(in oklab, var(--mw-tone, var(--mw-neutral)) 20%, var(--mw-card));
}




.mw-sched-chip[data-ownership="unknown"] {
  color: var(--mw-label-2);
}




.mw-sched-chip[data-ownership="others"] {
  border: 1px dashed var(--mw-line-strong);
  box-shadow: none;
  color: var(--mw-label-2);
}




/* Ownership inferred from a legacy ref: same tone, plus a quiet trailing word. Not a warning. */
.mw-sched-chip[data-basis="inferred"] {
  display: flex;
  align-items: baseline;
  gap: 0.25rem;
}




.mw-sched-chip-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}




.mw-sched-chip-basis {
  flex-shrink: 0;
  margin-inline-start: auto;
  color: var(--mw-label-3);
  font-size: 0.625rem;
}




.mw-sched-legacy {
  margin: 0;
  padding-block-end: var(--mw-s-2);
  border-block-end: 1px solid var(--mw-line);
  color: var(--mw-label-3);
  font-size: 0.6875rem;
}




.mw-sched-legend {
  font-size: 0.6875rem;
}




.mw-sched-undo {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-2);
  font-size: 0.75rem;
}




.mw-sched-row[data-dragging="true"] {
  opacity: 0.72;
  transform: rotate(-1deg);
}




@media (prefers-reduced-motion: reduce) {
  .mw-sched-cell,
  .mw-sched-row,
  .mw-sched-chip {
    transition: none;
  }

  .mw-sched-side[data-drawer="true"] {
    animation: none;
  }

  .mw-sched-cell[data-drop-active="true"],
  .mw-sched-row[data-dragging="true"] {
    transform: none;
  }
}




.mw-sched-layout {
  margin-block-start: var(--mw-s-2);
}




.sched-cal-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mw-s-2);
  padding: var(--mw-s-2) var(--mw-s-3);
  margin-block-end: var(--mw-s-2);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line);
  background: var(--mw-card);
  box-shadow: var(--mw-elev-1);
}




.sched-backlog-filter {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  padding-block-end: var(--mw-s-2);
  border-block-end: 1px solid var(--mw-line);
}




.ek-bind-shot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-1);
  padding-block-start: var(--mw-s-2);
  border-block-start: 1px solid var(--mw-line);
  min-width: 0;
}




.ek-bind-shot select {
  flex: 1 1 7rem;
  min-width: 0;
  min-height: 1.875rem;
  padding: 0.25rem var(--mw-s-2);
  border-radius: var(--mw-r-2);
  border: 1px solid var(--mw-line);
  background: var(--mw-surface);
  color: var(--mw-label);
  font: inherit;
  font-size: 0.75rem;
}




.kit-cat-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-1);
}`
export const SCHEDULE_CSS_CHUNK = { id: "schedule", css: SCHEDULE_CSS } as const
