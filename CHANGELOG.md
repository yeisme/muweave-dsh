# Changelog

All notable milestones of the MuWeave DSH Creator Plugin Suite & `.muweave/` workspace bundle are documented here.

## v13.3 — Localized Go stages and read-only project directory (2026-12-03)

- Workbench, DualGateCard, AgentControlDrawer and FloatingAgent share the six-step production labels from Studio v12. The two waiting states have distinct Chinese labels, and completed projects show 6/6.
- `closure.projects.list` proxies loopback `GET /api/v1/projects` and returns sanitized summaries, availability and workspace alignment. Creators can resolve a mismatch through Studio `#/projects`. The `project.switched` event refreshes subscribed DSH views.
- The floating Go Producer shows the current stage from its existing status request. `/status`, `/plan`, `/audit`, `/budget` and `/export` fill an editable draft for the creator to send.
- Static gates and isolated fixtures cover stage rendering, shared exports, RPC registration and project activation routes. The 3082 smoke checks the project directory response and visible stage text in Workbench and the drawer. The coordinator locks the bundle budget from the merged build measurements. [Verification workflow](docs/architecture/dev-workflow-and-gates.md)

## v13.2 — UI Craft Polish, 88 KB Bundle Slimming, Architecture/Skills Docs & Automated Quality Gates (2026-12-02)

- **Shell, Control Drawer & Floating Agent Polish (`dsh-muweave-core` / `dsh-muweave-kit`)**:
  - Anchored `AgentControlDrawer` cleanly to the right edge (`flex-direction: row`, `z-index: var(--mw-z-portal)` on `.mw-dsh-root.mw-ac-drawer-portal`), prioritized `circuit_open` triage, localized inbox labels/summaries, and enriched `projectMatch` mismatch notices with workspace ID & project title.
  - Stabilized `.mw-dsh-topbar` (`flex-shrink: 0`), horizontal tablist scrolling, and bottom stage padding (`7.5rem`) so desktop `FloatingAgentOverlay` never obscures room controls; narrow viewports (`<= 900px`) auto-collapse `FloatingAgent` to `pill` on mount.
  - Removed duplicate close button (`× ×`) on staged chips in `FloatingAgentOverlay`, added readable bot labels, `data-fa-go-session-select="true"` Go session selector, SSE/poll live status indicator, and clickable Studio `#/app/<id>` / `#/agent` `safe_refs` across `FloatingAgentOverlay` and `InternalTraceCard`.
- **Room Localization & Bundle Slimming (`assets` / `canvas` / `workbench` / `schedule` / `drama` / `kit`)**:
  - Removed duplicated `SpatialCanvas` + `SPATIAL_CSS_CHUNK` from `dsh-muweave-workbench` (replaced with 1-click navigation to `muweave-canvas`), shrinking `workbench` from `644,156 B` to `555,386 B` (`v13_2_polish` budget gate) and adding a live `本地 Go 核能力` status card plus accurate all-ready empty hint.
  - Localized `Asset Vault` (single top segment bar hiding duplicate `.mw-dsh-tablist`, 8 triage slices, View popover with `data-mw-view-trigger="true"`, bounded dark-mode cards/selects), `Canvas` (`聚类方式`, compact `renderWallSummary` non-image cards), `Schedule` (single month bar + localized backlog statuses), `Drama` (`qcExpanded` collapsed by default + `localizeQcFinding`), and dedicated `Kit` hero lede.
- **Architecture Docs, 7th Runtime Skill & Automated Quality Gates**:
  - Added 7th scoped runtime skill `muweave-go-closure-studio` in `dsh-muweave-kit`.
  - Upgraded `AGENTS.md`, `docs/INTEGRATIONS.md`, `docs/README.md`, `docs/design/README.md`, and created `docs/architecture/go-kernel-and-studio-bridge-v13.md`, `docs/architecture/skills-and-agent-workflows.md`, and `docs/architecture/dev-workflow-and-gates.md`.
  - Added `scripts/check-ui-gates.mjs` (`pnpm check:gates`), `pnpm verify:all` (`typecheck` -> `check:gates` -> `test` -> `build` -> `pack:plugins`), `scripts/dev-chain.mjs` Herdr helper, and `tests/ui-gates.test.ts` AST/CSS/RPC/MCP/doc gate assertions.

