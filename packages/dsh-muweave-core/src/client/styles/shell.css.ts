export const SHELL_CSS = `

/* ---------- Shell ---------- */

.mw-dsh-root {
  display: flex;
  flex-direction: column;
  width: 100%;
  min-height: calc(100vh - 2rem);
  padding: var(--mw-s-4) var(--mw-s-6) 5.5rem var(--mw-s-6);
  padding-inline-start: calc(var(--mw-s-6) + var(--dsh-frame-leading-clearance, 0rem));
  gap: var(--mw-s-3);
  position: relative;
  isolation: isolate;
  outline: none;
  container-type: inline-size;
  container-name: mw-root;
}

.mw-stale-host-banner {
  flex-shrink: 0;
  padding: var(--mw-s-2) var(--mw-s-3);
  border: 1px solid var(--mw-line);
  border-radius: var(--mw-r-2);
  background: var(--mw-card);
  color: var(--mw-label);
  font-size: 0.8125rem;
}






.mw-dsh-topbar {
  display: flex;
  flex-shrink: 0;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mw-s-2) var(--mw-s-3);
  min-height: 2.5rem;
}






.mw-dsh-title-group {
  display: flex;
  flex-direction: column;
  min-width: 0;
}






.mw-dsh-title {
  margin: 0;
  font-size: 1.125rem;
  font-weight: 600;
  letter-spacing: -0.01em;
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}






.mw-dsh-subtitle {
  margin: 0;
  color: var(--mw-label-2);
  font-size: 0.75rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}






.mw-dsh-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: var(--mw-s-1);
  flex-shrink: 0;
  max-width: 100%;
  margin-inline-start: auto;
}






.mw-dsh-notice {
  display: flex;
  flex-shrink: 0;
  align-items: flex-start;
  gap: var(--mw-s-2);
  padding: var(--mw-s-2) var(--mw-s-3);
  border-radius: var(--mw-r-2);
  background: color-mix(in oklch, var(--mw-tone) 9%, transparent);
  color: var(--mw-label);
  font-size: 0.8125rem;
}






.mw-dsh-notice > .mw-dot {
  margin-top: 0.4375rem;
}






.mw-dsh-notice > p {
  margin: 0;
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}






.mw-dsh-workspace-grid {
  display: grid;
  gap: var(--mw-s-3);
  flex: 1;
  min-height: 26rem;
}






.mw-dsh-col {
  border: 1px solid var(--mw-line);
  border-radius: var(--mw-r-xl);
  padding: var(--mw-s-4);
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-3);
  overflow: auto;
  min-width: 0;
  background: var(--mw-card);
  box-shadow: var(--mw-elev-1);
}






.mw-dsh-col[data-muweave-pane="left"],
.mw-dsh-col[data-muweave-pane="inspector"] {
  background: var(--mw-card);
}






.mw-dsh-col[data-muweave-pane="stage"] {
  padding: 0;
  gap: 0;
  overflow: hidden;
  container-type: inline-size;
  /* Desk v3: the stage is the page, not a card inside it. Cards keep the elevation. */
  background: transparent;
  box-shadow: none;
  border-radius: 0;
}






.mw-dsh-stagebar {
  display: flex;
  align-items: center;
  gap: var(--mw-s-2);
  padding: var(--mw-s-3) var(--mw-s-3) var(--mw-s-2) var(--mw-s-4);
  min-height: 3.25rem;
  position: sticky;
  top: 0;
  z-index: var(--mw-z-stage);
  /* Transparent so the ambient page shows through: a filled bar reads as a seam across the canvas. */
  background: transparent;
}






.mw-dsh-stage-actions {
  display: flex;
  align-items: center;
  gap: var(--mw-s-1);
  margin-inline-start: auto;
  flex-shrink: 0;
}






.mw-dsh-pop {
  position: relative;
}






.mw-dsh-tablist {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  gap: var(--mw-s-4);
  padding: 0;
  margin-inline-end: auto;
  background: transparent;
  overflow-x: auto;
  scrollbar-width: none;
}






.mw-dsh-tablist::-webkit-scrollbar {
  display: none;
}






.mw-dsh-tab {
  position: relative;
  flex-shrink: 0;
  min-height: 2rem;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--mw-label-3);
  font: inherit;
  font-size: 0.8125rem;
  white-space: nowrap;
  transition: color var(--mw-dur-fast) var(--mw-ease);
}






.mw-dsh-tab::after {
  content: "";
  position: absolute;
  inset-inline: 0;
  bottom: -0.0625rem;
  height: 1px;
  background: transparent;
  transition: background-color var(--mw-dur-fast) var(--mw-ease);
}






.mw-dsh-tab:hover {
  color: var(--mw-label);
  background: transparent;
}






.mw-dsh-tab[aria-selected="true"] {
  color: var(--mw-label);
  font-weight: 600;
  background: transparent;
  box-shadow: none;
}






.mw-dsh-tab[aria-selected="true"]::after {
  background: var(--mw-label);
}






.mw-dsh-viewctl {
  display: flex;
  align-items: center;
  gap: var(--mw-s-2);
  flex-shrink: 0;
}






.mw-dsh-viewctl[data-popover="true"] {
  position: absolute;
  top: calc(100% + var(--mw-s-1));
  right: var(--mw-s-2);
  z-index: var(--mw-z-popover);
  flex-direction: column;
  align-items: stretch;
  padding: var(--mw-s-2);
  border: 0;
  border-radius: var(--mw-r-xl);
  background: var(--mw-card);
  box-shadow: var(--mw-elev-3);
}






@supports (backdrop-filter: blur(1rem)) {
  .mw-dsh-viewctl[data-popover="true"],
  .mw-room-menu {
    background: var(--mw-glass);
    backdrop-filter: blur(1.5rem) saturate(1.8);
  }
}






.mw-dsh-stage-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: var(--mw-s-2) var(--mw-s-5) var(--mw-s-6);
}






.mw-dsh-stage-scroll {
  flex: 1;
  min-height: 0;
  padding-bottom: 7.5rem;
  overflow: auto;
  display: flex;
  flex-direction: column;
}






.mw-dsh-stage-scroll > .mw-dsh-stage-body {
  flex: 1 0 auto;
  overflow: visible;
}






.mw-dsh-stage-split {
  display: grid;
  gap: var(--mw-s-3);
}






.mw-dsh-stage-split > * {
  min-width: 0;
}






.mw-dsh-stage-split[data-split="single"] {
  grid-template-columns: minmax(0, 1fr);
}






.mw-dsh-stage-split[data-split="horizontal"] {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}






/* When the second pane is a compare pane, give the working side more room: an even split squeezes
   the stage headline into three wrapped lines. */
.mw-dsh-stage-split[data-split="horizontal"]:has(> .mw-dsh-compare-pane) {
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
}






.mw-dsh-stage-split[data-split="vertical"] {
  grid-template-rows: auto auto;
}






.mw-dsh-compare-pane {
  border: 0;
  border-radius: var(--mw-r-xl);
  padding: var(--mw-s-3);
  background: var(--mw-fill-1);
}






.mw-dsh-stage-split[data-split="horizontal"] > .mw-dsh-compare-pane {
  position: sticky;
  top: 0;
  align-self: start;
}






.mw-dsh-compare-hint {
  display: flex;
  align-items: center;
  gap: var(--mw-s-2);
  margin-top: var(--mw-s-3);
  padding: var(--mw-s-3);
  border: 1px dashed var(--mw-line-strong);
  border-radius: var(--mw-r-2);
  color: var(--mw-label-2);
  font-size: 0.8125rem;
}






/* ---------- Controls ---------- */

.mw-dsh-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  min-height: 2rem;
  padding: 0 0.875rem;
  border-radius: var(--mw-r-2);
  border: 0;
  box-shadow: inset 0 0 0 1px var(--mw-line);
  background: var(--mw-card);
  color: var(--mw-label);
  font: inherit;
  font-size: 0.8125rem;
  font-weight: 500;
  white-space: nowrap;
  transition: background-color var(--mw-dur-fast) var(--mw-ease), box-shadow var(--mw-dur-fast) var(--mw-ease),
    color var(--mw-dur-fast) var(--mw-ease);
}






.mw-dsh-btn:hover:not(:disabled) {
  background: color-mix(in oklab, var(--mw-card) 92%, var(--mw-label));
  box-shadow: inset 0 0 0 1px var(--mw-line-strong);
}






.mw-dsh-btn:active:not(:disabled) {
  background: var(--mw-fill-3);
}






.mw-dsh-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}






.mw-dsh-btn[data-variant="primary"] {
  background: var(--mw-accent);
  box-shadow: none;
  color: var(--mw-on-accent);
}






.mw-dsh-btn[data-variant="primary"]:hover:not(:disabled) {
  background: var(--mw-accent-hover);
  box-shadow: var(--mw-elev-1);
}






.mw-dsh-btn[data-variant="ghost"] {
  background: transparent;
  box-shadow: none;
  color: var(--mw-label-2);
}






.mw-dsh-btn[data-variant="ghost"]:hover:not(:disabled) {
  background: var(--mw-fill-2);
  box-shadow: none;
  color: var(--mw-label);
}






.mw-dsh-btn[data-variant="quiet"] {
  background: var(--mw-glass-solid);
  box-shadow: inset 0 0 0 0.5px var(--mw-line-strong);
}






.mw-dsh-btn[data-variant="danger"] {
  color: color-mix(in oklch, var(--mw-bad) 80%, var(--mw-label));
}






.mw-dsh-btn[data-size="sm"] {
  min-height: 1.75rem;
  padding: 0 0.5rem;
  font-size: 0.75rem;
  gap: 0.25rem;
}






.mw-dsh-btn[data-icon="true"] {
  padding: 0;
  width: 2rem;
}






.mw-dsh-btn[data-icon="true"][data-size="sm"] {
  width: 1.75rem;
}






.mw-dsh-btn[aria-pressed="true"],
.mw-dsh-btn[data-active="true"] {
  background: var(--mw-selected);
  box-shadow: inset 0 0 0 1px var(--mw-line-strong);
  color: var(--mw-label);
  font-weight: 600;
}






.mw-seg {
  display: inline-flex;
  align-items: center;
  gap: 0.125rem;
  padding: 0.1875rem;
  border-radius: var(--mw-r-pill);
  background: var(--mw-fill-2);
}






.mw-seg > .mw-dsh-btn {
  min-height: 1.75rem;
  box-shadow: none;
  background: transparent;
  color: var(--mw-label-2);
  border-radius: var(--mw-r-pill);
}






.mw-seg > .mw-dsh-btn[data-icon="true"] {
  width: 1.75rem;
}






.mw-seg > .mw-dsh-btn:hover:not(:disabled) {
  background: var(--mw-fill-2);
  box-shadow: none;
  color: var(--mw-label);
}






.mw-seg > .mw-dsh-btn[aria-pressed="true"] {
  background: var(--mw-card);
  color: var(--mw-label);
  box-shadow: var(--mw-elev-1);
}






.mw-ic {
  width: 1rem;
  height: 1rem;
  flex-shrink: 0;
}






.mw-dsh-btn[data-size="sm"] .mw-ic {
  width: 0.875rem;
  height: 0.875rem;
}






.mw-dsh-root :is(button, a, input, select, textarea, [tabindex]):focus-visible,
.mw-dsh-float-root :is(button, a, input, select, textarea, [tabindex]):focus-visible,
.mw-dsh-companion :is(button, a, input, select, textarea, [tabindex]):focus-visible,
.mw-theater-companion :is(button, a, input, select, textarea, [tabindex]):focus-visible,
.mw-gen-drawer :is(button, a, input, select, textarea, audio, [tabindex]):focus-visible,
.mw-theater-header-action:focus-visible {
  outline: 2px solid var(--mw-accent);
  outline-offset: 2px;
}






.mw-dsh-root .mw-dsh-tab:focus-visible {
  outline-offset: -2px;
}






.mw-field {
  display: flex;
  flex-direction: column;
  gap: 0.3125rem;
  min-width: 0;
}






.mw-field > span:first-child {
  color: var(--mw-label-2);
  font-size: 0.75rem;
  font-weight: 500;
}






.mw-input {
  width: 100%;
  min-height: 2.125rem;
  padding: 0 0.75rem;
  border-radius: var(--mw-r-3);
  border: 1px solid var(--mw-line);
  background: var(--mw-surface);
  color: var(--mw-label);
  font: inherit;
  font-size: 0.8125rem;
  transition: border-color var(--mw-dur-fast) var(--mw-ease);
}






.mw-input:hover {
  border-color: var(--mw-line-strong);
}






.mw-input:focus {
  border-color: var(--mw-accent);
}






.mw-form-grid {
  display: grid;
  gap: var(--mw-s-3);
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
}






/* ---------- Content ---------- */

.mw-stack {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-3);
  min-width: 0;
}






.mw-stack[data-gap="sm"] {
  gap: var(--mw-s-2);
}






.mw-stack[data-gap="xs"] {
  gap: var(--mw-s-1);
}






.mw-stack[data-gap="lg"] {
  gap: var(--mw-s-5);
}






.mw-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--mw-s-2);
  min-width: 0;
}






.mw-row[data-gap="xs"] {
  gap: var(--mw-s-1);
}






.mw-spread {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--mw-s-2);
  min-width: 0;
}






:is(ul, ol).mw-stack,
:is(ul, ol).mw-row {
  margin: 0;
  padding: 0;
  list-style: none;
}






.mw-dsh-card > p,
.mw-dsh-card p {
  margin: 0;
}






.mw-card-hit {
  appearance: none;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: start;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}






.mw-card-hit:focus-visible {
  outline: 2px solid var(--mw-accent);
  outline-offset: 2px;
  border-radius: var(--mw-r-1);
}






.mw-spacer {
  flex: 1;
}






.mw-split-2 {
  display: grid;
  gap: var(--mw-s-3);
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
}






.mw-grid-auto {
  display: grid;
  gap: var(--mw-s-3);
  grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--mw-card-min)), 1fr));
}






.mw-section-head {
  display: flex;
  align-items: center;
  gap: var(--mw-s-2);
  min-width: 0;
}






.mw-section-head > h3 {
  margin: 0;
  font-family: var(--mw-serif);
  font-size: 1rem;
  font-weight: 600;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}






.mw-section-head > .mw-meta {
  color: var(--mw-label-3);
  font-size: 0.75rem;
  white-space: nowrap;
}






.mw-section-head > .mw-section-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: var(--mw-s-1);
}






.mw-eyebrow {
  margin: 0;
  color: var(--mw-label-3);
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.02em;
}






.mw-dsh-card {
  border: 1px solid var(--mw-line);
  border-radius: var(--mw-r-xl);
  padding: var(--mw-s-3) var(--mw-s-4);
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  min-width: 0;
  background: var(--mw-card);
  box-shadow: var(--mw-elev-1);
  transition: box-shadow var(--mw-dur-base) var(--mw-ease-out), background-color var(--mw-dur-fast) var(--mw-ease),
    transform var(--mw-dur-base) var(--mw-ease-out);
}






.mw-dsh-card[data-flat="true"] {
  border-color: transparent;
  background: var(--mw-fill-1);
  box-shadow: none;
}






.mw-dsh-card[aria-selected="true"],
.mw-dsh-card[data-selected="true"] {
  background: var(--mw-card);
  box-shadow: var(--mw-elev-2), inset 0 0 0 1px var(--mw-line-strong);
}






.mw-dsh-card[data-selected="true"] .mw-title {
  font-weight: 600;
}






.mw-dsh-root a {
  color: var(--mw-accent);
}






.mw-dsh-root a:hover {
  color: var(--mw-accent-hover);
}






.mw-title {
  font-weight: 500;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}






.mw-clamp-2 {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}






.mw-dsh-muted {
  margin: 0;
  color: var(--mw-label-2);
  font-size: 0.75rem;
}






.mw-chip[data-mono="true"] {
  font-family: var(--mw-mono);
  font-weight: 400;
}






.mw-kbd {
  display: inline-flex;
  align-items: center;
  min-height: 1.25rem;
  padding: 0 0.3125rem;
  border-radius: var(--mw-r-1);
  border: 1px solid var(--mw-line);
  font-family: var(--mw-mono);
  font-size: 0.75rem;
  color: var(--mw-label-2);
  white-space: nowrap;
}






.mw-dot {
  display: inline-block;
  width: 0.4375rem;
  height: 0.4375rem;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--mw-tone);
}






.mw-status {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  min-height: 1.375rem;
  padding: 0 0.5rem;
  border-radius: var(--mw-r-pill);
  background: color-mix(in oklch, var(--mw-tone) 14%, transparent);
  color: var(--mw-label);
  font-size: 0.75rem;
  font-weight: 500;
  white-space: nowrap;
}






[data-tone="ok"] { --mw-tone: var(--mw-ok); }





[data-tone="warn"] { --mw-tone: var(--mw-warn); }





[data-tone="bad"] { --mw-tone: var(--mw-bad); }





[data-tone="info"] { --mw-tone: var(--mw-info); }





[data-tone="neutral"] { --mw-tone: var(--mw-neutral); }






.mw-callout {
  margin: 0;
  display: flex;
  align-items: flex-start;
  gap: var(--mw-s-2);
  padding: var(--mw-s-2) var(--mw-s-3);
  border-radius: var(--mw-r-3);
  background: color-mix(in oklch, var(--mw-tone) 10%, transparent);
  border: 0;
  font-size: 0.8125rem;
  overflow-wrap: anywhere;
}






.mw-dsh-code {
  font-family: var(--mw-mono);
  font-size: 0.75rem;
  overflow-wrap: anywhere;
}






.mw-pre {
  margin: 0;
  padding: var(--mw-s-3);
  border-radius: var(--mw-r-3);
  background: var(--mw-fill-2);
  font-family: var(--mw-mono);
  font-size: 0.75rem;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  overflow: auto;
  max-height: 18rem;
}






.mw-dl {
  margin: 0;
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: var(--mw-s-1) var(--mw-s-3);
  font-size: 0.8125rem;
}






.mw-dl > dt {
  color: var(--mw-label-3);
  font-size: 0.75rem;
  line-height: 1.6;
}






.mw-dl > dd {
  margin: 0;
  min-width: 0;
  overflow-wrap: anywhere;
}






.mw-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--mw-s-2);
  padding: var(--mw-s-6) var(--mw-s-4);
  border: 0;
  border-radius: var(--mw-r-xl);
  background: var(--mw-fill-1);
  color: var(--mw-label-2);
  text-align: center;
  font-family: var(--mw-serif);
  font-size: 0.9375rem;
}






.mw-empty > .mw-ic {
  width: 1.5rem;
  height: 1.5rem;
  color: var(--mw-label-3);
}






.mw-empty > p {
  margin: 0;
  max-width: 28rem;
}






.mw-skeleton {
  border-radius: var(--mw-r-2);
  background: var(--mw-fill-2);
  min-height: 4.5rem;
}






.mw-meter {
  position: relative;
  height: 0.375rem;
  border-radius: var(--mw-r-pill);
  background: var(--mw-fill-3);
  overflow: hidden;
}






.mw-meter::after {
  content: '';
  position: absolute;
  inset: 0 auto 0 0;
  width: var(--mw-bar);
  border-radius: inherit;
  background: var(--mw-tone);
}






.mw-table-wrap {
  overflow: auto;
  border: 0;
  border-radius: var(--mw-r-xl);
  background: var(--mw-card);
  box-shadow: var(--mw-elev-1);
  max-height: 32rem;
}






.mw-table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 0.8125rem;
}






.mw-table th {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--mw-card);
  box-shadow: inset 0 -1px 0 var(--mw-line);
  color: var(--mw-label-2);
  font-size: 0.75rem;
  font-weight: 500;
  text-align: left;
  white-space: nowrap;
}






.mw-table th,
.mw-table td {
  padding: var(--mw-s-2) var(--mw-s-3);
  vertical-align: middle;
}






.mw-table tbody tr + tr td {
  border-top: 1px solid var(--mw-line);
}






.mw-table tbody tr:hover td {
  background: var(--mw-fill-1);
}






.mw-table td[data-num="true"],
.mw-table th[data-num="true"] {
  text-align: right;
  font-variant-numeric: tabular-nums;
}






.mw-nav {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
}






.mw-nav-item {
  display: flex;
  align-items: center;
  gap: var(--mw-s-2);
  width: 100%;
  min-height: 2rem;
  padding: 0 var(--mw-s-2);
  border: 0;
  border-radius: var(--mw-r-pill);
  background: transparent;
  color: var(--mw-label-2);
  font: inherit;
  font-size: 0.8125rem;
  text-align: left;
}






.mw-nav-item:hover {
  background: var(--mw-fill-2);
  color: var(--mw-label);
}






.mw-nav-item[aria-pressed="true"],
.mw-nav-item[aria-current="true"] {
  background: var(--mw-selected);
  color: var(--mw-label);
  font-weight: 600;
}






.mw-divider {
  width: 100%;
  height: 1px;
  margin: var(--mw-s-1) 0;
  border: 0;
  background: var(--mw-line);
}






/* ---------- Tri-Surface & UX v5: Shortcuts Modal, Room Badges, Quick Chips, Filmstrip, Kit MCP ---------- */

.mw-shortcuts-modal {
  position: fixed;
  inset: 0;
  z-index: var(--mw-z-modal);
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  min-height: 0;
  padding: var(--mw-s-4);
  container-type: normal;
}






.mw-shortcuts-scrim {
  position: absolute;
  inset: 0;
  background: color-mix(in oklab, var(--mw-label) 28%, transparent);
}






.mw-shortcuts-panel {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-3);
  width: min(44rem, 100%);
  max-height: min(82vh, 42rem);
  overflow: auto;
  padding: var(--mw-s-4);
  border-radius: var(--mw-r-panel);
  border: 1px solid var(--mw-line-strong);
  background: var(--mw-card);
  color: var(--mw-label);
  box-shadow: var(--mw-elev-4);
}






.mw-shortcuts-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--mw-s-3);
}






.mw-shortcuts-group {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  padding: var(--mw-s-3);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line);
  background: var(--mw-fill-1);
}






.mw-shortcuts-list {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-1);
  margin: 0;
}






.mw-shortcuts-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--mw-s-2);
  font-size: 0.75rem;
}






.mw-shortcuts-row > dd {
  margin: 0;
  color: var(--mw-label-2);
  text-align: end;
}






.mw-shortcuts-keys {
  display: inline-flex;
  align-items: center;
  gap: var(--mw-s-1);
  flex-shrink: 0;
}






.mw-shortcuts-keys kbd {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1.5rem;
  min-height: 1.375rem;
  padding: 0 0.375rem;
  border-radius: var(--mw-r-1);
  border: 1px solid var(--mw-line-strong);
  background: var(--mw-surface);
  color: var(--mw-label);
  font-family: var(--mw-mono);
  font-size: 0.75rem;
  line-height: 1;
}






.mw-room-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1.125rem;
  height: 1.125rem;
  padding: 0 0.3125rem;
  margin-inline-start: 0.25rem;
  border-radius: var(--mw-r-pill);
  background: color-mix(in oklch, var(--mw-info) 20%, transparent);
  color: var(--mw-label);
  font-family: var(--mw-mono);
  font-size: 0.75rem;
  font-weight: 600;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}






.mw-room-badge[data-tone="warn"] {
  background: color-mix(in oklch, var(--mw-warn) 28%, transparent);
}






.mw-room-badge[data-tone="bad"] {
  background: color-mix(in oklch, var(--mw-bad) 24%, transparent);
}






@media (max-width: 48rem) {
  .mw-shortcuts-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}






@media (max-width: 30rem) {
  .mw-shortcuts-panel {
    padding: var(--mw-s-3);
  }
  .kit-mcp-card {
    padding: var(--mw-s-3);
  }
}





/* ---------- Editorial v2: ambient, hero, collage, cards ---------- */

/* Compact drama building blocks remain shared by theater and room views. */
.mw-progress-line dl {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mw-s-1) var(--mw-s-4);
  margin: 0;
}





.mw-progress-item { display: flex; align-items: baseline; gap: 0.375rem; }





.mw-progress-item dt { color: var(--mw-label-2); font-size: 0.75rem; }





.mw-progress-item dd { margin: 0; font-family: var(--mw-latin-serif); font-size: 1.25rem; font-style: italic; font-weight: 500; font-variant-numeric: tabular-nums; }





.mw-shot-strip { display: grid; grid-template-columns: repeat(auto-fill, minmax(6.5rem, 1fr)); gap: var(--mw-s-2); margin: 0; padding: 0; list-style: none; }





.mw-shot { display: flex; flex-direction: column; gap: 0.125rem; min-width: 0; }





.mw-shot-frame { display: flex; align-items: flex-end; justify-content: flex-start; aspect-ratio: 16 / 9; padding: 0.25rem 0.375rem; border: 0; border-radius: var(--mw-r-3); background: var(--mw-fill-2); color: var(--mw-label-2); font-family: var(--mw-latin-serif); font-style: italic; font-size: 0.875rem; }





.mw-shot-ref { font-family: var(--mw-mono); font-size: 0.75rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }





.mw-shot-dur { color: var(--mw-label-3); font-size: 0.6875rem; font-variant-numeric: tabular-nums; }





.mw-readiness { display: inline-flex; align-items: center; gap: 0.25rem; }





.mw-readiness-count { margin-inline-start: 0.25rem; color: var(--mw-label-2); font-size: 0.75rem; font-variant-numeric: tabular-nums; }





.mw-scene-mini { display: flex; flex-direction: column; gap: 0.125rem; padding: var(--mw-s-3) var(--mw-s-4); border: 0; border-radius: var(--mw-r-xl); background: var(--mw-card); box-shadow: var(--mw-elev-1); min-width: 0; }






.mw-ambient {
  position: absolute;
  inset: 0;
  z-index: -1;
  overflow: hidden;
  pointer-events: none;
}






.mw-ambient > i {
  position: absolute;
  width: 42rem;
  height: 42rem;
  border-radius: 50%;
  filter: blur(4rem);
  opacity: 0.55;
  animation: mw-drift var(--mw-dur-base) var(--mw-ease) infinite alternate;
}






.mw-ambient > i:nth-child(1) {
  top: -16rem;
  left: -10rem;
  background: radial-gradient(circle, color-mix(in oklab, var(--mw-blob-1) 70%, var(--mw-surface)), transparent 68%);
}






.mw-ambient > i:nth-child(2) {
  top: -12rem;
  right: -14rem;
  background: radial-gradient(circle, color-mix(in oklab, var(--mw-blob-2) 70%, var(--mw-surface)), transparent 68%);
  animation-delay: calc(var(--mw-dur-slow) * -0.33);
}






.mw-ambient > i:nth-child(3) {
  top: 18rem;
  left: 30%;
  background: radial-gradient(circle, color-mix(in oklab, var(--mw-blob-3) 70%, var(--mw-surface)), transparent 68%);
  animation-delay: calc(var(--mw-dur-slow) * -0.66);
}






body[data-ds-dark-theme] .mw-ambient > i {
  opacity: 0.18;
}






.mw-chip-focus:hover {
  text-decoration: underline;
}






.mw-dsh-root[data-immersive-canvas="true"] {
  height: calc(100vh - 1rem);
  min-height: 32rem;
  padding-top: var(--mw-s-2);
  padding-bottom: 4.5rem;
  gap: var(--mw-s-2);
}






.mw-dsh-root[data-immersive-canvas="true"] .mw-dsh-workspace-grid {
  min-height: 0;
  overflow: hidden;
}






.mw-dsh-root[data-immersive-canvas="true"] .mw-dsh-stage-scroll {
  padding-bottom: 0;
  overflow: hidden;
}






.mw-dsh-root[data-immersive-canvas="true"] .mw-dsh-stagebar {
  min-height: 2.5rem;
  padding: var(--mw-s-1) var(--mw-s-3);
}






.mw-dsh-root[data-immersive-canvas="true"] .mw-dsh-stage-body {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  overflow: hidden;
  padding: 0 var(--mw-s-3) var(--mw-s-2);
}






.mw-dsh-root[data-immersive-canvas="true"] .mw-dsh-stage-split,
.mw-dsh-root[data-immersive-canvas="true"] .mw-dsh-stage-split > div {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
}






.mw-session-studio-view {
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
}






.mw-session-studio-view .mw-dsh-root {
  min-height: 100%;
  padding-bottom: var(--mw-s-6);
}`
export const SHELL_CSS_CHUNK = { id: "shell", css: SHELL_CSS } as const
