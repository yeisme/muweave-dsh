/**
 * Cross-bundle header module layout manager: role presets, pin/unpin, reorder, localStorage cache,
 * and fail-safe `workspace.tabs.get/save/reset` RPC sync.
 */

import { useSyncExternalStore } from 'react'
import type { TheaterRoomGroup, WorkspaceTabPresetId, WorkspaceTabsConfigV1, WorkspaceTabsSaveInputV1 } from '../../protocol'
import { TABS_PRESETS, migrateTabsConfig, normalizeWorkspaceTabPresetId, type TabsPresetDefinition } from '../../tabs-presets'
import type { MuweaveRpcClient } from '../rpc-client'
import type { TheaterRoom } from './registry'

export const THEATER_TABS_STORAGE_KEY = 'muweave.theater.tabs.v1'

export type ModulePresetDef = TabsPresetDefinition

export const MODULE_PRESETS: readonly ModulePresetDef[] = Object.values(TABS_PRESETS).filter((preset) => preset.id !== 'custom')

export interface ModuleLayoutState {
  preset: WorkspaceTabPresetId
  /** Empty array = all registered rooms are pinned. */
  pinnedRoomIds: readonly string[]
  orderIds: readonly string[]
  hiddenRoomIds: readonly string[]
  revision?: string
}

interface ModuleLayoutHolder {
  state: ModuleLayoutState
  listeners: Set<() => void>
}

declare global {
  // eslint-disable-next-line no-var
  var __YEISME_MUWEAVE_TABS__: ModuleLayoutHolder | undefined
}

const OPS_ROOM_IDS = new Set(['muweave-kit', 'muweave-schedule'])

export function inferTheaterRoomGroup(roomId: string): TheaterRoomGroup {
  if (OPS_ROOM_IDS.has(roomId)) return 'ops'
  return 'core'
}

const DEFAULT_STATE: ModuleLayoutState = {
  preset: 'default',
  pinnedRoomIds: TABS_PRESETS.default.pinnedRoomIds,
  orderIds: [],
  hiddenRoomIds: [],
}

function readStoredLayout(): ModuleLayoutState {
  try {
    const raw = globalThis.localStorage?.getItem(THEATER_TABS_STORAGE_KEY)
    if (!raw) return DEFAULT_STATE
    const parsed = JSON.parse(raw) as Partial<ModuleLayoutState>
    return migrateLayout({
      preset: normalizeWorkspaceTabPresetId(parsed.preset) ?? 'default',
      pinnedRoomIds: Array.isArray(parsed.pinnedRoomIds)
        ? parsed.pinnedRoomIds.filter((x): x is string => typeof x === 'string')
        : [],
      orderIds: Array.isArray(parsed.orderIds)
        ? parsed.orderIds.filter((x): x is string => typeof x === 'string')
        : [],
      hiddenRoomIds: Array.isArray(parsed.hiddenRoomIds)
        ? parsed.hiddenRoomIds.filter((x): x is string => typeof x === 'string')
        : [],
      ...(typeof parsed.revision === 'string' ? { revision: parsed.revision } : {}),
    })
  } catch {
    return DEFAULT_STATE
  }
}

