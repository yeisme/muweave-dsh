/**
 * Materialize a demo workspace so the MuWeave suite can be opened with real-looking data
 * (320+ synthetic multi-aspect Eikona reference wall candidates, 16 Scaena 4-axis assets,
 * Auctra scenes, and Pi artifacts).
 *
 *   node scripts/make-demo-workspace.mjs --dir ~/workplace/muweave-demo [--candidates 320]
 *
 * Writes only inside the target directory (`.muweave/`, `.auctra/`, `.scaena/`, `.pi/`, PLAN.md)
 * and never runs an owner CLI: upstream payloads are injected, like the e2e fixture.
 */

import { resolve } from 'node:path'
import { homedir } from 'node:os'
import { prepareFixtureWorkspace } from './fixture-workspace.mjs'

const args = process.argv.slice(2)
const dirFlag = args.indexOf('--dir')
const countFlag = args.indexOf('--candidates')
const target = resolve(dirFlag >= 0 ? (args[dirFlag + 1] ?? '') : `${homedir()}/workplace/muweave-demo`)
if (!target || target === resolve('/')) {
  process.stderr.write('usage: node scripts/make-demo-workspace.mjs --dir <workspace-dir> [--candidates 320]\n')
  process.exit(2)
}

const parsedCount = countFlag >= 0 ? Number(args[countFlag + 1]) : 320
const candidateCount = Number.isFinite(parsedCount) && parsedCount >= 2 ? Math.floor(parsedCount) : 320

const ws = await prepareFixtureWorkspace({ dir: target, candidateCount })
process.stdout.write(`Demo .muweave/ workspace ready at ${ws} (${candidateCount} synthetic Eikona reference candidates)\n`)
process.stdout.write(`Start a preview with:\n  MUWEAVE_WORKSPACE_DIR=${ws} dsh --profile muweave-lan web --port 4283 --no-open\n`)
