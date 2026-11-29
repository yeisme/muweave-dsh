// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  computeStalePlugins,
  guardDshHome,
  installProfileManifest,
  readRollbackManifest,
  rewriteProfileManifest,
  unrelatedBrokenBundleName,
  verifyInstalledMuweavePackages,
} from '../scripts/deploy-test-profile.mjs'

const scripts = fileURLToPath(new URL('../scripts', import.meta.url))
const deployScript = path.join(scripts, 'deploy-test-profile.mjs')
const workbench = '@yeisme/dsh-muweave-workbench'
const drama = '@yeisme/dsh-muweave-drama'
const canvas = '@yeisme/dsh-muweave-canvas'
const staleDependency = '@yeisme/dsh-muweave-legacy-dependency'
const staleBundle = '@yeisme/dsh-muweave-legacy-bundle'
const backupTs = '20261129120000000'

let fixture: string
let dshHome: string
let profile: string

beforeEach(() => {
  fixture = mkdtempSync(path.join(realpathSync(tmpdir()), 'muweave-deploy-'))
  dshHome = path.join(fixture, '.dsh-test')
  profile = path.join(dshHome, 'profiles', 'web')
  mkdirSync(profile, { recursive: true })
  mkdirSync(path.join(fixture, '.dsh'))
})

afterEach(() => rmSync(fixture, { recursive: true, force: true }))

function runDeploy(args: string[], env: NodeJS.ProcessEnv = {}) {
  const { DSH_HOME: _home, DSH_PORT: _port, ...parentEnv } = process.env
  return spawnSync(process.execPath, [deployScript, ...args], {
    env: { ...parentEnv, HOME: fixture, ...env },
    encoding: 'utf8',
  })
}

function archive(name: string, file: string, client = '') {
  const pkg = path.join(fixture, 'package')
  mkdirSync(path.join(pkg, 'lib'), { recursive: true })
  writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name, version: '0.1.0' }))
  writeFileSync(path.join(pkg, 'lib/client.js'), client)
  mkdirSync(path.dirname(file), { recursive: true })
  execFileSync('tar', ['-czf', file, '-C', fixture, 'package'])
}

