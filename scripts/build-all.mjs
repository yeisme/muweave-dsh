import { build, transform } from 'esbuild'
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { PLUGINS, aliasMap } from './workspace-manifest.mjs'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkgsDir = path.join(rootDir, 'packages')
const aliases = aliasMap(rootDir)

/**
 * Strictly verified DSH browser seed modules (dsh-plugin-development).
 * Client lazy-CJS bundles MUST externalize React and DSH seed modules so no duplicate React or
 * Node built-in ever enters window.__ModuleLoader__.
 */
export const DSH_BROWSER_SEED_EXTERNALS = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  'zod',
  '@tanstack/react-virtual',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-dockkit',
  '@deepseek-ai/dsh-client-locale',
  '@deepseek-ai/dsh-client-ui-layout',
]

const NODE_EXTERNALS = [
  '@deepseek-ai/*',
]

const minifyStyleTemplates = {
  name: 'minify-style-templates',
  setup(builder) {
    builder.onLoad({ filter: /(?:^|[\/])(?:styles[^\/]*|[^\/]+\.css)\.ts$/ }, async ({ path: sourcePath }) => {
      const source = await readFile(sourcePath, 'utf8')
      const file = ts.createSourceFile(sourcePath, source, ts.ScriptTarget.Latest)
      let contents = ''
      let offset = 0
      // Other templates can be selectors or interpolated runtime strings.
      for (const statement of file.statements) {
        if (!ts.isVariableStatement(statement)) continue
        for (const { name, initializer } of statement.declarationList.declarations) {
          if (!ts.isIdentifier(name) || !/(?:CSS|Css)$/.test(name.text)) continue
          if (!initializer || !ts.isNoSubstitutionTemplateLiteral(initializer)) continue
          const { code } = await transform(initializer.text, { loader: 'css', minifyWhitespace: true })
          contents += source.slice(offset, initializer.getStart(file)) + JSON.stringify(code.trim())
          offset = initializer.end
        }
      }
      return { contents: contents + source.slice(offset), loader: 'ts', resolveDir: path.dirname(sourcePath) }
    })
  },
}

async function buildBundlePackage() {
  const outDir = path.join(pkgsDir, 'muweave-bundle/lib')
  await mkdir(outDir, { recursive: true })
  await build({
    entryPoints: {
      index: path.join(pkgsDir, 'muweave-bundle/src/index.ts'),
      cli: path.join(pkgsDir, 'muweave-bundle/src/cli.ts'),
    },
    outdir: outDir,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    sourcemap: true,
  })
  await chmod(path.join(outDir, 'cli.js'), 0o755)

  // Pure browser-safe consumer bundle
  await build({
    entryPoints: {
      consumer: path.join(pkgsDir, 'muweave-bundle/src/consumer.ts'),
    },
    outdir: outDir,
    bundle: true,
    platform: 'browser',
    format: 'esm',
    target: 'es2022',
    sourcemap: true,
  })
}

