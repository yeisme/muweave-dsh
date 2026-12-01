# Tasks: `muweave-dsh-go-kernel-v13`

- [x] Implement pure `studio-link.ts` (`buildStudioDeepLink`, `normalizeGoSafeRef`, `buildStudioDeepLinkFromPendingAction`) and unit tests.
- [x] Implement `go-kernel/` (`bin.ts`, `types.ts`, `client.ts`, `events.ts`, `mcp-bridge.ts`) and host RPC / SSE / media proxy / inbox integration.
- [x] Bridge 11 Go MCP tools into `muweave-dsh-mcp` (`FEDERATED_MCP_TOOLS`) and `dsh-muweave-kit` (`registerGoKernelTools`, `muweave_producer_ask`), with bot grant isolation.
- [x] Implement `InternalTraceCard`, `DualGateCard`, `TasteRuleCard`, `CostApprovalCard` / `SyncStatusBar` updates, and wire `NeedsYouPill`, `AgentControlDrawer`, and `FloatingAgent` (`go-producer`, live trace, active taste badge).
- [x] Add parity, golden-90s zero-mock integration, UI tests, OpenSpec validation, offline E2E, and `3082` live smoke evidence.
