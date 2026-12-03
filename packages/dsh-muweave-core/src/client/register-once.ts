/** Register a plugin-owned callback once across duplicated bundles and HMR reloads. */
export function registerOnce<T>(key: string, register: () => T): T | undefined {
  const registry = globalThis.__YEISME_MUWEAVE_ONCE__ ?? new Map<string, unknown>()
  globalThis.__YEISME_MUWEAVE_ONCE__ = registry
  if (registry.has(key)) return undefined
  const value = register()
  registry.set(key, value)
  return value
}

declare global {
  // eslint-disable-next-line no-var
  var __YEISME_MUWEAVE_ONCE__: Map<string, unknown> | undefined
}
