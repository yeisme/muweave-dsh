# MuWeave DSH v12 Agent Control Plane (agent-control-plane)

## ADDED Requirements

### Requirement: P3 orchestration SHALL enforce bot limits, circuit breakers, orphan reconcile without auto-retry, subtree budgets, and cascade job cancellation
`BotTaskService` and `CapabilityService` SHALL enforce a 1-manager / max-6-worker roster without `job.approve` grants, trip `circuit_open` after 3 consecutive failures requiring `expectedRevision` reset, reconcile `orphaned`/`stale` tasks without automatic retries, enforce unit-separated `budgetCeiling` across task subtrees, and cascade `task.cancel` to active child jobs.

#### Scenario: Orphan reconcile, circuit breaker, subtree budget, and cascade cancel behave deterministically
- **WHEN** a host restarts with an in-flight task, a worker records 3 consecutive failures, a child task requests a job exceeding an ancestor `budgetCeiling`, or a parent task with queued/waiting child jobs is cancelled
- **THEN** the in-flight task SHALL transition to `orphaned` and `task.reconcile` SHALL verify owner status without auto-retrying (`RECONCILE_JOBS_UNRESOLVED` until settled), `bot.circuit` SHALL open `circuit_open` requiring `expectedRevision` to reset, `job.request` SHALL fail with `DELEGATION_BUDGET_EXCEEDED`, `task.cancel` SHALL cancel `waiting_approval`/`queued` child jobs while marking `running` jobs `reconcile_required`, and bots SHALL never invoke `job.approve`

### Requirement: Semantic agent context SHALL provide read-only snapshots, bounded batch queries, versioned skill guide, and sanitized 3-tier memory and learnings
`handleAgentContextAction` and the MCP/Kit tool layers SHALL expose `agent.snapshot` (`@1..@N` refs), `agent.batch_query` (max 8 allowlisted read-only calls), `agent.skill.guide` (`[muweave:skill] v...`), 3-tier `memory.*`, and user-confirmed `learnings.*`, while rejecting plaintext credentials, host paths, and raw prompts.

#### Scenario: Snapshot preserves room state, batch query enforces limit 8, and sensitive memory/learnings are rejected
- **WHEN** an agent calls `agent.snapshot`, submits `>8` calls to `agent.batch_query`, queries `agent.skill.guide`, or writes `sk-...` or `/Users/...` via `memory.upsert` or `learnings.record`
- **THEN** `agent.snapshot` SHALL emit `@1..@N` refs without altering the active theater room, `agent.batch_query` SHALL reject `>8` calls with `muweave/batch_limit_exceeded`, `agent.skill.guide` SHALL return `[muweave:skill] v...`, and sensitive writes SHALL fail with `MEMORY_SENSITIVE_CONTENT_REJECTED` or `LEARNING_SENSITIVE_CONTENT_REJECTED`

### Requirement: Creator UI SHALL mount NeedsYouPill, Mod+Shift+A AgentControlDrawer, FloatingAgent bot/@mem: composer, and Kit v2 studio
`TheaterPage`, `FloatingAgentOverlay`, and `KitMainPage` SHALL expose `NeedsYouPill`, keyboard-accessible `AgentControlDrawer` (`Mod+Shift+A` respecting editable inputs, `Escape` focus restore), target-bot session binding with `@mem:` shared 32 KiB staging, and Playbook Apps v2 delegation plus `记忆与经验` management without any `job.approve` bypass.

#### Scenario: Drawer, FloatingAgent, and Kit v2 operate safely across live theater and smoke checks
- **WHEN** a creator opens `AgentControlDrawer` via `NeedsYouPill` or `Mod+Shift+A`, switches target bot or types `@mem:` in `FloatingAgentOverlay`, or delegates a Playbook v2 task and edits memory/learnings in `KitMainPage`
- **THEN** `AgentControlDrawer` SHALL expose Inbox filters, reconcile-only actions for `orphaned`/`stale` items, `circuit_open` reset, and collapsible idle bots, `FloatingAgentOverlay` SHALL surface `BOT_SESSION_UNAVAILABLE` with bind CTA and redact sensitive `@mem:` content within the 32 KiB budget, `KitMainPage` SHALL delegate bounded tasks and enforce `MEMORY_SENSITIVE_CONTENT_REJECTED`, and `job.approve` SHALL remain unreachable from every bot and drawer control
