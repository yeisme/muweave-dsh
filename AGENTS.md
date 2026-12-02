# MuWeave DSH Creator Plugin Suite

This pnpm workspace targets Node.js `>=22.19.0`, TypeScript 5.9 and the DeepSeek Harness web host. The six plugins support `engines.dsh >=0.2.2-rc.2 <0.3.0`. Keep React 18 external in browser bundles.

## Tech stack and layout

Two shared packages and six active plugins live under `packages/`. Packaging and integration fixtures use the list in [workspace-manifest.mjs](scripts/workspace-manifest.mjs).

| Package | Responsibility |
| --- | --- |
| `muweave-bundle` | CLI (`init`, `bind`, `sync`, `inspect`, `validate`, `doctor`), official owner collectors and browser-safe `@yeisme/muweave-bundle/consumer` SDK |
| `dsh-muweave-core` | Shared RPC, SSE and media routes, Go kernel bridge, MCP federation, reconcile ledger, theater shell and floating agent |
| `dsh-muweave-workbench` | Production overview, guided steps, project binding and decision charts |
| `dsh-muweave-drama` | Auctra scenes, Scaena shot lists, asset readiness, review and editorial handoff |
| `dsh-muweave-canvas` | Spatial reference wall, flow canvas, selection and agent references |
| `dsh-muweave-assets` | Unified asset vault, Eikona candidates, masters, triage and shot usage |
| `dsh-muweave-kit` | `muweave-creator` PTC preset, seven scoped runtime skills, templates, narrow tools and native tool cards |
| `dsh-muweave-schedule` | Calendar and backlog using `schedule.list/plan/clear` and the local `schedule.v1.json` board |

The six plugin rooms plus the built-in `muweave-modules` room make seven. The four conversation Header Tabs are Production, Canvas, Assets and Script & Shots. [Surface map](docs/architecture/muweave-bundle-and-dsh-surfaces.md)

## Architecture boundaries

- Keep Eikona visual assets, Auctra screenplays, Scaena storyboards, Sonora audio and the template registry under their respective owners. Check initialization markers (e.g. `.scaena/project.json`, `.auctra/`) before calling official `--json` or `handoff` contracts. Direct reads and writes of owner databases or private metadata are prohibited.
- Within `.muweave/`, the bundle CLI materializes rebuildable projections. The local Go kernel owns authoritative project, gate, spend and taste state alongside them. Rebuild only the projections. Preserve the workspace directory and Go-owned files.
- Register exact `ctx.connection.fetch` routes under `/api/muweave-dsh/*`. Return structured `{ ok, data, error }` envelopes from RPC, a stream from events and bytes from media. Catch route errors. Never register `ctx.connection.rpc.handle`.
- Externalize React, React DOM and non-seed Node modules in DSH lazy-CJS browser bundles. Never call `selectPanel` at startup or mutate the user's `~/.dsh/profiles/web`.
- Keep plaintext credentials, raw prompts, provider payloads, absolute host paths and full chain-of-thought out of `.muweave/`, UI storage, logs and test evidence. Expose only sanitized trace summaries. Run `-race` only on explicit human request for the specific scope.

## Local Go Kernel Bridge (v13 / v13.2)

- Proxy Go HTTP only to a validated loopback origin (default `http://127.0.0.1:4196`). Relay `/api/v1/events` via `/api/muweave-dsh/events` with an immediate SSE comment. After a 3-second open timeout, fall back to `closure.events.poll` with the sequence cursor.
- `~/.yeisme/bin/muweave mcp --stage all` supplies 11 allowlisted, workspace-fenced stdio tools. The DSH MCP server federates 38 in total. Kit's `muweave_producer_ask` uses the separate HTTP Producer session API.
- Respect both Dual Hard Gates. A Go HTTP `409` with `waiting_bible_lock` or `waiting_spend_approval` requires human action. The host returns `403` for unauthorized approval requests. `closure.spend.approve` requires a same-origin browser and explicit human intent. Agents, bots and MCP can request a ticket only.
- Inspect `projectMatch` before a closure action. On `mismatch` or `unbound`, align the selected workspace with the project served by Go. Show offline or unavailable status when the probe fails. Hand off to validated Studio v12 `#/app/<id>` or `#/agent` links using only safe refs. [Go kernel and Studio bridge](docs/architecture/go-kernel-and-studio-bridge-v13.md)

## Parallel development

Follow `product-dev-chain` and `agent-launch`. AGY owns product decisions and coordinates acceptance. Use at most one Claude on this machine for technical design (`--model opus --permission-mode plan`). Run Codex implementation tasks in separate Herdr Git worktrees with disjoint file ownership. Audit each commit against its assignment, merge with `--no-ff` on the integration branch, verify the combined tree and remove the merged worktrees. [Herdr SOP and six quality gates](docs/architecture/dev-workflow-and-gates.md)

## Active runtime skills

<!-- runtime-skills:start -->
- `ai-drama-router`
- `ai-native-cli-output-contract`
- `dsh-plugin-development`
- `project-integration-test-evidence`
- `yeisme-coding-execution-driver`
- `yeisme-frontend-quality-workflow`
<!-- runtime-skills:end -->

For the creator preset's runtime registry, Chinese slash triggers and engineering workflows, see the [skills guide](docs/architecture/skills-and-agent-workflows.md).

## Verification commands

```bash
pnpm install
pnpm typecheck
pnpm check:gates
pnpm test
pnpm build
pnpm pack:plugins
pnpm verify:all
pnpm test:integration
openspec validate muweave-dsh-go-kernel-v13 --strict --no-interactive
```

`verify:all` runs typecheck through packaging. Offline Playwright and the live `3082` smoke are separate gates. Integration and E2E runs require the standard 6-file redacted evidence bundle under `temp/integration-test-runs/<run-id>/`. Reserve `3081` and its profile for production.
