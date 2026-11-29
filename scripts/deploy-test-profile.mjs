import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants, existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { copyFile, mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const PLUGIN_PREFIX = '@yeisme/dsh-muweave-'
const PORT = 3082
const SERVICE = 'com.yeisme.dsh-web-test'
const ORIGIN = 'http://127.0.0.1:' + PORT
const isPlugin = (id) => id.startsWith(PLUGIN_PREFIX)

/** @param {string | undefined} dshHome */
export function guardDshHome(dshHome, { home = homedir(), realpath = realpathSync } = {}) {
  const expected = path.join(home, '.dsh-test')
  let resolved
  try {
    resolved = realpath(dshHome ?? expected)
  } catch {
    throw new Error('DSH_HOME must resolve to ~/.dsh-test (3082)')
  }
  if (resolved !== expected) throw new Error('DSH_HOME must resolve to ~/.dsh-test (3082)')
  let production
  try {
    production = realpath(path.join(home, '.dsh'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  if (production === resolved) throw new Error('~/.dsh must not resolve to the test home')
  return resolved
}

function pluginIds(manifest) {
  return new Set([
    ...Object.keys(manifest.dependencies ?? {}).filter(isPlugin),
    ...(manifest.dsh?.profile?.bundles ?? []).filter(isPlugin),
  ])
}

/** @param {Record<string, any>} manifest @param {Iterable<string>} desiredIds */
export function computeStalePlugins(manifest, desiredIds) {
  const desired = new Set(desiredIds)
  return [...pluginIds(manifest)].filter((id) => !desired.has(id))
}

/** @param {string | undefined} stderrText */
export function unrelatedBrokenBundleName(stderrText) {
  const match = /cannot resolve profile bundle "([^"]+)"/.exec(String(stderrText ?? ''))
  const name = match?.[1]
  return name && !isPlugin(name) ? name : undefined
}

/** @param {string} profileDir @param {readonly string[]} desiredIds @param {readonly string[]} staleIds */
export function verifyInstalledMuweavePackages(profileDir, desiredIds, staleIds) {
  for (const id of desiredIds) {
    const manifestFile = path.join(profileDir, 'node_modules', ...id.split('/'), 'package.json')
    if (!existsSync(manifestFile)) {
      throw new Error('Expected installed MuWeave package is missing: ' + id)
    }
    const pkg = JSON.parse(readFileSync(manifestFile, 'utf8'))
    if (pkg.name !== id) {
      throw new Error('Installed MuWeave package name mismatch: ' + id)
    }
  }
  for (const id of staleIds) {
    if (desiredIds.includes(id)) continue
    const pkgDir = path.join(profileDir, 'node_modules', ...id.split('/'))
    if (existsSync(pkgDir)) {
      throw new Error('Stale MuWeave package still exists in node_modules: ' + id)
    }
  }
}

/** @param {Record<string, any>} manifest @param {Record<string, string>} desiredDependencies */
export function rewriteProfileManifest(manifest, desiredDependencies) {
  const profile = manifest.dsh?.profile
  const bundles = profile?.bundles ?? []
  const desiredIds = Object.keys(desiredDependencies)
  let nextPlugin = 0
  const nextBundles = bundles.flatMap((id) => {
    if (!isPlugin(id)) return [id]
    return nextPlugin < desiredIds.length ? [desiredIds[nextPlugin++]] : []
  })
  nextBundles.push(...desiredIds.slice(nextPlugin))
  const otherDependencies = Object.entries(manifest.dependencies ?? {}).filter(([id]) => !isPlugin(id))
  return {
    ...manifest,
    dependencies: { ...Object.fromEntries(otherDependencies), ...desiredDependencies },
    dsh: { ...manifest.dsh, profile: { ...profile, bundles: nextBundles } },
  }
}

function readOptions(args) {
  const { values } = parseArgs({ args, options: {
    phase: { type: 'string' },
    worktree: { type: 'string' },
    'dry-run': { type: 'boolean' },
    rollback: { type: 'string' },
  } })
  if (values.rollback !== undefined) {
    if (!/^\d{17}$/.test(values.rollback) || values.phase !== undefined || values.worktree !== undefined) {
      throw new Error('Use --rollback <backup-ts> [--dry-run]')
    }
  } else if (!/^[1-4]$/.test(values.phase ?? '') || !values.worktree) {
    throw new Error('Use --phase <1|2|3|4> --worktree <dir> [--dry-run]')
  }
  return values
}

function assertLocalPath(file, allowMissing = false) {
  const info = lstatSync(file, { throwIfNoEntry: !allowMissing })
  if (info && (info.isSymbolicLink() || realpathSync(file) !== file)) {
    throw new Error('The web test profile must use local paths without symlinks')
  }
}

function profilePath(dshHome) {
  const profile = path.join(dshHome, 'profiles', 'web')
  assertLocalPath(profile)
  for (const file of ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'node_modules', '.plugin-manager']) {
    assertLocalPath(path.join(profile, file), file !== 'package.json')
  }
  return profile
}

async function assertArchive(archive, id) {
  if (!archive.endsWith('.tgz') || !(await stat(archive).catch(() => undefined))?.isFile()) {
    throw new Error('Missing local .tgz for ' + id)
  }
  let metadata
  try {
    metadata = JSON.parse(execFileSync('tar', ['-xOzf', archive, 'package/package.json'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    }))
  } catch {
    throw new Error('Invalid .tgz manifest for ' + id)
  }
  if (metadata.name !== id) throw new Error('Archive package ID does not match ' + id)
}

async function worktreeDependencies(worktree, phase, profileDir) {
  const root = realpathSync(worktree)
  const { PLUGINS, pluginArchiveName } = await import(pathToFileURL(path.join(root, 'scripts/workspace-manifest.mjs')).href)
  const expectedCount = phase === '1' ? 7 : 6
  if (PLUGINS.length !== expectedCount || new Set(PLUGINS.map(({ id }) => id)).size !== expectedCount ||
      PLUGINS.some(({ id, dir }) => !/^@yeisme\/dsh-muweave-[a-z0-9-]+$/.test(id) || id !== '@yeisme/' + dir)) {
    throw new Error('Phase ' + phase + ' requires a worktree manifest with ' + expectedCount + ' distinct MuWeave plugins')
  }
  const entries = await Promise.all(PLUGINS.map(async (plugin) => {
    const archiveName = await pluginArchiveName(root, plugin)
    if (path.basename(archiveName) !== archiveName) throw new Error('Invalid archive name for ' + plugin.id)
    const archive = path.join(root, '.work', archiveName)
    await assertArchive(archive, plugin.id)
    return [plugin.id, 'file:' + path.relative(profileDir, archive)]
  }))
  return Object.fromEntries(entries)
}

export async function readRollbackManifest(profileDir, backupTs) {
  if (!/^\d{17}$/.test(backupTs)) throw new Error('Invalid backup timestamp')
  const backup = path.join(profileDir, 'package.json.bak-v11-' + backupTs)
  assertLocalPath(backup)
  const text = await readFile(backup, 'utf8')
  const manifest = JSON.parse(text)
  for (const [id, spec] of Object.entries(manifest.dependencies ?? {})) {
    if (!isPlugin(id)) continue
    if (typeof spec !== 'string' || !spec.startsWith('file:')) throw new Error('Backup has no local .tgz for ' + id)
    const archive = spec.startsWith('file://') ? fileURLToPath(spec) : path.resolve(profileDir, spec.slice(5))
    await assertArchive(archive, id)
  }
  return { text, manifest }
}

function printDiff(before, after) {
  const stale = computeStalePlugins(before, pluginIds(after))
  console.log('Stale plugins: ' + (stale.join(', ') || '(none)'))
  const display = (spec) => spec?.startsWith('file:') ? path.basename(spec.slice(5)) : spec === undefined ? '(absent)' : '(registry)'
  for (const id of new Set([...pluginIds(before), ...pluginIds(after)])) {
    const oldSpec = before.dependencies?.[id]
    const newSpec = after.dependencies?.[id]
    if (oldSpec === newSpec) continue
    const oldLabel = display(oldSpec)
    const newLabel = display(newSpec)
    console.log('dependencies ' + id + ': ' + oldLabel + ' -> ' + newLabel + (oldLabel === newLabel ? ' (path changed)' : ''))
  }
  console.log('bundles before: ' + (before.dsh?.profile?.bundles ?? []).join(', '))
  console.log('bundles after:  ' + (after.dsh?.profile?.bundles ?? []).join(', '))
}

async function writeManifest(file, text) {
  const temporary = file + '.' + randomUUID() + '.tmp'
  await writeFile(temporary, text, { flag: 'wx', mode: 0o600 })
  try {
    await rename(temporary, file)
  } finally {
    await rm(temporary, { force: true })
  }
}

/** @param {string} file @param {string} before @param {string} next @param {(manifestText: string) => void} install @param {string} backupTs */
export async function installProfileManifest(file, before, next, install, backupTs) {
  try {
    await writeManifest(file, next)
    install(next)
    await writeManifest(file, next)
  } catch {
    await writeManifest(file, before)
    try {
      install(before)
    } catch {
      throw new Error('Offline install and recovery failed. Restore with --rollback ' + backupTs)
    }
    await writeManifest(file, before)
    throw new Error('Offline install failed. The previous web profile was restored.')
  }
}

function testServicePid(target, allowStopped = false) {
  const job = execFileSync('/bin/launchctl', ['print', target], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const pid = /^\s*pid = (\d+)$/m.exec(job)?.[1]
  if (!pid && allowStopped) return undefined
  if (!pid) throw new Error('The test LaunchAgent has no running PID')
  const listeners = execFileSync('/usr/sbin/lsof', ['-nP', '-a', '-p', pid, '-iTCP', '-sTCP:LISTEN', '-Fn'], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  })
  const addresses = listeners.split('\n').filter((line) => line.startsWith('n')).map((line) => line.slice(1))
  if (!addresses.includes('127.0.0.1:' + PORT) || addresses.some((address) => address.endsWith(':3081'))) {
    throw new Error('The test LaunchAgent must listen on 127.0.0.1:' + PORT + ' for DSH Web')
  }
  return pid
}

async function readLaunchToken(dshHome) {
  const log = await open(path.join(dshHome, 'web.log'), constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const { size } = await log.stat()
    const tail = Buffer.alloc(Math.min(size, 64 * 1024))
    const { bytesRead } = await log.read(tail, 0, tail.length, size - tail.length)
    const pattern = /dsh web: http:\/\/127\.0\.0\.1:3082\/\?token=([\w-]+)/g
    return [...tail.toString('utf8', 0, bytesRead).matchAll(pattern)].at(-1)?.[1]
  } finally {
    await log.close()
  }
}

async function hostInfo(dshHome) {
  const token = await readLaunchToken(dshHome)
  if (!token) throw new Error('Test host launch token is unavailable')
  const request = (route, init) => fetch(ORIGIN + route, { ...init, redirect: 'manual', signal: AbortSignal.timeout(2000) })
  const query = '?token=' + encodeURIComponent(token)
  const cookies = new Map()
  for (const route of ['/', '/connect']) {
    const response = await request(route + query, { headers: { cookie: [...cookies.values()].join('; ') } })
    for (const header of response.headers.getSetCookie()) {
      const cookie = header.split(';', 1)[0]
      cookies.set(cookie.split('=', 1)[0], cookie)
    }
    await response.body?.cancel()
  }
  const response = await request('/api/muweave-dsh/rpc', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: [...cookies.values()].join('; ') },
    body: JSON.stringify({ action: 'host.info', payload: {} }),
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error('Test host RPC is unavailable')
  }
  return response.json()
}

