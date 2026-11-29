import { constants } from 'node:fs'
import { open, mkdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright'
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

const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '')
const evidenceDir = path.join('temp', 'integration-test-runs', 'smoke-3082-' + stamp)
const forbiddenChecks = []
const pageErrors = []
const serverErrors = []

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

async function readHostInfo(cookies) {
  const cookieHeader = cookies.map(function (cookie) { return cookie.name + '=' + cookie.value }).join('; ')
  const response = await fetch(SMOKE_ORIGIN + '/api/muweave-dsh/rpc', {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(5000),
    headers: { 'content-type': 'application/json', cookie: cookieHeader },
    body: JSON.stringify({ action: 'host.info', payload: {} }),
  })
  const body = await response.json().catch(function () { return undefined })
  if (!response.ok || !body?.ok) throw new Error('3082 host.info did not return an ok envelope')
  if (body.data?.protocolRevision !== 11 || body.data?.staleServiceDetected !== false) throw new Error('3082 host.info protocol or stale-host assertion failed')
  if (!Array.isArray(body.data?.retired) || body.data.retired.length !== RETIRED_ACTIONS.length || RETIRED_ACTIONS.some(function (action) { return !body.data.retired.includes(action) })) throw new Error('3082 host.info retired action set is not the v11 set')
  return { protocolRevision: body.data.protocolRevision, staleServiceDetected: body.data.staleServiceDetected, retiredCount: body.data.retired.length }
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

async function dismissStartupDialogs(page) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const dialog = page.locator('[role="dialog"], [aria-modal="true"]').first()
    if ((await dialog.count()) === 0 || !(await dialog.isVisible().catch(function () { return false }))) return
    const checkbox = dialog.locator('input[type="checkbox"]:not(:checked)').first()
    if (await checkbox.count()) await checkbox.click().catch(function () {})
    const button = dialog.locator('button:not([disabled])').filter({ hasText: /知道了|我已知晓|继续|确定|开始|关闭|Got it|Continue|OK|Close|Dismiss/i }).first()
    if (await button.count() && await button.isVisible().catch(function () { return false })) await button.click().catch(function () {})
    else await page.keyboard.press('Escape')
    await page.waitForTimeout(250)
  }
}

async function openCreatorSession(page) {
  const nativeSession = page.getByText(/幕织剧组创作模式|MuWeave Creator/).first()
  if (await nativeSession.count() && await nativeSession.isVisible().catch(function () { return false })) return
  const theaterButton = page.getByRole('button', { name: /做剧剧场|Drama Theater/ }).first()
  if (await theaterButton.count()) {
    await theaterButton.click()
    await page.locator('[data-muweave-workspace-root="true"]').waitFor({ state: 'visible', timeout: 15_000 })
  }
  const expand = page.getByRole('button', { name: /展开对话浮窗|Expand Panel/ }).first()
  if (await expand.count() && await expand.isVisible().catch(function () { return false })) await expand.click()
  const openFull = page.getByRole('button', { name: /在对话页打开完整会话|Open Full Session/ }).first()
  if (await openFull.count() && await openFull.isVisible().catch(function () { return false })) await openFull.click()
  await nativeSession.waitFor({ state: 'visible', timeout: 30_000 })
}

