import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

const defaultRoot = path.resolve(import.meta.dirname, '..')
const core = 'packages/dsh-muweave-core/src'
const portal = '.mw-dsh-root.mw-ac-drawer-portal'
const topbar = '.mw-dsh-topbar'
const workbench = 'packages/dsh-muweave-workbench/src/client.tsx'
const stageSurfaces = [
  'packages/dsh-muweave-kit/src/toolviews/DualGateCard.tsx', workbench,
  core + '/client/agent-control/AgentControlDrawer.tsx', core + '/client/floating-agent.tsx',
]
const rawStage = /\b(?:camera_video|bible_lock|spend_approval|frames_qa|script_breakdown|waiting_bible_lock|waiting_spend_approval|gk\.stage)\b/g
const stageExports = ['LOCAL_STAGE_LABELS', 'LOCAL_PRODUCTION_STEPS', 'formatLocalStageLabel', 'resolveProductionStepIndex', 'recommendedWorkshopRouteForStage']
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

function visitSource(file, source, visit) {
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  function walk(node) {
    visit(node)
    ts.forEachChild(node, walk)
  }
  walk(ast)
}

// Follow values that JSX can display. A condition, data attribute, or formatter argument can use wire keys.
function checkStageValue(expr, checkText) {
  const node = ts.skipOuterExpressions(expr)
  if (ts.isStringLiteralLike(node) || ts.isIdentifier(node)) checkText(node.text)
  else if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    const key = ts.isPropertyAccessExpression(node) ? node.name.text
      : ts.isStringLiteralLike(node.argumentExpression) ? node.argumentExpression.text : undefined
    if (key === 'stage' && ts.skipOuterExpressions(node.expression).getText() === 'gk') checkText('gk.stage')
  } else if (ts.isConditionalExpression(node)) {
    checkStageValue(node.whenTrue, checkText)
    checkStageValue(node.whenFalse, checkText)
  } else if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind
    if ([ts.SyntaxKind.PlusToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(op)) {
      checkStageValue(node.left, checkText)
      checkStageValue(node.right, checkText)
    } else if (op === ts.SyntaxKind.AmpersandAmpersandToken) checkStageValue(node.right, checkText)
  } else if (ts.isTemplateExpression(node)) {
    checkText(node.head.text)
    for (const span of node.templateSpans) {
      checkStageValue(span.expression, checkText)
      checkText(span.literal.text)
    }
  } else if (ts.isArrayLiteralExpression(node)) {
    for (const element of node.elements) checkStageValue(element, checkText)
  }
}

function checkStageSurface(file, source, fail) {
  const formatters = new Set(['formatLocalStageLabel'])
  let callsFormatter = false
  function checkText(text) {
    for (const [key] of text.matchAll(rawStage)) fail('raw stage in JSX: ' + key)
  }
  visitSource(file, source, (node) => {
    if (ts.isImportSpecifier(node) && node.propertyName?.text === 'formatLocalStageLabel') formatters.add(node.name.text)
    if (ts.isCallExpression(node)) {
      const callee = ts.skipOuterExpressions(node.expression)
      if ((ts.isIdentifier(callee) && formatters.has(callee.text)) ||
          (ts.isPropertyAccessExpression(callee) && callee.name.text === 'formatLocalStageLabel')) callsFormatter = true
    }
    if (ts.isJsxText(node)) checkText(node.text)
    if (ts.isJsxExpression(node) && node.expression && !ts.isJsxAttribute(node.parent)) checkStageValue(node.expression, checkText)
    if (ts.isJsxAttribute(node) && ['title', 'label', 'aria-label', 'alt', 'placeholder', 'children'].includes(node.name.getText())) {
      const value = node.initializer
      if (value && ts.isStringLiteral(value)) checkText(value.text)
      if (value && ts.isJsxExpression(value) && value.expression) checkStageValue(value.expression, checkText)
    }
  })
  if (!callsFormatter) fail('must call formatLocalStageLabel')
}

