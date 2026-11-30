import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it, vi } from 'vitest'
import { CreatorHostService, createMuweaveMcpServer, runMuweaveCli } from '@yeisme/dsh-muweave-core'
import {
  LEGACY_PRESET_DEPRECATION,
  ROOM_REDIRECTS,
  STAGE_TAB_REDIRECTS,
  TABS_PRESETS,
  migrateTabsConfig,
} from '../packages/dsh-muweave-core/src/tabs-presets'
import { WORKSPACE_TAB_PRESETS, WORKSPACE_TABS_SCHEMA, WorkspaceTabsStore } from '../packages/dsh-muweave-core/src/workspace-tabs-store'
import {
  MODULE_PRESETS,
  THEATER_TABS_STORAGE_KEY,
  applyModulePreset,
  getModuleLayoutState,
  moveModuleOrder,
  resolveVisibleHeaderRooms,
  type ModuleLayoutState,
} from '../packages/dsh-muweave-core/src/client/theater/module-manager'
import {
  THEATER_ROOM_STORAGE_KEY,
  consumePendingFocusRef,
  getActiveTheaterRoomId,
  getPendingFocusRef,
  publishPendingFocusRef,
  registerTheaterRoom,
  subscribeTheater,
  type TheaterRoom,
} from '../packages/dsh-muweave-core/src/client/theater/registry'

// Room IDs and order from the test profile, with a fixture workspace ID and timestamp.
const legacyConfig = {
  schema: WORKSPACE_TABS_SCHEMA,
  workspaceId: 'ws_golden',
  presetId: 'director',
  pinnedRoomIds: ['muweave-workbench', 'muweave-script', 'muweave-drama', 'muweave-stage3d', 'muweave-draft'],
  roomOrder: [
    'muweave-workbench', 'muweave-script', 'muweave-assets', 'muweave-drama', 'muweave-draft',
  'muweave-canvas', 'muweave-stage3d', 'muweave-audio', 'muweave-kit', 'muweave-schedule',
  ],
  hiddenRoomIds: [],
  revision: '3',
  updatedAt: '2026-11-28T00:00:00.000Z',
} as const

const migratedOrder = [
  'muweave-workbench', 'muweave-drama', 'muweave-assets', 'muweave-canvas',
  'muweave-kit', 'muweave-schedule',
]

function room(id: string, order: number): TheaterRoom {
  return { id, order, title: () => id, description: () => id, domains: [], icon: () => null, Main: () => null, Companion: () => null }
}

