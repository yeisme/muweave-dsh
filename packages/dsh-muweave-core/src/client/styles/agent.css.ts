export const AGENT_CSS = `

/* ---------- Progress strip ---------- */

.mw-dsh-progress-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-2) var(--mw-s-3);
  min-height: 2.25rem;
  padding: var(--mw-s-1) var(--mw-s-3);
  border-radius: var(--mw-r-pill);
  border: 0;
  background: color-mix(in oklch, var(--mw-tone) 10%, var(--mw-card));
  box-shadow: var(--mw-elev-1);
  font-size: 0.75rem;
}






.mw-dsh-progress-strip[data-state="idle"] {
  box-shadow: none;
  background: transparent;
  color: var(--mw-label-3);
  min-height: 1.75rem;
  padding-block: 0;
}






.mw-dsh-progress-strip .mw-span {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  color: var(--mw-label-2);
  font-family: var(--mw-mono);
}






/* ---------- Floating agent ---------- */

.mw-dsh-float-root {
  position: fixed;
  z-index: var(--mw-z-agent);
  pointer-events: auto;
  border: 0;
  border-radius: var(--mw-r-panel);
  background: var(--mw-glass-solid);
  box-shadow: var(--mw-elev-2), inset 0 0 0 0.5px var(--mw-line-strong);
  padding: var(--mw-s-2);
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
}






@supports (backdrop-filter: blur(1rem)) {
  .mw-dsh-float-root {
    background: var(--mw-glass);
    backdrop-filter: blur(1.5rem) saturate(1.6);
  }
}






.mw-fa-input-row > .mw-dsh-btn[data-variant="primary"] {
  width: 2rem;
  padding: 0;
  border-radius: 50%;
}






.mw-fa-bottom {
  bottom: var(--mw-s-3);
}






.mw-dsh-float-root[data-muweave-floating-agent="panel"] {
  max-height: 22rem;
}






.mw-dsh-float-root[data-muweave-floating-agent="pill"] {
  padding: 0.1875rem;
  border-radius: var(--mw-r-pill);
}






.mw-fa-pill {
  width: 100%;
  border: 0;
  border-radius: var(--mw-r-pill);
  background: transparent;
}






.mw-fa-spark {
  display: inline-flex;
}






.mw-fa-panel {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  max-height: 11rem;
  overflow: auto;
  padding: var(--mw-s-1) var(--mw-s-1) var(--mw-s-2);
  border-bottom: 1px solid var(--mw-line);
}






.mw-fa-input-row {
  display: flex;
  align-items: center;
  gap: var(--mw-s-1);
}






.mw-fa-input {
  flex: 1;
  min-width: 6rem;
  min-height: 2.25rem;
  padding: 0 var(--mw-s-2);
  border: 0;
  border-radius: var(--mw-r-pill);
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 0.875rem;
}






.mw-fa-input::placeholder {
  color: var(--mw-label-3);
}






.mw-fa-spark {
  color: var(--mw-accent-text);
}






.mw-fa-input-row > .mw-fa-spark {
  padding-left: var(--mw-s-1);
}






.mw-float-quick-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-1);
  padding: 0 var(--mw-s-1);
}






.mw-float-quick-chip {
  display: inline-flex;
  align-items: center;
  min-height: 1.5rem;
  padding: 0 var(--mw-s-2);
  border-radius: var(--mw-r-pill);
  border: 1px solid var(--mw-line);
  background: var(--mw-fill-1);
  color: var(--mw-label-2);
  font: inherit;
  font-size: 0.75rem;
  cursor: pointer;
  transition: background-color var(--mw-dur-fast) var(--mw-ease), color var(--mw-dur-fast) var(--mw-ease),
    border-color var(--mw-dur-fast) var(--mw-ease);
}






.mw-float-quick-chip:hover {
  border-color: var(--mw-line-strong);
  background: var(--mw-fill-2);
  color: var(--mw-label);
}






.mw-chip-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.125rem;
  height: 1.125rem;
  padding: 0;
  border: 0;
  border-radius: var(--mw-r-pill);
  background: transparent;
  color: var(--mw-label-2);
  font: inherit;
  font-size: 0.875rem;
  line-height: 1;
  cursor: pointer;
  transition: background-color var(--mw-dur-fast) var(--mw-ease), color var(--mw-dur-fast) var(--mw-ease);
}






.mw-chip-remove:hover {
  background: var(--mw-fill-3);
  color: var(--mw-label);
}

.mw-float-quick-chip:focus-visible,
.mw-chip-remove:focus-visible {
  outline: 2px solid var(--mw-accent);
  outline-offset: 2px;
}`
export const AGENT_CSS_CHUNK = { id: "agent", css: AGENT_CSS } as const
