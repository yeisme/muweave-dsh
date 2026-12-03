# Architecture & Design: `muweave-dsh-go-kernel-v13`

## Boundaries
- **Go Core (`~/.yeisme/bin/muweave`)**: Canonical local `.muweave/` state, 5-stage deterministic pipeline, Dual Hard Gates, Producer Agent `/api/v1/assistant/*`, SSE `/api/v1/events`, 11 MCP tools, thumbnail cache.
- **`muweave-dsh` Host**: Loopback-only HTTP client (`GoKernelHttpClient`), single-connection upstream SSE relay (`GoKernelEventRelay`, 200-item redacted ring buffer), process-reusing stdio MCP bridge (`GoMcpStdioBridge` with strict 11-tool allowlist and workspace path fence), and same-origin human-action guard on `closure.spend.approve` / `closure.taste_rule.toggle`.
- **`muweave-dsh` Client**: Thin shared SSE/poll store (`closure-events.ts`), `NeedsYouPill` + `AgentControlDrawer` P1/P2 Go inbox surface, `FloatingAgent` live trace pill + `go-producer` thread + active taste badge, and `dsh-muweave-kit` native toolview cards (`InternalTraceCard`, `DualGateCard`, `TasteRuleCard`). Heavier UI stays in `dsh-muweave-kit` so shared `dsh-muweave-core/client` remains well under the `agent_v12` `workbench` byte limit.
- **Studio v12 Deep Links (`studio-link.ts`)**: Pure helper normalizing bare Go `safe_ref` values into Studio `intentRefPattern` (`shot:`, `bible:`, `scene:`, `beat:`) over loopback HTTP / explicit HTTPS origins without userinfo, credentials, `?token=`, or host paths.
