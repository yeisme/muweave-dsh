import { containsHostPath, findPlaintextCredential } from '@yeisme/muweave-bundle/consumer'

export const DEFAULT_STUDIO_BASE_URL = 'http://127.0.0.1:4196'

export type StudioStandaloneAppId = 'analysis' | 'script' | 'breakdown' | 'canvas' | 'storyboard'
export type StudioHubRouteId = 'home' | 'agent' | 'projects' | 'assets' | 'reviews'
export type StudioRouteId = StudioStandaloneAppId | StudioHubRouteId

export const STUDIO_V12_APPS: ReadonlyArray<{ app: StudioStandaloneAppId; zh: string; en: string }> = [
  { app: 'analysis', zh: '作品研读', en: 'Analysis' },
  { app: 'script', zh: '写作台', en: 'Script' },
  { app: 'breakdown', zh: '文本分镜', en: 'Breakdown' },
  { app: 'canvas', zh: '创作画布', en: 'Canvas' },
  { app: 'storyboard', zh: '分镜台', en: 'Storyboard' },
]

const STANDALONE_APPS = new Set<string>(['analysis', 'script', 'breakdown', 'canvas', 'storyboard'])
const HUB_ROUTES = new Set<string>(['home', 'agent', 'projects', 'assets', 'reviews'])

const INTENT_REF_RE = /^[a-z][a-z0-9_-]{0,40}:[A-Za-z0-9][A-Za-z0-9._:@-]{0,200}$/
const BARE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._@-]{0,200}$/
const REV_RE = /^[\w.:@-]{1,64}$/
const DIGEST_RE = /^[A-Za-z0-9][\w.:@+/=-]{7,127}$/
const VIEW_RE = /^[a-z][a-z0-9-]{0,23}$/
const FROM_RE = /^[a-z][a-z0-9_-]{0,23}$/
const FORBIDDEN_QUERY_RE = /(?:[?&]token=|api[_-]?key=|bearer\s+)/i

export interface StudioDeepLinkInput {
  baseUrl?: string
  app: StudioRouteId
  focus?: readonly string[]
  rev?: string
  digest?: string
  view?: string
  from?: string
}

export function isValidStudioRouteId(route: string): route is StudioRouteId {
  return STANDALONE_APPS.has(route) || HUB_ROUTES.has(route)
}

/**
 * Validates and normalizes the Frame Studio base URL.
 * Allows loopback HTTP (`127.0.0.1`, `localhost`, `[::1]`) or explicit HTTPS origins without credentials.
 */
export function validateStudioBaseUrl(raw?: string): string | undefined {
  if (raw === undefined || raw.trim() === '') return DEFAULT_STUDIO_BASE_URL
  const trimmed = raw.trim()
  if (findPlaintextCredential(trimmed) || containsHostPath(trimmed) || FORBIDDEN_QUERY_RE.test(trimmed)) {
    return undefined
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return undefined
  }
  if (parsed.username || parsed.password) return undefined
  if (parsed.pathname !== '/' && parsed.pathname !== '') return undefined
  if (parsed.search || parsed.hash) return undefined

  if (parsed.protocol === 'https:') {
    return parsed.origin
  }
  if (parsed.protocol === 'http:') {
    const host = parsed.hostname.toLowerCase()
    if (host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '::1') {
      return parsed.origin
    }
  }
  return undefined
}

/**
 * Normalizes a Go `safe_ref` (including bare IDs like `ep02_shot_001`) into Studio's
 * `intentRefPattern` (`<kind>:<id>`), filtering unsafe or path-like inputs.
 */
