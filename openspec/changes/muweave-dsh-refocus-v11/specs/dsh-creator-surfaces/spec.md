# MuWeave DSH v11 Refocus (dsh-creator-surfaces)

## ADDED Requirements

### Requirement: Creator plugin suite SHALL retire stage3d, audio, Pi/DSH artifacts, and draft room while consolidating to 4 header tabs
Creator plugins SHALL retire `dsh-muweave-stage3d`, `dsh-muweave-audio`, Pi/DSH artifact tabs (`pi-artifacts`, `dsh-artifacts`), `ComparePane`, and standalone `muweave-draft`, consolidating `script` into `drama` and `eikona` into `assets` with 4 `conversation.view` header tabs (`做剧总览`, `创作画布`, `资产库`, `剧本与分镜`), without calling `selectPanel` on startup or reading `.eikona/**`, `.auctra/**`, `.scaena/**`.

#### Scenario: Retired studio actions and consolidated conversation header tabs behave deterministically
- **WHEN** a host client invokes retired `stage3d.*` or `audio.mix.*` RPC actions or loads an active DSH conversation session
- **THEN** retired RPC actions SHALL return structured `{ ok: false, error: { code: "muweave/action_retired" } }`, legacy `stage3d`/`audio` JSON files SHALL remain untouched on disk, `conversation.view` SHALL register `muweave-workbench` (20), `muweave-canvas` (21), `muweave-assets` (22), and `muweave-drama` (23), `dsh-muweave-schedule` SHALL stay off the conversation header bar and register only under `conversation.session.header.views.actions`, and startup SHALL never invoke `selectPanel`

### Requirement: Host surfaces SHALL provide DSH-native guided production chrome and keyed tool-call cards
`@yeisme/dsh-muweave-workbench` and `@yeisme/dsh-muweave-kit` SHALL mount native `conversation.input.dock`, gated `conversation.hero.frame`/`conversation.hero.options`, and keyed `tool.call.toolview` renderers wired through `MuweaveSurface` and sanitized `presentationMeta`, leaving paid generation approval exclusively inside the human-approved UI flow.

#### Scenario: Guided dock and toolview cards gate cleanly and redact sensitive strings
- **WHEN** an active session is a MuWeave workspace or invokes `muweave_capability_estimate`, `muweave_job_request`, `muweave_drama_qc_report`, `muweave_ref_resolve`, `muweave_drama_shots_list`, or `muweave_bundle_sync`
- **THEN** non-MuWeave sessions SHALL render zero guided dock or hero DOM, `GuidedDock` SHALL surface the 6 milestones (`project_bible`..`handoff`) with 1 prioritized CTA without calling `submit()`, `tool.call.toolview` SHALL render rich cards (even for PTC nested calls via `block.meta`) with zero plaintext credentials, host paths, raw prompt excerpts, or media tokens, and `job.approve` SHALL remain UI-only with zero MCP approval tool

### Requirement: Unified Asset Vault SHALL implement pockets, piles, triage, histogram, and batch undo over real projections
`@yeisme/dsh-muweave-assets` SHALL consume pure `core/src/projections/` outputs using `Measured<T>`, providing Subject Pockets (`Hide|Tiles|Compact`), Candidate Piles, Triage counts, decoupled `Size`/`Spacing`, Canvas2D luma/RGB histograms, and atomic/compensated `VaultBatchV1` undo.

#### Scenario: Asset Vault triage, histogram, and undo respect real projection boundaries
- **WHEN** a creator views assets or performs a batch organize operation in Asset Vault
- **THEN** `Size` and `Spacing` sliders SHALL operate independently with corners converging to `0px` below `8px`, client histograms SHALL compute shadow/highlight clipping from thumbnails without remote calls, non-reversible owner writes SHALL set `undoable: false`, and reversible overlay actions SHALL undo via `⌘Z` within revision guards

### Requirement: Unified Spatial Canvas and 8 SVG charts SHALL stay dependency-free and compliant with static style gates
`@yeisme/dsh-muweave-canvas` and `@yeisme/dsh-muweave-workbench` SHALL deliver dual-mode `SpatialTopologyV2` (`reference_wall` <-> `story_flow`) with Lasso-to-Agent and 8 zero-dependency clickable SVG charts (`C1`–`C8`), passing `tests/styles-static.test.ts` and ratcheted bundle budgets with externalized React.

#### Scenario: Missing metrics remain unknown and all CSS chunks satisfy static compliance
- **WHEN** `.muweave/` lacks shot durations, cost amounts, or real image tones (`digest_placeholder` only)
- **THEN** projections SHALL return `{ kind: "unknown", reason }` rather than `0`, C1 Color Script SHALL exclude `digest_placeholder` tones, C8 SHALL separate currencies without summing across units, and `styles-static.test.ts` plus `scripts/check-bundle-budget.mjs` SHALL pass with externalized React/ReactDOM
