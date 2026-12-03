export const KIT_CSS = `

/* ---------- Plugin: Kit ---------- */

.kt-tpl {
  appearance: none;
  font: inherit;
  color: inherit;
  text-align: start;
  cursor: pointer;
  align-items: flex-start;
}



.kt-tpl-grid {
  --mw-card-min: 13rem;
}



.kit-mcp-card {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-3);
  padding: var(--mw-s-4);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line);
  background: var(--mw-card);
  box-shadow: var(--mw-elev-1);
}



.kit-mcp-pre {
  margin: 0;
  padding: var(--mw-s-3);
  border-radius: var(--mw-r-2);
  border: 1px solid var(--mw-line);
  background: var(--mw-fill-1);
  color: var(--mw-label);
  font-family: var(--mw-mono);
  font-size: 0.75rem;
  line-height: 1.5;
  overflow-x: auto;
  white-space: pre;
}



.kit-cli-list {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-1);
  margin: 0;
  padding: 0;
  list-style: none;
}`
export const KIT_CSS_CHUNK = { id: "kit", css: KIT_CSS } as const
