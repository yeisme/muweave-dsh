# Spatial Reference Canvas & Agent Asset References v10 (dsh-creator-surfaces)

## ADDED Requirements

### Requirement: Spatial Reference Canvas engine SHALL provide radial masonry, chunk indexing, bounded camera, and non-conflicting shortcuts
`@yeisme/dsh-muweave-core/client/spatial-canvas` SHALL provide equal-width (`220` world px), aspect-preserving radial masonry with $O(1)$ gap evaluation (`0–48px`), 1024px chunk indexing, `25%–250%` focal zoom with spring rebound, and dedicated `'spatial'` keymap bindings `spatial-reset` (`mod+0`) and `spatial-toggle-infinite` (`shift+i`), keeping `Alt+1..9` and Desk v8 `stage` scope untouched.

#### Scenario: Dual-semantic mod+0 reset and Shift+I toggle preserve Alt+1..9 and Desk v8 stage scope
- **WHEN** a creator presses `Shift+I` in a non-editable spatial canvas context, pans/zooms Infinite mode, selects cards and presses `⌘0` / `Ctrl+0`, then clears selection and presses `⌘0` / `Ctrl+0` again
- **THEN** `Shift+I` SHALL toggle Infinite mode with `WorkspaceShell` `immersiveCanvas` collapsing `RoomHero`, the first `mod+0` SHALL frame the selected bounding box, the second `mod+0` SHALL return to `(0, 0)` at `zoom = 1.0`, `groupBindings(MUWEAVE_KEYMAP).spatial` SHALL isolate both bindings, and `Alt+1..9` (`global`) plus Desk v8 `stage` bindings SHALL remain intact

### Requirement: Single-slider gap 0-48px SHALL converge corners, selection rings, stack edges, and Hero start radius to 0px below 8px
The density controller SHALL accept `gap ∈ [0, 48]` (default `8px`, double-click slider icon resets `8px`) via slider, `⇧ + pinch`, or `⌘ + wheel`, and SHALL smoothly converge `cardRadiusPx`, `ringRadiusPx`, `ringOffsetPx`, `stackEdgeOffsetPx`, and `heroStartRadiusPx` to `0px` as `effectiveGapPx = gapPx * min(1, zoom)` drops below `8px` in both `waterfall` and `infinite` modes.

#### Scenario: Dragging gap from 48px to 0px yields zero column jump and flush mosaic tiling
- **WHEN** the user sweeps `gap` across `48px → 8px → 0px` via slider, `⇧ + pinch` (`ctrlKey && shiftKey` wheel), or `⌘ + wheel` (`metaKey` wheel) and double-clicks the slider icon
- **THEN** cards SHALL reposition with zero column jump and flush zero-seam tiling (`borderRadius = 0px`) at `gap = 0`, inset selection rings and zero stack offsets SHALL apply in both `waterfall` and `infinite` modes, and double-clicking the slider icon SHALL reset `gap` to `8px`

### Requirement: Hybrid DOM and Canvas2D Overview LOD SHALL render 300+ items below 55% zoom with batched media tokens
`SpatialCanvas` SHALL mount chunk-virtualized DOM cards at `zoom >= 0.55` and switch below `55%` (2% hysteresis to `0.57`) to a zero-dependency Canvas2D overview layer (`data-spatial-lod="overview"`) painting OKLCH `dominantTone` tiles and `<= 160px` LRU `ImageBitmap` thumbnails (cap 512) using `media.token.issue_batch` (64-item cap, 12 concurrent decodes, memory-only tokens).

#### Scenario: Zooming below 55% across 320+ cards avoids DOM bloat and RPC storms
- **WHEN** a workspace with 320+ reference items zooms from `100%` to `40%`
- **THEN** `SpatialCanvas` SHALL render `data-spatial-lod="overview"` with a single Canvas2D layer (with shared `SpatialIndex` hit-testing and jsdom fallback) and `O(1)` card DOM nodes, `SpatialMediaQueue` SHALL batch grants in chunks of at most 64 via `media.token.issue_batch` over `GET /api/muweave-dsh/media` (falling back to `media.token.issue` on legacy hosts), and zero tokens SHALL be stored in `localStorage`

