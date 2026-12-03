# Design: MuWeave DSH Spatial Reference Canvas & Agent Asset References v10

## Context & Architecture

v10 layers a shared, zero-dependency **Spatial Reference Canvas Engine** inside `@yeisme/dsh-muweave-core/client/spatial-canvas/` and an authoritative **Agent Asset Reference (`muweave://element/...`)** contract across `@yeisme/muweave-bundle`, `@yeisme/dsh-muweave-core`, `@yeisme/dsh-muweave-kit`, and the existing `eikona` / `drama` / `workbench` rooms—**without adding plugins, rooms, or stage tabs** (preserving the v9 10-plugin / 12-room / 29-stage-tab architecture and keeping v9 `dsh-muweave-canvas` and `dsh-muweave-assets` untouched).

```mermaid
flowchart TB
  subgraph BUNDLE["@yeisme/muweave-bundle"]
    SCHEMA["schema.ts: MuweaveMediaBlobRefV1 (+aspectRatio, +dominantTone)"]
    COMPILER["compiler.ts: Pure TS PNG/JPEG/WebP Header Parser + Non-Orange OKLCH Tone"]
    AGENTREF["agent-ref.ts: muweave://element/... + [MuWeaveRef] Redacted Codec"]
    CONSUMER["consumer.ts: Browser-Safe Validation & Re-exports"]
  end

  subgraph HOST["@yeisme/dsh-muweave-core (Host & MCP)"]
    RPC["POST /api/muweave-dsh/rpc (+media.token.issue_batch, +bundle.refs.resolve)"]
    MEDIA["GET /api/muweave-dsh/media (Short-TTL Token + Range 200/206/416)"]
    MCP["mcp/server.ts (23 Tools +muweave_ref_resolve + Template muweave://element/{elementId})"]
  end

  subgraph ENGINE["@yeisme/dsh-muweave-core/client/spatial-canvas/"]
    LAYOUT["layout.ts + spatial-index.ts (Dual-Frontier Radial Masonry + 1024px Chunk Grid)"]
    DENSITY["density.ts + camera.ts (0-48px Gap Coupling, 25%-250% Zoom, mod+0 Dual Reset)"]
    LOD["lod.ts + OverviewCanvas.tsx + media-queue.ts (<55% Canvas2D LOD + 64-Item Batch Queue)"]
    HERO["hero-zoom.tsx + bind-dock.tsx + agent-export.ts (Portal FLIP + Bind Dock + Agent Link)"]
  end

  subgraph ROOMS["Existing Creator Rooms & Kit (10 Plugins / 12 Rooms Preserved)"]
    EIKONA["muweave-eikona (gallery: waterfall / infinite, 300+ cards, 2-up/4-up, drag-bind)"]
    DRAMA["muweave-drama (assets-view: cards / table / infinite, 4-axis badges, ShotInspector)"]
    WB["muweave-workbench (Copy Agent Link, optional spatial overview, reverse focus)"]
    KIT["muweave-kit (muweave-creator PTC muweave_ref_resolve + runtime skills)"]
  end

  SCHEMA --> COMPILER --> CONSUMER
  AGENTREF --> CONSUMER
  CONSUMER --> ENGINE
  RPC --> LOD
  MEDIA --> LOD
  AGENTREF --> HERO & MCP & KIT
  ENGINE --> EIKONA & DRAMA & WB
  HERO --> KIT
```

## Key Technical Decisions

### 1. Keymap & View Mode Preservation (`Alt+1..9`, dedicated `'spatial'` scope: `mod+0`, `Shift+I`)
- **`Alt+1..9` (`global` scope) and Desk v8 `stage` scope (7 stage accelerators) remain strictly untouched**.
- Spatial canvas accelerators live under a dedicated **`'spatial'`** scope (`KeymapScope = 'global' | 'calendar' | 'palette' | 'stage' | 'spatial'` in `keymap.ts`):
  - **`mod+0` (`⌘0` / `Ctrl+0`, action `spatial-reset` in `spatial` scope)** implements dual-semantic camera reset:
    - `selectedIds.size > 0`: compute merged world AABB of selected items at current `gap` and fly smoothly to center it (`targetZoom = clamp(min((vw * 0.72) / w, (vh * 0.72) / h), 0.45, 1.50)`, nudging small single-card targets up to `>= 1.0`).
    - `selectedIds.size === 0`: fly smoothly to `(panX = vw/2, panY = vh/2, zoom = 1.0)`.
  - **`Shift+I` (`shift+i`, action `spatial-toggle-infinite` in `spatial` scope, ignored in editable elements)** toggles normal mode ↔ Infinite canvas mode in sync with the segmented toolbar control. Entering Infinite mode enables `WorkspaceShell` `immersiveCanvas` (collapsing `RoomHero` and outer scrollbars while preserving header nav, notices, `ProgressStrip`, and `ResizeObserver` `pageBounds` for the Floating Agent).