describe('test profile deployment guard', () => {
  it('defaults to the canonical test home and checks a symlink target', () => {
    const alias = path.join(fixture, 'test-alias')
    symlinkSync(dshHome, alias)
    expect(guardDshHome(undefined, { home: fixture })).toBe(dshHome)
    expect(guardDshHome(alias, { home: fixture })).toBe(dshHome)

    const elsewhere = path.join(fixture, 'other', '.dsh-test')
    mkdirSync(elsewhere, { recursive: true })
    for (const invalid of [path.join(fixture, '.dsh'), elsewhere, path.join(fixture, 'missing')]) {
      expect(() => guardDshHome(invalid, { home: fixture })).toThrow('DSH_HOME must resolve to ~/.dsh-test')
    }
    rmSync(path.join(fixture, '.dsh'), { recursive: true })
    symlinkSync(dshHome, path.join(fixture, '.dsh'))
    expect(() => guardDshHome(dshHome, { home: fixture })).toThrow('~/.dsh must not resolve to the test home')
  })

  it('rejects the production home before parsing arguments or opening the profile', () => {
    const result = runDeploy(['--dry-run'], { DSH_HOME: path.join(fixture, '.dsh') })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('DSH_HOME must resolve to ~/.dsh-test')
  })

  it('rejects a non-test port and a web profile symlink', () => {
    const flags = ['--phase', '1', '--worktree', fixture, '--dry-run']
    expect(runDeploy(flags, { DSH_PORT: '3081' }).stderr).toContain('requires DSH_PORT=3082')
    const productionProfile = path.join(fixture, '.dsh', 'profiles', 'web')
    mkdirSync(productionProfile, { recursive: true })
    rmSync(profile, { recursive: true })
    symlinkSync(productionProfile, profile)
    const result = runDeploy(flags)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('without symlinks')
  })

  it('reconciles dependencies and bundles in manifest order, retaining unrelated entries', () => {
    const before = {
      dependencies: { other: '^1.0.0', [drama]: 'file:old.tgz', [staleDependency]: 'file:stale.tgz' },
      dsh: { profile: { bundles: ['base', drama, 'other', staleBundle, workbench, 'tail'], preference: true } },
    }
    const desired = { [workbench]: 'file:workbench.tgz', [drama]: 'file:drama.tgz', [canvas]: 'file:canvas.tgz' }
    const original = structuredClone(before)
    expect(computeStalePlugins(before, Object.keys(desired))).toEqual([staleDependency, staleBundle])
    expect(rewriteProfileManifest(before, desired)).toEqual({
      dependencies: { other: '^1.0.0', ...desired },
      dsh: { profile: { bundles: ['base', workbench, 'other', drama, canvas, 'tail'], preference: true } },
    })
    expect(before).toEqual(original)
  })

  it('uses the target worktree manifest in a read-only Phase 1 dry run', () => {
    const worktree = path.join(fixture, 'worktree')
    const plugins = [workbench, drama, canvas, ...['assets', 'kit', 'schedule', 'visual'].map((name) => '@yeisme/dsh-muweave-' + name)]
      .map((id) => ({ id, dir: id.split('/')[1], archive: id.split('/')[1] + '.tgz' }))
    mkdirSync(path.join(worktree, 'scripts'), { recursive: true })
    writeFileSync(path.join(worktree, 'scripts/workspace-manifest.mjs'),
      'export const PLUGINS = ' + JSON.stringify(plugins) + '\nexport const pluginArchiveName = (_, plugin) => plugin.archive\n')
    for (const plugin of plugins) archive(plugin.id, path.join(worktree, '.work', plugin.archive))
    const current = JSON.stringify({ dependencies: { [staleDependency]: 'file:old.tgz' }, dsh: { profile: { bundles: [staleDependency] } } })
    const file = path.join(profile, 'package.json')
    writeFileSync(file, current)
    const result = runDeploy(['--phase', '1', '--worktree', worktree, '--dry-run'])
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('Stale plugins: ' + staleDependency)
    expect(result.stdout).toContain('bundles after:  ' + plugins.map(({ id }) => id).join(', '))
    expect(readFileSync(file, 'utf8')).toBe(current)
  })

  it('restores exact backup bytes and passes the recorded local archives to the installer', async () => {
    const manifest = { dependencies: { [drama]: 'file:../../../drama.tgz' }, dsh: { profile: { bundles: [drama] } } }
    const text = JSON.stringify(manifest) + '\n\n'
    const file = path.join(profile, 'package.json')
    const current = '{}\n'
    writeFileSync(file, current)
    writeFileSync(file + '.bak-v11-' + backupTs, text)
    await expect(readRollbackManifest(profile, backupTs)).rejects.toThrow('Missing local .tgz')
    await expect(readRollbackManifest(profile, '../package.json')).rejects.toThrow('Invalid backup timestamp')
    archive(drama, path.join(fixture, 'drama.tgz'))
    const rollback = await readRollbackManifest(profile, backupTs)
    expect(rollback).toEqual({ text, manifest })
    const dry = runDeploy(['--rollback', backupTs, '--dry-run'])
    expect(dry.status).toBe(0)
    expect(dry.stdout).toContain('bundles after:  ' + drama)
    expect(readFileSync(file, 'utf8')).toBe(current)

    const installed: string[] = []
    await installProfileManifest(file, current, rollback.text, () => {
      installed.push(readFileSync(file, 'utf8'))
      writeFileSync(file, JSON.stringify(manifest))
    }, backupTs)
    expect(installed).toEqual([text])
    expect(readFileSync(file, 'utf8')).toBe(text)

    const failed: string[] = []
    await expect(installProfileManifest(file, text, current, () => {
      failed.push(readFileSync(file, 'utf8'))
      if (failed.length === 1) throw new Error('fixture install failed')
    }, backupTs)).rejects.toThrow('The previous web profile was restored')
    expect(failed).toEqual([current, text])
    expect(readFileSync(file, 'utf8')).toBe(text)
  })

  it('tolerates unrelated broken bundle errors only when desired MuWeave packages are present and stale ones are absent', () => {
    expect(unrelatedBrokenBundleName('Error: dsh: cannot resolve profile bundle "@local/dsh-yunshu-tools" from ...')).toBe('@local/dsh-yunshu-tools')
    expect(unrelatedBrokenBundleName('Error: dsh: cannot resolve profile bundle "@yeisme/dsh-muweave-workbench"')).toBeUndefined()
    expect(unrelatedBrokenBundleName('Generic install failure')).toBeUndefined()

    const pkgDir = path.join(profile, 'node_modules', '@yeisme', 'dsh-muweave-workbench')
    mkdirSync(pkgDir, { recursive: true })
    writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ name: workbench }))
    expect(() => verifyInstalledMuweavePackages(profile, [workbench], [staleDependency])).not.toThrow()

    const staleDir = path.join(profile, 'node_modules', '@yeisme', 'dsh-muweave-legacy-dependency')
    mkdirSync(staleDir, { recursive: true })
    expect(() => verifyInstalledMuweavePackages(profile, [workbench], [staleDependency])).toThrow('Stale MuWeave package still exists')
    rmSync(staleDir, { recursive: true, force: true })
    rmSync(pkgDir, { recursive: true, force: true })
    expect(() => verifyInstalledMuweavePackages(profile, [workbench], [staleDependency])).toThrow('Expected installed MuWeave package is missing')
  })
})