function writeStoredLayout(state: ModuleLayoutState): void {
  try {
    globalThis.localStorage?.setItem(THEATER_TABS_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // ignore storage errors in private mode
  }
}

function getHolder(): ModuleLayoutHolder {
  if (!globalThis.__YEISME_MUWEAVE_TABS__) {
    globalThis.__YEISME_MUWEAVE_TABS__ = {
      state: readStoredLayout(),
      listeners: new Set(),
    }
  }
  return globalThis.__YEISME_MUWEAVE_TABS__
}

function setLayoutState(next: ModuleLayoutState, persist = true): void {
  const h = getHolder()
  h.state = next
  if (persist) writeStoredLayout(next)
  for (const fn of h.listeners) fn()
}

export function subscribeModuleLayout(listener: () => void): () => void {
  const h = getHolder()
  h.listeners.add(listener)
  return () => {
    h.listeners.delete(listener)
  }
}

export function getModuleLayoutState(): ModuleLayoutState {
  return getHolder().state
}

export function useModuleLayoutState(): ModuleLayoutState {
  return useSyncExternalStore(subscribeModuleLayout, getModuleLayoutState, getModuleLayoutState)
}

function applyRpcConfig(cfg: WorkspaceTabsConfigV1, persist = true): void {
  setLayoutState(migrateLayout({
    preset: cfg.presetId,
    pinnedRoomIds: cfg.pinnedRoomIds ?? [],
    orderIds: cfg.roomOrder ?? [],
    hiddenRoomIds: cfg.hiddenRoomIds ?? [],
    revision: cfg.revision,
  }), persist)
}

function migrateLayout(state: ModuleLayoutState, registered: readonly string[] = []): ModuleLayoutState {
  const cfg = migrateTabsConfig({
    presetId: state.preset,
    pinnedRoomIds: state.pinnedRoomIds,
    roomOrder: state.orderIds,
    hiddenRoomIds: state.hiddenRoomIds ?? [],
  }, registered)
  return {
    preset: cfg.presetId,
    pinnedRoomIds: cfg.pinnedRoomIds,
    orderIds: cfg.roomOrder,
    hiddenRoomIds: cfg.hiddenRoomIds,
    revision: state.revision,
  }
}

export async function syncModuleLayoutFromRpc(rpc: MuweaveRpcClient): Promise<void> {
  try {
    const res = await rpc.call<{ config?: WorkspaceTabsConfigV1 }>('workspace.tabs.get', {})
    if (res.ok && res.data?.config) {
      applyRpcConfig(res.data.config, false)
    }
  } catch {
    // fail-safe when offline or mocked
  }
}

async function persistLayoutToRpc(state: ModuleLayoutState, rpc?: MuweaveRpcClient): Promise<void> {
  if (!rpc) return
  try {
    const res = await rpc.call<{ config?: WorkspaceTabsConfigV1 }>('workspace.tabs.save', {
      presetId: state.preset,
      pinnedRoomIds: [...state.pinnedRoomIds],
      roomOrder: [...state.orderIds],
      hiddenRoomIds: [...state.hiddenRoomIds],
      ...(state.revision ? { expectedRevision: state.revision } : {}),
    })
    if (res.ok && res.data?.config) {
      applyRpcConfig(res.data.config)
    }
  } catch {
    // keep local state even if host is unreachable
  }
}

export function applyModulePreset(
  presetId: NonNullable<WorkspaceTabsSaveInputV1['presetId']>,
  _rooms: readonly TheaterRoom[],
  rpc?: MuweaveRpcClient,
): void {
  const normalized = normalizeWorkspaceTabPresetId(presetId) ?? 'default'
  const cur = getModuleLayoutState()
  if (normalized === 'custom') return
  const next: ModuleLayoutState = {
    ...cur,
    preset: normalized,
    pinnedRoomIds: TABS_PRESETS[normalized].pinnedRoomIds,
  }
  setLayoutState(next)
  void persistLayoutToRpc(next, rpc)
}

export function togglePinModule(
  roomId: string,
  rooms: readonly TheaterRoom[],
  rpc?: MuweaveRpcClient,
): void {
  const cur = getModuleLayoutState()
  const basePinned =
    cur.pinnedRoomIds.length === 0 ? rooms.map((r) => r.id) : [...cur.pinnedRoomIds]
  const exists = basePinned.includes(roomId)
  const nextPinned = exists ? basePinned.filter((id) => id !== roomId) : [...basePinned, roomId]
  // Empty is reserved for the all-pinned selection.
  if (nextPinned.length === 0) return
  const next: ModuleLayoutState = {
    ...cur,
    preset: 'custom',
    pinnedRoomIds: nextPinned,
  }
  setLayoutState(next)
  void persistLayoutToRpc(next, rpc)
}

export function moveModuleOrder(
  roomId: string,
  delta: -1 | 1,
  rooms: readonly TheaterRoom[],
  rpc?: MuweaveRpcClient,
): void {
  const cur = getModuleLayoutState()
  const migrated = migrateLayout(cur, rooms.map((r) => r.id))
  const registered = new Set(rooms.map((r) => r.id))
  const ordered = migrated.orderIds.filter((id) => registered.has(id) && !migrated.hiddenRoomIds.includes(id))
  const index = ordered.indexOf(roomId)
  const neighbor = ordered[index + delta]
  if (index < 0 || !neighbor) return
  const nextOrder = [...migrated.orderIds]
  nextOrder[nextOrder.indexOf(roomId)] = neighbor
  nextOrder[migrated.orderIds.indexOf(neighbor)] = roomId
  const next: ModuleLayoutState = {
    ...migrated,
    preset: 'custom',
    orderIds: nextOrder,
  }
  setLayoutState(next)
  void persistLayoutToRpc(next, rpc)
}

export function resetModuleLayout(rpc?: MuweaveRpcClient): void {
  setLayoutState(DEFAULT_STATE)
  if (!rpc) return
  void rpc
    .call<{ config?: WorkspaceTabsConfigV1 }>('workspace.tabs.reset', {})
    .then((res) => {
      if (res.ok && res.data?.config) applyRpcConfig(res.data.config)
    })
    .catch(() => undefined)
}

/** Resolve registered header rooms in layout order. Only explicitly hidden rooms are excluded. */
export function resolveVisibleHeaderRooms(
  rooms: readonly TheaterRoom[],
  state: ModuleLayoutState,
  _activeId: string | null,
): TheaterRoom[] {
  const byId = new Map(rooms.map((room) => [room.id, room]))
  const migrated = migrateLayout(state, [...byId.keys()])
  const hidden = new Set(migrated.hiddenRoomIds)
  return migrated.orderIds.flatMap((id) => {
    const room = byId.get(id)
    return room && !hidden.has(id) ? [room] : []
  })
}

const GROUP_ORDER: readonly TheaterRoomGroup[] = ['core', 'studio', 'ops']

export function groupHeaderRooms(
  visibleRooms: readonly TheaterRoom[],
): Array<{ group: TheaterRoomGroup; rooms: TheaterRoom[] }> {
  const buckets = new Map<TheaterRoomGroup, TheaterRoom[]>()
  for (const g of GROUP_ORDER) buckets.set(g, [])
  for (const room of visibleRooms) {
    const g = room.group ?? inferTheaterRoomGroup(room.id)
    const list = buckets.get(g) ?? buckets.get('core')!
    list.push(room)
  }
  return GROUP_ORDER.map((group) => ({ group, rooms: buckets.get(group) ?? [] })).filter(
    (entry) => entry.rooms.length > 0,
  )
}
