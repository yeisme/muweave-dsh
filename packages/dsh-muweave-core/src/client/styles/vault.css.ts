export const VAULT_CSS = `

/* ---------- Plugin: Eikona ---------- */

.ek-thumb {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--mw-s-1);
  aspect-ratio: 3 / 4;
  max-height: 22rem;
  border-radius: var(--mw-r-3);
  background: var(--mw-fill-2);
  color: var(--mw-label-3);
  font-size: 0.75rem;
  overflow: hidden;
}






.ek-thumb > img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}






.ek-cand {
  padding: var(--mw-s-2);
}






.ek-cand-actions {
  display: flex;
  align-items: center;
  gap: var(--mw-s-1);
  flex-wrap: wrap;
}






.ek-cand-actions > .mw-dsh-btn:not([data-icon]) {
  flex: 1 1 4.5rem;
}






.mw-bible-card {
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






.mw-bible-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--mw-s-2) var(--mw-s-3);
  min-width: 0;
}






.mw-bible-anchors {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  min-width: 0;
}






.mw-bible-anchor-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr)) auto;
  align-items: end;
  gap: var(--mw-s-2);
  padding: var(--mw-s-2);
  border-radius: var(--mw-r-2);
  border: 1px solid var(--mw-line);
  background: var(--mw-fill-1);
  min-width: 0;
}






@media (max-width: 48rem) {
  .mw-bible-grid,
  .mw-bible-anchor-row {
    grid-template-columns: minmax(0, 1fr);
  }
}






/* Central Asset Vault */

.mw-ast-shell {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-3);
  min-width: 0;
}






.mw-ast-filter {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mw-s-2);
  padding: var(--mw-s-2) var(--mw-s-3);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line);
  background: var(--mw-fill-1);
}






.mw-ast-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 16rem), 1fr));
  gap: var(--mw-s-3);
}






.mw-ast-card {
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






.mw-ast-matrix {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
}






.mw-ast-matrix-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mw-s-2);
  padding: var(--mw-s-2) var(--mw-s-3);
  border-radius: var(--mw-r-2);
  border: 1px solid var(--mw-line);
  background: var(--mw-card);
}






.mw-ast-orphan-badge {
  display: inline-flex;
  align-items: center;
  padding: 0 var(--mw-s-2);
  min-height: 1.375rem;
  border-radius: var(--mw-r-pill);
  background: color-mix(in oklch, var(--mw-warn) 20%, transparent);
  color: var(--mw-label);
  font-size: 0.75rem;
}







@media (max-width: 30rem) {
  .mw-bible-card {
    padding: var(--mw-s-2);
  }
}







.mw-bible-card button:focus-visible,
.mw-bible-card input:focus-visible,
.mw-bible-card textarea:focus-visible,
.mw-bible-card select:focus-visible {
  outline: 2px solid var(--mw-accent);
  outline-offset: 2px;
}`
export const VAULT_CSS_CHUNK = { id: "vault", css: VAULT_CSS } as const