## v13 / v13.1 — Local Go Kernel Bridge, 11 MCP Tools, Dual Hard Gates & Studio v12 Deep Links (2026-12-01)

- **Local Go Kernel Bridge (`@yeisme/dsh-muweave-core/go-kernel`)**:
  - Bridged `~/.yeisme/bin/muweave` (`serve` HTTP `127.0.0.1:4196` + `mcp --stage all`) as the single source of truth via loopback-only `GoKernelHttpClient`, bounded `GoKernelEventRelay` (200-event ring buffer, `/api/muweave-dsh/events` SSE with immediate `: connected` startup flush + `closure.events.poll` 3s client fallback), `/api/muweave-dsh/media?source=go-kernel` ETag `304` passthrough, and 11-tool `GoMcpStdioBridge` expanding MCP to **38 tools** (27 DSH + 11 Go).
  - Enforced Dual Hard Gates (`waiting_bible_lock` / `waiting_spend_approval`) across HTTP (`Sec-Fetch-Site: same-origin` + `X-Muweave-Human-Action: 1` `403` guard), Bot grants (`BOT_CAPABILITY_FORBIDDEN` for `closure.spend.approve`), `batch_query` allowlist (`closure.status`, `closure.assistant.capabilities`, `go.mcp.list` read-only), and multi-workspace vs `:4196` `projectMatch` (`matched` / `mismatch` / `unbound`) comparison without mutating `.muweave/`.
- **Toolviews, Control Plane & Studio v12 5-App Handoff**:
  - Added `InternalTraceCard`, `DualGateCard` (supporting live Go MCP `project` / `ledger` / `pending_approvals` schemas + `projectMatch` alert), `TasteRuleCard`, and live `muweave_lint_shots` / `muweave_audit_check` `QcTrafficLightCard` parity.
  - Added 5 standalone Studio v12 `#/app/{analysis,script,breakdown,canvas,storyboard}` deep links in `AgentControlDrawer` and `⌘K` Command Palette (`studio-*`), plus `FloatingAgentOverlay` `go-producer` session auto-resume (`closure.assistant.sessions.list|get`), lightweight history, **"新建会话"**, and **`#/agent`** handoff; ratcheted `scripts/bundle-budget.json` (`go_kernel_v13`).

## v12 — Agent Control Plane, Semantic Context & Memory Loop (2026-12-01)

- **P3 Reliable Orchestration & Optional `dsh-fleet` Bridge (Wave A1)**:
  - Added `bot.upsert` (1 manager + max 6 workers, `BOT_CAPABILITY_FORBIDDEN` blocking `job.approve`), `bot.circuit` (`circuit_open` after 3 consecutive failures requiring `expectedRevision` reset), `task.reconcile` (polls owner state without auto-retry; `RECONCILE_JOBS_UNRESOLVED` until settled; idempotent `confirmFollowUp`), `task.handoff` (permission-intersection `HandoffBriefV1`), and `inbox.list` (`needs_approval` / `needs_info` / `needs_reconcile` / `circuit_open` + atomic `0600` snoozes).
  - Enforced unit-separated subtree `budgetCeiling` (`DELEGATION_BUDGET_EXCEEDED`), cascade `task.cancel` cancelling `waiting_approval`/`queued` child jobs while marking `running` jobs `reconcile_required`, and optional loopback-only fail-soft `FleetBridge` (`DSH_FLEET_BRIDGE=1`).
- **Semantic Snapshot, Bounded Batch Query, Memory & Learnings (Wave A2)**:
  - Added `agent.snapshot` (`muweave.agent-snapshot.v1` with deterministic `@1..@N` refs across 5 views, read-only), `agent.batch_query` (allowlisted read-only batch capped at 8 calls -> `muweave/batch_limit_exceeded`, zero eval), and `agent.skill.guide` (`[muweave:skill] v...`).
  - Added 3-tier `MemoryStore` (`memory.*`, `studio_prefs` / `project_memory` / `episode_notes`) and user-confirmed `LearningsStore` (`learnings.*`) rejecting plaintext credentials (`sk-*`), host paths (`/Users/...`), and raw prompts (`MEMORY_SENSITIVE_CONTENT_REJECTED` / `LEARNING_SENSITIVE_CONTENT_REJECTED`); expanded MCP to **27 safe tools / 16 resources** and Kit to **8 `bot-tools`**.