### Requirement: Unclipped full-card Hero Zoom SHALL project world coordinates into a top-level Portal for Eikona and Drama
Double-clicking any card (including partially clipped or `<55%` Overview cards) or pressing `Enter`/`Space` SHALL compute its unclipped screen rect from world coordinates and launch a top-level `.mw-dsh-root` Portal FLIP Hero Zoom (`←/→` stepping, `Esc` focus return, instant under `prefers-reduced-motion: reduce`) into Eikona detail / 2-up & 4-up compare and Drama `ShotInspector`.

#### Scenario: Partially clipped card launches unclipped Portal Hero Zoom and promotes to compare or ShotInspector
- **WHEN** a creator double-clicks a partially clipped card in Eikona or Drama `assets-view` Infinite mode
- **THEN** Hero Zoom SHALL render the unclipped card in a top-level `.mw-dsh-root` Portal without header or container clipping, hide the source card without layout shift, allow direct promotion to Eikona 2-up/4-up compare (`data-eikona-compare-grid="2|4"`) or Drama `ShotInspector`, and return focus on `Esc`

### Requirement: Bind Target Dock and room integrations SHALL preserve 10 plugins, 12 rooms, 29 stage tabs, and v9 rooms
Dragging selected cards (`>6px`) SHALL reveal a Bind Target Dock above the Floating Agent safe zone (with keyboard parity) for character/scene masters, shots, compare, and `@` slots. Embedding spatial views in `muweave-eikona`, `muweave-drama`, and `muweave-workbench` SHALL preserve 10 plugins, 12 rooms, 29 stage tabs, and v9 `dsh-muweave-canvas` and `dsh-muweave-assets`.

#### Scenario: Drag-binding reference cards obeys controlled write boundaries without mutating room counts
- **WHEN** a creator drags selected Eikona cards onto a character master slot or storyboard shot slot in the Bind Target Dock, or switches Drama `assets-view` to `infinite`
- **THEN** character/scene master slots SHALL invoke controlled `eikona.asset.bind` with an `idempotencyKey` (prompting `accept` or shot `reference` fallback when no `handle` exists), shot slots SHALL invoke `shot.media.link` with `data-eikona-bind-receipt="true"`, compare/`@` slots SHALL perform zero writes, Eikona SHALL remove the legacy 12-group cap, Drama `assets-view` SHALL support `cards | table | infinite`, and `getTheaterRooms()` SHALL remain unchanged

### Requirement: Creator surfaces SHALL expose Copy Link for Agents, batched @ staging, reverse focus, and Kit PTC resolution
Eikona, Drama, and Workbench SHALL expose 「Copy link for agents」 (default `[MuWeaveRef ...]` Markdown, secondary `uri_only`, fallback copy popover) and `@` staging (`<= 8` individual chips; `> 8` grouped chip `<= 32 KiB`). Clicking a staged `@` chip or locate button SHALL publish `pendingFocusRef` to open the owning room and frame via `⌘0`; Kit SHALL register PTC tool `muweave_ref_resolve`.

#### Scenario: Batch @ staging and reverse focus navigate directly to the target card
- **WHEN** a creator selects 12 reference cards and clicks 「@ 注入助手」, then later clicks an element `@` chip or Workbench locate button
- **THEN** the 12-card selection SHALL fold into one bounded manifest chip (`<= 32 KiB`) free of host paths, credentials, raw prompts, or media tokens, clicking an element reference SHALL switch to its owning room, select the item, and center it on the spatial canvas, and `muweave-creator` runtime skills SHALL instruct agents to call `muweave_ref_resolve`

### Requirement: Spatial canvas and Hero Zoom surfaces SHALL pass static token style and bundle red-line checks
All v10 spatial canvas, Overview LOD, Bind Target Dock, and Hero Zoom styles across the 10 DSH plugins SHALL pass `tests/styles-static.test.ts` using `--mw-sc-*` / `--mw-hero-*` vars in `rem`, zero `px > 2`, zero literal colors, zero orange hues (`[30, 80]`), neutral selection without `--mw-accent`, `@supports` backdrop-filter, `:focus-visible`, and `prefers-reduced-motion`.

#### Scenario: Static style guard verifies all spatial tokens and zero regressions
- **WHEN** `tests/styles-static.test.ts` scans all 10 DSH plugin packages and `pnpm build` bundles browser outputs
- **THEN** zero ad-hoc inline styles, literal colors, `px > 2` rules, orange hues, or `--mw-accent` selection rules SHALL be reported, and zero duplicate `react` / `react-dom` or non-seed Node modules SHALL appear in `packages/*/lib/client.js`
