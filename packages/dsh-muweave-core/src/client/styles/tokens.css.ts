export const TOKENS_CSS = `
.mw-dsh-root,
.mw-dsh-float-root,
.mw-dsh-companion,
.mw-theater-companion,
.mw-gen-drawer,
.mw-cmdk,
.mw-shortcuts-modal,
.mw-hero-portal,
.mw-theater-header-action {
  --mw-label: var(--dsw-alias-label-primary, #1c1c1e);
  --mw-label-2: var(--dsw-alias-label-secondary, #636366);
  --mw-label-3: color-mix(in oklab, var(--mw-label-2) 72%, transparent);
  --mw-surface: var(--dsw-alias-bg-base, #ffffff);
  --mw-fill-1: color-mix(in oklab, var(--mw-label) 4%, transparent);
  --mw-fill-2: color-mix(in oklab, var(--mw-label) 8%, transparent);
  --mw-fill-3: color-mix(in oklab, var(--mw-label) 13%, transparent);
  --mw-line: color-mix(in oklab, var(--mw-label) 8%, transparent);
  --mw-line-strong: color-mix(in oklab, var(--mw-label) 16%, transparent);
  --mw-selected: var(--mw-fill-3);
  /* System blue is the single accent (macOS 26). It must NOT chain to the host's
     button-primary-fill: that alias is ink, which silently turned the CTA black. */
  --mw-accent: #0A84FF;
  --mw-accent-hover: #0066CC;
  --mw-accent-text: var(--mw-accent);
  --mw-accent-fill: color-mix(in oklab, var(--mw-accent) 12%, var(--mw-surface));
  --mw-on-accent: #ffffff;
  --mw-card: var(--dsw-alias-bg-layer-2, var(--mw-surface));
  --mw-glass: color-mix(in srgb, var(--mw-card) 78%, transparent);
  --mw-glass-solid: var(--mw-card);
  --mw-font: -apple-system, "SF Pro Text", "PingFang SC", system-ui, sans-serif;
  --mw-serif: var(--mw-font);
  --mw-latin-serif: var(--mw-font);
  --mw-elev-1: var(--dsw-elevation-soft, 0 0.0625rem 0.125rem color-mix(in oklab, var(--mw-label) 8%, transparent), 0 0.5rem 1.5rem -0.875rem color-mix(in oklab, var(--mw-label) 14%, transparent));
  --mw-elev-2: var(--dsw-elevation-prominent, 0 0.125rem 0.25rem color-mix(in oklab, var(--mw-label) 10%, transparent), 0 1rem 2.5rem -1.25rem color-mix(in oklab, var(--mw-label) 20%, transparent));
  --mw-elev-3: var(--dsw-elevation-panel, 0 0.25rem 0.75rem -0.375rem color-mix(in oklab, var(--mw-label) 14%, transparent), 0 1.5rem 3rem -1.25rem color-mix(in oklab, var(--mw-label) 20%, transparent));
  --mw-elev-4: 0 0.0625rem 0.125rem color-mix(in oklab, var(--mw-label) 12%, transparent),
    0 0.75rem 1.5rem -0.75rem color-mix(in oklab, var(--mw-label) 18%, transparent),
    0 2rem 4rem -1.5rem color-mix(in oklab, var(--mw-label) 22%, transparent);
  --mw-bevel: inset 0 0 0 1px color-mix(in oklab, var(--mw-label) 8%, transparent);
  --mw-r-xl: 0.75rem;
  --mw-r-panel: 1rem;
  --mw-ease-out: cubic-bezier(0.2, 0.8, 0.2, 1);
  --mw-blob-1: oklch(0.78 0.05 255);
  --mw-blob-2: oklch(0.8 0.045 345);
  --mw-blob-3: oklch(0.82 0.04 150);
  --mw-ok: oklch(0.6 0.12 155);
  --mw-warn: oklch(0.72 0.14 92);
  --mw-bad: oklch(0.58 0.17 25);
  --mw-info: oklch(0.58 0.09 245);
  --mw-neutral: var(--mw-label-3);
  --mw-ch-ok: oklch(0.6 0.12 155);
  --mw-ch-warn: oklch(0.72 0.14 92);
  --mw-ch-bad: oklch(0.58 0.17 25);
  --mw-ch-na: var(--mw-label-3);
  --mw-ch-grid: var(--mw-line);
  --mw-ch-ink: var(--mw-label);
  --mw-ch-tone: var(--mw-fill-2);
  --mw-r-1: 0.25rem;
  --mw-r-2: 0.5rem;
  --mw-r-3: 0.75rem;
  --mw-r-pill: 62.4375rem;
  --mw-s-1: 0.25rem;
  --mw-s-2: 0.5rem;
  --mw-s-3: 0.75rem;
  --mw-s-4: 1rem;
  --mw-s-5: 1.25rem;
  --mw-s-6: 1.5rem;
  --mw-shadow-1: 0 0.0625rem 0.125rem color-mix(in oklab, var(--mw-label) 8%, transparent);
  --mw-shadow-2: 0 0.75rem 2rem -0.5rem color-mix(in oklab, var(--mw-label) 26%, transparent),
    0 0.125rem 0.375rem color-mix(in oklab, var(--mw-label) 8%, transparent);
  --mw-dur-fast: 120ms;
  --mw-dur-base: 200ms;
  --mw-dur-slow: var(--mw-dur-base);
  --mw-z-stage: 4; --mw-z-popover: 5; --mw-z-room: 6; --mw-z-canvas: 8; --mw-z-hero: 12; --mw-z-portal: 50; --mw-z-toast: 55; --mw-z-modal: 20; --mw-z-drawer: 30; --mw-z-agent: 40; --mw-z-overlay: 60;
  --mw-ease: cubic-bezier(0.2, 0, 0, 1);
  --mw-mono: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  --mw-card-min: 14rem;
  --mw-tone: var(--mw-neutral);
  --mw-bar: 0%;
  --mw-pan-x: 0rem;
  --mw-pan-y: 0rem;
  --mw-zoom: 1;
  --mw-x: 0rem;
  --mw-y: 0rem;
  --mw-w: 14rem;
  --mw-h: 8rem;
  --mw-sc-gap: 0.5rem;
  --mw-sc-radius: 0.75rem;
  --mw-sc-ring-r: 0.875rem;
  --mw-sc-ring-off: 0.125rem;
  --mw-sc-stack-off: 0.25rem;
  --mw-sc-pan-x: 0rem;
  --mw-sc-pan-y: 0rem;
  --mw-sc-zoom: 1;
  --mw-sc-x: 0rem;
  --mw-sc-y: 0rem;
  --mw-sc-w: 13.75rem;
  --mw-sc-h: 18.3125rem;
  --mw-sc-aspect: 0.75;
  --mw-sc-marquee-x: 0rem;
  --mw-sc-marquee-y: 0rem;
  --mw-sc-marquee-w: 0rem;
  --mw-sc-marquee-h: 0rem;
  --mw-sc-tone-l: 0.78;
  --mw-sc-tone-c: 0.025;
  --mw-sc-tone-h: 235;
  --mw-sc-drag-x: 0rem;
  --mw-sc-drag-y: 0rem;
  --mw-hero-x: 0rem;
  --mw-hero-y: 0rem;
  --mw-hero-w: 16rem;
  --mw-hero-h: 20rem;
  --mw-hero-r: 0.75rem;
  --mw-hero-tx: 0rem;
  --mw-hero-ty: 0rem;
  --mw-hero-sx: 1;
  --mw-hero-sy: 1;
  color: var(--mw-label);
  font-family: var(--mw-font);
  font-size: 0.875rem;
  line-height: 1.5;
  box-sizing: border-box;
  -webkit-font-smoothing: antialiased;
}
body[data-ds-dark-theme] .mw-dsh-root,
body[data-ds-dark-theme] .mw-dsh-float-root,
body[data-ds-dark-theme] .mw-dsh-companion,
body[data-ds-dark-theme] .mw-theater-companion,
body[data-ds-dark-theme] .mw-gen-drawer,
body[data-ds-dark-theme] .mw-cmdk,
body[data-ds-dark-theme] .mw-shortcuts-modal,
body[data-ds-dark-theme] .mw-hero-portal,
body[data-ds-dark-theme] .mw-theater-header-action {
  --mw-ch-ok: oklch(0.72 0.13 155);
  --mw-ch-warn: oklch(0.8 0.14 92);
  --mw-ch-bad: oklch(0.68 0.17 25);
  --mw-ch-na: var(--mw-label-3);
  --mw-ch-grid: var(--mw-line-strong);
  --mw-ch-ink: var(--mw-label);
}
@media (prefers-reduced-transparency: reduce) {
  .mw-dsh-root, .mw-dsh-float-root, .mw-dsh-companion, .mw-theater-companion, .mw-gen-drawer, .mw-cmdk, .mw-shortcuts-modal, .mw-hero-portal, .mw-theater-header-action { --mw-glass: var(--mw-glass-solid); --mw-glass-solid: var(--mw-card); }
}
`
export const TOKENS_CSS_CHUNK = { id: "tokens", css: TOKENS_CSS } as const