- **Needs-You Drawer, FloatingAgent `@mem:`, Kit Playbook v2 & Verification (Wave A3–A4)**:
  - Mounted `NeedsYouPill` + `⌘⇧A` (`Mod+Shift+A`) `AgentControlDrawer` (Inbox filters, reconcile-only guard for `orphaned`/`stale`, circuit reset, collapsible idle bots, zero `job.approve` bypass) in `TheaterPage`.
  - Added target-bot switching (`BOT_SESSION_UNAVAILABLE` bind CTA) and `@mem:` staging sharing the 32 KiB composer byte budget in `FloatingAgentOverlay`, plus Playbook Apps v2 delegation and the `记忆与经验` studio in `KitMainPage`.
  - Ratcheted `scripts/bundle-budget.json` (`agent_v12`), added real-host Playwright E2E + `3082` live smoke drawer checks, and validated OpenSpec `muweave-dsh-agent-v12`.

## v11 Phase 4 — Actionable Decision Charts (2026-11-30)

- Added pure projection pipelines for **8 actionable decision charts (`C1`–`C8`)** in `@yeisme/dsh-muweave-core/projections` (`C1` Color Script + OKLCH client pixel tone measurement excluding `digest_placeholder`, `C2` Pacing Curve, `C3` Shot Readiness Matrix with marquee selection, `C4` Asset Health Funnel, `C5` Dual Timeline, `C6` Character Share & Co-occurrence, `C7` Take Quality & Repeated-Job `parentJobId` lineage without fabricating retry counts, `C8` Episode Cost & Elapsed Ledger with multi-unit `CostMetaV1` honesty and `"统计窗口：最近 200 个作业"` header).
- Added `charts.projection` host RPC (`muweave/batch_limit_exceeded` when `charts.length > 8`) and `muweave://chart/{chartId}` MCP resource template covering all 8 `ChartId`s.
- Built zero-extra-dependency lightweight SVG charts (`C1`–`C8`) in `@yeisme/dsh-muweave-workbench`'s 「决策图表」 stage tab with `Chart-to-Agent` locate/stage (`surface.stageRefs`, never calling `job.approve`), ratcheted `phase4` bundle budget, and Phase 4 Playwright E2E + `3082` live smoke verification.

## v11 Phase 3 — Unified Product-Grade Spatial Canvas (2026-11-30)

- Refactored `SpatialCanvas` into pluggable `SpatialTopologyV2` layout engines (`radial`, `lanes`, `pinned`), world-coordinate `EdgesLayer` viewport culling, Canvas2D Overview edge rendering & scene bundling (>2,000 edges), and pure `clusterNodes` (`hue` / `score` / `character`) & `deriveCanvasEdges` (`inherits_master`, `first_last_frame`, `impact`, `relation`).
- Unified `@yeisme/dsh-muweave-canvas` (`order: 42`, `group: 'core'`) into dual-mode **Reference Wall (`wall`)** & **Story Flow (`flow`)** studio backed by `deriveStoryFlow`, pinned `canvas.board.save` (`expectedRevision` + UTF-8 `<= 2 KiB` note validation), toggleable `OutlineDrawer` sharing pure `exportCanvasMermaid` (`@yeisme/dsh-muweave-core/canvas-mermaid`), and zero automatic `bundle.sync` side effects.
- Wired Lasso-to-Agent (`surface.stageRefs` with `<=8` individual lines / `>8` grouped header + list / `<=32 KiB` redaction & truncation), `batch_estimate` (`openGeneration({ anchors })`), reverse focus across `RefCapsuleCard` / `SessionViewBound` / `pendingFocusRef`, and feature-detected `uiConversation.userText` `[MuWeaveRef ...]` capsules.

## v11 Phase 2 — Guided production and Unified Asset Vault (2026-11-30)