// Read runtime exports so a comment, interface, type-only re-export or default export cannot satisfy the contract.
function checkStageExports(file, source, fail) {
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext } })
  const names = new Set()
  for (const stmt of ts.createSourceFile(file, outputText, ts.ScriptTarget.Latest).statements) {
    if (ts.isExportDeclaration(stmt) && stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
      for (const spec of stmt.exportClause.elements) names.add(spec.name.text)
    } else if (stmt.modifiers?.some((mod) => mod.kind === ts.SyntaxKind.ExportKeyword) &&
               !stmt.modifiers.some((mod) => mod.kind === ts.SyntaxKind.DefaultKeyword)) {
      if (ts.isFunctionDeclaration(stmt) && stmt.name) names.add(stmt.name.text)
      if (ts.isVariableStatement(stmt)) {
        for (const decl of stmt.declarationList.declarations) names.add(decl.name.text)
      }
    }
  }
  for (const name of stageExports) if (!names.has(name)) fail('missing runtime export ' + name)
}

function routePattern(expr) {
  const node = ts.skipOuterExpressions(expr)
  if (ts.isStringLiteralLike(node)) return node.text
  if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map((span) => routePattern(span.expression) + span.literal.text).join('')
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) return routePattern(node.left) + routePattern(node.right)
  return '*'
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
  inspect(triage, (source, fail) => visitSource(triage, source, (node) => {
    if (!ts.isJsxElement(node) || node.openingElement.tagName.getText() !== 'span') return
    const content = node.children.filter((child) => !ts.isJsxText(child) || child.text.trim())
    if (content.length === 1 && ts.isJsxExpression(content[0]) && content[0].expression?.getText() === 'id') {
      fail('display a localized triage label in place of the raw id')
    }
  }))

  const canvas = 'packages/dsh-muweave-canvas/src/client.tsx'
  inspect(canvas, (source, fail) => visitSource(canvas, source, (node) => {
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

  inspect(workbench, (source, fail) => visitSource(workbench, source, (node) => {
    if ((ts.isImportSpecifier(node) && (node.propertyName ?? node.name).text === 'SpatialCanvas') ||
        (ts.isImportClause(node) && node.name?.text === 'SpatialCanvas')) {
      fail('keep the SpatialCanvas import in the canvas plugin')
    }
  }))

  for (const file of stageSurfaces) inspect(file, (source, fail) => checkStageSurface(file, source, fail))
  const labels = core + '/go-kernel/stage-labels.ts'
  inspect(labels, (source, fail) => checkStageExports(labels, source, fail))

  const action = 'closure.projects.list'
  const protocol = core + '/protocol.ts'
  inspect(protocol, (source, fail) => {
    let registered = false
    visitSource(protocol, source, (node) => {
      if (!ts.isVariableDeclaration(node) || node.name.getText() !== 'RPC_ACTIONS' || !node.initializer) return
      const list = ts.skipOuterExpressions(node.initializer)
      registered = ts.isArrayLiteralExpression(list) && list.elements.some((e) => ts.isStringLiteralLike(e) && e.text === action)
    })
    if (!registered) fail('RPC_ACTIONS must include ' + action)
  })
  const closure = core + '/host/handlers/closure.ts'
  inspect(closure, (source, fail) => {
    let handled = false
    visitSource(closure, source, (node) => {
      if (ts.isCaseClause(node) && ts.isStringLiteralLike(node.expression) && node.expression.text === action) handled = true
    })
    if (!handled) fail('missing handler for ' + action)
  })
  const client = core + '/go-kernel/client.ts'
  inspect(client, (source, fail) => visitSource(client, source, (node) => {
    if ((ts.isStringLiteralLike(node) || ts.isTemplateExpression(node) || ts.isBinaryExpression(node)) &&
        /\/projects\/[^/?#]+\/activate(?:[/?#]|$)/.test(routePattern(node))) fail('project activation route /projects/.../activate is forbidden')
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
