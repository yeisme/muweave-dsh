# Tasks: muweave-dsh-spatial-reference-canvas-v10

## Wave 0: OpenSpec v10 Artifacts & Design Documentation

- [x] 0.1 Author OpenSpec change artifacts (`openspec/changes/muweave-dsh-spatial-reference-canvas-v10/{.openspec.yaml,proposal.md,design.md,tasks.md,specs/dsh-creator-surfaces/spec.md,specs/muweave-bundle/spec.md}`) and validate with `openspec validate muweave-dsh-spatial-reference-canvas-v10 --strict --no-interactive`.
- [x] 0.2 Author `docs/design/spatial-reference-canvas-v10.md`, append the v10 entry to `docs/design/README.md`, and update `docs/design/tab-room-mapping.md` documenting Eikona/Drama spatial view modes while explicitly preserving the 10-plugin / 12-room / 29-stage-tab invariant.

## Wave 1: Bundle Visual Summary, Agent Ref Codec, Host Batch/Resolve RPCs, MCP (23 Tools) & Kit PTC

- [x] 1.1 Extend `packages/muweave-bundle/src/{schema.ts,consumer.ts,compiler.ts,index.ts}` with optional backward-compatible `aspectRatio` / `dominantTone` (`MuweaveOklchToneV1`), pure TS PNG/JPEG/WebP header parsing, and browser-safe `agent-ref.ts` (`muweave://element/...` + `[MuWeaveRef ...]` / `uri_only` codec with fail-closed redaction).
- [x] 1.2 Extend `packages/dsh-muweave-core/src/{protocol.ts,host.ts}` with read-only `media.token.issue_batch` (64-item cap, partial `missing` reporting) and `bundle.refs.resolve` (up to 64 sanitized URIs) on `POST /api/muweave-dsh/rpc`.
- [x] 1.3 Extend `packages/dsh-muweave-core/src/mcp/server.ts` (23rd tool `muweave_ref_resolve`, zero `job.approve`, `resources/templates/list` + dynamic `resources/read` for `muweave://element/{elementId}`) and `packages/dsh-muweave-kit/src/index.ts` (PTC `muweave_ref_resolve` + runtime skills); add `tests/agent-ref.test.ts`, `tests/spatial-host-rpc.test.ts`, and update `tests/muweave-mcp-server.test.ts` & `tests/kit.test.ts`.

## Wave 2: Reusable Spatial Reference Canvas Engine (`packages/dsh-muweave-core/src/client/`)

- [x] 2.1 Implement `spatial-canvas/{types.ts,layout.ts,spatial-index.ts,density.ts,camera.ts,lod.ts}` covering dual-frontier radial masonry, $O(1)$ gap evaluation (`0–48px`), 1024px chunk index, `<8px` radius/ring/stack/Hero convergence, `25%–250%` focal zoom, rubber-band spring rebound, `mod+0` dual reset, and `<55%` Overview LOD (2% gesture hysteresis).
- [x] 2.2 Implement `spatial-canvas/{media-queue.ts,OverviewCanvas.tsx,hero-zoom.tsx,bind-dock.tsx,agent-export.ts,SpatialCanvas.tsx,index.ts}`, `rpc-client.ts` (`resolveMediaUrlBatch`), `floating-agent.tsx` (`stageItemsToFloatingAgent`), `theater/registry.ts` (`pendingFocusRef`), `keymap.ts` (dedicated `'spatial'` scope for `spatial-reset: mod+0` & `spatial-toggle-infinite: shift+i`, keeping `alt+1..9` & Desk v8 `stage` scope untouched), `workspace-shell.tsx` (`immersiveCanvas`), and `--mw-sc-*`/`--mw-hero-*` rules in `styles.ts`.
- [x] 2.3 Add `tests/spatial-canvas-math.test.ts` (350 & 10,000 cards, `<50ms` perf budget for 1,000 items) and `tests/spatial-canvas-ui.test.tsx`; verify `tests/styles-static.test.ts`, `tests/keymap.test.ts`, and `tests/stage-keyboard.test.tsx` pass 100%.

## Wave 3: Eikona, Drama & Workbench Integration + 320+ Card Playwright E2E

- [x] 3.1 Integrate `SpatialCanvas` into `packages/dsh-muweave-eikona/src/client.tsx` (remove 12-group truncation for 300+ cards, `waterfall (2-up/4-up) | infinite`, single-slider gap, Hero Zoom into detail & 2-up/4-up compare, drag-bind to character/scene masters & shots, Copy Agent Link & `@` staging); add `tests/spatial-eikona-ui.test.tsx`.
- [x] 3.2 Integrate `SpatialCanvas` into `packages/dsh-muweave-drama/src/{assets-view.tsx,client.tsx}` (`cards | table | infinite` 4-axis spatial wall, Overview readiness dots, Hero Zoom into `ShotInspector`, drag-bind to shots) and update `packages/dsh-muweave-workbench/src/client.tsx` (Agent Link export, optional spatial overview, reverse focus jump); add `tests/spatial-drama-workbench-ui.test.tsx`.
- [x] 3.3 Extend `scripts/fixture-workspace.mjs`, `scripts/make-demo-workspace.mjs`, and `scripts/inner-e2e-runner.mjs` with a 320+ synthetic PNG fixture verifying waterfall (`gap=8`), mosaic (`gap=0`), infinite canvas, `<55%` overview LOD, unclipped Hero Zoom, Drama `assets-view` infinite wall, redacted Copy Agent Link → MCP `muweave_ref_resolve` round-trip, and 6-file redacted evidence output.

## Wave 4: Full Verification Gate

- [x] 4.1 Run `openspec validate muweave-dsh-spatial-reference-canvas-v10 --strict --no-interactive`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm pack:plugins`, and `pnpm test:integration` (zero `-race`, zero redaction leaks, zero regression to v9 `dsh-muweave-canvas` & `dsh-muweave-assets`).