async function verifyRestart(target, dshHome, oldPid, rollback) {
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      if (testServicePid(target) === oldPid) {
        await delay(1000)
        continue
      }
      const info = await hostInfo(dshHome)
      if (info?.ok && info.data?.protocolRevision === 11 && info.data?.staleServiceDetected === false) {
        console.log('3082 host.info PASS (protocolRevision=11, staleServiceDetected=false)')
        return
      }
    } catch {
      // A new PID may appear before the HTTP server and MuWeave routes are ready.
      if (rollback && info?.error?.code === 'muweave/unknown_action') {
        console.log('3082 MuWeave RPC responded after rollback (legacy host.info unavailable)')
        return
      }
    }
    await delay(1000)
  }
  throw new Error('Could not verify the restarted MuWeave host on 3082')
}

async function deploy(args) {
  const dshHome = guardDshHome(process.env.DSH_HOME)
  if (process.env.DSH_PORT !== undefined && process.env.DSH_PORT !== String(PORT)) {
    throw new Error('Test deployment requires DSH_PORT=3082')
  }
  const options = readOptions(args)
  const profileDir = profilePath(dshHome)
  const manifestPath = path.join(profileDir, 'package.json')
  const beforeText = await readFile(manifestPath, 'utf8')
  const before = JSON.parse(beforeText)
  const rollback = options.rollback !== undefined
  const next = rollback
    ? await readRollbackManifest(profileDir, options.rollback)
    : { manifest: rewriteProfileManifest(before, await worktreeDependencies(options.worktree, options.phase, profileDir)) }
  printDiff(before, next.manifest)
  if (options['dry-run']) return

  const target = 'gui/' + process.getuid() + '/' + SERVICE
  testServicePid(target, rollback)
  const lock = path.join(profileDir, '.muweave-deploy-v11.lock')
  await mkdir(lock, { mode: 0o700 })
  try {
    if (beforeText !== await readFile(manifestPath, 'utf8')) throw new Error('The web profile changed during deployment planning')
    const backupTs = new Date().toISOString().replace(/\D/g, '')
    await copyFile(manifestPath, manifestPath + '.bak-v11-' + backupTs, constants.COPYFILE_EXCL)
    console.log('Saved package.json.bak-v11-' + backupTs)
    const localDsh = path.join(dshHome, 'npm-global', 'bin', 'dsh')
    const allKnownMuweaveIds = [...new Set([...pluginIds(before), ...pluginIds(next.manifest)])]
    const install = (manifestText) => {
      guardDshHome(dshHome)
      profilePath(dshHome)
      const targetManifest = JSON.parse(manifestText)
      const desiredIds = Object.keys(targetManifest.dependencies ?? {}).filter(isPlugin)
      const staleIds = allKnownMuweaveIds.filter((id) => !desiredIds.includes(id))
      try {
        execFileSync(existsSync(localDsh) ? localDsh : 'dsh', [
          'plugin', '--profile', 'web', 'install', '--offline', '--no-frozen-lockfile', '--force', '--ignore-scripts',
        ], { cwd: profileDir, env: { ...process.env, DSH_HOME: dshHome }, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' })
      } catch (error) {
        const stderrText = [error?.stderr, error?.stdout, error?.message].filter(Boolean).join('\n')
        const broken = unrelatedBrokenBundleName(stderrText)
        if (!broken) throw error
        verifyInstalledMuweavePackages(profileDir, desiredIds, staleIds)
        console.warn('Warning: dsh plugin reconcile reported unrelated missing bundle ' + broken + '; all MuWeave packages reconciled cleanly.')
      }
    }
    const nextText = next.text ?? JSON.stringify(next.manifest, null, 2) + '\n'
    // One offline install reconciles both additions and removals with the new manifest.
    await installProfileManifest(manifestPath, beforeText, nextText, install, backupTs)
    try {
      const oldPid = testServicePid(target, rollback)
      execFileSync('/bin/launchctl', ['kickstart', '-k', target], { stdio: 'ignore' })
      await verifyRestart(target, dshHome, oldPid, rollback)
    } catch {
      throw new Error('Test restart or 3082 host verification failed. Restore with --rollback ' + backupTs)
    }
  } finally {
    await rm(lock, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  try {
    await deploy(process.argv.slice(2))
  } catch (error) {
    console.error('Test profile deployment failed: ' + error.message)
    process.exitCode = 1
  }
}