it('migrates the test profile config in memory and writes it only on save', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'muweave-tabs-'))
  try {
    const file = path.join(dir, 'workspace-tabs.v1.json')
    const original = JSON.stringify({ schema: WORKSPACE_TABS_SCHEMA, configs: [legacyConfig] })
    await writeFile(file, original)
    const store = new WorkspaceTabsStore(dir)
    const registered = [...migratedOrder, 'muweave-new']
    const config = store.get(legacyConfig.workspaceId)
    expect(config).toEqual({
      ...legacyConfig,
      pinnedRoomIds: ['muweave-workbench', 'muweave-drama', 'muweave-canvas'],
      roomOrder: migratedOrder,
    })
    expect(migrateTabsConfig(config, registered).roomOrder).toEqual(registered)
    expect(await readFile(file, 'utf8')).toBe(original)

    const saved = store.save(legacyConfig.workspaceId, { expectedRevision: '3' })
    expect(saved).toMatchObject({ ...config, revision: '4', updatedAt: expect.any(String) })
    expect(JSON.parse(await readFile(file, 'utf8')).configs).toEqual([saved])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

it('preserves unknown IDs through client reorder and save while rendering new rooms at the end', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'muweave-tabs-unknown-'))
  const previousHolder = globalThis.__YEISME_MUWEAVE_TABS__
  const original = localStorage.getItem(THEATER_TABS_STORAGE_KEY)
  try {
    const state: ModuleLayoutState = {
      preset: 'custom',
      pinnedRoomIds: ['muweave-drama', 'external-pin'],
      orderIds: ['muweave-script', 'external-order', 'muweave-workbench', 'muweave-canvas'],
      hiddenRoomIds: ['external-hidden', 'muweave-draft', 'muweave-audio'],
    }
    const stored = JSON.stringify(state)
    localStorage.setItem(THEATER_TABS_STORAGE_KEY, stored)
    globalThis.__YEISME_MUWEAVE_TABS__ = undefined

    const rooms = ['muweave-workbench', 'muweave-canvas', 'muweave-new', 'muweave-drama'].map(room)
    const migrated = getModuleLayoutState()
    expect(migrated.orderIds).toEqual(['muweave-drama', 'external-order', 'muweave-workbench', 'muweave-canvas'])
    expect(migrated.hiddenRoomIds).toEqual(['external-hidden', 'muweave-canvas'])
    expect(localStorage.getItem(THEATER_TABS_STORAGE_KEY)).toBe(stored)
    expect(resolveVisibleHeaderRooms(rooms, migrated, 'muweave-canvas').map((entry) => entry.id)).toEqual([
      'muweave-drama', 'muweave-workbench', 'muweave-new',
    ])

    moveModuleOrder('muweave-workbench', -1, rooms)
    const reordered = getModuleLayoutState()
    const store = new WorkspaceTabsStore(dir)
    const saved = store.save('ws_golden', {
      presetId: reordered.preset,
      pinnedRoomIds: [...reordered.pinnedRoomIds],
      roomOrder: [...reordered.orderIds],
      hiddenRoomIds: [...reordered.hiddenRoomIds],
    })
    expect(saved.roomOrder).toEqual(['muweave-workbench', 'external-order', 'muweave-drama', 'muweave-canvas', 'muweave-new'])
    expect(saved.pinnedRoomIds).toContain('external-pin')
    expect(saved.hiddenRoomIds).toContain('external-hidden')
    expect(JSON.parse(await readFile(path.join(dir, 'workspace-tabs.v1.json'), 'utf8')).configs).toEqual([saved])
    applyModulePreset('visual_3d', rooms)
    expect(getModuleLayoutState()).toMatchObject({
      preset: 'director',
      pinnedRoomIds: TABS_PRESETS.director.pinnedRoomIds,
      hiddenRoomIds: reordered.hiddenRoomIds,
    })
  } finally {
    globalThis.__YEISME_MUWEAVE_TABS__ = previousHolder
    if (original === null) localStorage.removeItem(THEATER_TABS_STORAGE_KEY)
    else localStorage.setItem(THEATER_TABS_STORAGE_KEY, original)
    await rm(dir, { recursive: true, force: true })
  }
})

it('shares preset objects and limits room redirects to Phase 1', () => {
  expect(WORKSPACE_TAB_PRESETS).toBe(TABS_PRESETS)
  for (const preset of MODULE_PRESETS) expect(preset).toBe(WORKSPACE_TAB_PRESETS[preset.id])
  expect(TABS_PRESETS.default.pinnedRoomIds).toEqual([])
  expect(TABS_PRESETS.full_studio.pinnedRoomIds).toEqual([])
  expect(TABS_PRESETS.writer.pinnedRoomIds).toEqual(['muweave-workbench', 'muweave-drama', 'muweave-canvas'])
  expect(ROOM_REDIRECTS).toEqual({
    'muweave-eikona': 'muweave-assets',
    'muweave-draft': 'muweave-canvas',
    'muweave-script': 'muweave-drama',
    'muweave-stage3d': null,
    'muweave-audio': null,
  })
  const stillRegistered = [...migratedOrder, 'muweave-script', 'muweave-draft', 'muweave-stage3d'].map(room)
  expect(resolveVisibleHeaderRooms(stillRegistered, {
    preset: 'director', pinnedRoomIds: [], orderIds: legacyConfig.roomOrder, hiddenRoomIds: [],
  }, null).map((entry) => entry.id)).toEqual([...migratedOrder, 'muweave-script', 'muweave-draft'])
  expect(STAGE_TAB_REDIRECTS['muweave-draft:draft']).toEqual({ room: 'muweave-canvas', segment: 'flow' })
  expect(STAGE_TAB_REDIRECTS['muweave-script:dual-timeline']).toEqual({
    room: 'muweave-drama', segment: 'scenes', params: { view: 'timeline' },
  })
  expect(STAGE_TAB_REDIRECTS['muweave-drama:assets']).toBeUndefined()
})

