# MuWeave DSH v12 Agent Control Plane

## Problem Statement
Following v11's surface refocus and decision-chart suite, multi-agent creative execution still lacked a unified P3 reliability layer and creator-facing control plane: stale or orphaned tasks had no bounded reconcile-without-retry flow, worker circuit breakers and subtree delegation budgets were not enforced across restarts, agents lacked compact `@1..@N` semantic snapshots and declarative read-only batching, and creators had no single Needs-You inbox, `@mem:`/`@learning:` continuity memory loop, or Playbook Apps v2 delegation surface inside DSH.

## Goals
1. **P3 Reliable Orchestration & Needs-You Inbox (Wave A1)**: Add `bot.upsert` (1 manager + max 6 workers, zero `job.approve` grant), `bot.circuit` (`circuit_open` after 3 consecutive failures with `expectedRevision` reset), `task.reconcile` (verify owner state, never auto-retry, idempotent `confirmFollowUp`), `task.handoff` (permission-intersection `HandoffBriefV1`), `inbox.list` (`needs_approval` / `needs_info` / `needs_reconcile` / `circuit_open` + snoozes), subtree budget ceiling enforcement (`DELEGATION_BUDGET_EXCEEDED`), cascade `task.cancel` cancelling queued/waiting child jobs, and an optional loopback-only `dsh-fleet` bridge (`DSH_FLEET_BRIDGE=1`).
2. **Semantic Agent Context & Memory Loop (Wave A2)**: Add `agent.snapshot` (`@1..@N` refs without mutating active UI room), `agent.batch_query` (allowlisted read-only batching capped at 8 calls with `muweave/batch_limit_exceeded` and zero eval), `agent.skill.guide` (`[muweave:skill] v...`), 3-tier `memory.*` (`studio_prefs` / `project_memory` / `episode_notes`), and user-confirmed `learnings.*` rejecting plaintext credentials, host paths, and raw prompts; expose 27 safe MCP tools, 16 MCP resources, and 8 `bot-tools`.
3. **Creator Agent Control UI & Kit Studio v2 (Wave A3)**: Mount `NeedsYouPill` and `⌘⇧A` (`Mod+Shift+A`) `AgentControlDrawer` in `TheaterPage`, wire `FloatingAgent` target-bot thread switching (`BOT_SESSION_UNAVAILABLE` bind CTA) and `@mem:` trigger sharing the 32 KiB send byte budget, and upgrade Kit with Playbook Apps v2 delegation + `记忆与经验` studio.
4. **Gate, Bundle Budget & Live Verification (Wave A4)**: Ratchet `scripts/bundle-budget.json` (`agent_v12`), expand real-host Playwright E2E and `3082` live smoke, and update `README.md`, `CHANGELOG.md`, and OpenSpec.

## Non-goals
- No `job.approve` bypass from bots, MCP tools, Kit playbooks, or `AgentControlDrawer`.
- No automatic re-execution of `orphaned` or `stale` tasks/jobs on host startup or reconcile.
- No plaintext credentials (`sk-*`, `Bearer`, cookies), host filesystem paths, or raw prompts persisted in `.muweave/`, `memory.v1.json`, `learnings.v1.json`, or test evidence.
- No modifications to `~/.dsh/profiles/web` (port 3081).