### 2. Dual-Frontier Radial Masonry, 1024px Chunk Index & Camera Physics
- **Topology once, $O(1)$ gap evaluation**: `buildRadialTopology(items, baseWidth = 220)` preserves natural aspect ratio (clamped `[0.35, 3.0]`, default `0.75`) and expands symmetrically outward across `col ∈ {0, +1, -1, +2, -2, ...}` with both upward and downward column frontiers, weighted by `(alphaX = 1.35, alphaY = 1.0)` for 16:10 widescreen framing and `±0.25 * h` alternating center stagger.
- `evalCardRect(topo, gap)` derives `(x, y, w, h)` in $O(1)$ directly from gap-free cumulative `signedHeightSum` and `slotIndex`, eliminating column jumps during `gap` drags and sealing seams cleanly at `gap = 0` while anchoring the focal card under the pointer.
- **1024px Chunk spatial index** (`Map<string, number[]>`) serves `queryViewport`, `queryRect`, and `queryPoint` within `< 50ms` for 1,000 items + 100 viewport queries.
- **Camera**: Zoom is clamped to `[0.25, 2.50]` around the focal point; overscroll past `contentBounds` applies rubber-band damping (`overshoot / (1 + |overshoot| / 240)`) followed by a `~220ms` critically damped spring rebound on release/wheel-idle (instant under `prefers-reduced-motion: reduce`).

### 3. Single-Slider `gap` (`0–48px`) ↔ Corner Radius / Ring / Stack / Hero Coupling
- Controlled via toolbar slider, `⇧ + pinch` (`ctrlKey && shiftKey` wheel), or `⌘ + wheel` (`metaKey` wheel); double-clicking the slider icon resets `gap` to `8px`.
- `effectiveGapPx = gapPx * Math.min(1, zoom)`; `t = clamp(effectiveGapPx / 8, 0, 1)`; `cardRadiusPx = 12 * t`, `ringRadiusPx = cardRadiusPx + 2 * t`, `ringOffsetPx = 2 * t`, `stackEdgeOffsetPx = 4 * t`, `heroStartRadiusPx = cardRadiusPx`; `isMosaic = effectiveGapPx <= 1`.
- Applied consistently in both `waterfall` and `infinite` modes so `< 8px` smoothly converges rounded cards into a flush square-corner mosaic with inset selection rings and zero stack offsets.

### 4. Hybrid DOM + Canvas2D `<55%` Overview LOD & `media.token.issue_batch`
- **`zoom >= 0.55` (`detail` LOD)**: Chunk-virtualized DOM cards (~20–35 mounted nodes at 100% on 1440×900) carrying `--mw-*` styles, 4-axis readiness badges, score bars, and focus rings.
- **`zoom < 0.55` (`overview` LOD, 2% hysteresis to `0.57` during active gestures)**: Single zero-dependency `<canvas class="mw-sc-overview-canvas" data-spatial-lod="overview">` painting OKLCH `dominantTone` tiles, incrementally overlaying `<= 160px` cached `ImageBitmap` thumbnails, neutral selection frames, and optional status indicator dots; shares `SpatialIndex` math hit-testing for click, marquee selection, and double-click Hero Zoom, and degrades cleanly in jsdom without 2D context.
- **Batch media token RPC (`media.token.issue_batch`)**: Capped at 64 digests per call (`muweave/batch_limit_exceeded` above cap), validates `isSha256Digest`, `MEDIA_MIME_TYPES`, `sec-fetch-site`, and `casBlobPath` existence, returns `{ grants, missing }` (missing blobs reported rather than failing the batch), and keeps actual byte reads on `GET /api/muweave-dsh/media` (`Range` 200/206/416, `private, no-store`, `nosniff`, `CSP: default-src 'none'`). `SpatialMediaQueue` batches visible digests per microtask, limits concurrent decodes to 12, caches up to 512 `ImageBitmap`s in memory (never persisting media tokens to `localStorage`), and falls back gracefully to single `media.token.issue`.

### 5. Unclipped Full-Card Hero Zoom & Controlled Bind Target Dock
- **Hero Zoom (`hero-zoom.tsx`)**: Computes the unclipped screen rectangle directly from world coordinates + viewport rect + camera transform (or full element box in waterfall mode), mounts a top-level Portal inside `.mw-dsh-root` to escape `overflow: hidden` / header clipping, hides the source card with `opacity: 0`, and FLIP-animates from `heroStartRadiusPx` to the centered detail stage (`←/→` sibling navigation, `Esc` / backdrop reverse FLIP with focus restoration, instant transition under `prefers-reduced-motion: reduce`).
- **Eikona & Drama handoffs**: Eikona Hero Detail integrates Sunburst `WxH` status, score bar, controlled accept/reject, bind actions, and direct promotion into 2-up/4-up compare (`data-eikona-compare-grid="2|4"` preserved); Drama `assets-view` Hero Detail lists 4-axis readiness and affected shots calling `onInspectShot(shotRef)` into `ShotInspector`.
- **Bind Target Dock (`bind-dock.tsx`)**: Dragging 1+ selected cards (`>6px` threshold) reveals drop targets above the Floating Agent safe zone (with full button/keyboard parity in the multi-select bar):
  - Character/Scene master slots → controlled `eikona.asset.bind` (`role: 'character' | 'scene'` + `idempotencyKey`) when `handle` exists (or prompts `accept` / shot `reference` fallback);
  - Storyboard shot/scene slots → `shot.media.link` (`role: 'reference' | 'keyframe'`, emitting `data-eikona-bind-receipt="true"`);
  - Compare / Floating Agent `@` slots → zero-write immediate compare or `@` chip staging.

