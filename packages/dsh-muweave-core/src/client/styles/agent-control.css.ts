export const AGENT_CONTROL_CSS = `
.mw-ac-pill,.mw-ac-filter-btn,.mw-fa-bot-select{display:inline-flex;align-items:center;gap:var(--mw-s-1);min-height:1.75rem;padding:0 var(--mw-s-2);border-radius:var(--mw-r-pill);border:1px solid var(--mw-line-strong);background:var(--mw-fill-1);color:var(--mw-label);font:inherit;font-size:.75rem;cursor:pointer;white-space:nowrap}
.mw-ac-pill{background:var(--mw-glass-solid);font-weight:500}
.mw-ac-pill:hover,.mw-ac-pill[data-state="unknown"] .mw-ac-pill-badge{background:var(--mw-fill-2)}
.mw-ac-pill[aria-expanded="true"],.mw-ac-filter-btn[aria-pressed="true"],.mw-ac-filter-btn[data-selected="true"]{background:var(--mw-selected);border-color:var(--mw-line-strong);color:var(--mw-label);font-weight:600}
.mw-ac-pill-badge{display:inline-flex;align-items:center;justify-content:center;min-width:1.25rem;height:1.125rem;padding:0 .3125rem;border-radius:var(--mw-r-pill);background:color-mix(in oklch,var(--mw-tone) 20%,transparent);font:600 .75rem/1 var(--mw-mono);font-variant-numeric:tabular-nums}
.mw-ac-pill[data-state="unknown"] .mw-ac-pill-badge{color:var(--mw-label-2)}
.mw-dsh-root.mw-ac-drawer-portal{position:fixed;inset:0;z-index:var(--mw-z-portal);min-height:0;padding:0;display:flex;flex-direction:row;align-items:stretch;justify-content:flex-end;background:transparent;container-type:normal}
.mw-ac-scrim{position:absolute;inset:0;background:color-mix(in oklab,var(--mw-label) 24%,transparent)}
.mw-ac-drawer{position:relative;z-index:1;width:min(31rem,100vw);height:100%;display:flex;flex-direction:column;gap:var(--mw-s-3);padding:var(--mw-s-4);overflow:auto;border-left:1px solid var(--mw-line-strong);background:var(--mw-glass-solid);color:var(--mw-label);box-shadow:var(--mw-elev-4)}
.mw-ac-drawer{animation:mw-ac-drawer-in var(--mw-dur-base) var(--mw-ease-out)}
@keyframes mw-ac-drawer-in{from{transform:translateX(100%)}to{transform:translateX(0)}}
@supports (backdrop-filter: blur(1rem)){.mw-ac-drawer{background:var(--mw-glass);backdrop-filter:blur(1.5rem) saturate(1.6)}}
.mw-ac-filter-btn{border-color:var(--mw-line);color:var(--mw-label-2)}
.mw-ac-collapse-btn{display:flex;align-items:center;justify-content:space-between;width:100%;padding:var(--mw-s-2) var(--mw-s-3);border-radius:var(--mw-r-3);border:1px solid var(--mw-line);background:var(--mw-fill-1);color:var(--mw-label-2);font:600 .75rem var(--mw-font);cursor:pointer}
.mw-fa-bot-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--mw-s-1);padding:0 var(--mw-s-1)}
.mw-fa-bot-select,body[data-ds-dark-theme] .mw-fa-bot-select{min-height:1.625rem;max-width:100%;min-width:0;background:var(--mw-fill-1);color:var(--mw-label)}
.mw-fa-bot-select option{background:var(--mw-surface);color:var(--mw-label)}
body[data-ds-dark-theme] .mw-fa-bot-select{color-scheme:dark}
.mw-ac-go-bar,.mw-fa-trace-box{display:grid;gap:var(--mw-s-1);padding:var(--mw-s-2) var(--mw-s-3);border-radius:var(--mw-r-2);border:1px solid var(--mw-line);background:var(--mw-fill-1);font-size:.75rem}
.mw-ac-pill:focus-visible,.mw-ac-drawer :is(button,a,input,select,textarea,[tabindex]):focus-visible,.mw-fa-bot-select:focus-visible{outline:2px solid var(--mw-accent);outline-offset:2px}
body[data-ds-dark-theme] .mw-ac-pill,body[data-ds-dark-theme] .mw-ac-drawer{background:var(--mw-glass-solid);color:var(--mw-label)}
@media (prefers-reduced-transparency: reduce){.mw-ac-drawer,.mw-ac-pill{background:var(--mw-glass-solid)}}
@media (prefers-reduced-motion: reduce){.mw-ac-pill{transition:none}.mw-ac-drawer{animation:none}}
`
export const AGENT_CONTROL_CSS_CHUNK = { id: 'agent-control', css: AGENT_CONTROL_CSS } as const
