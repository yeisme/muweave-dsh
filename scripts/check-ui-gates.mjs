import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

const defaultRoot = path.resolve(import.meta.dirname, '..')
const core = 'packages/dsh-muweave-core/src'
const portal = '.mw-dsh-root.mw-ac-drawer-portal'
const topbar = '.mw-dsh-topbar'
const requiredDocs = [
  'AGENTS.md',
  'docs/architecture/go-kernel-and-studio-bridge-v13.md',
  'docs/architecture/skills-and-agent-workflows.md',
  'docs/architecture/dev-workflow-and-gates.md',
]

// Only exact selectors participate. A child, hover state, or nearby rule cannot satisfy a gate.
function cssDeclarations(source, selector) {
  const declarations = new Map()
  const css = source.replace(/\/\*[\s\S]*?\*\//g, '')
  for (const [, selectors, body] of css.matchAll(/([^{}\x60]*)\{([^{}]*)\}/g)) {
    if (!selectors.split(',').some((s) => s.trim() === selector)) continue
    for (const line of body.split(';')) {
      const colon = line.indexOf(':')
      if (colon !== -1) declarations.set(line.slice(0, colon).trim(), line.slice(colon + 1).trim())
    }
  }
  return declarations
}

function visitTsx(file, source, visit) {
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  function walk(node) {
    visit(node)
    ts.forEachChild(node, walk)
  }
  walk(ast)
}

function literalLabel(child) {
  if (ts.isJsxText(child)) return child.text.trim()
  if (ts.isJsxExpression(child) && child.expression && ts.isStringLiteralLike(child.expression)) {
    return child.expression.text.trim()
  }
  return undefined
}

/** @returns {{ ok: boolean, violations: string[] }} */
export function runUiGates(rootDir = defaultRoot) {
  const violations = new Set()
  function inspect(file, check) {
    let source
    try {
      source = readFileSync(path.join(rootDir, file), 'utf8')
    } catch {
      violations.add(file + ' — missing or unreadable gate input')
      return
    }
    check(source, (message) => violations.add(file + ' — ' + message))
  }

  const triage = 'packages/dsh-muweave-assets/src/vault/triage.tsx'
  inspect(triage, (source, fail) => visitTsx(triage, source, (node) => {
    if (!ts.isJsxElement(node) || node.openingElement.tagName.getText() !== 'span') return
    const content = node.children.filter((child) => !ts.isJsxText(child) || child.text.trim())
    if (content.length === 1 && ts.isJsxExpression(content[0]) && content[0].expression?.getText() === 'id') {
      fail('display a localized triage label in place of the raw id')
    }
  }))

  const canvas = 'packages/dsh-muweave-canvas/src/client.tsx'
  inspect(canvas, (source, fail) => visitTsx(canvas, source, (node) => {
    if (ts.isJsxText(node) && /\bclusterBy$/.test(node.text.trim())) {
      fail('localize the visible clusterBy caption')
    }
    if (!ts.isJsxElement(node) || node.openingElement.tagName.getText() !== 'option') return
    for (const child of node.children) {
      const label = literalLabel(child)
      if (label === 'none' || label === 'hue') fail('localize the option label ' + label)
    }
  }))

  inspect(core + '/client/styles/agent-control.css.ts', (source, fail) => {
    const css = cssDeclarations(source, portal)
    if (css.get('flex-direction') !== 'row') fail(portal + ' requires flex-direction: row')
    if (css.get('z-index')?.replace(/\s+/g, '') !== 'var(--mw-z-portal)') fail(portal + ' requires z-index: var(--mw-z-portal)')
  })
  inspect(core + '/client/styles/shell.css.ts', (source, fail) => {
    if (cssDeclarations(source, topbar).get('flex-shrink') !== '0') fail(topbar + ' requires flex-shrink: 0')
  })

  const workbench = 'packages/dsh-muweave-workbench/src/client.tsx'
  inspect(workbench, (source, fail) => visitTsx(workbench, source, (node) => {
    if ((ts.isImportSpecifier(node) && (node.propertyName ?? node.name).text === 'SpatialCanvas') ||
        (ts.isImportClause(node) && node.name?.text === 'SpatialCanvas')) {
      fail('keep the SpatialCanvas import in the canvas plugin')
    }
  }))

  // Scan authored package files, including Cordis YAML. Skip generated bundles and dependency trees.
  function scanPackages(dir) {
    let entries
    try {
      entries = readdirSync(path.join(rootDir, dir), { withFileTypes: true })
    } catch {
      violations.add(dir + ' — cannot scan packages')
      return
    }
    for (const entry of entries) {
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        const packageOutput = path.dirname(dir) === 'packages' && ['lib', 'dist', 'coverage'].includes(entry.name)
        if (entry.name !== 'node_modules' && !packageOutput) scanPackages(file)
      } else if (entry.isFile() && !entry.name.endsWith('.tsbuildinfo')) {
        inspect(file, (source, fail) => {
          if (/\bctx\s*\.\s*connection\s*\.\s*rpc\s*\.\s*handle\b/.test(source)) fail('ctx.connection.rpc.handle is forbidden')
        })
      }
    }
  }
  scanPackages('packages')
  inspect(core + '/mcp/server.ts', (source, fail) => {
    for (const [action] of source.matchAll(/\b(?:job\.approve|closure\.spend\.approve)\b/g)) {
      fail(action + ' belongs to the human UI')
    }
  })
  for (const doc of requiredDocs) {
    if (!statSync(path.join(rootDir, doc), { throwIfNoEntry: false })?.isFile()) violations.add(doc + ' — required document missing')
  }
  return { ok: violations.size === 0, violations: [...violations] }
}

if (import.meta.main) {
  const { ok, violations } = runUiGates()
  if (ok) console.log('PASS — UI, RPC, MCP and documentation gates')
  else {
    console.error('FAIL — ' + violations.length + ' gate violation(s)')
    for (const violation of violations) console.error('  - ' + violation)
    process.exitCode = 1
  }
}