async function buildCorePackage() {
  const outDir = path.join(pkgsDir, 'dsh-muweave-core/lib')
  await mkdir(outDir, { recursive: true })
  const styleEntries = Object.fromEntries(['agent', 'base', 'canvas', 'charts', 'drama', 'guided', 'index', 'kit', 'mount', 'schedule', 'shell', 'spatial', 'theater', 'tokens', 'toolview', 'vault', 'workbench'].map((name) => ['client/styles/' + name, path.join(pkgsDir, 'dsh-muweave-core/src/client/styles/' + name + (name === 'index' || name === 'mount' ? '' : '.css') + '.ts')]))
  const suppressNestedBundleCliAutoExec = {
    name: 'suppress-nested-bundle-cli-auto-exec',
    setup(b) {
      b.onLoad({ filter: /packages[\\/]muweave-bundle[\\/]src[\\/]cli\.ts$/ }, async (args) => {
        const src = await readFile(args.path, 'utf8')
        return {
          contents: src.replace(/if\s*\(\s*import\.meta\.url\s*===[\s\S]*$/, ''),
          loader: 'ts',
        }
      })
    },
  }
  await build({
    entryPoints: {
      index: path.join(pkgsDir, 'dsh-muweave-core/src/index.ts'),
      protocol: path.join(pkgsDir, 'dsh-muweave-core/src/protocol.ts'),
      projections: path.join(pkgsDir, 'dsh-muweave-core/src/projections/index.ts'),
      tools: path.join(pkgsDir, 'dsh-muweave-core/src/tools/index.ts'),
      spatial: path.join(pkgsDir, 'dsh-muweave-core/src/client/spatial.ts'),
      cli: path.join(pkgsDir, 'dsh-muweave-core/src/cli.ts'),
      mcp: path.join(pkgsDir, 'dsh-muweave-core/src/mcp/server.ts'),
    },
    outdir: outDir,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    alias: aliases,
    external: NODE_EXTERNALS,
    plugins: [suppressNestedBundleCliAutoExec],
    sourcemap: true,
  })
  await chmod(path.join(outDir, 'cli.js'), 0o755)
  await build({
    entryPoints: {
      client: path.join(pkgsDir, 'dsh-muweave-core/src/client/index.tsx'),
      'spatial': path.join(pkgsDir, 'dsh-muweave-core/src/client/spatial.ts'),
      ...styleEntries,
    },
    outdir: outDir,
    bundle: true,
    platform: 'browser',
    format: 'esm',
    jsx: 'automatic',
    target: 'es2022',
    alias: aliases,
    external: DSH_BROWSER_SEED_EXTERNALS,
    sourcemap: true,
  })
}

async function buildDshPlugin(plugin) {
  const pkgRoot = path.join(pkgsDir, plugin.dir)
  const outDir = path.join(pkgRoot, 'lib')
  await mkdir(outDir, { recursive: true })

  // 1. Self-contained Node ESM host bundle (bundles @yeisme/* internal workspace deps cleanly so
  //    standalone `.tgz` installation in any DSH profile needs zero external workspace symlinks!)
  await build({
    entryPoints: {
      index: path.join(pkgRoot, 'src/index.ts'),
    },
    outdir: outDir,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    alias: aliases,
    external: NODE_EXTERNALS,
    sourcemap: true,
  })

  // 2. Lazy-CJS browser client bundle wrapped in window.__ModuleLoader__.load(...)
  const clientBuild = await build({
    absWorkingDir: rootDir,
    entryPoints: [path.join(pkgRoot, 'src/client.tsx')],
    bundle: true,
    platform: 'browser',
    format: 'cjs',
    jsx: 'automatic',
    target: 'es2022',
    alias: aliases,
    external: DSH_BROWSER_SEED_EXTERNALS,
    minifyWhitespace: true,
    minifySyntax: true,
    metafile: true,
    plugins: [minifyStyleTemplates],
    write: false,
  })

  const rawCjs = clientBuild.outputFiles[0].text
  const wrapped = `window.__ModuleLoader__.load({id:${JSON.stringify(plugin.id)},factory:(require)=>{var module={exports:{}};var exports=module.exports;\n${rawCjs}\nreturn module.exports;}});\n`
  await writeFile(path.join(outDir, 'client.js'), wrapped, 'utf8')
  const [{ inputs }] = Object.values(clientBuild.metafile.outputs)
  return {
    id: plugin.id,
    clientBytes: Buffer.byteLength(wrapped),
    topInputs: Object.entries(inputs)
      .map(([input, { bytesInOutput }]) => ({ input, bytesInOutput }))
      .sort((left, right) => right.bytesInOutput - left.bytesInOutput || left.input.localeCompare(right.input))
      .slice(0, 20),
  }
}

await buildBundlePackage()
await buildCorePackage()
const plugins = []
for (const plugin of PLUGINS) {
  plugins.push(await buildDshPlugin(plugin))
}
const workDir = path.join(rootDir, '.work')
await mkdir(workDir, { recursive: true })
await writeFile(path.join(workDir, 'bundle-report.json'), JSON.stringify({ plugins }, null, 2) + '\n')
process.stdout.write(`Built 2 core packages + ${PLUGINS.length} DSH plugins successfully.\n`)
