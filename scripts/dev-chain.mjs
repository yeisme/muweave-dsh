#!/usr/bin/env node
// Read-only progress report for this checkout: node scripts/dev-chain.mjs [--json].
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { runUiGates } from './check-ui-gates.mjs'

const root = path.resolve(import.meta.dirname, '..')
function run(command, args) {
  return spawnSync(command, args, { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 })
}
function git(...args) {
  const res = run('git', args)
  return res.status === 0 ? res.stdout.trimEnd() : null
}

const branch = git('symbolic-ref', '--quiet', '--short', 'HEAD')
const head = git('rev-parse', '--short', 'HEAD')
const remoteRef = branch ? 'origin/' + branch : null
const remote = branch ? git('rev-parse', '--verify', '--short', 'refs/remotes/' + remoteRef) : null
const counts = remote && git('rev-list', '--left-right', '--count', 'HEAD...refs/remotes/' + remoteRef)
const [ahead, behind] = counts ? counts.split(/\s+/).map(Number) : [null, null]
const status = git('status', '--porcelain=v1', '--untracked-files=all')
const dirty = status === null ? null : status.split('\n').filter(Boolean).length
const porcelain = git('worktree', 'list', '--porcelain', '-z')
const worktrees = porcelain?.split('\0').filter((row) => row.startsWith('worktree ')).map((row) => row.slice(9))

function liveAgents() {
  if (!worktrees) return null
  const installed = path.join(homedir(), '.local/bin/herdr')
  const res = run(existsSync(installed) ? installed : 'herdr', ['agent', 'list'])
  if (res.status !== 0) return null
  try {
    const rows = JSON.parse(res.stdout).result.agents
    return rows.filter((row) =>
      ['working', 'blocked', 'reconnecting'].includes(row.agent_status) &&
      [row.cwd, row.foreground_cwd].some((dir) => typeof dir === 'string' &&
        worktrees.some((tree) => dir === tree || dir.startsWith(tree + path.sep))),
    ).map((row) => ({ pane: row.pane_id, kind: row.agent, status: row.agent_status }))
  } catch {
    return null
  }
}

const running = liveAgents()
const tc = run('pnpm', ['typecheck'])
const tcOk = tc.status === 0
const tsDiagnostics = (String(tc.stdout) + String(tc.stderr)).match(/error TS\d+:/g)
const tcErrors = tcOk ? 0 : tsDiagnostics?.length ?? null
const gates = runUiGates(root)

// Report source-level readiness independently of the build, the E2E and the live host.
const groups = [
  ['shell-agent', '顶栏与 Agent 抽屉', ['packages/dsh-muweave-core/src/client/styles/']],
  ['assets-canvas', '资产与画布标签', ['packages/dsh-muweave-assets/', 'packages/dsh-muweave-canvas/']],
  ['rooms', '工作台依赖边界', ['packages/dsh-muweave-workbench/']],
  ['docs', 'v13.2 架构与流程', ['AGENTS.md', 'docs/architecture/']],
]
const items = groups.map(([id, name, prefixes]) => {
  const missing = gates.violations.filter((v) => prefixes.some((prefix) => v.startsWith(prefix)))
  return { id, name, done: missing.length === 0, missing }
})
const kit = readFileSync(path.join(root, 'packages/dsh-muweave-kit/src/index.ts'), 'utf8')
const skillRegistered = kit.includes("name: 'muweave-go-closure-studio'")
items.push({ id: 'kit', name: 'Go 闭环技能声明', done: skillRegistered, missing: skillRegistered ? [] : ['muweave-go-closure-studio'] })

function nextAction() {
  if (!tcOk) return ['FIX', tcErrors === null ? 'typecheck 未成功执行' : 'tsc 错误 ' + tcErrors]
  if (!gates.ok) return ['REVIEW', '按路径核对门禁与并行工单，违规数 ' + gates.violations.length]
  if (!skillRegistered) return ['FIX', '缺少 Kit 闭环技能声明']
  if (dirty === null || running === null) return ['INSPECT', 'Git 或 Herdr 状态不可用']
  if (dirty) return ['REVIEW', '核对待提交文件 ' + dirty]
  if (running.some((row) => row.status === 'blocked')) return ['INSPECT', 'Herdr 有受阻工单']
  if (running.length) return ['WAIT', '核对并行工单进度']
  return ['VERIFY', '协调者检查合并提交的测试、打包、E2E 和 3082 截图']
}
const [action, why] = nextAction()
const worktreeCount = worktrees?.length ?? null
const out = { branch, head, remoteRef, remote, ahead, behind, dirty, worktreeCount, running, tcOk, tcErrors, gates, items, action, why }
if (process.argv.includes('--json')) {
  console.log(JSON.stringify(out, null, 2))
} else {
  console.log('MuWeave v13.2  %s (%s) → %s (%s)', branch ?? 'detached HEAD', head, remoteRef ?? '—', remote ?? '无本地跟踪引用')
  console.log('领先 %s | 落后 %s | 改动 %s | worktrees %s', ahead ?? '—', behind ?? '—', dirty ?? '—', worktreeCount ?? '—')
  console.log('tsc %s | check:gates %s', tcOk ? 'PASS' : 'FAIL', gates.ok ? 'PASS' : 'FAIL')
  for (const item of items) console.log('  %s  %s', item.done ? 'PASS' : 'FAIL', item.name)
  for (const issue of gates.violations) console.log('  - ' + issue)
  console.log('Herdr 活动 agent  ' + (running === null ? '状态未知' : running.map((r) => [r.pane, r.kind, r.status].join(' ')).join(', ') || '无'))
  console.log('NEXT ACTION  %s  %s', action, why)
}