export function normalizeGoSafeRef(ref: string, app: StudioRouteId): string | undefined {
  const trimmed = ref.trim()
  if (!trimmed || trimmed.includes('..') || containsHostPath(trimmed) || findPlaintextCredential(trimmed)) {
    return undefined
  }
  if (FORBIDDEN_QUERY_RE.test(trimmed)) return undefined
  if (INTENT_REF_RE.test(trimmed)) return trimmed
  if (!BARE_ID_RE.test(trimmed)) return undefined

  let prefix = 'ref'
  if (/^(?:ep\d+_)?shot_/i.test(trimmed) || app === 'storyboard' || app === 'breakdown') {
    prefix = 'shot'
  } else if (/^(?:char|prop|bible|scen)_/i.test(trimmed) || (app === 'canvas' && /^(?:scene|sc)_/i.test(trimmed)) || app === 'canvas') {
    prefix = 'bible'
  } else if (/^(?:sc|scene)_/i.test(trimmed) || app === 'script') {
    prefix = 'scene'
  } else if (/^(?:beat|clip|seg)_/i.test(trimmed) || app === 'analysis') {
    prefix = 'beat'
  }
  const normalized = `${prefix}:${trimmed}`
  return INTENT_REF_RE.test(normalized) ? normalized : undefined
}

/**
 * Builds a validated deep link targeting a Frame Studio v12 standalone `#/app/<id>` or hub `#/<id>` route.
 */
export function buildStudioDeepLink(input: StudioDeepLinkInput): string | undefined {
  if (!isValidStudioRouteId(input.app)) return undefined
  const origin = validateStudioBaseUrl(input.baseUrl)
  if (!origin) return undefined

  const params = new URLSearchParams()
  if (input.focus?.length) {
    const normalized = input.focus
      .map((item) => (typeof item === 'string' ? normalizeGoSafeRef(item, input.app) : undefined))
      .filter((item): item is string => Boolean(item))
      .slice(0, 50)
    if (normalized.length > 0) params.set('focus', normalized.join(','))
  }
  if (input.from && FROM_RE.test(input.from)) params.set('from', input.from)
  if (input.rev && REV_RE.test(input.rev)) params.set('rev', input.rev)
  if (input.digest && DIGEST_RE.test(input.digest)) params.set('digest', input.digest)
  if (input.view && VIEW_RE.test(input.view)) params.set('view', input.view)

  const query = params.toString()
  const hashPrefix = STANDALONE_APPS.has(input.app) ? `#/app/${input.app}` : `#/${input.app}`
  return `${origin}/${hashPrefix}${query ? `?${query}` : ''}`
}

/**
 * Resolves a Go `pending_actions[]` entry (or Studio route hash) into a validated full Studio URL.
 */
export function buildStudioDeepLinkFromPendingAction(
  action: { target_route?: string; route?: string; safe_ref?: string; href?: string },
  baseUrl?: string,
): string | undefined {
  const rawRoute = (action.target_route ?? action.route ?? action.href ?? '').trim()
  if (!rawRoute || containsHostPath(rawRoute) || findPlaintextCredential(rawRoute) || FORBIDDEN_QUERY_RE.test(rawRoute)) {
    return undefined
  }
  let hashPart = rawRoute
  if (/^https?:\/\//i.test(rawRoute)) {
    try {
      const parsed = new URL(rawRoute)
      if (!validateStudioBaseUrl(parsed.origin)) return undefined
      hashPart = parsed.hash
      baseUrl = baseUrl ?? parsed.origin
    } catch {
      return undefined
    }
  }
  const match = /^#\/(?:app\/)?([a-z]+)(?:\?(.*))?$/.exec(hashPart)
  if (!match || !isValidStudioRouteId(match[1])) return undefined

  const app = match[1]
  const existingParams = new URLSearchParams(match[2] ?? '')
  const existingFocus = (existingParams.get('focus') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const focus = action.safe_ref ? [action.safe_ref, ...existingFocus] : existingFocus

  return buildStudioDeepLink({
    baseUrl,
    app,
    ...(focus.length > 0 ? { focus } : {}),
    ...(existingParams.get('view') ? { view: existingParams.get('view')! } : {}),
    ...(existingParams.get('rev') ? { rev: existingParams.get('rev')! } : {}),
    ...(existingParams.get('digest') ? { digest: existingParams.get('digest')! } : {}),
  })
}
