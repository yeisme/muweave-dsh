import { execFileSync } from 'node:child_process'
import { mkdir, readdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PLUGINS, pluginArchiveName } from './workspace-manifest.mjs'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const workDir = path.join(rootDir, '.work')
await mkdir(workDir, { recursive: true })
for (const entry of await readdir(workDir)) {
  if (entry.endsWith('.tgz')) {
    await rm(path.join(workDir, entry), { force: true })
  }
}

execFileSync('node', [path.join(rootDir, 'scripts/build-all.mjs')], { cwd: rootDir, stdio: 'inherit' })

for (const plugin of PLUGINS) {
  const pkgRoot = path.join(rootDir, 'packages', plugin.dir)
  const outTgz = path.join(workDir, await pluginArchiveName(rootDir, plugin))
  execFileSync('pnpm', ['pack', '--out', outTgz], { cwd: pkgRoot, stdio: 'inherit' })
  process.stdout.write(`Packed ${outTgz}\n`)
}
