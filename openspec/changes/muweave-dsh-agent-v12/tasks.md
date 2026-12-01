# Tasks: MuWeave DSH v12 Agent Control Plane

## Wave A1 — P3 Reliable Orchestration, Inbox & Optional `dsh-fleet` Bridge
- [x] Implement `bot.upsert`, `bot.circuit`, `task.reconcile`, `task.handoff`, `inbox.list`, subtree `budgetCeiling` enforcement, cascade `task.cancel` job cancellation, and loopback `FleetBridge` (`packages/dsh-muweave-core/src/bot-task/*`, `capabilities/*`, `host/fleet-bridge.ts`, `tests/bot-p3-orchestration.test.ts`, `tests/fleet-bridge.test.ts`).

## Wave A2 — Semantic Snapshot, Batch Query, Skill Guide, Memory & Learnings
- [x] Implement `agent.snapshot`, `agent.batch_query`, `agent.skill.guide`, `memory.*`, `learnings.*`, MCP 27 tools / 16 resources, and Kit 8 `bot-tools` (`packages/dsh-muweave-core/src/agent-context/*`, `mcp/server.ts`, `packages/dsh-muweave-kit/src/bot-tools.ts`, `tests/agent-snapshot-batch.test.ts`, `tests/agent-memory-learnings.test.ts`, `tests/bot-kit-tools.test.ts`, `tests/muweave-mcp-server.test.ts`, `tests/kit.test.ts`).

## Wave A3 — Agent Control Drawer, FloatingAgent `@mem:` & Kit Studio v2
- [x] Implement `NeedsYouPill`, `AgentControlDrawer` (`Mod+Shift+A`), `agent-control.css.ts`, `FloatingAgent` target-bot switch & `@mem:` shared 32 KiB budget, and Kit Playbook Apps v2 + `记忆与经验` tab (`packages/dsh-muweave-core/src/client/agent-control/*`, `floating-agent.tsx`, `triggers.ts`, `theater/TheaterPage.tsx`, `packages/dsh-muweave-kit/src/client.tsx`, `tests/agent-control-ui.test.tsx`).

## Wave A4 — OpenSpec, Bundle Budget, E2E, `3082` Live Smoke & Docs Closeout
- [x] Author OpenSpec `muweave-dsh-agent-v12` and pass `openspec validate muweave-dsh-agent-v12 --strict --no-interactive`.
- [x] Ratchet `scripts/bundle-budget.json` (`agent_v12`, +5% ceiling) and pass `pnpm pack:plugins` & `tests/deploy-guard.test.ts`.
- [x] Extend `scripts/inner-e2e-runner.mjs` & `scripts/smoke-3082.mjs` with v12 agent control plane assertions and pass `pnpm typecheck && pnpm build && pnpm test && pnpm test:integration`.
- [x] Deploy `--phase 4` to isolated `~/.dsh-test` (`3082`), pass `tests/smoke-3082.test.ts` + `scripts/smoke-3082.mjs`, verify `~/.dsh/profiles/web` mtime untouched, and update `README.md` & `CHANGELOG.md`.