async function run() {
  const dshHome = assertSmokeTarget(process.env, homedir())
  const token = await readLaunchToken(dshHome)
  if (!token) throw new Error('3082 launch token is unavailable')
  const cookies = await exchangeCookie(token)
  const info = await readHostInfo(cookies)
  await mkdir(evidenceDir, { recursive: true })
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    await context.addCookies(cookies)
    const page = await context.newPage()
    page.on('pageerror', function (error) { pageErrors.push(redact(error.message)) })
    page.on('response', function (response) { if (response.status() >= 500) serverErrors.push({ status: response.status(), route: new URL(response.url()).pathname }) })
    await page.goto(SMOKE_ORIGIN, { waitUntil: 'networkidle' })
    await dismissStartupDialogs(page)
    await openCreatorSession(page)
    const staleBanner = page.locator('[data-muweave-stale-host="true"]')
    const headerLabels = await page.locator('[role="tab"],button').evaluateAll(function (nodes) {
      const labels = new Set()
      for (const node of nodes) {
        const style = getComputedStyle(node)
        const label = (node.textContent || '').replace(/\s+/g, ' ').trim()
        if (style.display !== 'none' && style.visibility !== 'hidden' && /^(做剧总览|Production|创作画布|Canvas|资产库|Assets|剧本与分镜|Script & Shots)$/.test(label)) labels.add(label)
      }
      return Array.from(labels)
    })
    if (headerLabels.length !== EXPECTED_HEADER_TABS.length) throw new Error('Expected exactly 4 MuWeave Header Tabs, found ' + headerLabels.length + ': ' + headerLabels.join(', '))
    for (let index = 0; index < EXPECTED_HEADER_TABS.length; index += 1) {
      const tab = EXPECTED_HEADER_TABS[index]
      const tabLocator = page
        .getByRole('tab', { name: new RegExp('^(' + tab.zh + '|' + tab.en + ')$') })
        .or(page.getByRole('button', { name: new RegExp('^(' + tab.zh + '|' + tab.en + ')$') }))
        .first()
      await tabLocator.waitFor({ state: 'visible', timeout: 10_000 })
      if (await staleBanner.count()) throw new Error('Stale-host blocking banner is visible')
      await tabLocator.click()
      await page.locator('[data-muweave-session-studio]').first().waitFor({ state: 'visible', timeout: 10_000 })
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
      if (await staleBanner.count()) throw new Error('Stale-host blocking banner is visible')
      await assertForbiddenText(page, 'room:' + roomId, path.join(evidenceDir, 'room-' + (index + 1) + '-forbidden.png'))
      await page.screenshot({ path: path.join(evidenceDir, 'room-' + (index + 1) + '.png'), animations: 'disabled' })
    }
    if (pageErrors.length || serverErrors.length) throw new Error('Browser diagnostics failed')
    await writeFile(path.join(evidenceDir, 'summary.json'), JSON.stringify({ schema_version: 'yeisme.integration_test_evidence.v1', project: 'muweave-dsh', run_id: 'smoke-3082-' + stamp, layer: 'e2e', command: 'node scripts/smoke-3082.mjs', status: 'passed', exit_code: 0, target: SMOKE_ORIGIN, header_tabs: EXPECTED_HEADER_TABS.map(function (tab) { return tab.zh }), rooms: REGISTERED_ROOMS, host_info: info, forbidden_text_checks: forbiddenChecks, diagnostics: { page_errors: pageErrors.length, server_errors: serverErrors.length }, evidence: { directory: evidenceDir, screenshots: 'tab-*.png and room-*.png' }, redaction: { enabled: true, policy: 'tokens, cookies, authorization headers, prompts and host paths excluded' } }, null, 2) + '\n')
    process.stdout.write('3082 smoke passed. Evidence: ' + evidenceDir + '\n')
  } finally {
    await browser.close().catch(function () {})
  }
}

if (import.meta.main) {
  try { await run() } catch (error) { await mkdir(evidenceDir, { recursive: true }).catch(function () {}); await writeFile(path.join(evidenceDir, 'summary.json'), JSON.stringify({ schema_version: 'yeisme.integration_test_evidence.v1', project: 'muweave-dsh', run_id: 'smoke-3082-' + stamp, layer: 'e2e', command: 'node scripts/smoke-3082.mjs', status: 'failed', exit_code: 1, target: SMOKE_ORIGIN, forbidden_text_checks: forbiddenChecks, diagnostics: { page_errors: pageErrors.length, server_errors: serverErrors.length }, evidence: { directory: evidenceDir }, redaction: { enabled: true, policy: 'redacted' } }, null, 2) + '\n').catch(function () {}); process.stderr.write('3082 smoke failed: ' + redact(error && error.message ? error.message : error) + '\n'); process.exitCode = 1 }
}
