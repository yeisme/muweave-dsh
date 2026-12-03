import type { WorkspaceTabPresetId } from './protocol'

/** The legacy preset name is accepted at input boundaries and normalized immediately. */
export const LEGACY_VISUAL_PRESET_ID = 'visual_3d' as const
export const LEGACY_PRESET_DEPRECATION = `${LEGACY_VISUAL_PRESET_ID} is deprecated; use director instead.`

export interface TabsPresetDefinition {
  readonly id: WorkspaceTabPresetId
  /** The default and full studio presets pin all registered rooms via an empty list. */
  readonly pinnedRoomIds: readonly string[]
  readonly labelZh: string
  readonly labelEn: string
}

export const TABS_PRESETS: Readonly<Record<WorkspaceTabPresetId, TabsPresetDefinition>> = {
  default: { id: 'default', labelZh: '全部模块', labelEn: 'All Modules', pinnedRoomIds: [] },
  director: {
    id: 'director',
    labelZh: '导演精简',
    labelEn: 'Director',
    pinnedRoomIds: ['muweave-workbench', 'muweave-drama', 'muweave-canvas', 'muweave-assets'],
  },
  writer: {
    id: 'writer',
    labelZh: '编剧与画布',
    labelEn: 'Writer & Canvas',
    pinnedRoomIds: ['muweave-workbench', 'muweave-drama', 'muweave-canvas'],
  },
  full_studio: { id: 'full_studio', labelZh: '全流程制片', labelEn: 'Full Studio', pinnedRoomIds: [] },
  custom: { id: 'custom', labelZh: '自定义', labelEn: 'Custom', pinnedRoomIds: [] },
}

export const TAB_PRESET_IDS = Object.keys(TABS_PRESETS) as readonly WorkspaceTabPresetId[]

export const ROOM_REDIRECTS: Readonly<Record<string, string | null>> = {
  'muweave-eikona': 'muweave-assets',
  'muweave-draft': 'muweave-canvas',
  'muweave-script': 'muweave-drama',
  'muweave-stage3d': null,
  'muweave-audio': null,
}

export interface StageTabRedirect {
  readonly room: string
  readonly segment: string
  readonly params?: Readonly<Record<string, string>>
}

/** Legacy room and segment migrations stay data-only so old presets reopen in the unified vault. */
export const STAGE_TAB_REDIRECTS: Readonly<Record<string, StageTabRedirect | null>> = {
  'muweave-workbench:overview': { room: 'muweave-workbench', segment: 'guide' },
  'muweave-workbench:bind-wizard': { room: 'muweave-workbench', segment: 'binding' },
  'muweave-workbench:pi-artifacts': null,
  'muweave-workbench:dsh-artifacts': null,
  'muweave-draft:draft': { room: 'muweave-canvas', segment: 'flow' },
  'muweave-script:dual-timeline': { room: 'muweave-drama', segment: 'scenes', params: { view: 'timeline' } },
  'muweave-script:scene-cards': { room: 'muweave-drama', segment: 'scenes', params: { view: 'scene-cards' } },
  'muweave-script:context-graph': { room: 'muweave-drama', segment: 'scenes', params: { view: 'context-graph' } },
  'muweave-script:candidate-diff': { room: 'muweave-drama', segment: 'scenes', params: { view: 'candidate-diff' } },
  'muweave-eikona:gallery': { room: 'muweave-assets', segment: 'candidates' },
  'muweave-eikona:masters': { room: 'muweave-assets', segment: 'masters' },
  'muweave-eikona:usage': { room: 'muweave-assets', segment: 'usage' },
  'muweave-eikona:gallery-compare': { room: 'muweave-assets', segment: 'candidates', params: { view: 'compare' } },
  'muweave-drama:timeline': { room: 'muweave-drama', segment: 'handoff' },
  'muweave-drama:side-by-side': { room: 'muweave-drama', segment: 'compare' },
  'muweave-stage3d:director-stage': null,
  'muweave-stage3d:camera-sheet': null,
  'muweave-audio:mixer': null,
  'muweave-audio:cues': null,
}

export function isLegacyVisualPreset(value: unknown): value is typeof LEGACY_VISUAL_PRESET_ID {
  return value === LEGACY_VISUAL_PRESET_ID
}

export function normalizeWorkspaceTabPresetId(value: unknown): WorkspaceTabPresetId | undefined {
  if (isLegacyVisualPreset(value)) return 'director'
  return typeof value === 'string' && Object.hasOwn(TABS_PRESETS, value)
    ? (value as WorkspaceTabPresetId)
    : undefined
}

export function redirectRoomId(roomId: string): string | null {
  return Object.hasOwn(ROOM_REDIRECTS, roomId) ? ROOM_REDIRECTS[roomId]! : roomId
}

function migrateIds(ids: readonly string[]): string[] {
  const seen = new Set<string>()
  const migrated: string[] = []
  for (const raw of ids) {
    const redirected = redirectRoomId(raw)
    if (redirected === null || seen.has(redirected)) continue
    seen.add(redirected)
    migrated.push(redirected)
  }
  return migrated
}

/**
 * Normalize a persisted config without writing it. Unknown IDs intentionally survive so a
 * temporarily unloaded plugin can be restored when it is registered again.
 */
export function migrateTabsConfig<T extends {
  presetId: unknown
  pinnedRoomIds: readonly string[]
  roomOrder: readonly string[]
  hiddenRoomIds: readonly string[]
}>(
  cfg: T,
  registered: readonly string[],
) {
  const roomOrder = migrateIds(cfg.roomOrder)
  const present = new Set(roomOrder)
  for (const id of registered) {
    if (redirectRoomId(id) === null || present.has(id)) continue
    roomOrder.push(id)
    present.add(id)
  }
  return {
    ...cfg,
    presetId: normalizeWorkspaceTabPresetId(cfg.presetId) ?? 'default',
    pinnedRoomIds: migrateIds(cfg.pinnedRoomIds),
    roomOrder,
    hiddenRoomIds: migrateIds(cfg.hiddenRoomIds),
  }
}
