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
const stageSurfaces = [
  workbench, 'packages/dsh-muweave-kit/src/toolviews/DualGateCard.tsx',
  core + '/client/agent-control/AgentControlDrawer.tsx', core + '/client/floating-agent.tsx',
]
const stageModule = core + '/go-kernel/stage-labels.ts'
const protocol = core + '/protocol.ts'
const closure = core + '/host/handlers/closure.ts'
const client = core + '/go-kernel/client.ts'
const localized = 'const chip = <span data-stage={gk.stage} data-filter="camera_video">{gk.stage === "bible_lock" && formatLocalStageLabel(gk.stage)}</span>'
const exportsFixture = [
  'export const LOCAL_STAGE_LABELS = {}',
  'const steps = []; export { steps as LOCAL_PRODUCTION_STEPS }',
  'export function formatLocalStageLabel(stage) { return "制作中" }',
  'export const resolveProductionStepIndex = () => 2',
  'export function recommendedWorkshopRouteForStage() { return "storyboard" }',
]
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
  for (const file of stageSurfaces) {
    const imports = file === workbench ? "import { type SpatialCanvasItem } from './spatial'\n" : ''
    write(file, imports + localized)
  }
  write(stageModule, exportsFixture.join('\n'))
  write(protocol, "export const RPC_ACTIONS = ['closure.projects.list'] as const")
  write(closure, "switch (action) { case 'closure.projects.list': return ctx.goKernel.listProjects() }")
  write(client, "// Project activation via /projects/{id}/activate belongs to Studio.\nfetch('/api/v1/projects', {method: 'GET'})")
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
})

describe('v13.3 gates on an isolated worktree fixture', () => {
  it('allows formatter calls, comparisons, machine-readable attributes and the read-only directory', () => {
    write(workbench, "import {formatLocalStageLabel as label} from './stage-labels'; const el = <span>{label(gk.stage)}{labels['camera_video']}</span>")
    expect(runUiGates(root)).toEqual({ ok: true, violations: [] })
  })

  it('requires a formatter call on each surface even when the name is imported or mentioned', () => {
    for (const file of stageSurfaces) write(file, "import { formatLocalStageLabel } from './stage-labels' // formatLocalStageLabel(stage)")
    expect(runUiGates(root).violations.sort()).toEqual(stageSurfaces.map((file) => file + ' — must call formatLocalStageLabel').sort())
  })

  it.each(stageSurfaces)('rejects raw stage values beside a valid label in %s', (file) => {
    write(file, localized + '\nconst badges = <>当前 camera_video <b>{bible_lock}</b>{"spend_approval"}' +
      '{ok ? "frames_qa" : "script_breakdown"}{ok && "waiting_bible_lock"}<i title="waiting_spend_approval"/>' +
      '{(gk?.stage ?? "制作中")}</>')
    const keys = ['camera_video', 'bible_lock', 'spend_approval', 'frames_qa', 'script_breakdown', 'waiting_bible_lock', 'waiting_spend_approval', 'gk.stage']
    expect(runUiGates(root).violations.sort()).toEqual(keys.map((key) => file + ' — raw stage in JSX: ' + key).sort())
  })

  it('requires all five named runtime exports', () => {
    write(stageModule, 'const LOCAL_STAGE_LABELS = {}; export type LOCAL_PRODUCTION_STEPS = [];\n' +
      'export default function formatLocalStageLabel() {}; // export const resolveProductionStepIndex = () => 0\n' +
      'declare function recommendedWorkshopRouteForStage(): string; export type { recommendedWorkshopRouteForStage }')
    const names = ['LOCAL_STAGE_LABELS', 'LOCAL_PRODUCTION_STEPS', 'formatLocalStageLabel', 'resolveProductionStepIndex', 'recommendedWorkshopRouteForStage']
    expect(runUiGates(root).violations.sort()).toEqual(names.map((name) => stageModule + ' — missing runtime export ' + name).sort())
  })

  it('requires both RPC registration and dispatch even when the action is mentioned elsewhere', () => {
    write(protocol, "const RPC_ACTIONS = ['closure.status']; if (action === 'closure.projects.list') validate(payload)")
    write(closure, "// case 'closure.projects.list':\nswitch (action) { case 'closure.status': return status }")
    expect(runUiGates(root).violations).toEqual([
      protocol + ' — RPC_ACTIONS must include closure.projects.list', closure + ' — missing handler for closure.projects.list',
    ])
  })

  it.each([
    "'/api/v1/projects/p1/activate'", '`/api/v1/projects/${encodeURIComponent(id)}/activate`',
    "'/api/v1/projects/' + id + '/activate'",
  ])('rejects project activation via %s', (route) => {
    write(client, 'fetch(' + route + ', {method: "POST"})')
    expect(runUiGates(root).violations).toEqual([client + ' — project activation route /projects/.../activate is forbidden'])
  })
})

it('passes UI gates against the live repository root', () => {
  expect(runUiGates(path.resolve(import.meta.dirname, '..'))).toEqual({ ok: true, violations: [] })
})
