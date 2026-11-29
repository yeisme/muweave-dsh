export const THEATER_CSS = `

/* ---------- Companion (right sidebar) ---------- */

.mw-dsh-companion {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  padding: var(--mw-s-3);
  min-width: 0;
}






/* ---------- Theater: room switcher ---------- */

.mw-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
}






.mw-theater {
  display: contents;
}






.mw-dsh-title-group[data-theater="true"] {
  flex-direction: row;
  align-items: center;
  gap: var(--mw-s-3);
}






.mw-room-switch {
  position: relative;
  flex-shrink: 0;
}






.mw-room-switch-btn {
  display: inline-flex;
  align-items: center;
  gap: var(--mw-s-2);
  min-height: 2.5rem;
  padding: 0.25rem 0.75rem 0.25rem 0.25rem;
  border: 0;
  border-radius: var(--mw-r-pill);
  background: var(--mw-glass-solid);
  box-shadow: inset 0 0 0 0.5px var(--mw-line-strong), var(--mw-elev-1);
  color: var(--mw-label);
  font: inherit;
  text-align: start;
  cursor: pointer;
  transition: background-color var(--mw-dur-fast) var(--mw-ease), box-shadow var(--mw-dur-fast) var(--mw-ease);
}






.mw-room-switch-btn:hover,
.mw-room-switch-btn[aria-expanded="true"] {
  background: var(--mw-card);
  box-shadow: inset 0 0 0 0.5px var(--mw-line-strong), var(--mw-elev-2);
}






.mw-room-switch-btn > .mw-ic {
  color: var(--mw-label-2);
  transition: transform var(--mw-dur-fast) var(--mw-ease);
}






.mw-room-switch-btn[aria-expanded="true"] > .mw-ic {
  transform: rotate(180deg);
}






.mw-room-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2rem;
  flex-shrink: 0;
  border-radius: 50%;
  border: 0;
  background: var(--mw-accent);
  color: var(--mw-on-accent);
}






.mw-room-switch-text,
.mw-room-item-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.25;
}






.mw-room-switch-eyebrow {
  color: var(--mw-label-3);
  font-size: 0.6875rem;
  font-weight: 500;
}






.mw-room-switch-name {
  font-family: var(--mw-serif);
  font-size: 1rem;
  font-weight: 600;
  letter-spacing: -0.01em;
  white-space: nowrap;
}






.mw-room-menu {
  position: absolute;
  top: calc(100% + var(--mw-s-1));
  left: 0;
  z-index: var(--mw-z-room);
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  width: max-content;
  min-width: 18rem;
  max-width: min(26rem, calc(100vw - 2rem));
  padding: var(--mw-s-1);
  border: 0;
  border-radius: var(--mw-r-xl);
  background: var(--mw-card);
  box-shadow: var(--mw-elev-3), inset 0 0 0 0.5px var(--mw-line);
  animation: mw-fade-in var(--mw-dur-fast) var(--mw-ease-out);
}






.mw-room-item {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto 1rem;
  align-items: center;
  gap: var(--mw-s-2);
  padding: 0.375rem var(--mw-s-2) 0.375rem 0.375rem;
  border: 0;
  border-radius: var(--mw-r-3);
  background: transparent;
  color: var(--mw-label);
  font: inherit;
  text-align: start;
  cursor: pointer;
}






.mw-room-item:hover,
.mw-room-item:focus-visible {
  background: var(--mw-fill-2);
}






.mw-room-item[aria-checked="true"] {
  background: var(--mw-selected);
}






.mw-room-item .mw-room-icon {
  background: var(--mw-fill-2);
  color: var(--mw-label);
}






.mw-room-nav {
  display: flex;
  align-items: center;
  gap: 0.125rem;
  padding: 0.25rem;
  border-radius: var(--mw-r-pill);
  background: var(--mw-glass-solid);
  box-shadow: inset 0 0 0 0.5px var(--mw-line-strong), var(--mw-elev-1);
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
}






.mw-room-nav-btn {
  flex-shrink: 0;
  min-height: 2rem;
  padding: 0 0.9375rem;
  border: 0;
  border-radius: var(--mw-r-pill);
  background: transparent;
  color: var(--mw-label-2);
  font: inherit;
  font-size: 0.8125rem;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color var(--mw-dur-fast) var(--mw-ease), color var(--mw-dur-fast) var(--mw-ease);
}






.mw-room-nav-btn:hover {
  background: var(--mw-fill-2);
  color: var(--mw-label);
}






.mw-room-nav-btn[aria-current="page"] {
  background: var(--mw-accent);
  color: var(--mw-on-accent);
  font-weight: 600;
}






/* Wide stage: the pill nav names the rooms, the switcher collapses to its round icon + chevron. */
.mw-dsh-title-group[data-theater="true"] .mw-room-switch-text {
  display: none;
}






@container mw-root (max-width: 54rem) {
  .mw-room-nav {
    display: none;
  }
  .mw-dsh-title-group[data-theater="true"] .mw-room-switch-text {
    display: flex;
  }
}






.mw-room-item-name {
  font-size: 0.8125rem;
  font-weight: 600;
}






.mw-room-item-desc {
  color: var(--mw-label-2);
  font-size: 0.75rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}






.mw-room-check {
  display: inline-flex;
  color: var(--mw-label);
}






/* ---------- Theater: header action and companion ---------- */

.mw-theater-header-action.mw-dsh-btn {
  min-height: 1.75rem;
  padding: 0 0.625rem;
  gap: 0.25rem;
  box-shadow: none;
  background: transparent;
  color: var(--mw-label-2);
  font-size: 0.75rem;
}






.mw-theater-header-action.mw-dsh-btn:hover {
  background: var(--mw-fill-2);
  color: var(--mw-label);
}






.mw-theater-companion {
  display: flex;
  flex-direction: column;
  min-width: 0;
}






.mw-theater-companion-rooms {
  display: flex;
  flex-wrap: wrap;
  gap: 0.125rem;
  margin: var(--mw-s-3) var(--mw-s-3) 0 var(--mw-s-3);
  padding: 0.1875rem;
  border-radius: var(--mw-r-xl);
  background: var(--mw-fill-2);
}






.mw-theater-companion-rooms > .mw-dsh-btn {
  flex: 1 1 auto;
  min-height: 1.75rem;
  box-shadow: none;
  background: transparent;
  color: var(--mw-label-2);
  border-radius: var(--mw-r-pill);
}






.mw-theater-companion-rooms > .mw-dsh-btn[aria-pressed="true"] {
  background: var(--mw-card);
  color: var(--mw-label);
  box-shadow: var(--mw-elev-1);
}






/* ---------- v9: Modular Header, Module Manager, Canvas, 3D Stage, Audio Mixer, Asset Vault ---------- */

.mw-room-nav-sep {
  width: 1px;
  height: 1.125rem;
  background: var(--mw-line-strong);
  margin: 0 0.125rem;
  flex-shrink: 0;
}






.mw-room-nav-manage {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  flex-shrink: 0;
}






.mw-room-menu-foot {
  margin-top: var(--mw-s-1);
  padding-top: var(--mw-s-1);
  border-top: 1px solid var(--mw-line);
}






.mw-mod-page {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-4);
  padding: var(--mw-s-4) var(--mw-s-5);
  min-width: 0;
}






.mw-mod-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mw-s-2);
}






.mw-mod-presets {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-1);
}






.mw-mod-preview {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-1);
  padding: var(--mw-s-2) var(--mw-s-3);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line);
  background: var(--mw-fill-1);
}






.mw-mod-groups {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-4);
}






.mw-mod-group {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
}






.mw-mod-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 17rem), 1fr));
  gap: var(--mw-s-3);
}






.mw-mod-card {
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






.mw-mod-card[data-pinned="false"] {
  opacity: 0.75;
  border-style: dashed;
}






.mw-mod-card-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-1);
  margin-top: auto;
}






.mw-canvas-node:focus-visible,
.mw-mod-page button:focus-visible,
.mw-ast-shell button:focus-visible,
.mw-ast-shell input:focus-visible,
.mw-ast-shell select:focus-visible {
  outline: 2px solid var(--mw-accent);
  outline-offset: 2px;
}






@media (max-width: 30rem) {
  .mw-mod-page {
    padding: var(--mw-s-2);
  }
}`
export const THEATER_CSS_CHUNK = { id: "theater", css: THEATER_CSS } as const
