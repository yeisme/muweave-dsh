export const VAULT_CSS = `

/* Unified Vault interaction surfaces */
.mw-dsh-root:has([data-assets-catalog="true"], [data-mw-vault-segment]) .mw-dsh-tablist { display: none; }
.mw-vault-segments, .mw-vault-pockets, .mw-vault-batch-bar, .mw-vault-triage { display: flex; align-items: center; gap: var(--mw-s-1); flex-wrap: wrap; }
.mw-vault-segments button, .mw-vault-triage button, .mw-vault-batch-bar button { border: 1px solid var(--mw-line); border-radius: var(--mw-r-2); background: var(--mw-fill-1); color: var(--mw-label); padding: var(--mw-s-1) var(--mw-s-2); }
.mw-vault-segments button[aria-selected="true"] { background: var(--mw-fill-2); color: var(--mw-label); }
.mw-vault-pockets { gap: var(--mw-vault-gap, var(--mw-s-2)); }
.mw-vault-pockets button { display: inline-flex; align-items: center; gap: var(--mw-s-1); border: 1px solid var(--mw-line); border-radius: var(--mw-r-2); background: var(--mw-fill-1); color: var(--mw-label); padding: var(--mw-s-2); }
.mw-vault-readiness { display: inline-flex; gap: 0.125rem; }
.mw-vault-readiness i { width: 0.375rem; height: 0.375rem; border-radius: 50%; background: var(--mw-line-strong); }
.mw-vault-readiness i[data-state="ready"] { background: var(--mw-ok); }
.mw-vault-readiness i[data-state="blocked"] { background: var(--mw-bad); }
.mw-vault-readiness i[data-state="pending"] { background: var(--mw-warn); }
.mw-vault-triage { align-items: stretch; }
.mw-vault-triage button { display: grid; gap: 0.125rem; text-align: left; }
.mw-vault-triage button[aria-pressed="true"] { background: var(--mw-fill-2); border-color: var(--mw-label-2); color: var(--mw-label); }
.mw-vault-view { position: relative; }
.mw-vault-view-panel { position: absolute; z-index: var(--mw-z-overlay); right: 0; display: grid; gap: var(--mw-s-2); min-width: 12rem; padding: var(--mw-s-3); border: 1px solid var(--mw-line); border-radius: var(--mw-r-2); background: var(--mw-card); box-shadow: var(--mw-elev-2); }
.mw-vault-view-panel label { display: grid; gap: var(--mw-s-1); }
.mw-vault-view-panel select { background: var(--mw-fill-1); color: var(--mw-label); border: 1px solid var(--mw-line-strong); border-radius: var(--mw-r-2); padding: 0.25rem var(--mw-s-2); font: inherit; }
.mw-vault-view-panel option { background: var(--mw-card); color: var(--mw-label); }
.mw-vault-pile { display: grid; gap: var(--mw-s-2); padding: var(--mw-s-3); border: 1px solid var(--mw-line); border-radius: var(--mw-r-2); background: var(--mw-card); }
.mw-vault-batch-bar { position: sticky; bottom: var(--mw-s-3); z-index: var(--mw-z-overlay); padding: var(--mw-s-2); border: 1px solid var(--mw-line); border-radius: var(--mw-r-2); background: var(--mw-glass-solid); }
@media (prefers-reduced-motion: reduce) { .mw-vault-batch-bar { transition: none; } }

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
  align-items: start;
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

.mw-ast-card > .ek-thumb {
  width: 100%;
  max-height: 11rem;
  aspect-ratio: 4 / 3;
  overflow: hidden;
  border-radius: var(--mw-r-2);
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
