import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runUiGates } from '../scripts/check-ui-gates.mjs'

const assets = 'packages/dsh-muweave-assets/src/vault/triage.tsx'
const canvas = 'packages/dsh-muweave-canvas/src/client.tsx'
const core = 'packages/dsh-muweave-core/src'
const drawer = core + '/client/styles/agent-control.css.ts'
const shell = core + '/client/styles/shell.css.ts'
const server = core + '/mcp/server.ts'
const workbench = 'packages/dsh-muweave-workbench/src/client.tsx'
const portal = '.mw-dsh-root.mw-ac-drawer-portal'
const topbar = '.mw-dsh-topbar'
const docs = [
  'AGENTS.md',
  'docs/architecture/go-kernel-and-studio-bridge-v13.md',
  'docs/architecture/skills-and-agent-workflows.md',
  'docs/architecture/dev-workflow-and-gates.md',
]

let root: string
function write(file: string, source: string) {
  const target = path.join(root, file)
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, source)
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'muweave-ui-gates-'))
  for (const doc of docs) write(doc, '# Guide\n')
  write(assets, 'const row = <span data-id={id}>{label(id)}</span>')
  write(canvas, 'const label = <select value={clusterBy}><option value="none">{L("无", "None")}</option><option value="hue">色相</option></select>')
  write(drawer, portal + ' { z-index: var(--mw-z-portal); flex-direction: row }')
  write(shell, topbar + ' { flex-shrink: 0; }')
  write(workbench, "import { type SpatialCanvasItem } from './spatial'")
  write(server, "const tools = ['muweave_request_spend_approval']")
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('v13.2 UI gates on an isolated worktree fixture', () => {
  it('allows localized labels, stable option values and spatial item types', () => {
    expect(runUiGates(root)).toEqual({ ok: true, violations: [] })
  })

  it('names each offending UI label, selector, import and forbidden action', () => {
    write(assets, 'const row = <span>{id}</span>')
    write(canvas, 'const list = <label>clusterBy{" "}<select><option value="none">none</option><option value="hue">{"hue"}</option></select></label>')
    write(drawer, portal + ' { flex-direction:column; z-index:var(--mw-z-drawer) }\n.child { flex-direction: row; z-index:var(--mw-z-portal) }')
    write(shell, topbar + ' button { flex-shrink: 0 } /* .mw-dsh-topbar {flex-shrink: 0} */')
    write(workbench, "import {\n SpatialCanvas as Wall,\n type SpatialCanvasItem\n} from './spatial'")
    const handler = 'packages/demo/nested/route.ts'
    write(handler, 'ctx.connection.rpc.handle("route", callback)')
    write(server, "const actions = ['job.approve', 'closure.spend.approve']")

    const result = runUiGates(root)
    expect(result.ok).toBe(false)
    for (const [file, reason] of [
      [assets, 'raw id'], [canvas, 'clusterBy'], [canvas, 'option label none'], [canvas, 'option label hue'],
      [drawer, 'flex-direction'], [drawer, 'z-index'], [shell, 'flex-shrink'], [workbench, 'SpatialCanvas'],
      [handler, 'ctx.connection.rpc.handle'], [server, 'job.approve'], [server, 'closure.spend.approve'],
    ]) {
      expect(result.violations.some((line) => line.startsWith(file) && line.includes(reason))).toBe(true)
    }
  })

  it('fails closed for missing source and documentation', () => {
    for (const file of [assets, ...docs]) rmSync(path.join(root, file))
    const result = runUiGates(root)
    expect(result.ok).toBe(false)
    for (const file of [assets, ...docs]) expect(result.violations).toContainEqual(expect.stringContaining(file))
  })

  it('passes against the live repository root', () => {
    const repoRoot = path.resolve(import.meta.dirname, '..')
    expect(runUiGates(repoRoot)).toEqual({ ok: true, violations: [] })
  })
})
