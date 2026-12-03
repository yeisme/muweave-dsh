import { constants, existsSync } from 'node:fs'
import { open, mkdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright'
import { z } from 'zod'
import { containsHostPath, findPlaintextCredential } from '../packages/muweave-bundle/src/schema.ts'
import { PLUGINS } from './workspace-manifest.mjs'

export const SMOKE_ORIGIN = 'http://127.0.0.1:3082'
export const FORBIDDEN_SURFACE_TEXT = /3D导演台|音画台|Pi\s*工件|DSH\s*工件/
export const RETIRED_ACTIONS = [
  'stage3d.scene.get', 'stage3d.scene.save', 'stage3d.scene.reset', 'stage3d.snapshot.save',
  'audio.mix.get', 'audio.mix.save', 'audio.mix.reset',
]
export const EXPECTED_HEADER_TABS = [
  { zh: '做剧总览', en: 'Production' },
  { zh: '创作画布', en: 'Canvas' },
  { zh: '资产库', en: 'Assets' },
  { zh: '剧本与分镜', en: 'Script & Shots' },
]
export const REGISTERED_ROOMS = PLUGINS.map(function (plugin) { return plugin.roomId }).concat(['muweave-modules'])
export const EXPECTED_PLUGIN_COUNT = 6
export const EXPECTED_ROOM_COUNT = 7

const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '')
const evidenceDir = path.join('temp', 'integration-test-runs', 'smoke-3082-' + stamp)
const forbiddenChecks = []
const pageErrors = []
const serverErrors = []

