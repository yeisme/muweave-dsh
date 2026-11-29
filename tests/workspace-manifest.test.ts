import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { aliasMap, PACKAGES, PLUGINS, pluginArchiveName } from '../scripts/workspace-manifest.mjs'
import vitestConfig from '../vitest.config'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function read(relativePath: string): string {
  return readFileSync(path.join(rootDir, relativePath), 'utf8')
}

describe('workspace manifest', () => {
  it('matches TypeScript paths and Vitest aliases exactly', () => {
    const aliases = aliasMap(rootDir)
    const expectedPaths = Object.fromEntries(
      Object.entries(aliases).map(([id, target]) => [id, ['./' + path.relative(rootDir, target).split(path.sep).join('/')]]),
    )
    expect(JSON.parse(read('tsconfig.json')).compilerOptions.paths).toEqual(expectedPaths)
    expect(Object.entries(vitestConfig.resolve?.alias ?? {})).toEqual(Object.entries(aliases))
    for (const [id, [target]] of Object.entries(expectedPaths)) {
      expect(statSync(path.join(rootDir, target), { throwIfNoEntry: false })?.isFile(), id).toBe(true)
    }
  })

  // Importing the scripts would run their build, pack or DSH entry points.
  it.each([
    ['scripts/build-all.mjs', 'PLUGINS, aliasMap', [
      'const aliases = aliasMap(rootDir)', 'alias: aliases,', 'for (const plugin of PLUGINS)', 'await buildDshPlugin(plugin)',
    ]],
    ['scripts/pack-plugins.mjs', 'PLUGINS, pluginArchiveName', [
      'for (const plugin of PLUGINS)', "path.join(rootDir, 'packages', plugin.dir)", 'await pluginArchiveName(rootDir, plugin)',
    ]],
    ['scripts/run-integration-e2e.mjs', 'PLUGINS', ['plugins_verified: PLUGINS.map(({ id }) => id)']],
    ['scripts/inner-e2e-runner.mjs', 'PLUGINS, pluginArchiveName', [
      'for (const plugin of PLUGINS)', 'await pluginArchiveName(rootDir, plugin)', "path.join(rootDir, '.work', tgz)",
    ]],
    ['tests/styles-static.test.ts', 'PACKAGES', ['const sources = PACKAGES.flatMap(']],
  ] as const)('%s uses the manifest directly', (file, imports, expectedUsage) => {
    const source = read(file)
    const manifest = file.startsWith('scripts/') ? './workspace-manifest.mjs' : '../scripts/workspace-manifest.mjs'
    expect(source).toContain('import { ' + imports + " } from '" + manifest + "'")
    for (const usage of expectedUsage) {
      expect(source).toContain(usage)
    }
    for (const { dir } of PLUGINS) {
      expect(source).not.toContain(dir)
    }
  })

  it('lists every workspace package and every DSH client package', () => {
    const packageDirs = readdirSync(path.join(rootDir, 'packages'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(path.join(rootDir, 'packages', entry.name, 'package.json')))
      .map((entry) => entry.name)
    expect([...PACKAGES].sort()).toEqual(packageDirs.sort())
    const clientDirs = packageDirs.filter((dir) => JSON.parse(read('packages/' + dir + '/package.json')).dsh?.client)
    expect(PLUGINS.map(({ dir }) => dir).sort()).toEqual(clientDirs)
  })

  it.each(PLUGINS)('$id matches its package.json and packed archive', async (plugin) => {
    const pkg = JSON.parse(read('packages/' + plugin.dir + '/package.json'))
    expect(pkg).toMatchObject({ name: plugin.id, dsh: { client: { platform: 'web' } } })
    expect(await pluginArchiveName(rootDir, plugin)).toBe('yeisme-' + plugin.dir + '-' + pkg.version + '.tgz')
  })
})
