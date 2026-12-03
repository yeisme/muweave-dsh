export const GUIDED_CSS = `
.mw-guided-dock { display:flex; align-items:center; gap:var(--mw-s-2); min-height:2.25rem; padding:var(--mw-s-1) var(--mw-s-2); background:var(--mw-card); border:1px solid var(--mw-line); border-radius:var(--mw-r-pill); }
.mw-guided-dock-points { display:flex; gap:var(--mw-s-1); }
.mw-guided-point { border:0; background:transparent; color:var(--mw-label-3); padding:0.125rem; cursor:pointer; }
.mw-guided-point[data-status="done"] { color:var(--mw-ok); }
.mw-guided-dock-label { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.mw-guided-status-chip { display:inline-flex; align-items:center; padding:var(--mw-s-1) var(--mw-s-2); border:1px solid var(--mw-line); border-radius:var(--mw-r-pill); color:var(--mw-label-2); }
.mw-guided-hero { display:grid; gap:var(--mw-s-4); padding:var(--mw-s-5); background:var(--mw-surface); border:1px solid var(--mw-line); border-radius:var(--mw-r-panel); }
.mw-guided-hero-head { display:flex; justify-content:space-between; gap:var(--mw-s-3); align-items:start; }
.mw-guided-hero-head h1 { margin:0; font-size:1.5rem; }
.mw-guided-path-grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:var(--mw-s-3); }
.mw-guided-path-card { display:grid; gap:var(--mw-s-2); padding:var(--mw-s-3); border:1px solid var(--mw-line); border-radius:var(--mw-r-2); background:var(--mw-card); }
.mw-guided-path-card h2 { margin:0; font-size:1rem; }
.mw-guided-path-card textarea { resize:vertical; width:100%; box-sizing:border-box; }
.mw-portal { position:fixed; inset:0; z-index:var(--mw-z-portal); display:grid; place-items:center; background:var(--mw-glass); }
@media (max-width: 48rem) { .mw-guided-path-grid { grid-template-columns:repeat(2,minmax(0,1fr)); } }
`
export const GUIDED_CSS_CHUNK = { id: "guided", css: GUIDED_CSS } as const
