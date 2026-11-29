# Tasks: MuWeave DSH v11 Refocus

See detailed file boundaries and machine-checkable assertions in `docs/design/refocus-v11/TECH-SPEC.md` §5.

## Phase 1 — Subtraction & Baseline Integration
- [x] **WO-1.0**: Baseline integration (`feat/v10-spatial-canvas` + cherry-pick `wt/header-arch` -> `integration/v11`, Gate B0/B1 green, OpenSpec skeleton validated)
- [x] **WO-1.1**: Single Workspace Manifest (`scripts/workspace-manifest.mjs`) + sync build/pack/e2e/vitest/tsconfig/styles-static
- [x] **WO-1.2**: Retire `dsh-muweave-stage3d` & `dsh-muweave-audio` (packages, stores, host RPC -> `muweave/action_retired`, MCP 23->21 tools, styles, tests)
- [x] **WO-1.3**: Remove Pi/DSH Artifacts UI & ComparePane; disable `.pi/` & DSH artifact ingestion by default (`--include-harness` / `--prune-harness`); fix `muweave_bundle_overview` write side effect
- [x] **WO-1.4**: Single preset & room redirect/migration registry (`tabs-presets.ts`), pin semantics, and 30s `pendingFocusRef` TTL
- [x] **WO-1.5a**: Merge `dsh-muweave-script` into `dsh-muweave-drama` (`scenes` segment with 4 sub-views, `handoff`, `compare`)
- [x] **WO-1.5b**: Migrate legacy `muweave-draft` into `dsh-muweave-canvas` (`flow` segment, remove auto-sync side effect)
- [x] **WO-1.5c**: Expose strictly 4 MuWeave `conversation.view` Header tabs (`做剧总览`, `创作画布`, `资产库`, `剧本与分镜`) + `MuweaveSurface` + view router
- [x] **WO-1.6**: Decompose `styles.ts` into 14 modular CSS chunks + dead code cleanup + z-index tokens + `prefers-reduced-transparency` + `core/client/spatial` subpath
- [x] **WO-1.7**: Split `host.ts` into `host/{bus,dispatch,handlers/*}`, add `protocolRevision=11`, `host.info`, `dispose()`, and `StaleHostBanner`
- [x] **WO-1.8**: Add esbuild minification/metafile, ratcheted `scripts/check-bundle-budget.mjs`, and guarded `scripts/deploy-test-profile.mjs` (`~/.dsh-test` only)
- [x] **WO-1.9**: Update docs (`tab-room-mapping.md`), `inner-e2e-runner.mjs`, add `smoke-3082.mjs`, and add the 3082 smoke/integration verification path. Live 3082 deployment and smoke execution remain pending until the main controller performs the authorized test-profile deployment.

## Phase 2 — Guided Production + Native Tool Cards + Unified Asset Vault
- [ ] **WO-2.1**: Implement `core/src/projections/` (`measured`, `production-index`, `guided`, `impact`, `cost-meta`, `vault`, `histogram`)
- [ ] **WO-2.2**: Host RPC (`guided.*`, `impact.preview`, `vault.*`) + unified tool `definitions.ts` + MCP updates
- [ ] **WO-2.3**: Native `tool.call.toolview` cards in `dsh-muweave-kit` (6 target keys + 3 compat keys + `presentationMeta` sanitization)
- [ ] **WO-2.4**: Guided UI in `dsh-muweave-workbench` (`GuidedDock`, `HeroScaffold`, `HeroStatusChip`, `guided.*` templates, `anchors[]` batch estimate)
- [ ] **WO-2.5**: Unified Asset Vault in `dsh-muweave-assets` (absorb `dsh-muweave-eikona` & `drama/assets-view`, 7 Sooty/Refto interactions, retire `dsh-muweave-eikona`)
- [ ] **WO-2.6**: Shared versioned media URL cache + `toneSource` provenance
- [ ] **WO-2.7**: Phase 2 E2E, docs, ratcheted budget update, and `3082` verification

## Phase 3 — Unified Product-Grade Spatial Canvas
- [ ] **WO-3.1**: Pluggable `SpatialTopologyV2` (`radial` / `lanes` / `pinned`), `clusterNodes`, `deriveCanvasEdges`
- [ ] **WO-3.2**: Dual-mode `wall` / `flow` Studio in `dsh-muweave-canvas` + pinned board persistence + Mermaid export deduplication
- [ ] **WO-3.3**: Lasso-to-Agent multi-select bar (`surface.stageRefs`), reverse focus (`pendingFocusRef` / focus token), and Phase 3 E2E

## Phase 4 — Actionable Decision Charts
- [ ] **WO-4.1**: P0 charts `C1`–`C4` projections, `charts.projection` RPC, and client pixel tone measurement
- [ ] **WO-4.2**: P0 charts `C1`–`C4` lightweight SVG UI + `Chart-to-Agent` locate/dispatch + static chart checks
- [ ] **WO-4.3**: P1 charts `C5`–`C8` projections & SVG UI (`CostMetaV1` multi-currency honesty + 200-job window header)
- [ ] **WO-4.4**: Phase 4 E2E, redacted evidence bundle, final `3082` verification