// Validate the wire envelope before producing evidence. Never attach the body or parser diagnostics to an error.
const sensitiveProjectText = [
  /\b(?:sk[-_]|anatomia-sk-|ghp_|aig_live_)[\w-]{8,}|\bBearer\s+[\w.~+/-]+/i,
  /\b(?:token|access_token|api[_-]?key|password|secret)\s*=\s*(?!\[redacted\])[^&\s"]+/i,
  /file:\/\/|:\/\/[^/\s"]+@|\/(?:Volumes|Applications|Library|workspace)\//i,
]
const projectSummary = z.strictObject({
  project_id: z.string().min(1), title: z.string().min(1), active: z.boolean(),
  stage: z.string().optional(), updated_at: z.string().optional(), currency: z.string().optional(),
  episode_number: z.number().optional(), revision: z.number().optional(), shot_count: z.number().optional(),
  bible_count: z.number().optional(), confirmed_minor: z.number().optional(), budget_limit_minor: z.number().optional(),
})
const projectsEnvelope = z.strictObject({
  ok: z.literal(true), generation: z.number(), hostInstanceId: z.string().optional(),
  data: z.strictObject({
    status: z.enum(['ready', 'offline', 'unavailable']), available: z.boolean(), studioBaseUrl: z.url(),
    active_project_id: z.string().min(1).nullable(), projects: z.array(projectSummary),
    workspaceProjectId: z.string().optional(), projectMatch: z.enum(['matched', 'mismatch', 'unbound']).optional(),
    reason: z.string().optional(),
  }),
})

export function summarizeProjectsList(body) {
  const parsed = projectsEnvelope.safeParse(body)
  if (!parsed.success) throw new Error('3082 closure.projects.list returned an invalid envelope or non-public fields')
  const { data } = parsed.data
  // The Go sanitizer also covers short provider keys and token parameters beyond the common bundle fences.
  const wire = JSON.stringify(body)
  if (containsHostPath(body) || findPlaintextCredential(body) || sensitiveProjectText.some((pattern) => pattern.test(wire))) {
    throw new Error('3082 closure.projects.list exposed sensitive project data')
  }
  if (data.available !== (data.status === 'ready') ||
      (!data.available && (data.projects.length || data.active_project_id !== null || !data.reason))) {
    throw new Error('3082 closure.projects.list returned inconsistent availability')
  }
  return { status: data.status, projectCount: data.projects.length }
}

export function redact(value) {
  return String(value)
    .replace(/\?token=[^\s"'&]+/gi, '?token=[REDACTED]')
    .replace(/Bearer\s+[^\s"']+/gi, 'Bearer [REDACTED]')
    .replace(/cookie\s*[:=]\s*[^\n]+/gi, 'cookie: [REDACTED]')
    .replace(/(?:\/Users|\/home|\/root|\/private|\/tmp|\/var|\/etc|\/opt|\/mnt|\/srv|\/proc)\/[^\s"'<>]+/g, '[REDACTED_PATH]')
}

export function assertSmokeTarget(env, home) {
  const target = new URL(SMOKE_ORIGIN)
  if (target.protocol !== 'http:' || target.hostname !== '127.0.0.1' || target.port !== '3082') throw new Error('Smoke target must be http://127.0.0.1:3082')
  const dshHome = env.DSH_HOME || path.join(home, '.dsh-test')
  if (path.resolve(dshHome) !== path.resolve(path.join(home, '.dsh-test'))) throw new Error('Smoke requires DSH_HOME to resolve to ~/.dsh-test')
  if (path.resolve(dshHome) === path.resolve(path.join(home, '.dsh'))) throw new Error('Smoke refuses the production DSH home')
  if (env.DSH_PORT && env.DSH_PORT !== '3082') throw new Error('Smoke requires DSH_PORT=3082')
  return dshHome
}

async function readLaunchToken(dshHome) {
  const envToken = process.env.DSH_WEB_TOKEN && process.env.DSH_WEB_TOKEN.trim()
  if (envToken) return envToken
  const handle = await open(path.join(dshHome, 'web.log'), constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const stat = await handle.stat()
    const length = Math.min(stat.size, 64 * 1024)
    const tail = Buffer.alloc(length)
    const result = await handle.read(tail, 0, length, Math.max(0, stat.size - length))
    const pattern = /dsh web: http:\/\/127\.0\.0\.1:3082\/\?token=([\w-]+)/g
    return Array.from(tail.toString('utf8', 0, result.bytesRead).matchAll(pattern)).at(-1)?.[1]
  } finally {
    await handle.close()
  }
}

async function exchangeCookie(token) {
  const cookies = new Map()
  for (const route of ['/', '/connect']) {
    const response = await fetch(SMOKE_ORIGIN + route + '?token=' + encodeURIComponent(token), { redirect: 'manual', signal: AbortSignal.timeout(5000) })
    for (const header of response.headers.getSetCookie()) {
      const cookie = header.split(';', 1)[0]
      const name = cookie.split('=', 1)[0]
      if (name) cookies.set(name, cookie)
    }
    await response.body?.cancel()
  }
  if (cookies.size === 0) throw new Error('3082 authentication did not return a session cookie')
  return Array.from(cookies.values()).map(function (cookie) {
    const pair = cookie.split('=')
    return { name: pair.shift(), value: pair.join('='), url: SMOKE_ORIGIN }
  })
}

async function readRpc(cookies, action) {
  const cookieHeader = cookies.map(function (cookie) { return cookie.name + '=' + cookie.value }).join('; ')
  const response = await fetch(SMOKE_ORIGIN + '/api/muweave-dsh/rpc', {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(5000),
    headers: { 'content-type': 'application/json', cookie: cookieHeader },
    body: JSON.stringify({ action, payload: {} }),
  })
  const body = await response.json().catch(function () { return undefined })
  if (!response.ok || body?.ok !== true) throw new Error('3082 ' + action + ' did not return an ok envelope')
  return body
}

async function readHostInfo(cookies) {
  const body = await readRpc(cookies, 'host.info')
  if (body.data?.protocolRevision !== 11 || body.data?.staleServiceDetected !== false) throw new Error('3082 host.info protocol or stale-host assertion failed')
  if (!Array.isArray(body.data?.retired) || body.data.retired.length !== RETIRED_ACTIONS.length || RETIRED_ACTIONS.some(function (action) { return !body.data.retired.includes(action) })) throw new Error('3082 host.info retired action set is not the v11 set')
  return { protocolRevision: body.data.protocolRevision, staleServiceDetected: body.data.staleServiceDetected, retiredCount: body.data.retired.length }
}

async function assertLocalizedStages(root, surface) {
  const matched = /\b(?:camera_video|waiting_bible_lock|waiting_spend_approval)\b/.test(await root.innerText())
  forbiddenChecks.push({ surface, check: 'raw-stage-text', matched, status: matched ? 'failed' : 'passed' })
  if (matched) throw new Error('Raw Go stage label visible on ' + surface)
}

async function assertForbiddenText(page, surface, screenshotPath) {
  const text = await page.locator('body').innerText()
  const match = text.match(FORBIDDEN_SURFACE_TEXT)
  const result = { surface: surface, matched: Boolean(match), status: match ? 'failed' : 'passed' }
  forbiddenChecks.push(result)
  if (match) {
    await page.screenshot({ path: screenshotPath }).catch(function () {})
    throw new Error('Forbidden retired surface text on ' + surface + ': ' + match[0])
  }
}

async function assertToolCardsSafe(page, surface) {
  const result = await page.locator('[data-mw-toolcard]').evaluateAll(function (nodes) {
    return nodes.map(function (node) {
      const text = node.textContent || ''
      return {
        hasRawJsonPre: Array.from(node.querySelectorAll('pre')).some(function (pre) { return /[{[]\s*[\"']/.test(pre.textContent || '') }),
        sensitive: /(?:Bearer\s+|sk-[A-Za-z0-9]|(?:\/Users|\/home|\/root|\/private|\/tmp)\/)/i.test(text),
      }
    })
  })
  if (result.some(function (item) { return item.hasRawJsonPre || item.sensitive })) throw new Error('Unsafe native tool card content on ' + surface)
}

async function assertWorkbenchGuided(page, goAvailable) {
  const theater = page.locator('[data-muweave-theater="muweave-workbench"]')
  const inTheater = await theater.isVisible()
  const root = inTheater ? theater : page.locator('[data-muweave-session-studio="muweave-workbench"]')
  const text = await root.innerText()
  for (const label of ['引导', '决策图表', '诊断', '项目绑定']) if (!text.includes(label)) throw new Error('Workbench is missing guided segment ' + label)
  await root.locator('[data-stage-axis="true"] [data-stage-axis-row]').first().waitFor({ state: 'visible', timeout: 10_000 })
  if ((await root.locator('[data-stage-axis="true"] [data-stage-axis-row]').count()) !== 6) throw new Error('Workbench guided axis must expose six milestones')
  const chartsTab = root.locator('#mw-tab-charts').or(root.getByRole('tab', { name: /^(决策图表|Decision Charts)$/ })).first()
  await chartsTab.click()
  const chartsHub = root.locator('[data-muweave-charts-hub="true"]').first()
  await chartsHub.waitFor({ state: 'visible', timeout: 10_000 })
  for (const chartId of [
    'c1_color_script', 'c2_pacing', 'c3_readiness', 'c4_asset_health',
    'c5_dual_timeline', 'c6_character_share', 'c7_take_quality', 'c8_cost_ledger',
  ]) {
    await chartsHub.locator('[data-chart-id="' + chartId + '"]').first().waitFor({ state: 'visible', timeout: 10_000 })
  }
  const chartsText = await chartsHub.innerText()
  if (/\bNaN\b/.test(chartsText)) throw new Error('Workbench charts container rendered NaN')
  const svgNaN = await chartsHub.locator('svg').evaluateAll(function (nodes) {
    return nodes.some(function (node) { return /\bNaN\b/.test((node.textContent || '') + ' ' + node.outerHTML) })
  })
  if (svgNaN) throw new Error('Workbench charts SVG rendered NaN')
  const c7Text = await chartsHub.locator('[data-chart-id="c7_take_quality"]').first().innerText()
  if (c7Text.includes('重试次数')) throw new Error('Workbench C7 chart must not contain 重试次数')
  const c8Text = await chartsHub.locator('[data-chart-id="c8_cost_ledger"]').first().innerText()
  if (!c8Text.includes('统计窗口：最近 200 个作业')) throw new Error('Workbench C8 chart missing 200-job window notice')
  if (pageErrors.length || serverErrors.length) throw new Error('Browser diagnostics failed while inspecting Workbench charts')
  if (await theater.count()) {
    await page.screenshot({ path: path.join(evidenceDir, 'workbench-charts.png'), animations: 'disabled' })
  }
  const guideTab = root.locator('#mw-tab-guide').or(root.getByRole('tab', { name: /^(引导|Guided)$/ })).first()
  await guideTab.click()
  await root.locator('[data-stage-axis="true"] [data-stage-axis-row]').first().waitFor({ state: 'visible', timeout: 10_000 })
  if (goAvailable) {
    await root.getByRole('region', { name: /^(本地 Go 核能力|Local Go kernel)$/ }).waitFor({ state: 'visible', timeout: 10_000 })
  }
  await assertLocalizedStages(root, inTheater ? 'room:workbench' : 'header:workbench')
  await assertToolCardsSafe(page, 'workbench')
}

async function assertCanvasStudio(page) {
  const theater = page.locator('[data-muweave-theater="muweave-canvas"]')
  const root = (await theater.count()) ? theater : page.locator('[data-muweave-session-studio]')
  await root.getByRole('tab', { name: /^(参考墙|Reference Wall)$/ }).first().waitFor({ state: 'visible', timeout: 10_000 })
  const flowTab = root.getByRole('tab', { name: /^(分镜故事流|Story Flow)$/ }).first()
  await flowTab.waitFor({ state: 'visible', timeout: 10_000 })
  await root.locator('[data-canvas-mode="wall"] [data-spatial-canvas="true"]').first().waitFor({ state: 'visible', timeout: 10_000 })
  await flowTab.click()
  await root.locator('[data-muweave-canvas-flow="true"] [data-spatial-canvas="true"]').first().waitFor({ state: 'visible', timeout: 10_000 })
  const outlineToggle = root.locator('[data-canvas-outline-toggle="true"]').first()
  await outlineToggle.waitFor({ state: 'visible', timeout: 5_000 })
  await outlineToggle.click()
  await root.locator('[data-canvas-outline="true"]').first().waitFor({ state: 'visible', timeout: 5_000 })
  await root.locator('[data-canvas-mermaid="true"]').first().click()
  const mermaidOut = await root.locator('[data-canvas-mermaid-output="true"]').first().innerText()
  if (!mermaidOut.includes('flowchart LR')) throw new Error('Canvas outline Mermaid export did not emit flowchart LR')
  await outlineToggle.click()
  await root.getByRole('tab', { name: /^(参考墙|Reference Wall)$/ }).first().click()
  await assertToolCardsSafe(page, 'canvas')
}

async function assertAssetVault(page) {
  const theater = page.locator('[data-muweave-theater="muweave-assets"]')
  const root = (await theater.count()) ? theater : page.locator('[data-muweave-session-studio]')
  const search = root.locator('[data-assets-search="true"]').first()
  await search.waitFor({ state: 'visible', timeout: 10_000 })
  await root.locator('[data-mw-triage="true"]').waitFor({ state: 'visible', timeout: 5_000 })
  if (await root.locator('[data-mw-pocket]').count()) await root.locator('[data-mw-pocket]').first().waitFor({ state: 'visible', timeout: 5_000 })
  if (await root.locator('[data-asset-card]').filter({ hasText: '林雾' }).count()) {
    await search.fill('林雾')
    await root.locator('[data-asset-card]').first().waitFor({ state: 'visible', timeout: 10_000 })
    await search.fill('')
  }
  const viewPopover = root.locator('[data-mw-view-popover="true"]').first()
  await viewPopover.waitFor({ state: 'visible', timeout: 5_000 })
  await viewPopover.locator('[data-mw-view-trigger="true"]').click()
  await viewPopover.locator('[role="dialog"]').waitFor({ state: 'visible', timeout: 5_000 })
  await viewPopover.locator('[data-mw-view-trigger="true"]').click()
  await root.locator('[data-mw-vault-segment="candidates"]').click()
  const embeddedGallery = root.locator('[data-mw-embedded-gallery="true"]').first()
  await embeddedGallery.waitFor({ state: 'visible', timeout: 10_000 })
  const linwuImg = embeddedGallery.locator('img[alt="art_linwu_front"]').first()
  if (await linwuImg.count()) {
    await linwuImg.waitFor({ state: 'visible', timeout: 15_000 })
    await linwuImg.evaluate(async (img) => {
      await img.decode()
      if (img.naturalWidth <= 0) throw new Error('CAS Range media preview image failed to decode in browser')
    })
  }
  await embeddedGallery.locator('[data-mw-gallery-subtab="masters"]').first().click()
  if (await embeddedGallery.locator('[data-continuity-bible-card="true"]').count()) {
    await embeddedGallery.locator('[data-continuity-bible-card="true"]').first().waitFor({ state: 'visible', timeout: 5_000 })
  }
  await embeddedGallery.locator('[data-mw-gallery-subtab="gallery"]').first().click()
  const candidate = root.locator('[data-mw-candidate]').first()
  if (await candidate.count()) {
    await candidate.click()
    const batchBar = root.locator('[data-mw-batch-bar="true"]')
    await batchBar.waitFor({ state: 'visible', timeout: 5_000 })
    await batchBar.getByRole('button', { name: /2-up|4-up/ }).first().click()
    await batchBar.getByRole('button', { name: /Pocket/ }).click()
    await root.locator('[data-mw-batch-receipt="true"]').waitFor({ state: 'visible', timeout: 10_000 })
  }
  await root.locator('[data-mw-vault-segment="masters"]').click()
  await assertToolCardsSafe(page, 'assets')
}

async function assertAgentControlDrawer(page, directory) {
  const pill = page.locator('[data-muweave-needs-you-pill="true"]').first()
  await pill.waitFor({ state: 'visible', timeout: 10_000 })
  await pill.click()
  const drawer = page.locator('[data-muweave-agent-control-drawer="true"]').first()
  await drawer.waitFor({ state: 'visible', timeout: 10_000 })
  const box = await drawer.boundingBox()
  const vp = page.viewportSize()
  if (!box || !vp || box.x + box.width < vp.width - 8 || box.x < vp.width * 0.4) {
    throw new Error(`AgentControlDrawer is not anchored to the right edge: box=${JSON.stringify(box)}, viewport=${JSON.stringify(vp)}`)
  }
  await drawer.locator('[data-ac-go-status]').first().waitFor({ state: 'visible', timeout: 10_000 })
  if (await drawer.locator('[data-ac-go-status="ready"]').count()) {
    for (const app of ['analysis', 'script', 'breakdown', 'canvas', 'storyboard']) {
      await drawer.locator(`[data-ac-studio-app="${app}"]`).first().waitFor({ state: 'visible', timeout: 5_000 })
    }
    if (directory.status === 'ready') {
      await drawer.locator('[data-ac-go-projects] > summary').click({ timeout: 10_000 })
    }
  }
  await assertLocalizedStages(drawer, 'agent-control-drawer')
  await assertToolCardsSafe(page, 'agent-control-drawer')
  await assertForbiddenText(page, 'agent-control-drawer', path.join(evidenceDir, 'agent-control-drawer-forbidden.png'))
  await page.screenshot({ path: path.join(evidenceDir, 'agent-control-drawer.png'), animations: 'disabled' })
  await page.keyboard.press('Escape')
  await drawer.waitFor({ state: 'detached', timeout: 10_000 })
}

async function dismissStartupDialogs(page) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const dialog = page.locator('[role="dialog"], [aria-modal="true"]').first()
    if ((await dialog.count()) === 0 || !(await dialog.isVisible().catch(function () { return false }))) return
    const ackLabel = dialog.getByText(/我已阅读并理解/).first()
    if (await ackLabel.count() && await ackLabel.isVisible().catch(function () { return false })) {
      await ackLabel.click().catch(function () {})
    } else {
      const checkbox = dialog.locator('input[type="checkbox"]:not(:checked)').first()
      if (await checkbox.count()) await checkbox.click({ force: true }).catch(function () {})
    }
    const button = dialog.locator('button:not([disabled])').filter({ hasText: /知道了|我已知晓|继续|确定|开始|关闭|Got it|Continue|OK|Close|Dismiss/i }).first()
    if (await button.count() && await button.isVisible().catch(function () { return false })) await button.click().catch(function () {})
    else await page.keyboard.press('Escape')
    await page.waitForTimeout(250)
  }
}

async function openCreatorSession(page) {
  const firstTab = page.getByRole('tab', { name: /^(做剧总览|Production)$/ }).first()
  if (await firstTab.count() && await firstTab.isVisible().catch(function () { return false })) return
  let sessionRow = page.getByText(/查看四格漫画图片|研究X帖子内容/).first()
  if ((await sessionRow.count()) === 0 || !(await sessionRow.isVisible().catch(function () { return false }))) {
    sessionRow = page.locator('aside button, [data-sidebar] button, nav button, button, [role="button"], li').filter({ hasText: /小时|天|分钟|秒|\d+h|\d+d|\d+m/ }).first()
  }
  if ((await sessionRow.count()) === 0 || !(await sessionRow.isVisible().catch(function () { return false }))) {
    const defaultWs = page.getByText(/默认工作区|Default Workspace/).first()
    if (await defaultWs.count() && await defaultWs.isVisible().catch(function () { return false })) {
      await defaultWs.click()
      await page.waitForTimeout(500)
    }
    sessionRow = page.getByText(/查看四格漫画图片|研究X帖子内容/).first()
    if ((await sessionRow.count()) === 0 || !(await sessionRow.isVisible().catch(function () { return false }))) {
      sessionRow = page.locator('button, [role="button"], li').filter({ hasText: /小时|天|分钟|秒/ }).first()
    }
  }
  await sessionRow.waitFor({ state: 'visible', timeout: 15_000 })
  await sessionRow.click()
  await firstTab.waitFor({ state: 'visible', timeout: 15_000 })
}

async function run() {
  const dshHome = assertSmokeTarget(process.env, homedir())
  const token = await readLaunchToken(dshHome)
  if (!token) throw new Error('3082 launch token is unavailable')
  const cookies = await exchangeCookie(token)
  const info = await readHostInfo(cookies)
  const directory = summarizeProjectsList(await readRpc(cookies, 'closure.projects.list'))
  const goAvailable = (await readRpc(cookies, 'closure.status')).data?.available === true
  if (PLUGINS.length !== EXPECTED_PLUGIN_COUNT) throw new Error('3082 smoke requires exactly 6 plugins')
  if (REGISTERED_ROOMS.length !== EXPECTED_ROOM_COUNT || REGISTERED_ROOMS.includes('muweave-eikona')) throw new Error('3082 smoke requires 7 rooms with Unified Asset Vault')
  await mkdir(evidenceDir, { recursive: true })
  const chromeCandidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean)
  const executablePath = chromeCandidates.find(function (candidate) { return existsSync(candidate) })
  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    page.on('pageerror', function (error) { pageErrors.push(redact(error.message)) })
    page.on('response', function (response) { if (response.status() >= 500) serverErrors.push({ status: response.status(), route: new URL(response.url()).pathname }) })
    await page.goto(SMOKE_ORIGIN + '/?token=' + encodeURIComponent(token), { waitUntil: 'networkidle' })
    await dismissStartupDialogs(page)
    await openCreatorSession(page)
    const staleBanner = page.locator('[data-muweave-stale-host="true"]')
    const tabAudit = await page.locator('[role="tab"]').evaluateAll(function (nodes) {
      const muweaveLabels = new Set()
      const retiredLabels = []
      for (const node of nodes) {
        const style = getComputedStyle(node)
        const label = (node.textContent || '').replace(/\s+/g, ' ').trim()
        if (style.display === 'none' || style.visibility === 'hidden') continue
        if (/^(做剧总览|Production|创作画布|Canvas|资产库|Assets|剧本与分镜|Script & Shots)$/.test(label)) muweaveLabels.add(label)
        if (/^(3D导演台|音画台|成稿|Pi 工件|Pi工件|DSH 工件|DSH工件)$/.test(label)) retiredLabels.push(label)
      }
      return { muweaveLabels: Array.from(muweaveLabels), retiredLabels }
    })
    if (tabAudit.retiredLabels.length > 0) throw new Error('Retired MuWeave header tabs still present: ' + tabAudit.retiredLabels.join(', '))
    if (tabAudit.muweaveLabels.length !== EXPECTED_HEADER_TABS.length) throw new Error('Expected exactly 4 MuWeave Header Tabs, found ' + tabAudit.muweaveLabels.length + ': ' + tabAudit.muweaveLabels.join(', '))
    for (let index = 0; index < EXPECTED_HEADER_TABS.length; index += 1) {
      const tab = EXPECTED_HEADER_TABS[index]
      const tabLocator = page.getByRole('tab', { name: new RegExp('^(' + tab.zh + '|' + tab.en + ')$') }).first()
      await tabLocator.waitFor({ state: 'visible', timeout: 10_000 })
      if (await staleBanner.count()) throw new Error('Stale-host blocking banner is visible')
      await tabLocator.click()
      await page.locator('[data-muweave-session-studio]').first().waitFor({ state: 'visible', timeout: 10_000 })
      await assertToolCardsSafe(page, 'header:' + tab.zh)
      if (tab.zh === '做剧总览') await assertWorkbenchGuided(page, goAvailable)
      if (tab.zh === '创作画布') await assertCanvasStudio(page)
      if (tab.zh === '资产库') await assertAssetVault(page)
      await assertForbiddenText(page, 'header:' + tab.zh, path.join(evidenceDir, 'tab-' + (index + 1) + '-forbidden.png'))
      await page.screenshot({ path: path.join(evidenceDir, 'tab-' + (index + 1) + '.png'), animations: 'disabled' })
    }
    const theaterAction = page.locator('[data-muweave-theater-open="header"]').first()
    if (await theaterAction.count() && await theaterAction.isVisible().catch(function () { return false })) await theaterAction.click()
    else await page.locator('[data-muweave-session-studio]').first().click()
    await page.locator('[data-muweave-room-switcher="true"]').waitFor({ state: 'visible', timeout: 15_000 })
    const switcher = page.locator('[data-muweave-room-switcher="true"]')
    for (let index = 0; index < REGISTERED_ROOMS.length; index += 1) {
      const roomId = REGISTERED_ROOMS[index]
      if (roomId === 'muweave-modules') {
        await page.locator('[data-muweave-module-manager-btn="true"]').first().click()
        await page.locator('[data-muweave-module-manager="true"]').waitFor({ state: 'visible', timeout: 10_000 })
      } else {
        await switcher.click()
        const menu = page.getByRole('menu')
        await menu.waitFor({ state: 'visible', timeout: 10_000 })
        await menu.locator('[role="menuitemradio"][data-room-id="' + roomId + '"]').click()
        await page.locator('[data-muweave-theater="' + roomId + '"]').waitFor({ state: 'attached', timeout: 15_000 })
      }
      if (roomId === 'muweave-workbench') await assertWorkbenchGuided(page, goAvailable)
      if (roomId === 'muweave-canvas') await assertCanvasStudio(page)
      if (roomId === 'muweave-assets') await assertAssetVault(page)
      if (await staleBanner.count()) throw new Error('Stale-host blocking banner is visible')
      await assertForbiddenText(page, 'room:' + roomId, path.join(evidenceDir, 'room-' + (index + 1) + '-forbidden.png'))
      await page.screenshot({ path: path.join(evidenceDir, 'room-' + (index + 1) + '.png'), animations: 'disabled' })
    }
    await assertAgentControlDrawer(page, directory)
    const goSmoke = await page.evaluate(async () => {
      const rpcCall = async (action, payload = {}, headers = {}) => {
        const res = await fetch('/api/muweave-dsh/rpc', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json', ...headers },
          body: JSON.stringify({ action, payload }),
        })
        return { status: res.status, json: await res.json() }
      }
      const mcp = await rpcCall('go.mcp.list')
      const closure = await rpcCall('closure.status')
      const poll = await rpcCall('closure.events.poll', { sinceSeq: 0, limit: 10 })
      const spendBlocked = await rpcCall('closure.spend.approve', { approvalId: 'smoke_test' })
      let sseImmediateFlush = false
      let sseFirstChunkSnippet = ''
      try {
        const ac = new AbortController()
        const timer = setTimeout(() => ac.abort(), 2000)
        const sseRes = await fetch('/api/muweave-dsh/events?sinceSeq=0', {
          credentials: 'same-origin',
          headers: { accept: 'text/event-stream' },
          signal: ac.signal,
        })
        if (sseRes.ok && sseRes.body) {
          const reader = sseRes.body.getReader()
          const first = await reader.read()
          if (first.value) {
            sseFirstChunkSnippet = new TextDecoder().decode(first.value).slice(0, 80)
            sseImmediateFlush = sseFirstChunkSnippet.includes(': connected')
          }
          await reader.cancel().catch(() => {})
        }
        clearTimeout(timer)
      } catch {
        // DSH buffered fetch runtime falls back cleanly to closure.events.poll within 3s
      }
      return {
        mcpOk: mcp.json?.ok === true,
        mcpCount: Array.isArray(mcp.json?.data?.tools) ? mcp.json.data.tools.length : 0,
        closureStatus: closure.json?.data?.status ?? 'unknown',
        projectMatch: closure.json?.data?.projectMatch ?? 'none',
        pollOk: poll.json?.ok === true,
        spendBlockedStatus: spendBlocked.status,
        sseImmediateFlush,
        sseFirstChunkSnippet,
      }
    })
    goSmoke.projectsList = directory
    if (!goSmoke.mcpOk || goSmoke.mcpCount !== 11 || !goSmoke.pollOk || goSmoke.spendBlockedStatus !== 403) {
      throw new Error('3082 Go-kernel bridge verification failed: ' + JSON.stringify(goSmoke))
    }
    if (pageErrors.length || serverErrors.length) throw new Error('Browser diagnostics failed')
    await writeFile(path.join(evidenceDir, 'summary.json'), JSON.stringify({ schema_version: 'yeisme.integration_test_evidence.v1', project: 'muweave-dsh', run_id: 'smoke-3082-' + stamp, layer: 'e2e', command: 'node scripts/smoke-3082.mjs', status: 'passed', exit_code: 0, target: SMOKE_ORIGIN, header_tabs: EXPECTED_HEADER_TABS.map(function (tab) { return tab.zh }), rooms: REGISTERED_ROOMS, host_info: info, go_kernel_bridge: goSmoke, forbidden_text_checks: forbiddenChecks, diagnostics: { page_errors: pageErrors.length, server_errors: serverErrors.length }, evidence: { directory: evidenceDir, screenshots: 'tab-*.png, room-*.png, workbench-charts.png, agent-control-drawer.png' }, redaction: { enabled: true, policy: 'tokens, cookies, authorization headers, prompts and host paths excluded' } }, null, 2) + '\n')
    process.stdout.write('3082 smoke passed. Evidence: ' + evidenceDir + '\n')
  } finally {
    await browser.close().catch(function () {})
  }
}

if (import.meta.main) {
  try { await run() } catch (error) { await mkdir(evidenceDir, { recursive: true }).catch(function () {}); await writeFile(path.join(evidenceDir, 'summary.json'), JSON.stringify({ schema_version: 'yeisme.integration_test_evidence.v1', project: 'muweave-dsh', run_id: 'smoke-3082-' + stamp, layer: 'e2e', command: 'node scripts/smoke-3082.mjs', status: 'failed', exit_code: 1, target: SMOKE_ORIGIN, forbidden_text_checks: forbiddenChecks, diagnostics: { page_errors: pageErrors.length, server_errors: serverErrors.length }, evidence: { directory: evidenceDir }, redaction: { enabled: true, policy: 'redacted' } }, null, 2) + '\n').catch(function () {}); process.stderr.write('3082 smoke failed: ' + redact(error && error.message ? error.message : error) + '\n'); process.exitCode = 1 }
}
