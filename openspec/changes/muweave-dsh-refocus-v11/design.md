# Technical Design Summary: MuWeave DSH v11 Refocus

Canonical product scope and technical architecture live in:
- Product Brief (locked): [PRODUCT-BRIEF.md](../../../docs/design/refocus-v11/PRODUCT-BRIEF.md)
- Technical Specification: [TECH-SPEC.md](../../../docs/design/refocus-v11/TECH-SPEC.md)

## Key Architectural Decisions
1. **Code & Bundle Slimming (§0)**: Single workspace manifest (`scripts/workspace-manifest.mjs`), 14-chunk modular CSS under `packages/dsh-muweave-core/src/client/styles/` (`mountMuweaveStyleChunks` with hash replacement), core subpath exports with `sideEffects: false`, whitespace/CSS-template minification, and ratcheted bundle budget (`scripts/check-bundle-budget.mjs`, 5.6 MB -> <=2.9 MB).
2. **Safe Retirement & Migration (§1–§2)**: Retired RPCs (`stage3d.*`, `audio.mix.*`) return structured `muweave/action_retired`; legacy `stage3d-scenes.v1.json` / `audio-mix.v1.json` / CAS reference media remain intact; `tabs-presets.ts` performs non-destructive in-memory migration of `workspace-tabs.v1.json` and `visual_3d` presets; `creatorHostService.dispose()` + `protocolRevision = 11` prevent stale bundle hijack.
3. **Host-Native DSH Slots (§3)**: `MuweaveSurface` unifies theater and conversation `navigate`/`stageRefs` actions across `conversation.view` (orders 20–23), `conversation.input.dock` (order 20), `conversation.hero.frame` / `conversation.hero.options`, and keyed `tool.call.toolview` (supporting PTC nested wire names via `block.meta` + `sanitizeCardText`).
4. **Pure Projections & Real Data (`Measured<T>`) (§4)**: Shared zero-DOM projections (`core/src/projections/`) power guided milestones (`derived`), impact preview, 8 SVG charts (`C1`–`C8` with strict exclusion of `digest_placeholder` tones from C1 and strict multi-currency separation in C8), Sooty/Refto Asset Vault state + Canvas2D histogram + atomic/compensated `VaultBatchV1` undo, and dual-mode `SpatialTopologyV2`.
