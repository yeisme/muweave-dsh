import { readFile } from 'node:fs/promises'
import path from 'node:path'

/**
 * The plugin order is the workspace room order used by the current DSH suite.
 * Keeping the package id, source directory and room metadata together prevents
 * build, packaging and integration fixtures from drifting apart.
 */
export const PLUGINS = Object.freeze([
  { dir: 'dsh-muweave-workbench', roomId: 'muweave-workbench', order: 41 },
  { dir: 'dsh-muweave-eikona', roomId: 'muweave-eikona', order: 42 },
  { dir: 'dsh-muweave-script', roomId: 'muweave-script', order: 43 },
  { dir: 'dsh-muweave-drama', roomId: 'muweave-drama', order: 44 },
  { dir: 'dsh-muweave-canvas', roomId: 'muweave-canvas', order: 44.6 },
  { dir: 'dsh-muweave-stage3d', roomId: 'muweave-stage3d', order: 44.7 },
  { dir: 'dsh-muweave-audio', roomId: 'muweave-audio', order: 44.8 },
  { dir: 'dsh-muweave-assets', roomId: 'muweave-assets', order: 44.9 },
  { dir: 'dsh-muweave-kit', roomId: 'muweave-kit', order: 45 },
  { dir: 'dsh-muweave-schedule', roomId: 'muweave-schedule', order: 46 },
].map((plugin) => Object.freeze({ ...plugin, id: '@yeisme/' + plugin.dir })))

/**
 * Source subpaths shared by the Node build, Vitest and TypeScript. Values are
 * repository-relative. List specific subpaths before their package roots so
 * Vite's first-match alias resolution selects the intended entry point.
 */
export const CORE_SUBPATHS = Object.freeze({
  '@yeisme/muweave-bundle/consumer': './packages/muweave-bundle/src/consumer.ts',
  '@yeisme/muweave-bundle': './packages/muweave-bundle/src/index.ts',
  '@yeisme/dsh-muweave-core/client': './packages/dsh-muweave-core/src/client/index.tsx',
  '@yeisme/dsh-muweave-core/protocol': './packages/dsh-muweave-core/src/protocol.ts',
  '@yeisme/dsh-muweave-core': './packages/dsh-muweave-core/src/index.ts',
})

const pluginSubpaths = Object.fromEntries(
  PLUGINS.flatMap(({ id, dir }) => [
    [id + '/client', './packages/' + dir + '/src/client.tsx'],
    [id, './packages/' + dir + '/src/index.ts'],
  ]),
)
const subpaths = { ...CORE_SUBPATHS, ...pluginSubpaths }

/** Package directories scanned by the visual static tests. */
export const PACKAGES = Object.freeze([
  'muweave-bundle',
  'dsh-muweave-core',
  ...PLUGINS.map(({ dir }) => dir),
])

/** @param {string} rootDir */
export function aliasMap(rootDir) {
  return Object.fromEntries(
    Object.entries(subpaths).map(([alias, relativePath]) => [alias, path.resolve(rootDir, relativePath)]),
  )
}

/**
 * @param {string} rootDir
 * @param {(typeof PLUGINS)[number]} plugin
 */
export async function pluginArchiveName(rootDir, plugin) {
  const pkgRoot = path.join(rootDir, 'packages', plugin.dir)
  const { version } = JSON.parse(await readFile(path.join(pkgRoot, 'package.json'), 'utf8'))
  const slug = plugin.id.replace(/^@/, '').replace(/\//g, '-')
  return slug + '-' + version + '.tgz'
}
