export const CANVAS_CSS = `
.mw-cstudio-flow, .mw-cstudio-wall { display: flex; flex-direction: column; flex: 1 1 0; min-height: 0; min-width: 0; gap: var(--mw-s-2); }
.mw-cstudio-flow-toolbar { display: flex; flex-wrap: wrap; gap: var(--mw-s-2); padding: var(--mw-s-2); border: 1px solid var(--mw-line); border-radius: var(--mw-r-xl); background: var(--mw-card); }
.mw-cstudio-outline { display: flex; flex-direction: column; gap: var(--mw-s-2); padding: var(--mw-s-3); border: 1px solid var(--mw-line); border-radius: var(--mw-r-xl); background: var(--mw-card); overflow: auto; }
.mw-cstudio-outline ul { margin: 0; padding: 0; list-style: none; }
.mw-cstudio-outline pre { max-height: 14rem; margin: 0; overflow: auto; font-family: var(--mw-mono); font-size: .75rem; white-space: pre; }
.mw-cstudio-cluster { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: var(--mw-s-2); padding-block: var(--mw-s-2); color: var(--mw-label-2); }
.mw-cstudio-cluster label { display: inline-flex; align-items: center; gap: var(--mw-s-2); color: var(--mw-label); }
.mw-cstudio-cluster select { background: var(--mw-fill-1); color: var(--mw-label); border: 1px solid var(--mw-line-strong); border-radius: var(--mw-r-2); padding: 0.25rem var(--mw-s-2); font: inherit; }
.mw-cstudio-cluster option { background: var(--mw-card); color: var(--mw-label); }
.mw-cstudio-wall .mw-sc-card:has(.mw-cstudio-wall-summary) { justify-content: center; }
.mw-cstudio-wall .mw-sc-card:has(.mw-cstudio-wall-summary) > .mw-sc-card-media { display: none; }
.mw-cstudio-wall-summary { display: flex; align-items: center; flex-wrap: wrap; gap: var(--mw-s-1); }
.mw-cstudio-note { padding: var(--mw-s-2); border: 1px solid var(--mw-line); border-radius: var(--mw-r-2); background: var(--mw-fill-1); white-space: pre-wrap; overflow-wrap: anywhere; }
`;
export const CANVAS_CSS_CHUNK = { id: "canvas", css: CANVAS_CSS } as const;