- Consolidated Phase 2 into **6 DSH plugins**, **7 theater rooms** including `muweave-modules`, and **4 conversation Header Tabs**.
- Retired `@yeisme/dsh-muweave-eikona` as a standalone plugin and moved its candidate wall, master bindings, Continuity Bible, compare, triage, pockets, and four-axis readiness flows into `@yeisme/dsh-muweave-assets`.
- Added the Workbench `GuidedDock`, `HeroScaffold`, and six-milestone production axis across the `引导`, `诊断`, and `项目绑定` segments.
- Shipped 19 native Kit tools with sanitized `tool.call.toolview` cards, plus **23 MCP tools** and **11 static resources**.
- Updated offline Phase 2 Playwright E2E and the 3082 smoke contract to verify guided production, Asset Vault search and batch feedback, native card redaction, and the 6-plugin / 7-room surface map.

## v11 Phase 1 — Creator surface refocus (2026-11-29)

- Completed the Phase 1 surface map: 7 DSH plugins, 8 theater rooms including `muweave-modules`, 20 stage tabs, and exactly 4 MuWeave `conversation.view` Header Tabs: `做剧总览`, `创作画布`, `资产库`, and `剧本与分镜`.
- Retired the 3D Director Stage and Audio Studio rooms. Their seven RPC actions return `muweave/action_retired` with `retiredIn: 'v11'`. Existing owner data remains available only through its documented compatibility path.
- Merged the Script room into Drama's `scenes` segment and moved the legacy Draft room into Canvas's `flow` segment. The retired `pi-artifacts`, `dsh-artifacts`, `stage3d`, `audio`, `script`, and `draft` entries are recorded in the Phase 1 redirect table.
- Added the 3082-only live smoke entry point and strengthened the inner E2E runner with four-tab cardinality checks plus redacted forbidden-label scans across every Header Tab and theater room.

## v9 — Modular Header Architecture (2026-11-28)

- Added the modular theater header, built-in `muweave-modules` manager, role presets, pin/reorder persistence, and the Canvas / Assets rooms that Phase 1 later consolidates behind the v11 surface map.
- Added the workspace tabs RPC family, spatial canvas persistence, Mermaid export, and the corresponding sanitized CLI/MCP contracts.

## v8 — Continuity Bible, Automated QC Gate, Offline Client Review Deck & 9:16 Safe-Zone (2026-11-27)

- **Project Continuity Bible (`project.bible.get/set`)**:
  - Added `ContinuityBibleStore` (`continuity-bible.v1.json`, `0600` atomic write, `.corrupt-*` backup, hex validation, `expectedRevision` optimistic locking → `muweave/bible_revision_conflict`, credential/host-path guard → `muweave/invalid_bible_input`).
  - Added 「片场连续性圣经」 (`.mw-bible-card`) inside Eikona's `masters` tab with save and 「`@` 注入助手」 staging, plus `eikona-bible-1440x900.png` E2E capture.
- **Automated Episode QC Gate (`drama.qc.report`)**:
  - Added zero-cost 5-pillar `runEpisodeQc` (opening hook/duration, visual/audio/CAS/lip-sync risk, blocked 4-axis assets, director review gate, compliance disclosure) returning `0–100` score and `readyForDelivery`.
  - Added collapsible `.dr-qc-strip` in Drama `storyboard` & `timeline` with clickable shot findings opening `ShotInspector`.
- **SRT/WebVTT Subtitles, Offline Client Review Deck HTML & Safe Feedback Import**:
  - Extended `drama.export.manifest` & `muweave export` with `srt_subtitles`, `webvtt_subtitles`, and zero-CDN `review_deck_html` (HTML/`</script>`-escaped 9:16 preview + `review-feedback.json` download; `--bundle-dir` also writes `subtitles.srt`).
  - Added `DramaReviewStore.importFeedback` & `drama.shot.review.import` (skipping `locked` shots as `skipped_locked` by default) plus Timeline 「导入甲方反馈 JSON」 upload UI.
