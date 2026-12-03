import { execFileSync } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PLUGINS, pluginArchiveName } from './workspace-manifest.mjs'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const workDir = path.join(rootDir, '.work')

function readArchiveFile(archive, member) {
  return execFileSync('tar', ['-xOzf', path.join(workDir, archive), member], { maxBuffer: 8 * 1024 * 1024 })
}

async function checkBundles() {
  const budgets = JSON.parse(await readFile(path.join(rootDir, 'scripts/bundle-budget.json'), 'utf8'))
  const fallbackBudget = PLUGINS.length > 7 ? 'baseline_10' : PLUGINS.length > 6 ? 'phase1' : 'phase2'
  const budgetName = PLUGINS.length <= 6 && typeof budgets.active === 'string' && budgets[budgets.active] ? budgets.active : fallbackBudget
  const { maxPluginBytes, maxTotalBytes } = budgets[budgetName]
  if (![maxPluginBytes, maxTotalBytes].every((limit) => Number.isSafeInteger(limit) && limit > 0)) {
    throw new Error('Invalid bundle budget for ' + budgetName)
  }

  const failures = []
  const archiveIds = new Map()
  for (const archive of (await readdir(workDir)).filter((name) => name.endsWith('.tgz')).sort()) {
    const { name } = JSON.parse(readArchiveFile(archive, 'package/package.json').toString('utf8'))
    if (archiveIds.has(name)) failures.push('Duplicate plugin archives for ' + name)
    archiveIds.set(name, archive)
  }
  for (const id of archiveIds.keys()) {
    if (!PLUGINS.some((plugin) => plugin.id === id)) failures.push('Unexpected packed plugin ' + id)
  }

  const rows = []
  let total = 0
  for (const plugin of PLUGINS) {
    const { id, dir } = plugin
    const client = await readFile(path.join(rootDir, 'packages', dir, 'lib/client.js'))
    const source = client.toString('utf8')
    const archive = archiveIds.get(id)
    if (archive !== await pluginArchiveName(rootDir, plugin)) {
      failures.push(id + ' is missing its expected archive')
    } else if (!client.equals(readArchiveFile(archive, 'package/lib/client.js'))) {
      failures.push(id + ' has different built and packed clients')
    }
    if (!source.startsWith('window.__ModuleLoader__.load({id:' + JSON.stringify(id) + ',')) {
      failures.push(id + ' has an invalid DSH client loader header')
    }
    if (!source.includes('require("react")')) failures.push(id + ' is missing external require("react")')
    if (source.includes('__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED')) failures.push(id + ' contains React internals')
    if (/\brequire\s*\(\s*["'\x60]node:/.test(source)) failures.push(id + ' requires a Node built-in')
    if (client.length > maxPluginBytes) {
      failures.push(id + ' exceeds its budget by ' + (client.length - maxPluginBytes) + ' B')
    }
    total += client.length
    rows.push({ plugin: id, bytes: client.length, limit: maxPluginBytes })
  }
  rows.push({ plugin: 'TOTAL', bytes: total, limit: maxTotalBytes })
  if (total > maxTotalBytes) failures.push('TOTAL exceeds its budget by ' + (total - maxTotalBytes) + ' B')

  console.log('Client bundle budget (%s, %d plugins, bytes)', budgetName, PLUGINS.length)
  console.table(rows)
  if (failures.length) throw new Error(failures.join('\n'))
  console.log('Bundle budget PASS')
}

try {
  await checkBundles()
} catch (error) {
  console.error('Bundle budget FAIL\n' + error.message)
  process.exitCode = 1
}
