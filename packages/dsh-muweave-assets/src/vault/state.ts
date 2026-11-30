import type { AxisState } from '@yeisme/dsh-muweave-core/projections'

export type VaultCategory = 'all' | 'character' | 'scene' | 'prop' | 'visual_ref' | 'voice_ref'
export type FourAxis = 'scaenaAdmission' | 'subjectFreeze' | 'productionAcceptance' | 'currentUsability'
export type VaultSubView = 'masters' | 'candidates' | 'usage'
export type VaultLayout = 'grid' | 'masonry' | 'infinite' | 'matrix'
export type PocketsMode = 'hide' | 'tiles' | 'compact'
export type VaultSort = 'recent' | 'name' | 'score' | 'episode' | 'readiness'
export interface VaultItemInfoFlags { name: boolean; versionSize: boolean; score: boolean; tags: boolean; toneBar: boolean; fourAxes: boolean }
export interface VaultViewPrefsV1 { v: 1; layout: VaultLayout; size: number; spacing: number; pockets: PocketsMode; sort: VaultSort; itemInfo: VaultItemInfoFlags; triageOpen: boolean; inspectorOpen: boolean }
export interface VaultQueryState { category: VaultCategory; subView: VaultSubView; pocketPath: readonly string[]; search: string; filters: { toneNear?: string; axes?: Partial<Record<FourAxis, AxisState>>; spec?: 'ok' | 'anomaly' }; slice?: string }
export interface VaultSessionState { selection: ReadonlySet<string>; expandedPileIds: ReadonlySet<string>; compare: { mode: '2up' | '4up'; ids: readonly string[] } | null; heroId: string | null }
export const DEFAULT_VAULT_PREFS: VaultViewPrefsV1 = { v: 1, layout: 'grid', size: 220, spacing: 8, pockets: 'tiles', sort: 'recent', itemInfo: { name: true, versionSize: true, score: true, tags: true, toneBar: true, fourAxes: true }, triageOpen: true, inspectorOpen: false }
export const VAULT_PREFS_STORAGE_KEY = (projectKey: string) => `muweave.vault.view.v1:${projectKey}`
export function readVaultPrefs(projectKey: string): VaultViewPrefsV1 {
  if (typeof localStorage === 'undefined') return DEFAULT_VAULT_PREFS
  try {
    const value = JSON.parse(localStorage.getItem(VAULT_PREFS_STORAGE_KEY(projectKey)) ?? 'null') as Partial<VaultViewPrefsV1> | null
    if (!value || value.v !== 1 || !['grid', 'masonry', 'infinite', 'matrix'].includes(value.layout ?? '') || !Number.isFinite(value.size) || !Number.isFinite(value.spacing)) return DEFAULT_VAULT_PREFS
    return { ...DEFAULT_VAULT_PREFS, ...value, size: Math.max(120, Math.min(360, Number(value.size))), spacing: Math.max(0, Math.min(48, Number(value.spacing))), itemInfo: { ...DEFAULT_VAULT_PREFS.itemInfo, ...(value.itemInfo ?? {}) } }
  } catch { return DEFAULT_VAULT_PREFS }
}
export function writeVaultPrefs(projectKey: string, prefs: VaultViewPrefsV1): void { try { localStorage.setItem(VAULT_PREFS_STORAGE_KEY(projectKey), JSON.stringify(prefs)) } catch { /* storage is optional */ } }