- **9:16 Safe-Zone Overlay, CLI & MCP (18 Tools / 8 Resources)**:
  - Added opt-in `9:16 安全区` toggle & non-interactive `.dr-safe-zone-overlay` in `AnimaticPlayer`.
  - Added CLI `muweave bible`, `muweave qc`, `muweave review import`, MCP `muweave_project_bible` & `muweave_drama_qc_report` (18 tools, zero `job.approve`), and resources `muweave://project/bible` & `muweave://drama/qc` (8 resources).

## v7 — Custom Engine Bridge, Multi-Episode Non-Destructive Cut & NLE Portable Export (2026-11-27)

- **Zero-Secret Custom Engine Bridge**:
  - Added `CustomAdapterStore` (`custom-adapters.v1.json`, `0600` atomic write, `.corrupt-*` backup) storing env var names (`authEnvVar`) only, rejecting plaintext secrets (`sk-*` / `Bearer`), and enforcing strict SSRF/HTTPS validation (`ADAPTER_HTTPS_REQUIRED`, `ADAPTER_PRIVATE_NET_FORBIDDEN`).
  - Added `openai_http`, `comfyui_http`, and no-shell `cli_wrapper` builders, 3 presets (`openai-image`, `openai-tts`, `comfyui-local`), zero-cost `testCustomAdapter` probe, RPCs `adapter.custom.list|save|remove|test`, CLI `muweave adapters`, MCP `muweave_adapters_manage`, and Kit's `.kit-adapter-card` UI with client-side plaintext secret blocking.
- **Multi-Episode Non-Destructive Cut Layer**:
  - Added `DramaCutStore` (`drama-cuts.v1.json`, `0600` atomic write, `expectedRevision` optimistic locking → `muweave/cut_revision_conflict`) and `applyEpisodeCut` overlay with RPCs `drama.cut.get|set|reset`, CLI `muweave cut`, MCP `muweave_drama_cut_manage` (16 tools total, still zero `job.approve`), and multi-episode `.dr-episode-bar` switchers + inline cut controls in Drama and Script.
- **FCPXML 1.10, Jianying Draft & Portable Bundle Export**:
  - Extended `drama.export.manifest` and `muweave export` with `fcpxml_1_10` (`*.fcpxml`), `jianying_draft_v1` (`draft_content.json`), `--episode` filtering, and `--bundle-dir` portable CAS media export (`media/<sha12>.<ext>`, zero host paths or secrets), plus Timeline 「导出 FCPXML」 & 「导出剪映草稿」 buttons.

## v6 — Orchestration Control Plane & Open Engine Ecosystem (2026-11-27)

- **Tri-Surface Orchestration Control Plane**:
  - Added `OrchestrationPanel` inside `GenerationDrawer` (`生成任务 | 编排与断路器`) with `bot.pause` circuit-breaker toggle (`expectedRevision` + `idempotencyKey`), `orphanedCount` alert, expandable `task.trace`, and `task.cancel` cascade receipts.
  - Added `muweave bots list|pause|resume` and `muweave tasks list|trace|cancel` CLI commands.
  - Expanded MCP server to 14 tools and 6 resources (`muweave_orchestration_status`, `muweave_task_trace_or_cancel`, `muweave://orchestration/tasks`), continuing to never expose `job.approve`.
- **Capability Doctor & Opt-In Local Preview Adapter**:
  - Added `runCapabilityDoctor` and `muweave doctor --capabilities [--json|--agent]` with zero-cost remediation guidance per blocked reason.
  - Added opt-in zero-cost `LOCAL_PREVIEW_ADAPTER` (`demo.image.preview`, `costUnit: 'none'`) gated strictly behind `MUWEAVE_LOCAL_PREVIEW_ADAPTER=1` (OFF by default).
- **Workbench Visual Closure & E2E Coverage**:
  - Localized blocked tool reasons in Workbench's rightbar via `unavailableReasonLabel` (keeping raw codes in `data-reason` & `title`), placed `<kbd>C</kbd>` inside `对比基线` to eliminate right-edge clipping, and added 4 new `1440×900` E2E captures (`kit-cli-mcp`, `shortcuts-modal`, `drama-inspector-open`, `orchestration-drawer`).

