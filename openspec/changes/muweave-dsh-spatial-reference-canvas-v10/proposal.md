# Proposal: MuWeave DSH Spatial Reference Canvas & Agent Asset References v10

## Why

During vertical-drama production, directors and concept artists routinely inspect **300+ Eikona visual reference/candidate images** alongside **dozens of Scaena 4-axis production assets**. Existing paginated grids and single-item media requests create three workflow bottlenecks:

1. **No high-density spatial style census**: Creators cannot spread hundreds of equal-width, aspect-preserving visual cards outward from center, sweep density smoothly from a spacious card wall (`48px`) down to a zero-seam square-corner mosaic (`0px`), or zoom out below `55%` without DOM lag and hundreds of concurrent single-token media RPC calls.
2. **Clipped inspection and fragmented binding**: Cards partially clipped by headers or viewport edges cannot zoom cleanly into full inspection; binding selected reference sets to Continuity Bible character/scene masters, storyboard shots, or 2-up/4-up comparison requires repetitive modal clicks.
3. **No authoritative, redacted Agent reference export**: Copying asset references into `muweave-creator` or external MCP clients currently lacks a canonical, host-path-free, secret-free URI format that agents can resolve directly back to `.muweave/` elements and jump back to on canvas.

## What Changes

1. **Backward-Compatible Bundle Visual Summary & Agent Reference Codec (`@yeisme/muweave-bundle`)**:
   - Extend `MuweaveMediaBlobRefV1` with optional `aspectRatio?: number` and `dominantTone?: MuweaveOklchToneV1` (`{ l, c, h }`), deterministically derived during `putCasBlob` / `muweave-bundle sync` via a zero-dependency TypeScript image header parser (PNG IHDR, JPEG SOF0/SOF1/SOF2, WebP VP8/VP8L/VP8X) and non-orange low-chroma OKLCH fallback, 100% rebuildable via `muweave-bundle sync`.
   - Add pure browser-safe `agent-ref.ts` (re-exported by `@yeisme/muweave-bundle/consumer` and `index.ts`) implementing canonical `muweave://element/<id>?...` URI formatting/parsing, compact `[MuWeaveRef ...]` single and multi-select Markdown clipboard export (plus `uri_only` secondary mode), and fail-closed redaction against plaintext credentials, host paths, raw prompts, and ephemeral media tokens.
2. **Host Batch Media Token & Reference Resolve RPCs + 23-Tool MCP & Kit PTC (`@yeisme/dsh-muweave-core`, `@yeisme/dsh-muweave-kit`)**:
   - Add read-only `media.token.issue_batch` (64-item cap, `muweave/batch_limit_exceeded`, partial `missing` tolerance, keeping `GET /api/muweave-dsh/media` Range streaming unchanged) and `bundle.refs.resolve` (up to 64 `muweave://element/...` URIs, sanitized `.muweave/` resolution) on `POST /api/muweave-dsh/rpc`.
   - Expand MCP Server to **23 read-only/controlled tools** (`muweave_ref_resolve`, still ZERO `job.approve`), preserve 12 static `muweave://*` resources, and add `resources/templates/list` + dynamic `resources/read` support for `muweave://element/{elementId}`.
   - Register `muweave_ref_resolve` on the `muweave-creator` PTC agent preset and update drama/Eikona/storyboard runtime skills to resolve pasted `[MuWeaveRef ...]` links directly.
3. **Reusable Spatial Reference Canvas Engine (`@yeisme/dsh-muweave-core/client/spatial-canvas/`)**:
   - Dual-Frontier Radial-Balanced Column Masonry (`baseWidth = 220`, equal width, preserved aspect ratio, $O(1)$ gap-independent coordinate evaluation with zero column jump across `0–48px`), 1024px Chunk spatial index, `25%–250%` focal zoom with rubber-band overscroll & critically damped spring rebound.
   - Keyboard ergonomics preserving `Alt+1..9` room switching unchanged, adding `⌘0` / `Ctrl+0` (`mod+0`) dual-semantic reset (fit selection bbox when selected, return to `(0, 0)` at `100%` otherwise) and `Shift+I` + toolbar segmented toggle for Infinite mode with `WorkspaceShell` `immersiveCanvas` support.
   - Hybrid DOM + zero-dependency Canvas2D `<55%` Overview LOD (2% gesture hysteresis) powered by `SpatialMediaQueue` (`media.token.issue_batch`, 12 concurrent decodes, 512-entry `<=160px` `ImageBitmap` LRU).
   - Single-slider `gap` (`0–48px`, `⇧+pinch` / `⌘+wheel` / slider, double-click reset `8px`) with `<8px` smooth convergence of card radius, selection ring radius/offset, stack edge offset, and Hero Zoom start radius down to `0px` across both `waterfall` and `infinite` modes.
   - Unclipped full-card Hero Zoom via world-coordinate screen-rect projection + top-level `.mw-dsh-root` Portal FLIP animation, floating Bind Target Dock (with keyboard parity), one-click 「Copy link for agents」 + `@` chip staging (`<=8` individual chips, `>8` bounded manifest chip `<= 32 KiB`), and `pendingFocusRef` reverse focus navigation.
4. **Eikona, Drama & Workbench Integration (Preserving 10 Plugins / 12 Rooms / 29 Stage Tabs)**:
   - Integrate `SpatialCanvas` into `dsh-muweave-eikona` (`gallery` waterfall/infinite wall for 300+ candidates, removing the 12-group cap, drag-bind to character/scene masters via `eikona.asset.bind` and shots via `shot.media.link`, Hero Zoom into detail & 2-up/4-up compare) and `dsh-muweave-drama` (`assets-view` `'cards' | 'table' | 'infinite'` 4-axis spatial wall, Hero Zoom into `ShotInspector`).
   - Add 「Copy link for agents」, optional spatial overview mode, and canvas reverse-focus jump to `dsh-muweave-workbench`.

## Non-goals

- Do NOT add a new DSH plugin package, mutate `getTheaterRooms()`, or alter the 10-plugin / 12-room / 29-stage-tab architecture or v9 `dsh-muweave-canvas` (node-edge story graph) and `dsh-muweave-assets` (central vault) behaviors.
- Do NOT repurpose `Alt+1..9` room switching shortcuts.
- Do NOT introduce third-party canvas, masonry, image-parsing, or WebGL npm dependencies; keep all browser bundles externalized to DSH React 18 with zero non-seed Node modules.
- Do NOT persist ephemeral media tokens, raw prompts, host paths, or credentials in `.muweave/`, `localStorage`, clipboard Agent Links, logs, or test evidence; never directly read `.eikona/**`, `.auctra/**`, or `.scaena/**` SQLite/internal files; never expose `job.approve` or use `ctx.connection.rpc.handle`.
