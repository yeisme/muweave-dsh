# MuWeave DSH v13 Go Kernel Bridge & Studio v12 Deep-Link Handoff

## Problem Statement
The local single-binary Go core (`~/.yeisme/bin/muweave`) now owns the authoritative `.muweave/` state machine (5-stage deterministic pipeline, Dual Hard Gates `waiting_bible_lock` / `waiting_spend_approval` with cross-site `403` protection, `/api/v1/assistant/*` hybrid Producer Agent with redacted `internal_trace[]`, SSE `/api/v1/events`, 11 stdio MCP tools, and singleflight `/media/*?w=360&fmt=webp` thumbnails), while `muweave-frame-studio` v12 splits heavy creative authoring surfaces into standalone `#/app/<id>` views (`analysis`, `script`, `breakdown`, `canvas`, `storyboard`). `muweave-dsh` must act as the Agent-Native conversation and orchestration entrypoint into that Go core without maintaining a duplicate TS state machine or re-implementing Studio views.

## Goals
1. **Single-Kernel Go Proxy & SSE Relay**: Connect `CreatorHostService` cleanly to loopback `127.0.0.1:4196` (or `MUWEAVE_KERNEL_URL`) with SSRF loopback checks, aligned `7e038cd` wire schema parsers, single upstream SSE relay (`/api/muweave-dsh/events` + `closure.events.poll` fallback), `/media/*?w=360&fmt=webp` ETag 304 passthrough, and honest `offline`/`unavailable` status without mock fallback.
2. **11-Tool Go MCP Federation & Dual Hard Gate Inviolability**: Bridge all 11 `~/.yeisme/bin/muweave mcp --stage all` tools into both `muweave-dsh-mcp` (`FEDERATED_MCP_TOOLS` = 27 + 11 = 38 tools) and `dsh-muweave-kit` (plus `muweave_producer_ask`) with strict allowlisting, workspace path fencing, credential/host-path redaction, and `Sec-Fetch-Site: same-origin` + `X-Muweave-Human-Action: 1` HTTP `403` enforcement on spend approvals.
3. **DSH Control Plane & Toolviews**: Surface sanitized `internal_trace[]`, Gate 1 / Gate 2 blockers, and cross-episode `taste_rules` compounding inside native DSH `toolview` cards (`InternalTraceCard`, `DualGateCard`, `TasteRuleCard`), `NeedsYouPill`, `AgentControlDrawer`, and `FloatingAgent` (`go-producer` mode) while respecting `agent_v12` bundle budgets.
4. **Studio v12 Deep-Link Handoff**: Provide `buildStudioDeepLink()` / `normalizeGoSafeRef()` normalizing bare Go `safe_ref` identifiers (e.g. `ep02_shot_001 -> shot:ep02_shot_001`) into validated Studio `#/app/<id>` URLs.

## Non-goals
- No second `.muweave/` pipeline or gate state machine persisted in TS.
- No fake/mock data when `muweave serve` or `~/.yeisme/bin/muweave` is unavailable.
- No bypass of Dual Hard Gates from bots, MCP tools, or non-human RPC callers.
- No changes to `~/.dsh/profiles/web` (port 3081).
