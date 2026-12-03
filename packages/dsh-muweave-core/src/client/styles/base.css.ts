export const BASE_CSS = `

.mw-dsh-root *,
.mw-dsh-float-root *,
.mw-dsh-companion * {
  box-sizing: border-box;
}


@keyframes mw-drift {
  from { transform: translate3d(0, 0, 0) scale(1); }
  to { transform: translate3d(3rem, 2rem, 0) scale(1.08); }
}


.mw-hero {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--mw-s-4) var(--mw-s-6);
  padding: var(--mw-s-4) var(--mw-s-5) var(--mw-s-3);
  animation: mw-rise var(--mw-dur-base) var(--mw-ease-out);
}


.mw-hero-main {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-3);
  min-width: 0;
}


.mw-hero-eyebrow {
  margin: 0;
  color: var(--mw-label-2);
  font-family: var(--mw-latin-serif);
  font-size: 0.875rem;
  font-style: italic;
}


.mw-hero-title {
  margin: 0;
  font-family: var(--mw-serif);
  font-size: clamp(1.625rem, 3.4cqi, 2.5rem);
  font-weight: 600;
  line-height: 1.25;
  letter-spacing: -0.01em;
  overflow-wrap: anywhere;
}


.mw-hero-lede {
  margin: 0;
  max-width: 40rem;
  color: var(--mw-label-2);
  font-family: var(--mw-serif);
  font-size: 1rem;
  line-height: 1.8;
}


.mw-hero-lede .mw-inline-thumb {
  display: inline-block;
  width: 2.75rem;
  height: 1.75rem;
  margin: 0 0.25rem;
  vertical-align: -0.375rem;
  border-radius: var(--mw-r-pill);
  object-fit: cover;
  box-shadow: var(--mw-elev-1);
}


.mw-hero-stats {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-2) var(--mw-s-5);
  margin: 0;
  padding: 0;
  list-style: none;
}


.mw-hero-stat {
  display: inline-flex;
  align-items: baseline;
  gap: 0.375rem;
  color: var(--mw-label-2);
  font-size: 0.8125rem;
}


.mw-hero-stat > .mw-ic {
  align-self: center;
  color: var(--mw-label-3);
}


.mw-hero-stat > b {
  color: var(--mw-label);
  font-family: var(--mw-latin-serif);
  font-size: 1.25rem;
  font-style: italic;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}


.mw-hero-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-2);
}


.mw-hero-actions .mw-dsh-btn {
  min-height: 2.25rem;
  padding: 0 1rem;
}


.mw-collage {
  position: relative;
  width: 15rem;
  height: 11.5rem;
  flex-shrink: 0;
}


.mw-collage-tile {
  position: absolute;
  width: 8.5rem;
  aspect-ratio: 3 / 4;
  margin: 0;
  padding: 0.375rem;
  border-radius: var(--mw-r-xl);
  background: var(--mw-card);
  box-shadow: var(--mw-elev-2);
  overflow: hidden;
  transition: transform var(--mw-dur-base) var(--mw-ease-out);
}


.mw-collage-tile > img {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: var(--mw-r-3);
  object-fit: cover;
}


.mw-collage-tile:nth-child(1) { left: 0; top: 1.25rem; transform: rotate(-6deg); z-index: 1; }

.mw-collage-tile:nth-child(2) { left: 3.25rem; top: 0; transform: rotate(2deg); z-index: 2; }

.mw-collage-tile:nth-child(3) { left: 6.5rem; top: 1.75rem; transform: rotate(7deg); z-index: 3; }

.mw-collage[data-count="1"] .mw-collage-tile { left: 3.25rem; top: 0.5rem; transform: rotate(-3deg); }

.mw-collage[data-count="2"] .mw-collage-tile:nth-child(2) { left: 5.5rem; top: 0.75rem; transform: rotate(5deg); }

.mw-collage:hover .mw-collage-tile:nth-child(1) { transform: rotate(-9deg) translateX(-0.5rem); }

.mw-collage:hover .mw-collage-tile:nth-child(3) { transform: rotate(10deg) translateX(0.5rem); }


.mw-poster {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  width: 100%;
  height: 100%;
  padding: var(--mw-s-3);
  border-radius: var(--mw-r-3);
  background: linear-gradient(160deg, var(--mw-fill-1), var(--mw-fill-3));
  color: var(--mw-label);
  overflow: hidden;
}


.mw-poster > b {
  font-family: var(--mw-serif);
  font-size: 1.125rem;
  font-weight: 600;
  line-height: 1.3;
  overflow-wrap: anywhere;
}


.mw-poster > span {
  color: var(--mw-label-2);
  font-family: var(--mw-latin-serif);
  font-size: 0.875rem;
  font-style: italic;
}


@container (max-width: 40rem) {
  .mw-hero {
    grid-template-columns: minmax(0, 1fr);
    padding-inline: var(--mw-s-3);
  }
  .mw-hero .mw-collage {
    display: none;
  }
}


.mw-masonry {
  columns: var(--mw-card-min) 4;
  column-gap: var(--mw-s-3);
}


.mw-masonry > * {
  break-inside: avoid;
  margin-bottom: var(--mw-s-3);
}


/* Entrance motion belongs to the column container, never to an individual card: a CSS animation
   owns the transform channel while it runs, which would silently cancel the pointer tilt. */
.mw-masonry {
  animation: mw-fade-in var(--mw-dur-base) var(--mw-ease-out) both;
}


.mw-media-card {
  position: relative;
  padding: 0;
  gap: 0;
  overflow: hidden;
}


.mw-media-card-media {
  position: relative;
  display: flex;
  margin: 0.375rem 0.375rem 0;
  aspect-ratio: var(--mw-media-ratio, 4 / 3);
  border-radius: var(--mw-r-3);
  background: var(--mw-fill-2);
  overflow: hidden;
}


.mw-media-card-media > img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.6s var(--mw-ease-out);
}


.mw-media-card:hover .mw-media-card-media > img {
  transform: scale(1.03);
}


.mw-media-card-media > .mw-poster,
.mw-media-card-media > .ek-thumb {
  flex: 1;
  max-height: none;
  aspect-ratio: auto;
  border-radius: 0;
}


.mw-media-card-media > .ek-thumb > img {
  object-fit: cover;
}


.mw-media-card-actions {
  position: absolute;
  top: 0.875rem;
  right: 0.875rem;
  z-index: 2;
  display: flex;
  gap: 0.25rem;
  opacity: 0;
  transform: translateY(-0.25rem);
  transition: opacity var(--mw-dur-fast) var(--mw-ease), transform var(--mw-dur-fast) var(--mw-ease-out);
}


.mw-media-card:hover .mw-media-card-actions,
.mw-media-card:focus-within .mw-media-card-actions {
  opacity: 1;
  transform: none;
}


@media (hover: none) {
  .mw-media-card-actions {
    opacity: 1;
    transform: none;
  }
}


.mw-media-card-actions > .mw-dsh-btn {
  width: 2rem;
  min-height: 2rem;
  padding: 0;
  border-radius: 50%;
  background: var(--mw-glass-solid);
  box-shadow: inset 0 0 0 0.5px var(--mw-line-strong), var(--mw-elev-1);
}


.mw-media-card-body {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  padding: var(--mw-s-3) var(--mw-s-4) var(--mw-s-4);
  min-width: 0;
}


.mw-media-card-title {
  margin: 0;
  font-size: 0.9375rem;
  font-weight: 600;
  line-height: 1.4;
  overflow-wrap: anywhere;
}


.mw-media-card-meta {
  margin: 0;
  color: var(--mw-label-2);
  font-size: 0.75rem;
}


.mw-num {
  font-family: var(--mw-font);
  font-style: normal;
  font-variant-numeric: tabular-nums;
}


.mw-quote-card {
  margin: 0;
  font-family: var(--mw-serif);
  font-size: 1.0625rem;
  line-height: 1.75;
}


.mw-quote-card blockquote {
  margin: 0;
}


.mw-quote-card::before {
  content: '\\201C';
  display: block;
  height: 1.5rem;
  color: var(--mw-label-3);
  font-family: var(--mw-latin-serif);
  font-size: 2.5rem;
  line-height: 1;
}


/* Emphasis card: a full-bleed blue slab is too loud for macOS. Keep the surface quiet and use
   the system blue only on the hairline, the eyebrow and the primary action. */
.mw-dsh-card[data-ink="true"] {
  background: var(--mw-card);
  color: var(--mw-label);
  box-shadow: var(--mw-elev-1), inset 0 0 0 1px color-mix(in oklab, var(--mw-accent) 55%, transparent);
}


.mw-dsh-card[data-ink="true"] :is(.mw-dsh-muted, .mw-media-card-meta) {
  color: var(--mw-label-2);
}


.mw-dsh-card[data-ink="true"] .mw-eyebrow {
  color: var(--mw-accent);
}


.mw-dsh-card[data-ink="true"] .mw-dsh-btn {
  background: var(--mw-accent);
  color: var(--mw-on-accent);
  box-shadow: none;
}


.mw-card-title {
  margin: 0;
  font-family: var(--mw-serif);
  font-size: 1.0625rem;
  font-weight: 600;
  line-height: 1.4;
  overflow-wrap: anywhere;
}


.mw-board {
  display: grid;
  gap: var(--mw-s-3);
  grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--mw-card-min)), 1fr));
  margin: 0;
  padding: 0;
  list-style: none;
}


.mw-board .mw-poster {
  align-items: flex-start;
}


.mw-board .mw-poster > b {
  font-family: var(--mw-latin-serif);
  font-size: 2rem;
  font-style: italic;
  font-weight: 400;
  color: var(--mw-label-2);
}


.mw-read {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-4);
  padding: var(--mw-s-5) var(--mw-s-5) var(--mw-s-6);
  font-family: var(--mw-serif);
  font-size: 1rem;
  line-height: 1.9;
}


.mw-read h4 {
  margin: 0 0 var(--mw-s-1);
  font-family: var(--mw-serif);
  font-size: 1.125rem;
  font-weight: 600;
}


.mw-read p {
  margin: 0;
}


.mw-read .mw-read-beat {
  color: var(--mw-label-2);
  font-family: var(--mw-font);
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.04em;
}


.dr-axes {
  margin: var(--mw-s-2) 0 0;
  padding: 0;
  list-style: none;
  font-size: 0.8125rem;
}


/* ---------- Motion ---------- */

@keyframes mw-fade-in {
  from { opacity: 0; transform: translateY(0.25rem); }
  to { opacity: 1; transform: none; }
}


@keyframes mw-rise {
  from { opacity: 0; transform: translateY(0.5rem); }
  to { opacity: 1; transform: none; }
}


@keyframes mw-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.45; }
}


.mw-dsh-root .mw-dsh-stage-split,
.mw-dsh-root .mw-dsh-notice,
.mw-dsh-root .mw-dsh-viewctl[data-popover="true"] {
  animation: mw-fade-in var(--mw-dur-base) var(--mw-ease);
}


.mw-dsh-root .mw-skeleton,
.mw-dsh-root .mw-dot[data-live="true"] {
  animation: mw-pulse 1.4s ease-in-out infinite;
}


@media (prefers-reduced-motion: reduce) {
  .mw-dsh-root *,
  .mw-dsh-float-root *,
  .mw-dsh-companion *,
  .mw-theater-companion *,
  .mw-ambient > i {
    animation: none !important;
    transition: none !important;
  }
}


/* ---------- Narrow ---------- */

@media (max-width: 56.25rem) {
  .mw-dsh-root {
    padding: var(--mw-s-3) var(--mw-s-3) 5.5rem var(--mw-s-3);
    padding-inline-start: calc(var(--mw-s-3) + var(--dsh-frame-leading-clearance, 0rem));
  }
  .mw-dsh-stage-split[data-split="horizontal"] {
    grid-template-columns: minmax(0, 1fr);
  }
  .mw-dsh-stage-body {
    padding: var(--mw-s-3);
  }
}


@container (max-width: 36rem) {
  .mw-dsh-stage-split[data-split="horizontal"] {
    grid-template-columns: minmax(0, 1fr);
  }
}

/* ---------- Generation desk ---------- */

.mw-gen-badge {
  display: inline-grid;
  place-items: center;
  min-width: 1.125rem;
  height: 1.125rem;
  padding: 0 0.3125rem;
  border-radius: var(--mw-r-pill);
  background: var(--mw-accent);
  color: var(--mw-on-accent);
  font-size: 0.6875rem;
  font-variant-numeric: tabular-nums;
}


.mw-gen-drawer {
  position: fixed;
  inset-block: 0;
  inset-inline-end: 0;
  z-index: var(--mw-z-agent);
  width: min(26rem, 100vw);
  overflow-y: auto;
  padding: var(--mw-s-4);
  border-start-start-radius: var(--mw-r-panel);
  border-end-start-radius: var(--mw-r-panel);
  background: var(--mw-glass-solid);
  box-shadow: var(--mw-elev-3), inset 0 0 0 0.5px var(--mw-line-strong);
  animation: mw-rise var(--mw-dur-base) var(--mw-ease-out) both;
}


@supports (backdrop-filter: blur(1rem)) {
  .mw-gen-drawer {
    background: var(--mw-glass);
    backdrop-filter: blur(1.25rem);
  }
}


.mw-gen-drawer *,
.mw-gen-drawer *::before,
.mw-gen-drawer *::after {
  box-sizing: border-box;
}


.mw-gen-body {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-3);
}


.mw-gen-caps,
.mw-gen-slots,
.mw-gen-plan {
  display: grid;
  gap: var(--mw-s-2);
  margin: 0;
  padding: 0;
  list-style: none;
}


.mw-gen-plan {
  gap: 0.125rem;
  color: var(--mw-label-2);
  font-size: 0.8125rem;
}


.mw-gen-cap {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.25rem;
  width: 100%;
  padding: var(--mw-s-3);
  border: 0;
  border-radius: var(--mw-r-3);
  box-shadow: inset 0 0 0 1px var(--mw-line);
  background: var(--mw-card);
  color: var(--mw-label);
  font: inherit;
  text-align: start;
}


.mw-gen-cap:hover:not(:disabled) {
  box-shadow: inset 0 0 0 1px var(--mw-line-strong);
}


.mw-gen-cap[aria-pressed="true"] {
  background: var(--mw-selected);
  box-shadow: inset 0 0 0 1px var(--mw-line-strong);
}


.mw-gen-cap:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}


.mw-gen-slots {
  grid-template-columns: repeat(auto-fill, minmax(7rem, 1fr));
}


.mw-gen-slot {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  padding: var(--mw-s-2);
  border-radius: var(--mw-r-3);
  background: var(--mw-fill-1);
  box-shadow: inset 0 0 0 1px var(--mw-line);
}


.mw-gen-slot[data-status="failed"] {
  box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--mw-bad) 40%, transparent);
}


.mw-gen-slot-body {
  display: grid;
  place-items: center;
  min-height: 3.5rem;
}


.mw-gen-slot audio {
  width: 100%;
  min-width: 0;
}


.mw-gen-slot .ek-thumb img {
  width: 100%;
  border-radius: var(--mw-r-2);
}


.mw-gen-approval {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-3);
  padding: var(--mw-s-3);
  border-radius: var(--mw-r-3);
  background: var(--mw-fill-1);
  box-shadow: inset 0 0 0 1px var(--mw-line-strong);
}


.mw-gen-check {
  display: flex;
  align-items: center;
  gap: var(--mw-s-2);
}


.mw-gen-drawer textarea.mw-input {
  min-height: 5rem;
  padding-block: var(--mw-s-2);
  resize: vertical;
}


/* Shot media shared by Canvas flow and the drama grid. */
.mw-shot-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}


@media (prefers-reduced-motion: reduce) {
  .mw-gen-drawer {
    animation: none;
  }
}


/* ---- Desk v3: room filter popover, command palette, quieter stage ---- */

.mw-dsh-filter-panel {
  width: 19rem;
  max-height: min(30rem, 70vh);
  overflow-x: hidden;
  overflow-y: auto;
  align-items: stretch;
}


.mw-dsh-filter-panel .mw-spread,
.mw-dsh-filter-panel .mw-nav-item {
  min-width: 0;
}


.mw-dsh-filter-panel .mw-spread > span:first-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}


.mw-cmdk {
  position: fixed;
  inset: 0;
  z-index: var(--mw-z-modal);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 12vh var(--mw-s-4) var(--mw-s-4);
}


.mw-cmdk-scrim {
  position: absolute;
  inset: 0;
  background: color-mix(in oklch, var(--mw-label) 42%, transparent);
  animation: mw-fade var(--mw-dur-fast) var(--mw-ease) both;
}


.mw-cmdk-panel {
  position: relative;
  width: min(34rem, 100%);
  max-height: 60vh;
  display: flex;
  flex-direction: column;
  border-radius: var(--mw-r-panel);
  background: var(--mw-card);
  box-shadow: var(--mw-elev-3), inset 0 0 0 1px var(--mw-line);
  overflow: hidden;
  animation: mw-rise var(--mw-dur-base) var(--mw-ease-out) both;
}


@supports (backdrop-filter: blur(1rem)) {
  .mw-cmdk-panel {
    background: var(--mw-glass);
    backdrop-filter: blur(1.5rem) saturate(1.8);
  }
}


.mw-cmdk-field {
  display: flex;
  align-items: center;
  gap: var(--mw-s-2);
  padding: var(--mw-s-3) var(--mw-s-4);
  box-shadow: inset 0 -1px 0 var(--mw-line);
  color: var(--mw-label-3);
}


.mw-cmdk-input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--mw-label);
  font: inherit;
  font-size: 0.9375rem;
  outline: none;
}


.mw-cmdk-input::placeholder {
  color: var(--mw-label-3);
}


.mw-cmdk-list {
  margin: 0;
  padding: var(--mw-s-2);
  list-style: none;
  overflow: auto;
  flex: 1;
}


.mw-cmdk-list ul {
  margin: 0;
  padding: 0;
  list-style: none;
}


.mw-cmdk-group {
  margin: var(--mw-s-2) var(--mw-s-2) var(--mw-s-1);
  color: var(--mw-label-3);
  font-size: 0.6875rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}


.mw-cmdk-row {
  display: flex;
  align-items: center;
  gap: var(--mw-s-2);
  width: 100%;
  padding: 0.5625rem var(--mw-s-2);
  border: 0;
  border-radius: var(--mw-r-2);
  background: transparent;
  color: var(--mw-label);
  font: inherit;
  font-size: 0.875rem;
  text-align: start;
  cursor: pointer;
}


.mw-cmdk-row[data-active="true"] {
  background: var(--mw-selected);
}


.mw-cmdk-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}


.mw-cmdk-hint {
  color: var(--mw-label-3);
  font-size: 0.75rem;
}


.mw-cmdk-current {
  display: inline-flex;
  color: var(--mw-label-2);
}


.mw-cmdk-empty {
  padding: var(--mw-s-5) var(--mw-s-3);
  color: var(--mw-label-3);
  font-size: 0.8125rem;
  text-align: center;
}


/* Right-click menu in the palette: position comes from --mw-menu-x/y set inline by the caller. */
/* Project context bar: the entry that used to hide inside the collapsed left drawer. */
.mw-stage-projectbar {
  padding: var(--mw-s-3) var(--mw-s-5) 0;
}


.mw-project-bar {
  position: relative;
  flex-wrap: wrap;
}


.mw-project-popover {
  position: absolute;
  inset-block-start: calc(100% + 0.25rem);
  inset-inline-start: 0;
  z-index: var(--mw-z-agent);
  width: min(28rem, calc(100vw - 4rem));
  max-height: min(32rem, 70vh);
  overflow-y: auto;
  padding: var(--mw-s-3);
  border-radius: var(--mw-r-xl);
  background: var(--mw-glass-solid);
  box-shadow: var(--mw-elev-3), var(--mw-bevel);
}


@supports (backdrop-filter: blur(1rem)) {
  .mw-project-popover {
    background: var(--mw-glass);
    backdrop-filter: blur(1.5rem) saturate(1.6);
  }
}


.mw-truncate {
  max-width: 14rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}


/* @ chips in the composer: icon, status dot and remove button keep a stable rhythm. */
.mw-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--mw-s-1);
  min-width: 0;
  max-width: 16rem;
}


.mw-chip > .mw-title,
.mw-chip > span:not(.mw-dot) {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}


.mw-chip > .mw-ic,
.mw-chip > .mw-dot,
.mw-chip > .mw-dsh-btn {
  flex: 0 0 auto;
}


.mw-cmdk-footer {
  margin: 0;
  padding: var(--mw-s-2) var(--mw-s-4);
  box-shadow: inset 0 1px 0 var(--mw-line);
  color: var(--mw-label-3);
  font-size: 0.6875rem;
}


@media (prefers-reduced-motion: reduce) {
  .mw-cmdk-scrim,
  .mw-cmdk-panel {
    animation: none;
  }
}


/* ---- Desk v4: floating layers get real depth (contact + mid + wide shadow) ---- */

.mw-cmdk-panel {
  box-shadow: var(--mw-elev-4), var(--mw-bevel);
  animation: mw-pop var(--mw-dur-base) var(--mw-ease-out) both;
}


@keyframes mw-pop {
  from {
    opacity: 0;
    transform: perspective(60rem) translateY(0.5rem) rotateX(1.2deg) scale(0.99);
  }
  to {
    opacity: 1;
    transform: none;
  }
}


.mw-dsh-card[data-interactive="true"]:hover {
  transform: translateY(-0.125rem);
  box-shadow: var(--mw-elev-2);
}


.mw-dsh-card[data-interactive="true"]:hover:active {
  transform: translateY(0);
}


/* Composer action bar: one row that scrolls, never a two-row block that eats the stage. */
[data-composer-actions="true"] {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: var(--mw-s-1);
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  padding-block: 0.125rem;
  /* Trailing room so the last action is not sliced by the panel edge while scrolling. */
  padding-inline-end: var(--mw-s-3);
  scroll-padding-inline-end: var(--mw-s-3);
  mask-image: linear-gradient(to right, black calc(100% - 1.5rem), transparent);
}


[data-composer-actions="true"]::-webkit-scrollbar {
  display: none;
}


[data-composer-actions="true"] > .mw-dsh-btn {
  flex: 0 0 auto;
  max-width: 11rem;
}


[data-composer-actions="true"] > .mw-dsh-btn > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}


/* Keep the floating composer from swallowing the stage on short viewports. */
.mw-dsh-float-root {
  max-height: min(22rem, 46vh);
  overflow: visible;
}


.mw-fa-panel {
  max-height: min(20rem, 42vh);
  overflow-y: auto;
}


.mw-fa-hint {
  margin: 0;
  padding: var(--mw-s-2) 0;
  color: var(--mw-label-3);
  font-family: var(--mw-mono);
  font-size: 0.6875rem;
  letter-spacing: 0.02em;
}


.mw-fa-panel,
.mw-dsh-root [data-muweave-floating-agent="panel"] {
  box-shadow: var(--mw-elev-3), var(--mw-bevel);
}


.mw-dsh-root [data-muweave-floating-agent="pill"],
.mw-dsh-root [data-muweave-floating-agent="bar"] {
  box-shadow: var(--mw-elev-2), var(--mw-bevel);
}


.mw-gen-drawer {
  box-shadow: var(--mw-elev-4), var(--mw-bevel);
}


/* ---------- Motion (desk v8, docs/design/motion-spec.md section 4) ----------
   Feedback only, within the spec time cap, never in the way of a click. The global reduced-motion
   rule above stops every animation and transition here; only the static hover scale needs its own reset. */

/* M1: a stage switch re-keys the work surface, so its content fades in once. No slide, no height. */
.mw-stage-work {
  animation: mw-fade-in 180ms var(--mw-ease-out) both;
}


/* M2: a hovered variant lifts by scale and a darker hairline, never a shadow. The cell carries the
   hover so the corner pin over the card keeps it lifted. */
.mw-stage-variant {
  transition: transform var(--mw-dur-fast) var(--mw-ease-out);
}


.mw-stage-variant .mw-stage-thumb[data-shape="variant"] {
  transition: box-shadow var(--mw-dur-fast) var(--mw-ease-out);
}


.mw-stage-variant-cell:hover .mw-stage-variant {
  transform: scale(1.02);
}


.mw-stage-variant-cell:hover .mw-stage-variant:not([data-current="true"]) .mw-stage-thumb {
  box-shadow: inset 0 0 0 1px var(--mw-line-strong);
}


/* M4: L3 rows rise 40ms apart. The --mw-stagger step is capped in TSX (queueStagger), so the
   seventh row on starts with no delay and a long list never drags. */
.mw-stage-queue > li {
  animation: mw-rise var(--mw-dur-base) var(--mw-ease-out) both;
  animation-delay: calc(var(--mw-stagger, 0) * 40ms);
}


@media (prefers-reduced-motion: reduce) {
  .mw-stage-variant-cell:hover .mw-stage-variant {
    transform: none;
  }
}`
export const BASE_CSS_CHUNK = { id: "base", css: BASE_CSS } as const
