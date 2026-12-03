export const WORKBENCH_CSS = `

.mw-tool-catalog-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-2);
}

.mw-tool-catalog-row > :is(.mw-chip, .mw-dsh-muted) {
  white-space: nowrap;
}

.mw-go-steps {
  display: flex;
  gap: var(--mw-s-1);
  list-style: none;
  margin: 0;
  padding: 0;
}
.mw-go-steps > li {
  flex: 1;
  height: var(--mw-s-1);
  background: var(--mw-fill-2);
  border-radius: var(--mw-r-pill);
}
.mw-go-steps > [data-done="true"] { background: var(--mw-label-2); }
.mw-go-steps > [aria-current="step"] { background: var(--mw-accent); }

/* ---------- F1: binding inspector and derived groups (docs/design/project-features-next.md F1) ----------
   Hairline-separated rows on the project popover's glass, no new colours; the state pill borrows the
   shared tone map. Both surfaces enter with mw-fade-in; the global reduced-motion rule stops them. */

.mw-bind {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  padding-top: var(--mw-s-3);
  border-top: 1px solid var(--mw-line);
  animation: mw-fade-in 180ms var(--mw-ease-out) both;
}




.mw-bind-head,
.mw-group-head {
  display: flex;
  align-items: baseline;
  gap: var(--mw-s-2);
}




.mw-bind-count,
.mw-group-count {
  color: var(--mw-label-3);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}




.mw-bind-empty {
  padding: var(--mw-s-2) 0;
}




.mw-bind-list,
.mw-bind-refs {
  margin: 0;
  padding: 0;
  list-style: none;
}




.mw-bind-list {
  border-radius: var(--mw-r-2);
  box-shadow: inset 0 0 0 1px var(--mw-line);
}




.mw-bind-row {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-1);
  padding: var(--mw-s-1) var(--mw-s-2);
}




.mw-bind-row + .mw-bind-row {
  border-top: 1px solid var(--mw-line);
}




.mw-bind-line,
.mw-bind-ref,
.mw-bind-actions,
.mw-bind-confirm {
  display: flex;
  align-items: center;
  gap: var(--mw-s-2);
  min-height: 2rem;
  min-width: 0;
}




.mw-bind-ws {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--mw-mono);
  font-size: 0.75rem;
}




.mw-bind-time {
  color: var(--mw-label-3);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}




.mw-bind-owner {
  margin-left: auto;
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}




.mw-bind-refs {
  padding-left: var(--mw-s-2);
  border-left: 1px solid var(--mw-line);
}




.mw-bind-ref-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--mw-mono);
  font-size: 0.75rem;
  color: var(--mw-label-2);
}




.mw-bind-form {
  display: flex;
  align-items: center;
  gap: var(--mw-s-1);
  flex: 1;
  min-width: 0;
}




.mw-bind-form > .mw-input {
  flex: 1;
  min-width: 0;
  font-family: var(--mw-mono);
}




.mw-bind-actions,
.mw-bind-confirm {
  justify-content: flex-end;
}




.mw-bind-confirm {
  flex-wrap: wrap;
  padding: var(--mw-s-1) var(--mw-s-2);
  border-radius: var(--mw-r-2);
  background: var(--mw-fill-1);
}




.mw-bind-error {
  display: flex;
  align-items: center;
  gap: var(--mw-s-2);
  flex-wrap: wrap;
  padding: var(--mw-s-2);
  border-radius: var(--mw-r-2);
  background: color-mix(in oklch, var(--mw-bad) 10%, transparent);
  font-size: 0.75rem;
}




.mw-group-bar {
  display: flex;
  justify-content: flex-start;
}




.mw-group-list {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-5);
  animation: mw-fade-in var(--mw-dur-fast) var(--mw-ease-out) both;
}




.mw-group {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
}




.mw-group-head {
  padding-bottom: var(--mw-s-1);
  border-bottom: 1px solid var(--mw-line);
}




/* ---------- F2: old-bundle claim wizard (docs/design/project-features-next.md F2) ----------
   Lives in the project popover like the F1 inspector: hairline rows, no new colours. The step
   indicator is two dots with the current label in bold. Each step fades in over the fast token;
   the global reduced-motion rule stops it. */

.mw-claim-entry-wrap {
  display: flex;
  padding-top: var(--mw-s-2);
  border-top: 1px solid var(--mw-line);
}




.mw-claim-entry {
  display: flex;
  align-items: center;
  gap: var(--mw-s-2);
  flex: 1;
  min-height: 2rem;
  padding: 0 var(--mw-s-2);
  border: 0;
  border-radius: var(--mw-r-2);
  background: transparent;
  color: var(--mw-label);
  font: inherit;
  font-size: 0.8125rem;
  text-align: start;
  cursor: pointer;
  transition: background var(--mw-dur-fast) var(--mw-ease-out);
}




.mw-claim-entry:hover:not(:disabled) {
  background: var(--mw-fill-1);
}




.mw-claim-entry:disabled {
  color: var(--mw-label-3);
  cursor: default;
}




.mw-claim-count {
  margin-left: auto;
  color: var(--mw-label-2);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}




.mw-claim {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-3);
}




.mw-claim-head {
  display: flex;
  align-items: baseline;
  gap: var(--mw-s-3);
}




.mw-claim-steps {
  display: flex;
  gap: var(--mw-s-3);
  margin: 0 0 0 auto;
  padding: 0;
  list-style: none;
}




.mw-claim-step {
  display: flex;
  align-items: center;
  gap: var(--mw-s-1);
  color: var(--mw-label-3);
  font-size: 0.75rem;
}




.mw-claim-step::before {
  content: "";
  width: 0.375rem;
  height: 0.375rem;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1px var(--mw-line-strong);
}




.mw-claim-step[data-current="true"] {
  color: var(--mw-label);
  font-weight: 600;
}




.mw-claim-step[data-current="true"]::before {
  background: var(--mw-label);
  box-shadow: none;
}




.mw-claim-body,
.mw-claim-form {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
}




.mw-claim-body {
  animation: mw-fade-in var(--mw-dur-fast) var(--mw-ease-out) both;
}




.mw-claim-empty {
  padding: var(--mw-s-2) 0;
}




.mw-claim-list {
  margin: 0;
  padding: 0;
  list-style: none;
  border-radius: var(--mw-r-2);
  box-shadow: inset 0 0 0 1px var(--mw-line);
}




.mw-claim-list > li + li {
  border-top: 1px solid var(--mw-line);
}




.mw-claim-item {
  display: flex;
  align-items: center;
  gap: var(--mw-s-2);
  width: 100%;
  min-height: 2.5rem;
  padding: var(--mw-s-1) var(--mw-s-2);
  border: 0;
  background: transparent;
  color: var(--mw-label);
  font: inherit;
  font-size: 0.8125rem;
  text-align: start;
  cursor: pointer;
  transition: background var(--mw-dur-fast) var(--mw-ease-out);
}




.mw-claim-item:hover {
  background: var(--mw-fill-1);
}




.mw-claim-item-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}




.mw-claim-id {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--mw-mono);
  font-size: 0.75rem;
  color: var(--mw-label-2);
}




.mw-claim-num {
  margin-left: auto;
  flex-shrink: 0;
  color: var(--mw-label-3);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}




.mw-claim-facts {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: var(--mw-s-1) var(--mw-s-3);
  margin: 0;
  padding: var(--mw-s-2);
  border-radius: var(--mw-r-2);
  box-shadow: inset 0 0 0 1px var(--mw-line);
  font-size: 0.8125rem;
}




.mw-claim-facts > dt {
  color: var(--mw-label-3);
  font-size: 0.75rem;
}




.mw-claim-facts > dd {
  margin: 0;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}




.mw-claim-facts .mw-claim-num {
  margin-left: 0;
}




.mw-claim-note {
  margin: 0;
  padding: var(--mw-s-2);
  border-radius: var(--mw-r-2);
  background: var(--mw-fill-1);
  color: var(--mw-label-2);
  font-size: 0.75rem;
}




.mw-claim-error {
  display: flex;
  align-items: center;
  gap: var(--mw-s-2);
  flex-wrap: wrap;
  padding: var(--mw-s-2);
  border-radius: var(--mw-r-2);
  background: color-mix(in oklch, var(--mw-bad) 10%, transparent);
  font-size: 0.75rem;
}




.mw-claim-actions {
  display: flex;
  align-items: center;
  gap: var(--mw-s-1);
}




.mw-claim-notice {
  align-items: center;
  margin-top: var(--mw-s-2);
}




/* ---------- F3: project diagnosis (docs/design/project-features-next.md F3) ----------
   Folded to one summary row at the foot of the project popover, under the claim entry. State pills
   borrow the shared tone map; unknown stays neutral with a hollow dot and a dashed outline so it can
   never read as healthy. Findings carry a 0.1875rem severity rule on the left. The body fades in over the
   fast token; the global reduced-motion rule stops it. */

.mw-diag {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  padding-top: var(--mw-s-2);
  border-top: 1px solid var(--mw-line);
}




.mw-diag-toggle {
  display: flex;
  align-items: center;
  gap: var(--mw-s-2);
  min-height: 2rem;
  padding: 0 var(--mw-s-2);
  border: 0;
  border-radius: var(--mw-r-2);
  background: transparent;
  color: var(--mw-label);
  font: inherit;
  font-size: 0.8125rem;
  text-align: start;
  cursor: pointer;
  transition: background var(--mw-dur-fast) var(--mw-ease-out);
}




.mw-diag-toggle:hover {
  background: var(--mw-fill-1);
}




.mw-diag .mw-dot[data-hollow="true"] {
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--mw-tone);
}




.mw-diag-summary {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--mw-label-2);
  font-variant-numeric: tabular-nums;
}




.mw-diag-caret {
  margin-left: auto;
  flex-shrink: 0;
  width: 0.375rem;
  height: 0.375rem;
  border-right: 1px solid var(--mw-label-3);
  border-bottom: 1px solid var(--mw-label-3);
  transform: rotate(-45deg);
  transition: transform var(--mw-dur-fast) var(--mw-ease);
}




.mw-diag-toggle[aria-expanded="true"] .mw-diag-caret {
  transform: rotate(45deg);
}




.mw-diag-body {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  animation: mw-fade-in var(--mw-dur-fast) var(--mw-ease-out) both;
}




.mw-diag-empty {
  margin: 0;
  padding: var(--mw-s-1) var(--mw-s-2);
  font-size: 0.8125rem;
}




.mw-diag-allok {
  color: var(--mw-label-2);
}




.mw-diag-list,
.mw-diag-findings {
  margin: 0;
  padding: 0;
  list-style: none;
}




.mw-diag-list {
  border-radius: var(--mw-r-2);
  box-shadow: inset 0 0 0 1px var(--mw-line);
}




.mw-diag-project {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-1);
  padding: var(--mw-s-2);
}




.mw-diag-project + .mw-diag-project {
  border-top: 1px solid var(--mw-line);
}




.mw-diag-line {
  display: flex;
  align-items: center;
  gap: var(--mw-s-2);
  min-width: 0;
}




.mw-diag-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.8125rem;
  font-weight: 500;
}




.mw-diag-state {
  margin-left: auto;
  flex-shrink: 0;
}




.mw-diag-state[data-tone="neutral"] {
  background: transparent;
  outline: 1px dashed var(--mw-line-strong);
  outline-offset: -1px;
  color: var(--mw-label-2);
}




.mw-diag-nofinding {
  margin: 0;
  font-size: 0.75rem;
}




.mw-diag-findings {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-1);
}




.mw-diag-finding {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.125rem;
  padding: var(--mw-s-1) var(--mw-s-2) var(--mw-s-1) var(--mw-s-3);
  border-radius: var(--mw-r-2);
  box-shadow: inset 0.1875rem 0 0 var(--mw-tone);
  font-size: 0.8125rem;
}




.mw-diag-detail {
  color: var(--mw-label);
  overflow-wrap: anywhere;
}




.mw-diag-action {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--mw-label-3);
  font: inherit;
  font-size: 0.75rem;
  text-align: start;
}




button.mw-diag-action {
  cursor: pointer;
  text-decoration: underline;
  text-decoration-color: var(--mw-line-strong);
  text-underline-offset: 0.1875rem;
  transition: color var(--mw-dur-fast) var(--mw-ease-out);
}




button.mw-diag-action:hover {
  color: var(--mw-label);
}




.mw-diag-error {
  display: flex;
  align-items: center;
  gap: var(--mw-s-2);
  flex-wrap: wrap;
  padding: var(--mw-s-2);
  border-radius: var(--mw-r-2);
  background: color-mix(in oklch, var(--mw-bad) 10%, transparent);
  font-size: 0.75rem;
}




.mw-diag-foot {
  display: flex;
  justify-content: flex-end;
}




/* ---------- Orchestration & Circuit-Breaker Panel (v6) ---------- */

.mw-orch-panel {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-4);
  min-width: 0;
}




.mw-orch-bot-row,
.mw-orch-task-row {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  padding: var(--mw-s-3);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line);
  background: var(--mw-card);
  min-width: 0;
}




.mw-orch-trace {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  padding: var(--mw-s-2) var(--mw-s-3);
  border-radius: var(--mw-r-2);
  border: 1px solid var(--mw-line);
  background: var(--mw-fill-1);
  font-size: 0.75rem;
}




.mw-orch-bot-row button:focus-visible,
.mw-orch-task-row button:focus-visible {
  outline: 2px solid var(--mw-accent);
  outline-offset: 2px;
}



/* ---- Desk v4 + v7: schedule room. The calendar is the page; the backlog is a quieter side column. ---- */

.mw-stage-projectbar .mw-sched-project-title {
  color: var(--mw-label);
  font-size: 0.8125rem;
  font-weight: 600;
}




/* Desk v8 Overview: stage axis + three-level stage workbench (docs/design/mockup-v8.html). */
.mw-stage-overview {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-3);
  min-width: 0;
}




.mw-stage-toolbar {
  display: flex;
  justify-content: flex-end;
}




.mw-stage-layout {
  display: grid;
  grid-template-columns: 12rem minmax(0, 1fr);
  min-height: 0;
  border-radius: var(--mw-r-3);
  box-shadow: 0 0 0 1px var(--mw-line);
  background: var(--mw-card);
  overflow: hidden;
}




.mw-stage-num {
  font-variant-numeric: tabular-nums;
}




.mw-stage-axis {
  display: flex;
  flex-direction: column;
  padding: 0.75rem 0;
  background: var(--mw-fill-1);
  border-right: 1px solid var(--mw-line);
  min-width: 0;
}




.mw-stage-axis-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 2rem;
  padding: 0 1rem;
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--mw-label-3);
}




.mw-stage-axis-list {
  margin: 0;
  padding: 0;
  list-style: none;
}




.mw-stage-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.625rem;
  width: 100%;
  height: 2rem;
  padding: 0 1rem;
  border: 0;
  background: transparent;
  color: var(--mw-label);
  font: inherit;
  font-size: 0.8125rem;
  text-align: start;
  cursor: pointer;
  transition: background-color var(--mw-dur-fast) var(--mw-ease);
}




.mw-stage-row:hover {
  background: var(--mw-fill-1);
}




.mw-stage-row[data-current="true"] {
  background: var(--mw-fill-2);
  font-weight: 600;
}




.mw-stage-row[data-current="true"]::before {
  content: "";
  position: absolute;
  inset: 0 auto 0 0;
  width: 2px;
  background: var(--mw-accent);
}




.mw-stage-row[data-empty="true"] {
  color: var(--mw-label-3);
}




.mw-stage-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}




/* Primary number: pending (actionable). Secondary: total, quieter and one step smaller (§8.3). */
.mw-stage-pending {
  font-variant-numeric: tabular-nums;
  font-weight: 400;
  color: var(--mw-label);
}




.mw-stage-pending[data-zero="true"] {
  color: var(--mw-label-3);
}




.mw-stage-total {
  min-width: 1.25rem;
  font-size: 0.6875rem;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
  text-align: end;
  color: var(--mw-label-3);
}




.mw-stage-dot {
  width: 0.625rem;
  height: 0.625rem;
  flex: none;
  stroke-width: 1.5;
  fill: none;
  stroke: var(--mw-line-strong);
}




.mw-stage-dot[data-state="done"] {
  fill: var(--mw-ok);
  stroke: var(--mw-ok);
}




.mw-stage-dot[data-state="doing"] {
  stroke: var(--mw-label);
}




.mw-stage-dot-half {
  fill: var(--mw-label);
  stroke: none;
}




.mw-stage-axis-note {
  margin: 0.5rem 0 0;
  padding: 0 1rem;
  font-size: 0.6875rem;
  line-height: 1.5;
  color: var(--mw-label-3);
}




.mw-stage-axis-keys {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 0.375rem 0.5rem;
  align-items: center;
  margin: auto 0 0;
  padding: 0.75rem 1rem 0.25rem;
  border-top: 1px solid var(--mw-line);
  font-size: 0.6875rem;
  color: var(--mw-label-3);
}




.mw-stage-axis-keys dt,
.mw-stage-axis-keys dd {
  margin: 0;
}




.mw-stage-axis kbd,
.mw-stage-work-hints kbd {
  font-family: var(--mw-mono);
  font-size: 0.6875rem;
  line-height: 1;
  padding: 0.1875rem 0.3125rem;
  border-radius: var(--mw-r-1);
  background: var(--mw-surface);
  color: var(--mw-label-2);
  box-shadow: 0 0 0 1px var(--mw-line-strong);
  font-variant-numeric: tabular-nums;
}




.mw-stage-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.75rem;
  padding-bottom: 1.5rem;
}




.mw-stage-empty .mw-empty small {
  display: block;
  margin-top: 0.25rem;
  color: var(--mw-label-3);
}




.mw-stage-work {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  min-width: 0;
  padding: 1rem 1.5rem 0;
}




.mw-stage-work-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.25rem 0.75rem;
  min-height: 2.5rem;
}




/* Keep the counts on one line: wrapping them mid-phrase is what made the head look broken at
   compare width (stage minus axis minus the pinned pane). */
.mw-stage-work-head > * {
  flex: 0 0 auto;
}




.mw-stage-work-head h2 {
  margin: 0;
  font-size: 1.25rem;
  font-weight: 600;
  letter-spacing: -0.01em;
}




.mw-stage-work-meta {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.75rem;
  color: var(--mw-label-2);
}




.mw-stage-work-meta b {
  font-weight: 600;
  color: var(--mw-label);
}




.mw-stage-sep {
  width: 1px;
  height: 0.75rem;
  background: var(--mw-line-strong);
}




.mw-stage-work-hints {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  margin-inline-start: auto;
  font-size: 0.6875rem;
  color: var(--mw-label-3);
}




.mw-stage-top {
  display: grid;
  /* Two columns only when there is room for both. A fixed 30rem hero leaves the metadata column a
     sliver at typical stage widths, and the card clips it. auto-fit drops to one column instead. */
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
  gap: 1.25rem;
  align-items: start;
}




.mw-stage-level {
  display: flex;
  flex-direction: column;
  min-width: 0;
}




.mw-stage-eyebrow {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  min-height: 1.5rem;
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--mw-label-3);
}




.mw-stage-eyebrow .mw-stage-num {
  color: var(--mw-label-2);
}




.mw-stage-eyebrow-end {
  margin-inline-start: auto;
  font-weight: 400;
  letter-spacing: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}




.mw-stage-primary {
  border-radius: var(--mw-r-3);
  background: var(--mw-surface);
  box-shadow: 0 0 0 1px var(--mw-line), var(--mw-elev-1);
  overflow: hidden;
}




.mw-stage-primary[data-current="true"] {
  box-shadow: 0 0 0 2px var(--mw-accent), var(--mw-elev-1);
}




.mw-stage-thumb {
  position: relative;
  overflow: hidden;
  background-color: var(--mw-fill-2);
}




.mw-stage-thumb[data-empty="true"] {
  background-image: linear-gradient(var(--mw-line) 1px, transparent 1px), linear-gradient(90deg, var(--mw-line) 1px, transparent 1px);
  background-size: 1.5rem 1.5rem;
  background-position: -1px -1px;
}




.mw-stage-thumb[data-shape="wide"] {
  /* Cap the hero thumbnail: at full stage width a 16:9 box swallows half the screen and pushes
     the inspector out. The design draft puts L1 and its metadata side by side, not stacked. */
  aspect-ratio: 16 / 9;
  max-height: 11rem;
}




.mw-stage-thumb[data-shape="variant"] {
  width: 7.5rem;
  height: 5.625rem;
  border-radius: var(--mw-r-2);
  box-shadow: inset 0 0 0 1px var(--mw-line);
}




.mw-stage-thumb img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}




.mw-stage-thumb-note {
  position: absolute;
  left: 0.5rem;
  bottom: 0.5rem;
  padding: 0.125rem 0.375rem;
  border-radius: var(--mw-r-1);
  background: var(--mw-surface);
  box-shadow: 0 0 0 1px var(--mw-line);
  font-size: 0.6875rem;
  color: var(--mw-label-2);
}




.mw-stage-primary-body {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 0.75rem;
  min-width: 0;
  padding: 0.75rem 1rem 0.875rem;
}




.mw-stage-primary-title {
  flex: 1 1 10rem;
  min-width: 0;
  font-size: 0.9375rem;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}




.mw-stage-primary-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
  max-width: 100%;
}




.mw-stage-primary-status {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  min-width: 0;
  font-size: 0.8125rem;
  color: var(--mw-label-2);
}




.mw-stage-side {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  min-width: 0;
}




.mw-stage-variants {
  display: flex;
  gap: 0.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
  overflow-x: auto;
}




.mw-stage-variant {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  width: 7.5rem;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: start;
  cursor: pointer;
}




.mw-stage-variant[data-current="true"] .mw-stage-thumb {
  box-shadow: 0 0 0 2px var(--mw-accent);
}




.mw-stage-variant-tag {
  position: absolute;
  right: 0.3125rem;
  bottom: 0.3125rem;
  padding: 0 0.25rem;
  border-radius: var(--mw-r-1);
  background: var(--mw-surface);
  font-size: 0.625rem;
  line-height: 1rem;
  font-variant-numeric: tabular-nums;
  color: var(--mw-label-2);
}




.mw-stage-variant[data-current="true"] .mw-stage-variant-tag {
  color: var(--mw-accent);
  font-weight: 600;
}




.mw-stage-variant-cap {
  font-size: 0.6875rem;
  color: var(--mw-label-3);
}




.mw-stage-kv {
  margin: 0;
}




.mw-stage-kv > div {
  display: flex;
  align-items: center;
  min-height: 2rem;
  border-top: 1px solid var(--mw-line);
}




.mw-stage-kv > div:last-child {
  border-bottom: 1px solid var(--mw-line);
}




.mw-stage-kv dt {
  width: 5rem;
  flex: none;
  color: var(--mw-label-2);
}




.mw-stage-kv dd {
  flex: 1;
  min-width: 0;
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}




.mw-stage-owner {
  display: inline-flex;
  align-items: center;
  height: 1.125rem;
  padding: 0 0.375rem;
  border-radius: var(--mw-r-1);
  background: var(--mw-fill-2);
  font-size: 0.6875rem;
  font-weight: 500;
  letter-spacing: 0.01em;
  color: var(--mw-label-2);
}




.mw-stage-queue {
  margin: 0 0 0.75rem;
  padding: 0;
  list-style: none;
  border-top: 1px solid var(--mw-line);
}




.mw-stage-queue-row {
  display: grid;
  grid-template-columns: 1.25rem minmax(0, 1fr) auto 6.5rem 1rem;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  min-height: 2rem;
  padding: 0 0.5rem;
  border: 0;
  border-bottom: 1px solid var(--mw-line);
  background: transparent;
  color: var(--mw-label);
  font: inherit;
  font-size: 0.8125rem;
  text-align: start;
  cursor: pointer;
  transition: background-color var(--mw-dur-fast) var(--mw-ease);
}




.mw-stage-queue-row:hover,
.mw-stage-queue-row[data-current="true"] {
  background: var(--mw-fill-1);
}




.mw-stage-queue-icon,
.mw-stage-queue-go {
  display: grid;
  place-items: center;
  color: var(--mw-label-3);
}




.mw-stage-queue-icon[data-tone="warn"] {
  color: var(--mw-warn);
}




.mw-stage-queue-icon[data-tone="ok"] {
  color: var(--mw-ok);
}




.mw-stage-queue-go .mw-ic {
  transform: rotate(-90deg);
}




.mw-stage-queue-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}




.mw-stage-queue-name small {
  margin-inline-start: 0.375rem;
  font-size: 0.75rem;
  color: var(--mw-label-3);
}




.mw-stage-queue-row time {
  font-size: 0.75rem;
  text-align: end;
  color: var(--mw-label-2);
}




.mw-stage-quiet {
  margin: 0;
  font-size: 0.75rem;
  color: var(--mw-label-2);
}




.mw-stage-versions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
  min-height: 3.25rem;
  margin-top: auto;
  border-top: 1px solid var(--mw-line);
  font-size: 0.8125rem;
}




.mw-stage-version-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 2.25rem;
  height: 1.5rem;
  padding: 0 0.5rem;
  border-radius: var(--mw-r-2);
  background: var(--mw-surface);
  box-shadow: 0 0 0 1px var(--mw-line), var(--mw-elev-1);
  font-size: 0.75rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}




.mw-stage-versions b {
  font-weight: 600;
}




.mw-stage-badge {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  height: 1.375rem;
  padding: 0 0.5rem;
  border-radius: var(--mw-r-pill);
  box-shadow: inset 0 0 0 1px var(--mw-line-strong);
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--mw-warn);
}




.mw-stage-versions-end {
  margin-inline-start: auto;
}




@media (max-width: 64rem) {
  .mw-stage-top {
    grid-template-columns: minmax(0, 1fr);
  }

  /* Spec 3.2: the axis narrows to 9rem; a clipped stage name is restored by the row title. */
  .mw-stage-layout {
    grid-template-columns: 9rem minmax(0, 1fr);
  }

  .mw-stage-row,
  .mw-stage-axis-head,
  .mw-stage-axis-note,
  .mw-stage-axis-keys {
    padding-inline: 0.75rem;
  }

  .mw-stage-row {
    gap: 0.5rem;
  }

  .mw-stage-work {
    padding-inline: 1rem;
  }
}




/* Spec 3.2: at 48rem and below the axis folds into one wrapping chip row above the workbench. It
   stays visible: hiding it would hide where the stages are. */
@media (max-width: 48rem) {
  .mw-stage-layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .mw-stage-axis {
    flex-direction: row;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.75rem;
    border-right: 0;
    border-bottom: 1px solid var(--mw-line);
  }

  .mw-stage-axis-head {
    flex: none;
    height: auto;
    padding: 0;
  }

  .mw-stage-axis-head .mw-stage-num,
  .mw-stage-axis-note,
  .mw-stage-axis-keys {
    display: none;
  }

  .mw-stage-axis-list {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
    min-width: 0;
  }

  .mw-stage-row {
    width: auto;
    height: 1.75rem;
    padding: 0 0.625rem;
    gap: 0.375rem;
    border-radius: var(--mw-r-pill);
    box-shadow: inset 0 0 0 1px var(--mw-line);
  }

  .mw-stage-row[data-current="true"]::before {
    display: none;
  }

  .mw-stage-row[data-current="true"] {
    box-shadow: inset 0 0 0 1px var(--mw-line-strong);
  }

  .mw-stage-name {
    flex: none;
  }

  .mw-stage-total {
    min-width: 0;
  }

  .mw-stage-work {
    padding-inline: 0.75rem;
  }

  .mw-stage-work-hints {
    display: none;
  }
}




/* Touch-only devices have no keys to press: the accelerator hints would just be noise there. */
@media (hover: none) and (pointer: coarse) {
  .mw-key-hint,
  .mw-stage-work-hints,
  .mw-stage-axis-keys {
    display: none;
  }
}




@media (prefers-reduced-motion: reduce) {
  .mw-stage-row,
  .mw-stage-queue-row {
    transition: none;
  }
}




/* Desk v8 P2 inline accelerator hint (NN/g): sits beside its button, quieter and monospaced, never on top. */
.mw-key-hint {
  flex: none;
  font-family: var(--mw-mono);
  font-size: 0.6875rem;
  line-height: 1;
  color: var(--mw-label-3);
  white-space: nowrap;
  pointer-events: none;
}`
export const WORKBENCH_CSS_CHUNK = { id: "workbench", css: WORKBENCH_CSS } as const
