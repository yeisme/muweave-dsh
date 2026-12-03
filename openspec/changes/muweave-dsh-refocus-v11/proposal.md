# MuWeave DSH v11 Refocus: Agent-Native AI Producer Cockpit

## Problem Statement
MuWeave DSH grew to 10 UI plugins, 12 theater rooms, and 29 stage tabs (5.6 MB uncompressed browser bundles), crowding the creator workspace with heavy standalone tool clones (`stage3d`, `audio`), internal harness debug views (`Pi Artifacts`, `DSH Artifacts`), fragmented asset lists (`eikona`, `drama/assets-view`, `assets`), and fragmented canvases (`canvas` vs v10 `spatial-canvas`), while leaving DSH's strongest agent-native slots (`tool.call.toolview`, `conversation.input.dock`, `conversation.hero.frame`) underused.

## Goals
1. **Focus & Slim Down**: Remove `dsh-muweave-stage3d`, `dsh-muweave-audio`, `Pi/DSH Artifacts` UI, and standalone `muweave-draft` room; disable `.pi/` & harness ingestion by default (`--include-harness` opt-in).
2. **Consolidate IA (10 → 6 Plugins, 4 Conversation Header Tabs)**: Unify `dsh-muweave-script` + `drama` (`剧本与分镜`) and `dsh-muweave-eikona` + `assets` (`资产库`), fold `draft` into Canvas notes, keep `schedule` optional (off header), and expose `做剧总览 | 创作画布 | 资产库 | 剧本与分镜` in `conversation.view`.
3. **Guided Production & Native Tool Cards**: Mount `conversation.hero.frame` launchpad, `conversation.input.dock` 1-row milestone bar, modification impact-radius guard, and native `tool.call.toolview` cards replacing raw JSON.
4. **Unified Canvas, Asset Vault & Actionable Charts**: Unify v10 `SpatialCanvas` with story-flow swimlanes and Lasso-to-Agent; upgrade Asset Vault with Sooty/Refto-inspired Subject Pockets, Candidate Piles, Triage sidebar, decoupled Size/Spacing, Canvas2D histogram, and Batch Undo; add 8 real-data SVG charts (`C1`–`C8`).

## Non-goals
- No multitrack DAW audio mixing or 3D viewport rigging inside DSH (delegated to `sonora` tools / `muweave-frame-studio` / `noemi-director`).
- No invented metrics or `0` masking unknown costs/measures.
- No direct reads/writes to `.eikona/**`, `.auctra/**`, `.scaena/**` SQLite databases, and no modifications to `~/.dsh/profiles/web`.