describe('packed client bundle budgets', () => {
  function budgetFixture(count: number) {
    const scriptDir = path.join(fixture, 'scripts')
    mkdirSync(scriptDir)
    for (const name of ['check-bundle-budget.mjs', 'bundle-budget.json']) {
      copyFileSync(path.join(scripts, name), path.join(scriptDir, name))
    }
    const plugins = Array.from({ length: count }, (_, index) => {
      const dir = 'dsh-muweave-fixture-' + index
      return { dir, id: '@yeisme/' + dir }
    })
    writeFileSync(path.join(scriptDir, 'workspace-manifest.mjs'), 'export const PLUGINS = ' + JSON.stringify(plugins) +
      '\nexport const pluginArchiveName = (_, plugin) => plugin.dir + ".tgz"\n')
    const writeClient = ({ dir, id }: typeof plugins[number], body: string) => {
      const client = 'window.__ModuleLoader__.load({id:' + JSON.stringify(id) + ',factory:(require)=>{' + body + '}});\n'
      const lib = path.join(fixture, 'packages', dir, 'lib')
      mkdirSync(lib, { recursive: true })
      writeFileSync(path.join(lib, 'client.js'), client)
      archive(id, path.join(fixture, '.work', dir + '.tgz'), client)
      return Buffer.byteLength(client)
    }
    const sizes = plugins.map((plugin) => writeClient(plugin, 'return require("react");'))
    const check = () => spawnSync(process.execPath, [path.join(scriptDir, 'check-bundle-budget.mjs')], { encoding: 'utf8' })
    return { check, plugins, sizes, writeClient, budget: path.join(scriptDir, 'bundle-budget.json') }
  }

  it.each([[10, 'baseline_10'], [7, 'phase1']] as const)('rejects a 1 B overrun for %i plugins', (count, tier) => {
    const { check, sizes, budget } = budgetFixture(count)
    const config = JSON.parse(readFileSync(budget, 'utf8'))
    const total = sizes.reduce((sum, size) => sum + size, 0)
    const max = Math.max(...sizes)
    config[tier] = { maxPluginBytes: max, maxTotalBytes: total }
    writeFileSync(budget, JSON.stringify(config))
    const passing = check()
    expect(passing.status).toBe(0)
    expect(passing.stdout).toContain(tier)
    config[tier].maxPluginBytes--
    config[tier].maxTotalBytes--
    writeFileSync(budget, JSON.stringify(config))
    const failing = check()
    expect(failing.status).toBe(1)
    expect(failing.stderr).toContain('@yeisme/dsh-muweave-fixture-0 exceeds its budget by 1 B')
    expect(failing.stderr).toContain('TOTAL exceeds its budget by 1 B')
  })

  it('rejects stale archives, bundled React internals and Node built-in requires', () => {
    const { check, plugins, writeClient } = budgetFixture(7)
    archive(staleBundle, path.join(fixture, '.work', 'retired.tgz'))
    writeClient(plugins[0], 'require("node:fs"); return "__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED";')
    const result = check()
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Unexpected packed plugin ' + staleBundle)
    expect(result.stderr).toContain('missing external require("react")')
    expect(result.stderr).toContain('contains React internals')
    expect(result.stderr).toContain('requires a Node built-in')
  })
})