## v5 — Tri-Surface Creator CLI, Local/Remote MCP & Global UX (2026-11-27)

- **Creator CLI & Demo Showcase**: Added `muweave` CLI (`status`, `shots list`, `review set|batch`, `export`, `schedule`, `diagnose`, `migrate report`, `demo seed`, `mcp`) with human, `--json`, and `--agent` (`spec_version=1.0`) sanitized outputs, plus `seedDemoWorkspace` (`雨夜怀表 · 第 1 集`).
- **Local stdio & Remote Streamable HTTP MCP Server**: Added zero-dependency MCP JSON-RPC 2.0 server (`2024-11-05` & `2025-03-26`) with 12 sanitized tools, 5 `muweave://*` resources, 3 prompts, fail-fast `REMOTE_AUTH_TOKEN_REQUIRED` on non-loopback HTTP binds, and `crypto.timingSafeEqual` Bearer auth.
- **DSH Kit Sync & Global UX**: Registered 4 narrow agent tools (`muweave_drama_shots_list`, `muweave_drama_review_set`, `muweave_drama_export`, `muweave_project_diagnose`) and `muweave-cli-mcp-assist` skill; added CLI & MCP config card in `cli-cards`, `?` `ShortcutsHelpModal`, theater room badges, per-chip `@` removal + room-aware quick prompt chips, `ShotInspector` bottom filmstrip, storyboard keyword search, and Timeline Markdown review summary copy.

## v4 — Full-Product 7-Room Polish & Cross-Room Linkage (2026-11-27)

- Added `unavailableReasonLabel` zh/en mapping, `navigateToTheaterRoom`, and 7-room quick jump commands in `⌘K` Command Palette.
- Expanded `BUILTIN_CREATOR_TEMPLATES` to 5 practical short-drama recipes; added Kit category filters, 「复制提示词」, and 「直接去生成」.
- Upgraded Eikona with one-click 「绑定到分镜」 (`shot.media.link`) + 「去分镜台查看」 and gallery filters; upgraded Script with enhanced dual-timeline cards, vertical-drama duration estimates, and linear screenplay reader mode.
- Added Schedule month navigation header + backlog search/domain filters, and synced Drama review badges + 6-track readiness dots into the Draft room.

## v3 — Productization, P2/P3 Closure & Cross-Platform E2E (2026-11-27)

- Closed P2 Project Management with `project.migration.report` (`ProjectStore.migrationReport()` + Workbench read-only Migration Report block) and 3-step empty-workspace Onboarding Card.
- Closed P3 Multi-Agent Orchestration with cross-day budget `windowSummaries` (`last7Days`, `allTime`) and per-delegation `budgetCeiling`.
- Added Episode Production Readiness Strip, multi-select `drama.shot.review.batch` + `@` batch staging, and Director keyboard accelerators in `ShotInspector` and `AnimaticPlayer`.
- Added macOS + Linux dual-platform Playwright E2E runner with 6-file redacted evidence bundles and `1440×900` / `390×844` visual verification.

## v2 — Drama Studio Production Workstation (2026-11-27)

- Delivered `DramaReviewStore` (`drama-reviews.v1.json`, `0600` atomic write, `expectedRevision` optimistic locking, `.corrupt-*` quarantine) and sanitized rough-cut exporter (`cut_manifest_v1`, `cmx3600_edl`, `shotlist_csv`).
- Delivered 6-role `ShotInspector`, zero-dependency HTML5 `AnimaticPlayer` (`9:16` / `16:9`), 3-track interactive `TimelineView`, `SideBySideView` scene coverage linkage, `AssetsView` blocked-shot reverse impact lookup, and P3 `task.cancel` cascade cancellation + paused/orphaned health alerts.

## v0.1.0 — Foundation Suite & Workbench v8 (2026-11-24)

- Initial release of `@yeisme/muweave-bundle`, `@yeisme/dsh-muweave-core`, and the 6 DSH creator plugins (`workbench`, `eikona`, `script`, `drama`, `kit`, `schedule`) with single-entry Drama Theater shell, token-based visual system, v8 stage axis & compare views, F1–F3 project management, Schedule v2, capability gateway, and multi-agent P0–P2 foundation.
