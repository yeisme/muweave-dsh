export const DRAMA_CSS = `

/* ---------- Plugin: Script ---------- */

.sc-track {
  display: grid;
  grid-template-columns: 6rem minmax(0, 1fr);
  align-items: center;
  gap: var(--mw-s-3);
}







.sc-lane {
  display: flex;
  gap: var(--mw-s-1);
  margin: 0;
  padding: var(--mw-s-1);
  list-style: none;
  border-radius: var(--mw-r-xl);
  background: var(--mw-fill-2);
  overflow-x: auto;
}







.sc-block {
  flex: 1 0 9rem;
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-1);
  padding: var(--mw-s-2) var(--mw-s-3);
  border-radius: var(--mw-r-3);
  border: 0;
  background: var(--mw-card);
  box-shadow: var(--mw-elev-1);
  min-width: 0;
}







.sc-block > .mw-kbd {
  align-self: flex-start;
}







[data-diff-side='candidate'] {
  box-shadow: var(--mw-elev-1), inset 0 0 0 1px var(--mw-line-strong);
}







/* ---------- Plugin: Drama ---------- */

.dr-track {
  position: relative;
  height: 2.5rem;
  border-radius: var(--mw-r-pill);
  background: var(--mw-fill-2);
  overflow: hidden;
}







.dr-clip {
  position: absolute;
  top: 0.25rem;
  bottom: 0.25rem;
  left: var(--dr-start, 0%);
  width: var(--dr-len, 10%);
  display: flex;
  align-items: center;
  padding: 0 var(--mw-s-2);
  border-radius: var(--mw-r-pill);
  border: 0;
  background: var(--mw-card);
  box-shadow: var(--mw-elev-1);
  font-family: var(--mw-mono);
  font-size: 0.75rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}







/* ---------- Drama Studio v2: Inspector, Animatic, Multitrack, Coverage, Impacts ---------- */

.dr-filter-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  padding: var(--mw-s-2) var(--mw-s-3);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line);
  background: var(--mw-fill-1);
}







.dr-role-dots {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
}







.dr-role-dot {
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  background: var(--mw-fill-3);
  box-shadow: inset 0 0 0 1px var(--mw-line-strong);
  transition: background-color var(--mw-dur-fast) var(--mw-ease);
}







.dr-role-dot[data-filled="true"] {
  background: var(--mw-ok);
  box-shadow: none;
}







.dr-role-dot[data-filled="true"][data-role="video"],
.dr-role-dot[data-filled="true"][data-role="voice"] {
  background: var(--mw-info);
}







.dr-inspector {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-3);
  min-width: 0;
  padding: var(--mw-s-1) 0;
}







.dr-inspector-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mw-s-2);
  padding-bottom: var(--mw-s-2);
  border-bottom: 1px solid var(--mw-line);
}







.dr-inspector-section {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  min-width: 0;
  padding: var(--mw-s-3);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line);
  background: var(--mw-card);
  box-shadow: var(--mw-elev-1);
}







.dr-review-statuses,
.dr-review-tags {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mw-s-1);
}







.dr-review-note {
  width: 100%;
  min-height: 4.5rem;
  padding: var(--mw-s-2);
  border-radius: var(--mw-r-2);
  border: 1px solid var(--mw-line);
  background: var(--mw-surface);
  color: var(--mw-label);
  font: inherit;
  font-size: 0.8125rem;
  resize: vertical;
}







.dr-media-slots {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
}







.dr-media-slot {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  min-width: 0;
  padding: var(--mw-s-2);
  border-radius: var(--mw-r-2);
  border: 1px solid var(--mw-line);
  background: var(--mw-fill-1);
}







.dr-media-slot select {
  width: 100%;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
}







.dr-animatic {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-3);
  padding: var(--mw-s-3);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line);
  background: var(--mw-card);
  box-shadow: var(--mw-elev-1);
}







.dr-animatic-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mw-s-2);
}







.dr-animatic-cinema {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--mw-s-3);
  border-radius: var(--mw-r-2);
  background: color-mix(in oklab, var(--mw-label) 7%, var(--mw-surface));
  box-shadow: inset 0 0 0 1px var(--mw-line);
}







.dr-animatic-stage {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  margin-inline: auto;
  border-radius: var(--mw-r-2);
  background: var(--mw-fill-2);
  box-shadow: var(--mw-elev-2), inset 0 0 0 1px var(--mw-line-strong);
  overflow: hidden;
  aspect-ratio: 9 / 16;
  max-width: 18rem;
}







.dr-animatic[data-aspect="16:9"] .dr-animatic-stage {
  aspect-ratio: 16 / 9;
  max-width: 36rem;
}







.dr-animatic-media {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
}







.dr-animatic-scrub {
  --mw-progress: 0%;
  position: relative;
  display: block;
  width: 100%;
  height: 0.5rem;
  padding: 0;
  border: 0;
  border-radius: var(--mw-r-pill);
  background: var(--mw-fill-2);
  cursor: pointer;
  overflow: hidden;
}







.dr-animatic-scrub-fill {
  display: block;
  height: 100%;
  width: var(--mw-progress, 0%);
  border-radius: var(--mw-r-pill);
  background: var(--mw-accent);
  transition: width var(--mw-dur-fast) var(--mw-ease);
}







.dr-animatic-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mw-s-2);
}







.dr-animatic-timecode {
  font-family: var(--mw-mono);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  color: var(--mw-label-2);
}







.dr-animatic-caption {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-2);
  min-width: 0;
}







/* ---------- Drama Studio v3: Readiness Strip, Batch Bar, Kbd Hints, Onboarding, Migration ---------- */

.dr-readiness-strip {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  padding: var(--mw-s-3);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line);
  background: var(--mw-card);
  box-shadow: var(--mw-elev-1);
}







.dr-readiness-strip [data-readiness-segment]::before {
  content: "";
  width: 0.4375rem;
  height: 0.4375rem;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--mw-neutral);
}







.dr-readiness-strip [data-readiness-segment="locked"]::before {
  background: var(--mw-ok);
}







.dr-readiness-strip [data-readiness-segment="approved"]::before {
  background: color-mix(in oklch, var(--mw-ok) 72%, var(--mw-info));
}







.dr-readiness-strip [data-readiness-segment="in_review"]::before {
  background: var(--mw-info);
}







.dr-readiness-strip [data-readiness-segment="needs_revision"]::before {
  background: var(--mw-bad);
}







.dr-readiness-strip [data-readiness-segment="draft"]::before {
  background: var(--mw-warn);
}







.dr-batch-bar {
  position: sticky;
  top: var(--mw-s-1);
  z-index: 3;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mw-s-2);
  padding: var(--mw-s-2) var(--mw-s-3);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line-strong);
  background: var(--mw-card);
  box-shadow: var(--mw-elev-2);
}







.dr-kbd-hints {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-1);
  margin-inline-start: auto;
  color: var(--mw-label-3);
  font-size: 0.75rem;
}







.dr-kbd-hints kbd {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1.375rem;
  min-height: 1.25rem;
  padding: 0 0.3125rem;
  border-radius: var(--mw-r-1);
  border: 1px solid var(--mw-line-strong);
  background: var(--mw-fill-1);
  color: var(--mw-label-2);
  font-family: var(--mw-mono);
  font-size: 0.75rem;
  line-height: 1;
}







.mw-onboarding-card {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-4);
  padding: var(--mw-s-5);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line);
  background: var(--mw-card);
  box-shadow: var(--mw-elev-1);
}







.mw-onboarding-steps {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--mw-s-3);
  margin: 0;
  padding: 0;
  list-style: none;
}







.mw-onboarding-step {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  padding: var(--mw-s-3);
  border-radius: var(--mw-r-2);
  border: 1px solid var(--mw-line);
  background: var(--mw-fill-1);
}







.mw-onboarding-num {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.5rem;
  height: 1.5rem;
  border-radius: var(--mw-r-pill);
  background: var(--mw-fill-3);
  color: var(--mw-label);
  font-family: var(--mw-mono);
  font-size: 0.75rem;
  font-weight: 600;
}







.mw-onboarding-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-2);
}







.mw-migration-report {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  padding-top: var(--mw-s-2);
  border-top: 1px solid var(--mw-line);
}







.mw-migration-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mw-s-2);
}







.mw-migration-checks {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-1);
  margin: 0;
  padding: 0;
  list-style: none;
}







.mw-migration-check {
  display: flex;
  align-items: center;
  gap: var(--mw-s-2);
  padding: var(--mw-s-1) var(--mw-s-2);
  border-radius: var(--mw-r-2);
  background: var(--mw-fill-1);
  font-size: 0.75rem;
}







.mw-migration-backups {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mw-s-1);
  font-family: var(--mw-mono);
  font-size: 0.75rem;
  color: var(--mw-label-2);
}







.dr-multitrack {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  padding: var(--mw-s-3);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line);
  background: var(--mw-card);
}







.dr-export-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-2);
}







.dr-ruler {
  display: flex;
  justify-content: space-between;
  padding: 0 var(--mw-s-1);
  font-family: var(--mw-mono);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  color: var(--mw-label-3);
}







.dr-track-row {
  display: grid;
  grid-template-columns: 5.5rem minmax(0, 1fr);
  align-items: center;
  gap: var(--mw-s-2);
}







.dr-track-label {
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--mw-label-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}







button.dr-clip {
  cursor: pointer;
  color: var(--mw-label);
  text-align: start;
  transition: box-shadow var(--mw-dur-fast) var(--mw-ease), background-color var(--mw-dur-fast) var(--mw-ease);
}







button.dr-clip:hover {
  box-shadow: var(--mw-elev-2), inset 0 0 0 1px var(--mw-line-strong);
}







.dr-clip[data-track="voice"] {
  background: color-mix(in oklch, var(--mw-info) 14%, var(--mw-card));
}







.dr-clip[data-track="sfx"] {
  background: color-mix(in oklch, var(--mw-ok) 14%, var(--mw-card));
}







.dr-coverage-badge {
  display: inline-flex;
  align-items: center;
  gap: var(--mw-s-1);
  min-height: 1.375rem;
  padding: 0 var(--mw-s-2);
  border-radius: var(--mw-r-pill);
  background: var(--mw-fill-2);
  color: var(--mw-label-2);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}







.dr-coverage-badge[data-scene-uncovered="true"] {
  background: color-mix(in oklch, var(--mw-warn) 18%, transparent);
  color: var(--mw-label);
  box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--mw-warn) 45%, transparent);
}







.dr-scene-card {
  width: 100%;
  text-align: start;
  cursor: pointer;
  transition: box-shadow var(--mw-dur-fast) var(--mw-ease), background-color var(--mw-dur-fast) var(--mw-ease);
}







.dr-scene-card:hover {
  background: var(--mw-fill-1);
  box-shadow: inset 0 0 0 1px var(--mw-line-strong);
}







.dr-asset-impacts {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-1);
  padding-top: var(--mw-s-1);
  border-top: 1px solid var(--mw-line);
}







.dr-asset-impact-chip {
  display: inline-flex;
  align-items: center;
  min-height: 1.5rem;
  padding: 0 var(--mw-s-2);
  border: 0;
  border-radius: var(--mw-r-pill);
  background: var(--mw-fill-2);
  color: var(--mw-label);
  font-family: var(--mw-mono);
  font-size: 0.75rem;
  cursor: pointer;
  transition: background-color var(--mw-dur-fast) var(--mw-ease);
}







.dr-asset-impact-chip:hover {
  background: var(--mw-fill-3);
}







@media (max-width: 48rem) {
  .mw-onboarding-steps {
    grid-template-columns: minmax(0, 1fr);
  }
}







@media (max-width: 30rem) {
  .dr-track-row {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--mw-s-1);
  }
  .dr-animatic-cinema {
    padding: var(--mw-s-2);
  }
  .dr-animatic[data-aspect="9:16"] .dr-animatic-stage {
    max-width: 100%;
  }
  .dr-batch-bar {
    position: static;
  }
  .dr-kbd-hints {
    margin-inline-start: 0;
  }
  .mw-onboarding-card {
    padding: var(--mw-s-3);
  }
}







/* ---------- Bridge, Multi-Episode Cut & Export (v7) ---------- */

.dr-episode-bar {
  display: flex;
  align-items: center;
  gap: var(--mw-s-1);
  overflow-x: auto;
  scrollbar-width: none;
  padding: var(--mw-s-1) 0;
  min-width: 0;
}







.dr-episode-bar::-webkit-scrollbar {
  display: none;
}







.dr-episode-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  flex-shrink: 0;
  min-height: 1.875rem;
  padding: 0 var(--mw-s-3);
  border-radius: var(--mw-r-pill);
  border: 1px solid var(--mw-line);
  background: var(--mw-surface);
  color: var(--mw-label-2);
  font: inherit;
  font-size: 0.75rem;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color var(--mw-dur-fast) var(--mw-ease), border-color var(--mw-dur-fast) var(--mw-ease),
    color var(--mw-dur-fast) var(--mw-ease);
}







.dr-episode-pill:hover {
  border-color: var(--mw-line-strong);
  background: var(--mw-fill-1);
  color: var(--mw-label);
}







.dr-episode-pill[aria-pressed="true"] {
  border-color: var(--mw-line-strong);
  background: var(--mw-selected);
  color: var(--mw-label);
  font-weight: 600;
  box-shadow: inset 0 0 0 1px var(--mw-line-strong);
}







.dr-cut-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mw-s-2);
  padding: var(--mw-s-2) var(--mw-s-3);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line-strong);
  background: color-mix(in oklch, var(--mw-info) 10%, var(--mw-card));
  font-size: 0.75rem;
  color: var(--mw-label);
}







.dr-cut-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-1);
  min-width: 0;
}







.dr-shot-omitted {
  opacity: 0.55;
  border-style: dashed;
}







.kit-adapter-card {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-3);
  padding: var(--mw-s-4);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line);
  background: var(--mw-card);
  box-shadow: var(--mw-elev-1);
  min-width: 0;
}







.kit-adapter-presets {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-1);
}







.kit-adapter-list {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  margin: 0;
  padding: 0;
  list-style: none;
}







.kit-adapter-row {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  padding: var(--mw-s-3);
  border-radius: var(--mw-r-2);
  border: 1px solid var(--mw-line);
  background: var(--mw-fill-1);
  min-width: 0;
}







.kit-adapter-form {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--mw-s-2) var(--mw-s-3);
  padding: var(--mw-s-3);
  border-radius: var(--mw-r-2);
  border: 1px solid var(--mw-line);
  background: var(--mw-fill-1);
  min-width: 0;
}







.dr-episode-pill:focus-visible,
.dr-cut-controls button:focus-visible,
.dr-cut-controls select:focus-visible,
.dr-cut-controls input:focus-visible,
.kit-adapter-card button:focus-visible,
.kit-adapter-card input:focus-visible,
.kit-adapter-card select:focus-visible {
  outline: 2px solid var(--mw-accent);
  outline-offset: 2px;
}







@media (prefers-reduced-motion: reduce) {
  .dr-episode-pill {
    transition: none;
  }
}







@media (max-width: 48rem) {
  .kit-adapter-form {
    grid-template-columns: minmax(0, 1fr);
  }
}







@media (max-width: 30rem) {
  .kit-adapter-card,
  .kit-adapter-form {
    padding: var(--mw-s-2);
  }
}







.sc-timeline-card {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  width: 100%;
  padding: var(--mw-s-3);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line);
  background: var(--mw-card);
  color: var(--mw-label);
  text-align: start;
  cursor: pointer;
  box-shadow: var(--mw-elev-1);
  transition: border-color var(--mw-dur-fast) var(--mw-ease), box-shadow var(--mw-dur-fast) var(--mw-ease),
    background-color var(--mw-dur-fast) var(--mw-ease);
}







.sc-timeline-card:hover {
  border-color: var(--mw-line-strong);
  box-shadow: var(--mw-elev-2);
}







.sc-reader {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-4);
  max-width: 48rem;
  padding: var(--mw-s-4);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line);
  background: var(--mw-card);
  box-shadow: var(--mw-elev-1);
}







.ek-bind-shot select:focus-visible,
.sc-timeline-card:focus-visible,
.sched-cal-header button:focus-visible,
.sched-backlog-filter input:focus-visible,
.kit-cat-bar button:focus-visible {
  outline: 2px solid var(--mw-accent);
  outline-offset: 2px;
}







@media (prefers-reduced-motion: reduce) {
  .sc-timeline-card {
    transition: none;
  }
}







@media (max-width: 30rem) {
  .sched-cal-header,
  .sc-reader {
    padding: var(--mw-s-2);
  }
}







.dr-filmstrip {
  display: flex;
  align-items: center;
  gap: var(--mw-s-1);
  overflow-x: auto;
  padding: var(--mw-s-2) 0 var(--mw-s-1);
  border-top: 1px solid var(--mw-line);
  scrollbar-width: thin;
}







.dr-filmstrip-item {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.125rem;
  flex: 0 0 auto;
  min-width: 4.5rem;
  padding: var(--mw-s-1) var(--mw-s-2);
  border-radius: var(--mw-r-2);
  border: 1px solid var(--mw-line);
  background: var(--mw-surface);
  color: var(--mw-label-2);
  font: inherit;
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: background-color var(--mw-dur-fast) var(--mw-ease), border-color var(--mw-dur-fast) var(--mw-ease);
}







.dr-filmstrip-item:hover {
  border-color: var(--mw-line-strong);
  background: var(--mw-fill-1);
  color: var(--mw-label);
}







.dr-filmstrip-item[data-selected="true"],
.dr-filmstrip-item[aria-current="true"] {
  border-color: var(--mw-line-strong);
  background: var(--mw-selected);
  color: var(--mw-label);
  font-weight: 600;
}







/* ---------- v8: 9:16 Safe-Zone Overlay, Episode QC Gate, Feedback Import & Continuity Bible ---------- */

.dr-safe-zone-overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 2;
}







.dr-safe-zone-top,
.dr-safe-zone-right,
.dr-safe-zone-bottom {
  position: absolute;
  background: color-mix(in oklch, var(--mw-bad) 16%, transparent);
}







.dr-safe-zone-top {
  top: 0;
  left: 0;
  right: 0;
  height: 12%;
  border-bottom: 1px dashed color-mix(in oklch, var(--mw-bad) 55%, transparent);
}







.dr-safe-zone-right {
  top: 12%;
  right: 0;
  bottom: 22%;
  width: 16%;
  border-left: 1px dashed color-mix(in oklch, var(--mw-bad) 55%, transparent);
}







.dr-safe-zone-bottom {
  left: 0;
  right: 0;
  bottom: 0;
  height: 22%;
  border-top: 1px dashed color-mix(in oklch, var(--mw-bad) 55%, transparent);
}







.dr-safe-zone-inner {
  position: absolute;
  top: 12%;
  right: 16%;
  bottom: 22%;
  left: 6%;
  border: 1px dashed color-mix(in oklch, var(--mw-ok) 75%, var(--mw-on-accent));
  border-radius: var(--mw-r-1);
}







.dr-qc-strip {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  padding: var(--mw-s-3);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line);
  background: var(--mw-card);
  box-shadow: var(--mw-elev-1);
  min-width: 0;
}







.dr-qc-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mw-s-2);
}







.dr-qc-score {
  display: inline-flex;
  align-items: baseline;
  gap: var(--mw-s-1);
  font-family: var(--mw-mono);
  font-size: 1rem;
  font-weight: 700;
  color: var(--mw-label);
  font-variant-numeric: tabular-nums;
}







.dr-qc-counts {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-1);
}







.dr-qc-findings {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-1);
  margin: 0;
  padding: 0;
  list-style: none;
}







.dr-qc-finding {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mw-s-2);
  width: 100%;
  padding: var(--mw-s-1) var(--mw-s-2);
  border-radius: var(--mw-r-2);
  border: 1px solid var(--mw-line);
  background: var(--mw-fill-1);
  color: var(--mw-label);
  font: inherit;
  font-size: 0.75rem;
  text-align: start;
  transition: background-color var(--mw-dur-fast) var(--mw-ease), border-color var(--mw-dur-fast) var(--mw-ease);
}







button.dr-qc-finding {
  cursor: pointer;
}







.dr-qc-finding:hover {
  border-color: var(--mw-line-strong);
  background: var(--mw-fill-2);
}







.dr-qc-finding[data-severity="blocker"] {
  box-shadow: inset 0.1875rem 0 0 var(--mw-bad);
}







.dr-qc-finding[data-severity="warning"] {
  box-shadow: inset 0.1875rem 0 0 var(--mw-warn);
}







.dr-qc-finding[data-severity="pass"] {
  box-shadow: inset 0.1875rem 0 0 var(--mw-ok);
}







.dr-import-hidden-input {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}







@media (prefers-reduced-motion: reduce) {
  .dr-qc-finding {
    transition: none;
  }
}






.dr-filmstrip-item:focus-visible {
  outline: 2px solid var(--mw-accent);
  outline-offset: 2px;
}






@media (prefers-reduced-motion: reduce) {
  .mw-float-quick-chip,
  .mw-chip-remove,
  .dr-filmstrip-item {
    transition: none;
  }
}`
export const DRAMA_CSS_CHUNK = { id: "drama", css: DRAMA_CSS } as const
