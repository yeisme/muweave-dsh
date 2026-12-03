export const SPATIAL_CSS = `

.mw-sc-edges {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
}

.mw-sc-edge {
  stroke: var(--mw-line-strong);
  stroke-width: 0.0625rem;
  fill: none;
  vector-effect: non-scaling-stroke;
}

.mw-sc-frame {
  position: absolute;
  border: 0.0625rem solid var(--mw-line);
  border-radius: var(--mw-r-xl);
  background: var(--mw-fill-1);
  pointer-events: none;
  left: var(--mw-sc-x);
  top: var(--mw-sc-y);
  width: var(--mw-sc-w);
  height: var(--mw-sc-h);
}

.mw-sc-frame-head {
  color: var(--mw-label-2);
  font-size: 0.75rem;
  padding: var(--mw-s-1) var(--mw-s-2);
  pointer-events: auto;
}

.mw-sc-note-body {
  padding: var(--mw-s-2);
  color: var(--mw-label);
  white-space: pre-wrap;
}


/* ---------- Spatial Reference Canvas & Hero Zoom Portal (v10) ---------- */

.mw-chip-focus {
  appearance: none;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  padding: 0;
  cursor: pointer;
}






.mw-sc-root {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
}






.mw-sc-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-2);
  padding: var(--mw-s-1) var(--mw-s-2);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line);
  background: var(--mw-card);
  box-shadow: var(--mw-elev-1);
}






.mw-sc-density-ctl,
.mw-sc-zoom-ctl {
  display: inline-flex;
  align-items: center;
  gap: var(--mw-s-1);
}






.mw-sc-slider {
  width: 6.5rem;
  accent-color: var(--mw-label);
  cursor: pointer;
}






.mw-sc-readout {
  min-width: 2.75rem;
  text-align: end;
  font-family: var(--mw-mono);
  font-size: 0.75rem;
  color: var(--mw-label-2);
  font-variant-numeric: tabular-nums;
}






.mw-sc-lod-pill {
  display: inline-flex;
  align-items: center;
  padding: 0.125rem var(--mw-s-2);
  border-radius: var(--mw-r-pill);
  border: 1px solid var(--mw-line-strong);
  background: var(--mw-fill-2);
  color: var(--mw-label-2);
  font-size: 0.75rem;
  font-weight: 500;
}






.mw-sc-extra-actions {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-1);
  margin-inline-start: auto;
}






.mw-sc-viewport {
  position: relative;
  flex: 1 1 auto;
  min-height: 28rem;
  width: 100%;
  overflow: hidden;
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line);
  background: var(--mw-fill-1);
  touch-action: none;
  user-select: none;
  cursor: grab;
}






.mw-sc-viewport[data-panning="true"],
.mw-sc-viewport[data-space-pan="true"] {
  cursor: grabbing;
}






.mw-sc-overview-canvas {
  display: block;
  width: 100%;
  height: 100%;
}






.mw-sc-world {
  position: absolute;
  inset: 0;
  transform-origin: 0 0;
  transform: translate3d(var(--mw-sc-pan-x), var(--mw-sc-pan-y), 0) scale(var(--mw-sc-zoom));
  will-change: transform;
}






.mw-sc-card {
  position: absolute;
  left: var(--mw-sc-x);
  top: var(--mw-sc-y);
  width: var(--mw-sc-w);
  height: var(--mw-sc-h);
  border-radius: var(--mw-sc-radius);
  background: var(--mw-card);
  box-shadow: inset 0 0 0 1px var(--mw-line);
  display: flex;
  flex-direction: column;
  cursor: pointer;
  transition: opacity var(--mw-dur-fast) var(--mw-ease), box-shadow var(--mw-dur-fast) var(--mw-ease);
}






.mw-sc-root[data-spatial-mosaic="true"] .mw-sc-card,
.mw-sc-root[data-spatial-mosaic="true"] .mw-sc-wf-card {
  box-shadow: none;
  border-radius: 0;
}






.mw-sc-card[data-hero-hidden="true"],
.mw-sc-wf-card[data-hero-hidden="true"] {
  opacity: 0;
  pointer-events: none;
}






.mw-sc-card[data-stacked="true"]::before,
.mw-sc-wf-card[data-stacked="true"]::before {
  content: "";
  position: absolute;
  inset: 0;
  transform: translate(var(--mw-sc-stack-off), var(--mw-sc-stack-off));
  border-radius: var(--mw-sc-radius);
  border: 1px solid var(--mw-line-strong);
  background: var(--mw-fill-2);
  z-index: -1;
  pointer-events: none;
}






.mw-sc-root[data-spatial-mosaic="true"] .mw-sc-card[data-stacked="true"]::before,
.mw-sc-root[data-spatial-mosaic="true"] .mw-sc-wf-card[data-stacked="true"]::before {
  opacity: 0;
}






.mw-sc-card[data-selected="true"]::after,
.mw-sc-wf-card[data-selected="true"]::after {
  content: "";
  position: absolute;
  inset: calc(-1 * var(--mw-sc-ring-off));
  border-radius: var(--mw-sc-ring-r);
  border: 2px solid var(--mw-label);
  pointer-events: none;
}






.mw-sc-root[data-spatial-mosaic="true"] .mw-sc-card[data-selected="true"]::after,
.mw-sc-root[data-spatial-mosaic="true"] .mw-sc-wf-card[data-selected="true"]::after {
  inset: 0;
  border-radius: 0;
}






.mw-sc-card[data-selected="true"],
.mw-sc-wf-card[data-selected="true"] {
  background: var(--mw-selected);
  box-shadow: var(--mw-elev-2);
}






.mw-sc-card-media,
.mw-sc-wf-media {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  width: 100%;
  overflow: hidden;
  border-radius: var(--mw-sc-radius);
  background: oklch(var(--mw-sc-tone-l) var(--mw-sc-tone-c) var(--mw-sc-tone-h));
}






.mw-sc-wf-media {
  aspect-ratio: var(--mw-sc-aspect);
}






.mw-sc-card-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  user-select: none;
  pointer-events: none;
}






.mw-sc-card-tone {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--mw-label-3);
}






.mw-sc-badge-dot {
  position: absolute;
  top: var(--mw-s-1);
  right: var(--mw-s-1);
  width: 0.5625rem;
  height: 0.5625rem;
  border-radius: var(--mw-r-pill);
  border: 1px solid var(--mw-card);
  background: var(--mw-neutral);
}






.mw-sc-badge-dot[data-tone="ok"] {
  background: var(--mw-ok);
}






.mw-sc-badge-dot[data-tone="warn"] {
  background: var(--mw-warn);
}






.mw-sc-badge-dot[data-tone="bad"] {
  background: var(--mw-bad);
}






.mw-sc-badge-dot[data-tone="info"] {
  background: var(--mw-info);
}






.mw-sc-stack-count {
  position: absolute;
  bottom: var(--mw-s-1);
  right: var(--mw-s-1);
  padding: 0 0.375rem;
  border-radius: var(--mw-r-pill);
  background: var(--mw-glass-solid);
  border: 1px solid var(--mw-line-strong);
  color: var(--mw-label);
  font-family: var(--mw-mono);
  font-size: 0.75rem;
  font-weight: 600;
}






.mw-sc-card-meta {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-1);
  padding: var(--mw-s-1) var(--mw-s-2);
  min-width: 0;
}






.mw-sc-card-title {
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--mw-label);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}






.mw-sc-waterfall {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 13.75rem), 1fr));
  gap: var(--mw-sc-gap);
  align-items: start;
  width: 100%;
  min-width: 0;
}






.mw-sc-waterfall[data-columns="2"] {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}






.mw-sc-waterfall[data-columns="4"] {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}






.mw-sc-wf-card {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  border-radius: var(--mw-sc-radius);
  background: var(--mw-card);
  box-shadow: inset 0 0 0 1px var(--mw-line);
  cursor: pointer;
  transition: opacity var(--mw-dur-fast) var(--mw-ease), box-shadow var(--mw-dur-fast) var(--mw-ease);
}






.mw-sc-marquee {
  position: absolute;
  left: var(--mw-sc-marquee-x);
  top: var(--mw-sc-marquee-y);
  width: var(--mw-sc-marquee-w);
  height: var(--mw-sc-marquee-h);
  border: 1px dashed var(--mw-label);
  background: var(--mw-fill-2);
  pointer-events: none;
  z-index: var(--mw-z-canvas);
}






.mw-sc-selection-bar,
.mw-sc-bind-dock {
  position: sticky;
  bottom: 5.5rem;
  z-index: var(--mw-z-hero);
  align-self: center;
  max-width: min(100%, 56rem);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-2);
  padding: var(--mw-s-2) var(--mw-s-3);
  border-radius: var(--mw-r-panel);
  border: 1px solid var(--mw-line-strong);
  background: var(--mw-glass-solid);
  box-shadow: var(--mw-elev-3);
}






.mw-sc-sel-count,
.mw-sc-dock-hint {
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--mw-label);
  white-space: nowrap;
}






.mw-sc-dock-slots {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-1);
}






.mw-sc-dock-slot {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.125rem;
  padding: var(--mw-s-1) var(--mw-s-2);
  border-radius: var(--mw-r-2);
  border: 1px dashed var(--mw-line-strong);
  background: var(--mw-card);
  color: var(--mw-label);
  font: inherit;
  font-size: 0.75rem;
  cursor: pointer;
  transition: background-color var(--mw-dur-fast) var(--mw-ease), border-color var(--mw-dur-fast) var(--mw-ease);
}






.mw-sc-dock-slot[data-drop-hover="true"],
.mw-sc-dock-slot:hover:not(:disabled) {
  border-style: solid;
  border-color: var(--mw-label);
  background: var(--mw-selected);
}






.mw-sc-dock-slot:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}






.mw-sc-dock-group {
  font-size: 0.75rem;
  color: var(--mw-label-3);
  font-weight: 500;
}






.mw-sc-dock-label {
  font-weight: 600;
}






.mw-sc-dock-sub {
  font-size: 0.75rem;
  color: var(--mw-label-2);
}






.mw-sc-bind-pop {
  position: relative;
}






.mw-sc-bind-menu {
  position: absolute;
  bottom: calc(100% + var(--mw-s-1));
  left: 0;
  z-index: var(--mw-z-modal);
  min-width: 13rem;
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  padding: var(--mw-s-1);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line-strong);
  background: var(--mw-card);
  box-shadow: var(--mw-elev-3);
}






.mw-sc-bind-menu-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--mw-s-2);
  padding: var(--mw-s-1) var(--mw-s-2);
  border: 0;
  border-radius: var(--mw-r-2);
  background: transparent;
  color: var(--mw-label);
  font: inherit;
  font-size: 0.75rem;
  text-align: start;
  cursor: pointer;
}






.mw-sc-bind-menu-item:hover:not(:disabled) {
  background: var(--mw-fill-2);
}






.mw-sc-bind-menu-item:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}






.mw-sc-drag-badge {
  position: fixed;
  left: var(--mw-sc-drag-x);
  top: var(--mw-sc-drag-y);
  transform: translate(0.75rem, 0.75rem);
  z-index: var(--mw-z-hero);
  pointer-events: none;
  padding: var(--mw-s-1) var(--mw-s-2);
  border-radius: var(--mw-r-pill);
  border: 1px solid var(--mw-line-strong);
  background: var(--mw-card);
  color: var(--mw-label);
  font-size: 0.75rem;
  font-weight: 600;
  box-shadow: var(--mw-elev-2);
}






.mw-sc-copy-feedback {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  padding: var(--mw-s-2) var(--mw-s-3);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line-strong);
  background: var(--mw-card);
  color: var(--mw-label);
  font-size: 0.8125rem;
  box-shadow: var(--mw-elev-2);
}






.mw-sc-copy-feedback[data-copy-kind="error"] {
  border-color: var(--mw-bad);
}






.mw-sc-copy-textarea {
  width: 100%;
  padding: var(--mw-s-2);
  border-radius: var(--mw-r-2);
  border: 1px solid var(--mw-line-strong);
  background: var(--mw-surface);
  color: var(--mw-label);
  font-family: var(--mw-mono);
  font-size: 0.75rem;
  resize: vertical;
}






/* Hero Zoom Portal (escapes all overflow:hidden / topbar / sidebar containers) */

.mw-hero-portal {
  position: fixed;
  inset: 0;
  z-index: var(--mw-z-overlay);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--mw-s-4);
}






.mw-hz-title {
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}






.mw-sc-card:focus-visible,
.mw-sc-wf-card:focus-visible,
.mw-sc-dock-slot:focus-visible,
.mw-sc-slider:focus-visible,
.mw-sc-bind-menu-item:focus-visible,
.mw-chip-focus:focus-visible,
.mw-hero-portal :is(button, a, input, textarea, [tabindex]):focus-visible {
  outline: 2px solid var(--mw-accent);
  outline-offset: 2px;
}






.mw-hero-portal[data-hero-phase="open"] .mw-hero-backdrop {
  opacity: 1;
}






@supports (backdrop-filter: blur(1rem)) {
  .mw-sc-selection-bar,
  .mw-sc-bind-dock,
  .mw-sc-bind-menu {
    background: var(--mw-glass);
    backdrop-filter: blur(1.25rem) saturate(1.6);
  }
  .mw-hero-backdrop {
    backdrop-filter: blur(0.75rem);
  }
}






@media (prefers-reduced-motion: reduce) {
  .mw-sc-card,
  .mw-sc-wf-card,
  .mw-sc-dock-slot,
  .mw-hero-backdrop,
  .mw-hero-stage {
    transition: none;
  }
}






@media (max-width: 56rem) {
  .mw-hero-body {
    grid-template-columns: minmax(0, 1fr);
    overflow: auto;
  }
  .mw-hero-detail-pane {
    border-inline-start: 0;
    border-top: 1px solid var(--mw-line);
  }
  .mw-sc-waterfall[data-columns="4"] {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}






.mw-sc-card[data-focus-highlight="true"],
.mw-sc-wf-card[data-focus-highlight="true"] {
  box-shadow: 0 0 0 2px var(--mw-label), var(--mw-elev-3);
}

.mw-hero-backdrop {
  position: absolute;
  inset: 0;
  background: color-mix(in oklab, var(--mw-label) 42%, transparent);
  opacity: 0;
  transition: opacity var(--mw-dur-base) var(--mw-ease-out);
}






.mw-hero-stage {
  position: relative;
  z-index: 1;
  width: min(88vw, 60rem);
  max-height: min(84vh, 45rem);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: var(--mw-hero-r);
  border: 1px solid var(--mw-line-strong);
  background: var(--mw-card);
  box-shadow: var(--mw-elev-4);
  transform: translate3d(var(--mw-hero-tx), var(--mw-hero-ty), 0) scale(var(--mw-hero-sx), var(--mw-hero-sy));
  transition: transform var(--mw-dur-base) var(--mw-ease-out), border-radius var(--mw-dur-base) var(--mw-ease-out);
}






.mw-hero-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--mw-s-2);
  padding: var(--mw-s-3) var(--mw-s-4);
  border-bottom: 1px solid var(--mw-line);
}






.mw-hero-title-wrap {
  display: flex;
  flex-direction: column;
  min-width: 0;
}






.mw-hero-body {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
  min-height: 0;
  flex: 1 1 auto;
  overflow: hidden;
}






.mw-hero-media-pane {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 18rem;
  padding: var(--mw-s-3);
  background: oklch(var(--mw-sc-tone-l) var(--mw-sc-tone-c) var(--mw-sc-tone-h));
  overflow: hidden;
}






.mw-hero-img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  border-radius: var(--mw-r-2);
}






.mw-hero-placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--mw-s-2);
  color: var(--mw-label-2);
  font-size: 0.8125rem;
}






.mw-hero-detail-pane {
  padding: var(--mw-s-4);
  overflow: auto;
  border-inline-start: 1px solid var(--mw-line);
  background: var(--mw-card);
}`
export const SPATIAL_CSS_CHUNK = { id: "spatial", css: SPATIAL_CSS } as const
