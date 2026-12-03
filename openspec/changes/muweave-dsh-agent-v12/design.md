# Technical Design Summary: MuWeave DSH v12 Agent Control Plane

## Key Architectural Decisions
1. **P3 Bot Roster, Subtree Budget & Needs-You Inbox (`packages/dsh-muweave-core/src/bot-task/`)**:
   - `BotRoster` (`bots.v1.json`) enforces at most 1 `manager` + 6 `worker` bots, rejects `job.approve` / wildcard grants (`BOT_CAPABILITY_FORBIDDEN`), and trips `circuit_open` after 3 consecutive `bot.circuit` failures requiring explicit `expectedRevision` reset.
   - `TaskLedger` (`tasks.v1.json`) marks in-flight tasks `orphaned` on restart and `stale` after `MUWEAVE_STALE_TASK_MS` (default 2h); `task.reconcile` polls linked owner jobs without auto-retrying (`RECONCILE_JOBS_UNRESOLVED` until settled) and requires `confirmFollowUp: true` + `idempotencyKey` for a follow-up task.
   - `task.cancel` cascades across child tasks and calls `CapabilityService.cancelJobsForTasks` to cancel `waiting_approval` / `queued` jobs while marking `running` jobs `reconcile_required`.
   - `computeSubtreeBudget` separates `usd` and `credits` across days and enforces `DELEGATION_BUDGET_EXCEEDED` against ancestor `budgetCeiling`s in `job.request`.
   - `InboxService` (`inbox.list`) aggregates `waiting_approval` jobs, `waiting_for_human` tasks, `orphaned`/`stale` tasks & `reconcile_required` jobs, and `circuit_open` bots with `0600` atomic `inbox-snoozes.v1.json`.
   - `FleetBridge` (`packages/dsh-muweave-core/src/host/fleet-bridge.ts`) stays opt-in (`DSH_FLEET_BRIDGE=1`), loopback-only, fail-soft (1.5s timeout), and redacted.
2. **Semantic Snapshot, Batch Query, Memory & Learnings (`packages/dsh-muweave-core/src/agent-context/`)**:
   - `buildAgentSnapshot` reads `.muweave/` and stores read-only across `production | canvas | assets | drama | charts`, emitting deterministic `@1..@N` refs (and `stableLocator` only when unique) without changing UI state.
   - `executeBatchQuery` dispatches up to `BATCH_QUERY_MAX_CALLS = 8` allowlisted read-only actions (`muweave/batch_limit_exceeded` above 8), rejects eval fields (`muweave/batch_action_not_allowlisted` / `muweave/batch_eval_rejected`), and classifies errors as `transient | permanent`.
   - `MemoryStore` (`memory.v1.json`, `0600`, max 1024 B/entry, max 200 entries) and `LearningsStore` (`learnings.v1.json`, `0600`, `userConfirmed`) reject plaintext credentials, host paths, and raw prompts with `MEMORY_SENSITIVE_CONTENT_REJECTED` / `LEARNING_SENSITIVE_CONTENT_REJECTED`.
   - `buildSkillGuide` emits self-versioned `[muweave:skill] v<pkg> protocol=<rev>` markdown mirroring `CREATOR_CHINESE_SKILLS`.
   - MCP server exposes 27 sanitized tools and 16 resources; `@yeisme/dsh-muweave-kit` registers 8 `bot-tools`.
3. **Agent Control UI, FloatingAgent & Kit v2 (`packages/dsh-muweave-core/src/client/`, `packages/dsh-muweave-kit/src/client.tsx`)**:
   - `NeedsYouPill` renders live inbox counts (`—` when unknown/unavailable) in `TheaterPage`; `AgentControlDrawer` (`Mod+Shift+A` respecting `isEditableTarget`, `Escape` focus restore) provides Inbox label filters, reconcile-only actions for `orphaned`/`stale`, circuit reset, collapsible idle bots, and approval handoff to `GenerationDrawer` without `job.approve`.
   - `FloatingAgentOverlay` adds target Bot switching (`bot.session.get/bind`, surfacing `BOT_SESSION_UNAVAILABLE` + bind CTA) and `@mem:` candidate insertion sharing the 32 KiB composer byte budget with `@` element refs.
   - `KitMainPage` adds Playbook Apps v2 delegation (`task.delegate` with worker + `budgetCeiling`) and the `记忆与经验` tab for memory/learnings CRUD and live `agent.skill.guide` inspection.
4. **Verification & Ratcheted Bundle Budget (`scripts/`)**:
   - `scripts/bundle-budget.json` activates `agent_v12` (+5% tight ratchet above measured v12 bundles).
   - `scripts/inner-e2e-runner.mjs` and `scripts/smoke-3082.mjs` verify all v12 RPC, UI, Playwright, and `3082` live-host invariants with redacted evidence bundles and untouched `~/.dsh/profiles/web`.