it('redirects a stored room preference and expires focus 30 seconds after the latest request', () => {
  vi.useFakeTimers()
  const previousHolder = globalThis.__YEISME_MUWEAVE_THEATER__
  const original = localStorage.getItem(THEATER_ROOM_STORAGE_KEY)
  globalThis.__YEISME_MUWEAVE_THEATER__ = undefined
  localStorage.setItem(THEATER_ROOM_STORAGE_KEY, 'muweave-script')
  const dispose = [room('muweave-workbench', 1), room('muweave-script', 2), room('muweave-drama', 3)].map(registerTheaterRoom)
  const onChange = vi.fn()
  const unsubscribe = subscribeTheater(onChange)
  try {
    expect(getActiveTheaterRoomId()).toBe('muweave-drama')
    expect(localStorage.getItem(THEATER_ROOM_STORAGE_KEY)).toBe('muweave-script')

    const first = publishPendingFocusRef({ elementId: 'scene_1' })
    vi.advanceTimersByTime(29_999)
    expect(getPendingFocusRef()).toBe(first)
    const latest = publishPendingFocusRef({ elementId: 'scene_2' })
    vi.advanceTimersByTime(1)
    consumePendingFocusRef(first.nonce)
    expect(getPendingFocusRef()).toBe(latest)
    onChange.mockClear()
    vi.advanceTimersByTime(29_999)
    expect(onChange).toHaveBeenCalledOnce()
    expect(getPendingFocusRef()).toBeUndefined()
  } finally {
    consumePendingFocusRef()
    unsubscribe()
    for (const unregister of dispose) unregister()
    globalThis.__YEISME_MUWEAVE_THEATER__ = previousHolder
    if (original === null) localStorage.removeItem(THEATER_ROOM_STORAGE_KEY)
    else localStorage.setItem(THEATER_ROOM_STORAGE_KEY, original)
    vi.useRealTimers()
  }
})

it('accepts the legacy preset through RPC, MCP and CLI with a deprecation notice', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'muweave-tabs-legacy-'))
  const dataDir = path.join(dir, 'plugin-data')
  const host = new CreatorHostService({ defaultWorkspaceDir: dir, pluginDataDir: dataDir })
  const mcp = createMuweaveMcpServer({ host })
  try {
    const legacyPreset = 'visual_3d'
    expect(migrateTabsConfig({ ...legacyConfig, presetId: legacyPreset }, []).presetId).toBe('director')
    const expected = {
      config: { presetId: 'director', pinnedRoomIds: TABS_PRESETS.director.pinnedRoomIds },
      deprecation: LEGACY_PRESET_DEPRECATION,
    }
    const response = await host.handleRpcAction('workspace.tabs.save', { presetId: legacyPreset })
    expect(response).toMatchObject({ ok: true, data: expected })
    const tool = mcp.listTools().find((item) => item.name === 'muweave_workspace_tabs')
    expect(tool?.inputSchema).toMatchObject({
      properties: { presetId: { enum: ['default', 'director', 'writer', 'full_studio', 'custom'] } },
    })
    const call = await mcp.handleJsonRpc({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'muweave_workspace_tabs', arguments: { action: 'save', presetId: legacyPreset } },
    })
    const result = call?.result as { content: [{ text: string }]; isError?: boolean }
    expect(result.isError).toBeUndefined()
    expect(JSON.parse(result.content[0].text)).toMatchObject(expected)

    const stdout = vi.fn<(chunk: string) => void>()
    expect(await runMuweaveCli(['tabs', 'preset', legacyPreset, '--workspace', dir, '--data-dir', dataDir, '--json'], { stdout })).toBe(0)
    expect(JSON.parse(stdout.mock.calls[0]![0])).toMatchObject({ ok: true, ...expected })
    const help = vi.fn<(chunk: string) => void>()
    expect(await runMuweaveCli(['--help'], { stdout: help })).toBe(0)
    expect(help.mock.calls[0]![0]).not.toContain(legacyPreset)
  } finally {
    mcp.dispose()
    host.dispose()
    await rm(dir, { recursive: true, force: true })
  }
})