### 6. Authoritative Agent References, Reverse Focus, MCP (23 Tools) & Bundle Visual Summary
- **Bundle schema (`@yeisme/muweave-bundle`)**: `MuweaveMediaBlobRefV1` adds optional `aspectRatio?: number` (`[0.1, 10]`) and `dominantTone?: MuweaveOklchToneV1` (`l ∈ [0,1]`, `c ∈ [0,0.4]`, `h ∈ [0,360)`). `compiler.ts` parses PNG/JPEG/WebP dimensions in pure TS inside `putCasBlob` and propagates Eikona candidate dimensions in `normalizeEikonaPayload`, deriving deterministic non-orange low-chroma (`c <= 0.05`, hue outside `[30, 80]`) fallback tones without touching upstream owner SQLite databases.
- **Agent Reference Codec (`agent-ref.ts`)**: Formats `muweave://element/<encodedElementId>` with sorted optional query params (`artifact`, `run`, `handle`, `asset`, `shot`, `scene`, `sha256`). 「Copy link for agents」 defaults to compact `[MuWeaveRef uri=... owner=... ref=... digest=... role=... size=...] <title>` (multi-select Markdown list bounded to `32768` bytes with header and truncation count) plus a secondary `uri_only` mode. Fail-closed checks (`findPlaintextCredential`, `containsHostPath`) reject secrets, host paths, raw prompts, and media tokens; clipboard failures display an accessible copyable popover.
- **`@` Staging & Reverse Focus**: `stageItemsToFloatingAgent` stages `<= 8` items individually and folds `> 8` items into a single grouped manifest chip within the `32 KiB` per-send budget. Clicking an `@` chip or Workbench locate button publishes `pendingFocusRef` via `theater/registry.ts` (`openTheater(layout, { roomId, ref })`), switching to the owning room, selecting the card, and flying `⌘0` to center it.
- **RPC, MCP & Kit**: `bundle.refs.resolve` (cap 64 URIs) resolves `.muweave/` elements and matched sub-items with `stripHostPaths` + `findPlaintextCredential` filtering and zero raw prompt leakage. MCP Server exposes **23 tools** (`muweave_ref_resolve`, ZERO `job.approve`), 12 static resources, and `resources/templates/list` + `resources/read` for `muweave://element/{elementId}`. `muweave-creator` PTC registers `muweave_ref_resolve` and updated runtime skills.

### 7. Static Style Guard & Security Red Lines
- All spatial coordinates, gap, radii, ring offsets, stack offsets, marquee bounds, OKLCH placeholder tones, and Hero Zoom rectangles pass exclusively through `--mw-sc-*` and `--mw-hero-*` CSS custom properties declared on `.mw-dsh-root`, converted to `rem` (zero `px > 2` in `MUWEAVE_CORE_CSS`).
- Zero literal hex/rgb/hsl colors, zero orange hues (`[30, 80]`), neutral selection (`var(--mw-label)` / `var(--mw-line-strong)` / `var(--mw-selected)`, never `--mw-accent`), `@supports (backdrop-filter: blur(1rem))` around glass backdrops, `:focus-visible`, and `@media (prefers-reduced-motion: reduce)`.
- Zero `ctx.connection.rpc.handle`, zero duplicate React/non-seed Node modules in `packages/*/lib/client.js`, no `selectPanel` at startup, no `~/.dsh/profiles/web` mutation, never `-race`.

## Verification Strategy

- `openspec validate muweave-dsh-spatial-reference-canvas-v10 --strict --no-interactive`
- Targeted Vitest suites: `tests/agent-ref.test.ts`, `tests/spatial-host-rpc.test.ts`, `tests/muweave-mcp-server.test.ts`, `tests/kit.test.ts`, `tests/spatial-canvas-math.test.ts`, `tests/spatial-canvas-ui.test.tsx`, `tests/spatial-eikona-ui.test.tsx`, `tests/spatial-drama-workbench-ui.test.tsx`, `tests/styles-static.test.ts`, `tests/keymap.test.ts`, `tests/stage-keyboard.test.tsx`
- Full repo gate (no `-race`): `pnpm typecheck && pnpm test && pnpm build && pnpm pack:plugins && pnpm test:integration` (320+ synthetic fixture cards via `scripts/fixture-workspace.mjs`, `scripts/make-demo-workspace.mjs`, and `scripts/inner-e2e-runner.mjs` across waterfall `gap=8`, mosaic `gap=0`, infinite canvas, `<55%` overview LOD, unclipped Hero Zoom, Drama `assets-view` infinite wall, and MCP `muweave_ref_resolve` round-trip with 6-file redacted evidence bundle).
