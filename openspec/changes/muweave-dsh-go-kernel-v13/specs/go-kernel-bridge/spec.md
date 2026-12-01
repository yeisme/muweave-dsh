# MuWeave DSH v13 Go Kernel Bridge (go-kernel-bridge)

## ADDED Requirements

### Requirement: Loopback Go Kernel HTTP Proxy, SSE Relay, and Media Passthrough SHALL Preserve Single State Truth
`CreatorHostService`, `GoKernelHttpClient`, and `GoKernelEventRelay` SHALL proxy read/write Go kernel endpoints strictly on validated loopback HTTP origins without duplicating `.muweave/` state in TS, expose `/api/muweave-dsh/events` SSE + `closure.events.poll` cursor fallback, passthrough `/media/*?w=360&fmt=webp` with ETag 304 semantics, and report honest `offline`/`unavailable` status without mock fallback.

#### Scenario: Go kernel online/offline transitions, SSE relay, and media ETag passthrough work without local state duplication
- **WHEN** `CreatorHostService` handles `closure.status`, `closure.assistant.turn`, `/api/muweave-dsh/events`, `closure.events.poll`, or `/api/muweave-dsh/media?source=go-kernel`
- **THEN** live Go kernel state, `internal_trace[]`, `pending_actions[]`, SSE events, and ETag `304` responses SHALL flow through cleanly with redacted host paths/credentials, and an unreachable Go kernel SHALL report `{ available: false, status: 'offline' }` with zero fabricated data

### Requirement: Federated 11-Tool Go MCP Bridge and Dual Hard Gates SHALL Prevent Approval Bypass and Path Escape
`GoMcpStdioBridge`, `FEDERATED_MCP_TOOLS`, and `registerGoKernelTools` SHALL expose the exact 11 allowlisted `~/.yeisme/bin/muweave mcp` tools plus `muweave_producer_ask` while enforcing workspace path fencing, bot grant prohibition (`closure.spend.approve`), and `Sec-Fetch-Site: same-origin` + `X-Muweave-Human-Action: 1` HTTP `403` guards on spend approvals.

#### Scenario: Non-allowlisted tools, out-of-root paths, and non-human or cross-site spend approvals are rejected
- **WHEN** a caller invokes an unallowlisted MCP tool, supplies a path outside `allowedRoots`, assigns `closure.spend.approve` to a bot, or calls `closure.spend.approve` without same-origin browser headers
- **THEN** the bridge and host RPC handler SHALL reject the request with `muweave/tool_not_allowlisted`, `muweave/path_outside_workspace`, `BOT_CAPABILITY_FORBIDDEN`, or HTTP `403 APPROVAL_REQUIRED`

### Requirement: DSH Native Control Plane, Toolviews, and Studio Deep Links SHALL Surface Trace, Dual Gates, and Taste Compounding
`NeedsYouPill`, `AgentControlDrawer`, `FloatingAgentOverlay`, `WorkspaceShell`, and the Go toolviews SHALL surface Dual Hard Gate queues, live Go MCP schemas, workspace `projectMatch` alerts, `taste_rules`, `internal_trace[]`, `go-producer` session auto-resume, and all 5 `#/app/<id>` Studio deep links within `go_kernel_v13` bundle budgets.

#### Scenario: Studio deep links normalize bare Go refs and DSH UI surfaces trace, gates, and taste rules cleanly
- **WHEN** `buildStudioDeepLinkFromPendingAction` receives `{ target_route: '#/app/storyboard', safe_ref: 'ep02_shot_001' }` or creators inspect `AgentControlDrawer`, `WorkspaceShell` `⌘K`, `FloatingAgentOverlay`, and toolviews
- **THEN** bare refs SHALL normalize to `shot:ep02_shot_001` under validated Studio origins, live Go MCP schemas and `projectMatch` warnings SHALL render accurately, `go-producer` SHALL auto-resume the latest session without `localStorage` prompt storage, DOM text SHALL contain zero plaintext credentials, host paths, or query tokens, and `go_kernel_v13` bundle budgets SHALL pass
