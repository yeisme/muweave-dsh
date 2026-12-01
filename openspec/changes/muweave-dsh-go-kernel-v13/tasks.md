# Tasks: `muweave-dsh-go-kernel-v13`

- [x] Implement pure `studio-link.ts` (`STUDIO_V12_APPS`, `buildStudioDeepLink`, `normalizeGoSafeRef`, `buildStudioDeepLinkFromPendingAction`) and unit tests.
- [x] Implement `go-kernel/` (`bin.ts`, `types.ts`, `client.ts`, `events.ts` immediate `: connected` flush, `mcp-bridge.ts`) and host RPC / SSE / 3s poll fallback / media proxy / inbox integration with `projectMatch` alignment.
- [x] Bridge 11 Go MCP tools into `muweave-dsh-mcp` (`FEDERATED_MCP_TOOLS` = 38) and `dsh-muweave-kit` (`registerGoKernelTools`, `muweave_producer_ask`), align PTC persona, `skill-guide`, and read-only `batch_query` allowlist, with bot grant isolation.
- [x] Implement `InternalTraceCard`, `DualGateCard` (live Go `project`/`ledger`/`pending_approvals` + `projectMatch`), `TasteRuleCard`, `QcTrafficLightCard` (live `muweave_lint_shots`/`muweave_audit_check`), `CostApprovalCard` / `SyncStatusBar`, `NeedsYouPill`, `AgentControlDrawer` (5-app launcher + mismatch warning), `⌘K` Studio entries, and `FloatingAgent` (`go-producer` session auto-resume + `#/agent`).
- [x] Add parity, golden-90s zero-mock integration, UI tests, `go_kernel_v13` bundle budget ratchet, OpenSpec validation, offline E2E, and `3082` live smoke evidence.
