import { useState } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import {
  WorkspaceShell,
  clearFloatingAgentStaged,
  consumePendingFocusRef,
  createFallbackTranslator,
  createMuweaveRpcClient,
  getFloatingAgentSnapshot,
  getPendingFocusRef,
  openTheater,
  publishKnownElementsForTriggers,
  stageItemsToFloatingAgent,
} from '@yeisme/dsh-muweave-core/client'
import { copyAgentLinks, SpatialCanvas, SpatialMediaQueue, type SpatialBindDropTarget, type SpatialCanvasItem, type SpatialLayoutMode } from '@yeisme/dsh-muweave-core/client/spatial'

import { MUWEAVE_KEYMAP, groupBindings } from '../packages/dsh-muweave-core/src/client/keymap'

const originalMatchMedia = window.matchMedia

beforeAll(() => {
  // jsdom 26 omits PointerEvent; subclass MouseEvent so clientX/clientY/pointerId propagate faithfully.
  if (typeof window.PointerEvent === 'undefined') {
    class JsdomPointerEvent extends MouseEvent {
      readonly pointerId: number
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init)
        this.pointerId = init.pointerId ?? 1
      }
    }
    Object.defineProperty(window, 'PointerEvent', {
      configurable: true,
      writable: true,
      value: JsdomPointerEvent,
    })
  }
})

const t = createFallbackTranslator('zh')

function makeItems(count: number): SpatialCanvasItem<{ idx: number }>[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `card-${i}`,
    title: `参考图 ${i}`,
    subtitle: `run_01 · art_${i}`,
    aspectRatio: i % 2 === 0 ? 0.75 : 1.33,
    sha256: `sha256:${String(i).padStart(64, 'a')}`,
    mimeType: 'image/png',
    stackCount: i === 0 ? 3 : 1,
    badgeTone: i % 3 === 0 ? 'ok' : 'warn',
    agentRef: {
      elementId: `eikona-run-01`,
      owner: 'eikona',
      sourceRef: `eikona://runs/run_01`,
      digest: `sha256:${String(i).padStart(64, 'a')}`,
      title: `参考图 ${i}`,
      artifactId: `art_${i}`,
      runId: 'run_01',
      role: 'character',
      width: 1152,
      height: 2048,
    },
    data: { idx: i },
  }))
}

function makeBatchRpc() {
  const actions: string[] = []
  const rpc = createMuweaveRpcClient(async (_url, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as { action: string; payload?: Record<string, unknown> }
    actions.push(body.action)
    if (body.action === 'media.token.issue_batch') {
      const items = (body.payload?.items ?? []) as Array<{ blobDigest: string }>
      const grants: Record<string, { token: string; url: string; expiresInMs: number }> = {}
      for (const it of items) {
        grants[it.blobDigest] = {
          token: 'tok_batch_1',
          url: `/api/muweave-dsh/media?token=tok_batch_1&d=${encodeURIComponent(it.blobDigest.slice(0, 12))}`,
          expiresInMs: 60_000,
        }
      }
      return Response.json({ ok: true, generation: 1, data: { grants, missing: [] } })
    }
    return Response.json({ ok: true, generation: 1, data: {} })
  })
  return { rpc, actions }
}

function Harness({
  items,
  initialMode = 'infinite',
  initialZoom = 1,
  dropTargets = [],
  onDropBind,
  focusItemId,
}: {
  items: readonly SpatialCanvasItem<{ idx: number }>[]
  initialMode?: SpatialLayoutMode
  initialZoom?: number
  dropTargets?: readonly SpatialBindDropTarget[]
  onDropBind?: (items: readonly SpatialCanvasItem<{ idx: number }>[], target: SpatialBindDropTarget, role?: string) => void
  focusItemId?: string
}) {
  const [mode, setMode] = useState<SpatialLayoutMode>(initialMode)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const { rpc } = makeBatchRpc()
  return (
    <div className="mw-dsh-root">
      <div className="mw-dsh-col" data-muweave-pane="stage">
        <SpatialCanvas
          items={items}
          rpc={rpc}
          t={t}
          storageKey="test.spatial.harness.v1"
          mode={mode}
          onModeChange={setMode}
          selectedIds={selected}
          onSelectionChange={setSelected}
          initialZoom={initialZoom}
          dropTargets={dropTargets}
          onDropBind={onDropBind}
          focusItemId={focusItemId}
        />
      </div>
    </div>
  )
}

afterEach(() => {
  cleanup()
  globalThis.localStorage?.clear()
  clearFloatingAgentStaged()
  consumePendingFocusRef()
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: originalMatchMedia,
  })
  vi.restoreAllMocks()
})

describe('SpatialCanvas UI interactions, gestures, Hero Zoom Portal, Bind Dock & Agent Export', () => {
  it('supports density slider, double-click 8px reset, Shift+pinch & Meta+wheel gap adjustment, and Shift+I toggle', () => {
    const items = makeItems(12)
    const { container } = render(<Harness items={items} initialMode="waterfall" />)

    const root = container.querySelector('[data-spatial-canvas="true"]') as HTMLElement
    const slider = container.querySelector('[data-spatial-gap-slider="true"]') as HTMLInputElement
    const resetBtn = container.querySelector('[data-spatial-gap-reset="true"]') as HTMLButtonElement
    expect(slider.value).toBe('8')
    expect(root.getAttribute('data-spatial-mosaic')).toBe('false')

    // Drag slider to 0 -> mosaic mode + zero radius custom property
    fireEvent.change(slider, { target: { value: '0' } })
    expect(slider.value).toBe('0')
    expect(root.getAttribute('data-spatial-mosaic')).toBe('true')
    expect(root.style.getPropertyValue('--mw-sc-radius')).toBe('0.0000rem')

    // Double-click left icon resets to 8px
    fireEvent.doubleClick(resetBtn)
    expect(slider.value).toBe('8')
    expect(root.getAttribute('data-spatial-mosaic')).toBe('false')
    expect(root.style.getPropertyValue('--mw-sc-radius')).toBe('0.7500rem')

    // Shift+I toggles waterfall -> infinite
    fireEvent.keyDown(window, { key: 'I', shiftKey: true })
    expect(root.getAttribute('data-spatial-mode')).toBe('infinite')

    // Meta+wheel and Shift+Ctrl+wheel (Shift+pinch) adjust gap smoothly
    const viewport = container.querySelector('[data-spatial-viewport="true"]') as HTMLElement
    fireEvent.wheel(viewport, { deltaY: -100, metaKey: true })
    expect(Number(slider.value)).toBeGreaterThan(8)

    const beforeShiftPinch = Number(slider.value)
    fireEvent.wheel(viewport, { deltaY: 120, ctrlKey: true, shiftKey: true })
    expect(Number(slider.value)).toBeLessThan(beforeShiftPinch)
  })

  it('switches to <55% OverviewCanvas LOD, honors mod+0 reset, and supports Shift+drag marquee multi-select', async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        onchange: null,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
        dispatchEvent: () => false,
      }),
    })

    const items = makeItems(30)
    const { container } = render(<Harness items={items} initialMode="infinite" initialZoom={0.45} />)

    const root = container.querySelector('[data-spatial-canvas="true"]') as HTMLElement
    expect(root.getAttribute('data-spatial-lod')).toBe('overview')
    const overviewCanvas = container.querySelector('canvas.mw-sc-overview-canvas[data-spatial-lod="overview"]')
    expect(overviewCanvas).toBeTruthy()
    // Zero DOM cards mounted while in overview LOD
    expect(container.querySelectorAll('[data-spatial-card-id]')).toHaveLength(0)

    // mod+0 resets back to zoom 1.0 -> detail LOD
    fireEvent.keyDown(window, { key: '0', metaKey: true })
    expect(root.getAttribute('data-spatial-lod')).toBe('detail')
    expect(container.querySelectorAll('[data-spatial-card-id]').length).toBeGreaterThan(0)

    // Shift+drag marquee across center origin selects cards inside world bounds
    const viewport = container.querySelector('[data-spatial-viewport="true"]') as HTMLElement
    vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 1280,
      height: 720,
      right: 1280,
      bottom: 720,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })
    fireEvent.pointerDown(viewport, { button: 0, shiftKey: true, clientX: 480, clientY: 180 })
    fireEvent.pointerMove(window, { clientX: 800, clientY: 540 })
    fireEvent.pointerUp(window, { clientX: 800, clientY: 540 })

    const selBar = container.querySelector('[data-spatial-selection-bar="true"]')
    expect(selBar).toBeTruthy()
    const count = Number(selBar?.querySelector('[data-selected-count]')?.getAttribute('data-selected-count') ?? '0')
    expect(count).toBeGreaterThanOrEqual(1)
  })

  it('mounts unclipped Hero Zoom Portal at top-level of .mw-dsh-root, steps siblings with arrows, and restores focus on Esc under reduced motion', async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        onchange: null,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
        dispatchEvent: () => false,
      }),
    })

    const items = makeItems(6)
    const { container } = render(<Harness items={items} initialMode="infinite" />)
    const card0 = container.querySelector('[data-spatial-card-id="card-0"]') as HTMLElement
    card0.focus()
    expect(document.activeElement).toBe(card0)

    fireEvent.doubleClick(card0)

    // Portal mounts directly under .mw-dsh-root, OUTSIDE [data-muweave-pane="stage"]
    const dshRoot = container.querySelector('.mw-dsh-root') as HTMLElement
    const stagePane = container.querySelector('[data-muweave-pane="stage"]') as HTMLElement
    const portal = dshRoot.querySelector(':scope > [data-muweave-hero-zoom="true"]') as HTMLElement
    expect(portal).toBeTruthy()
    expect(stagePane.contains(portal)).toBe(false)
    expect(portal.getAttribute('data-reduced-motion')).toBe('true')
    expect(portal.getAttribute('data-hero-phase')).toBe('open')
    expect(card0.getAttribute('data-hero-hidden')).toBe('true')

    // ArrowRight steps to card-1
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(screen.getByRole('dialog', { name: '参考图 1' })).toBeTruthy()

    // Esc closes immediately (reduced-motion) and restores focus to source card
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => {
      expect(container.querySelector('[data-muweave-hero-zoom="true"]')).toBeNull()
    })
    expect(document.activeElement).toBe(card0)
  })

  it('supports drag-to-bind Dock (>6px threshold) and keyboard-accessible Bind menu parity', async () => {
    const boundCalls: Array<{ ids: string[]; targetId: string; role?: string }> = []
    const targets: SpatialBindDropTarget[] = [
      { id: 'char-linwu', group: 'character', label: '主角林雾', acceptRoles: ['character'] },
      { id: 'shot-01', group: 'shot', label: 'S01 镜 1', acceptRoles: ['reference'] },
    ]
    const items = makeItems(4)
    const { container } = render(
      <Harness
        items={items}
        initialMode="waterfall"
        dropTargets={targets}
        onDropBind={(picked, target, role) => {
          boundCalls.push({ ids: picked.map((p) => p.id), targetId: target.id, role })
        }}
      />,
    )

    // 1. Pointer drag >6px reveals BindTargetDock and dropping onto a slot invokes onDropBind
    const card0 = container.querySelector('[data-spatial-card-id="card-0"]') as HTMLElement
    fireEvent.pointerDown(card0, { button: 0, pointerId: 1, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(window, { clientX: 120, clientY: 120 })
    const dock = container.querySelector('[data-spatial-bind-dock="true"]') as HTMLElement
    expect(dock).toBeTruthy()
    const slot = dock.querySelector('[data-bind-target-id="char-linwu"]') as HTMLElement
    vi.spyOn(slot, 'getBoundingClientRect').mockReturnValue({
      left: 200,
      top: 500,
      width: 140,
      height: 50,
      right: 340,
      bottom: 550,
      x: 200,
      y: 500,
      toJSON: () => ({}),
    })
    fireEvent.pointerMove(window, { clientX: 250, clientY: 520 })
    expect(slot.getAttribute('data-drop-hover')).toBe('true')
    fireEvent.pointerUp(window, { clientX: 250, clientY: 520 })
    expect(boundCalls).toEqual([{ ids: ['card-0'], targetId: 'char-linwu', role: 'character' }])

    // 2. Keyboard/button parity via multi-select action bar Bind menu
    fireEvent.click(card0)
    fireEvent.click(container.querySelector('[data-spatial-action="toggle-bind-menu"]') as HTMLElement)
    fireEvent.click(container.querySelector('[data-bind-menu-target="shot-01"]') as HTMLElement)
    expect(boundCalls).toHaveLength(2)
    expect(boundCalls[1]).toEqual({ ids: ['card-0'], targetId: 'shot-01', role: 'reference' })
  })

  it('exports Agent Links (structured + uri_only), surfaces clipboard fallback popover, groups >8 staged @ chips, and wires openTheater pendingFocusRef', async () => {
    const items = makeItems(10)

    // Structured clipboard export
    let written = ''
    const resStructured = await copyAgentLinks([items[0]!.agentRef], {
      mode: 'structured',
      clipboard: {
        writeText: async (text) => {
          written = text
        },
      },
    })
    expect(resStructured.ok).toBe(true)
    if (resStructured.ok) {
      expect(resStructured.copied).toBe(true)
      expect(resStructured.fallbackRequired).toBe(false)
      expect(written).toContain('[MuWeaveRef uri=muweave://element/eikona-run-01')
      expect(written).not.toContain('token=')
    }

    // URI-only export + clipboard rejection fallback
    const resUriFallback = await copyAgentLinks([items[0]!.agentRef, items[1]!.agentRef], {
      mode: 'uri_only',
      clipboard: {
        writeText: async () => {
          throw new Error('NotAllowedError')
        },
      },
    })
    expect(resUriFallback.ok).toBe(true)
    if (resUriFallback.ok) {
      expect(resUriFallback.copied).toBe(false)
      expect(resUriFallback.fallbackRequired).toBe(true)
      expect(resUriFallback.text).toContain('muweave://element/eikona-run-01')
      expect(resUriFallback.text).not.toContain('[MuWeaveRef')
    }

    // UI fallback dialog when navigator.clipboard is rejected
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    })
    const { container } = render(<Harness items={items.slice(0, 3)} initialMode="waterfall" />)
    fireEvent.click(container.querySelector('[data-spatial-card-id="card-0"]') as HTMLElement)
    fireEvent.click(container.querySelector('[data-spatial-action="copy-agent-links"]') as HTMLElement)
    await waitFor(() => {
      expect(container.querySelector('[data-spatial-copy-fallback="true"]')).toBeTruthy()
    })

    // stageItemsToFloatingAgent: <=8 individual chips, >8 single grouped manifest chip within 32 KiB
    clearFloatingAgentStaged()
    const few = stageItemsToFloatingAgent(
      items.slice(0, 3).map((it) => ({
        kind: 'element',
        ref: it.id,
        label: it.title,
        serializedLine: `[MuWeaveRef uri=muweave://element/${it.id}]`,
      })),
    )
    expect(few).toEqual({ stagedCount: 3, grouped: false, truncatedCount: 0 })
    expect(getFloatingAgentSnapshot().staged).toHaveLength(3)

    clearFloatingAgentStaged()
    const many = stageItemsToFloatingAgent(
      items.map((it) => ({
        kind: 'element',
        ref: it.id,
        label: it.title,
        serializedLine: `[MuWeaveRef uri=muweave://element/${it.id}]`,
      })),
    )
    expect(many.grouped).toBe(true)
    expect(many.stagedCount).toBe(10)
    expect(getFloatingAgentSnapshot().staged).toHaveLength(1)

    // openTheater publishes pendingFocusRef from muweave://element/... URI
    publishKnownElementsForTriggers([
      {
        elementId: 'eikona-run-01',
        domain: 'eikona',
        kind: 'eikona.candidate_group',
        title: '测试组',
        sourceOwner: 'eikona',
        sourceRef: 'eikona://runs/run_01',
        status: 'ready',
        digest: 'sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        updatedAt: '2026-11-28T00:00:00Z',
      },
    ])
    act(() => {
      openTheater(undefined, {
        ref: 'muweave://element/eikona-run-01?artifact=art_0&run=run_01',
      })
    })
    const pending = getPendingFocusRef()
    expect(pending?.elementId).toBe('eikona-run-01')
    expect(pending?.subRef).toBe('art_0')

    // Fail-closed redaction: rejects credential / host path / media token without writing clipboard
    const writeSpy = vi.fn()
    const badRes = await copyAgentLinks(
      [
        {
          elementId: 'bad-el',
          owner: 'eikona',
          sourceRef: 'eikona://runs/run_01',
          title: 'Secret sk-1234567890abcdefghijklmnop in /Users/alice/secret.png',
        },
      ],
      { clipboard: { writeText: writeSpy } },
    )
    expect(badRes.ok).toBe(false)
    expect(writeSpy).not.toHaveBeenCalled()
  })

  it('batches media token requests via media.token.issue_batch and falls back to media.token.issue on unknown_action', async () => {
    const { rpc, actions } = makeBatchRpc()
    const batch = await rpc.resolveMediaUrlBatch!([
      { blobDigest: `sha256:${'a'.repeat(64)}`, mimeType: 'image/png' },
      { blobDigest: `sha256:${'b'.repeat(64)}`, mimeType: 'image/png' },
    ])
    expect(actions).toEqual(['media.token.issue_batch'])
    expect(Object.keys(batch)).toHaveLength(2)
    // Never persists short-TTL tokens to localStorage
    expect(JSON.stringify(globalThis.localStorage)).not.toContain('tok_batch_1')

    // Fallback when host returns muweave/unknown_action
    const fallbackActions: string[] = []
    const legacyRpc = createMuweaveRpcClient(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { action: string; payload?: { blobDigest?: string } }
      fallbackActions.push(body.action)
      if (body.action === 'media.token.issue_batch') {
        return Response.json({
          ok: false,
          generation: 1,
          error: { code: 'muweave/unknown_action', message: 'Not supported' },
        })
      }
      return Response.json({
        ok: true,
        generation: 1,
        data: {
          token: 'tok_single',
          url: `/api/muweave-dsh/media?token=tok_single`,
          expiresInMs: 60_000,
        },
      })
    })
    const fallbackRes = await legacyRpc.resolveMediaUrlBatch!([
      { blobDigest: `sha256:${'c'.repeat(64)}`, mimeType: 'image/png' },
    ])
    expect(fallbackActions).toEqual(['media.token.issue_batch', 'media.token.issue'])
    expect(fallbackRes[`sha256:${'c'.repeat(64)}`]).toContain('/api/muweave-dsh/media?token=tok_single')
  })

  it('collapses RoomHero and marks immersive canvas layout on WorkspaceShell when immersiveCanvas is true', () => {
    const { rpc } = makeBatchRpc()
    const { container, rerender } = render(
      <WorkspaceShell
        title="视觉参考台"
        rpc={rpc}
        t={t}
        hero={<div data-testid="room-hero">Hero Banner</div>}
        immersiveCanvas={false}
        stageTabs={[{ id: 'gallery', label: () => '参考墙', render: () => <div>Stage Body</div> }]}
      />,
    )
    expect(screen.getByTestId('room-hero')).toBeTruthy()
    expect(container.querySelector('.mw-dsh-root')?.getAttribute('data-immersive-canvas')).toBeNull()

    rerender(
      <WorkspaceShell
        title="视觉参考台"
        rpc={rpc}
        t={t}
        hero={<div data-testid="room-hero">Hero Banner</div>}
        immersiveCanvas={true}
        stageTabs={[{ id: 'gallery', label: () => '参考墙', render: () => <div>Stage Body</div> }]}
      />,
    )
    expect(screen.queryByTestId('room-hero')).toBeNull()
    expect(container.querySelector('.mw-dsh-root')?.getAttribute('data-immersive-canvas')).toBe('true')
  })

  it('expires short-TTL media URLs in SpatialMediaQueue, loads >128 waterfall cards, requests offscreen Hero URLs, gates onCopyAgentLinks fail-closed, and re-focuses same focusItemId after reset', async () => {
    // 1. SpatialMediaQueue URL TTL expiry refreshes stale URLs cleanly
    let batchCount = 0
    const expiringRpc = createMuweaveRpcClient(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { action: string; payload?: { items?: Array<{ blobDigest: string }> } }
      if (body.action === 'media.token.issue_batch') {
        batchCount += 1
        const grants: Record<string, { token: string; url: string; expiresInMs: number }> = {}
        for (const it of body.payload?.items ?? []) {
          grants[it.blobDigest] = {
            token: `tok_${batchCount}`,
            url: `/api/muweave-dsh/media?token=tok_${batchCount}`,
            expiresInMs: 1_000,
          }
        }
        return Response.json({ ok: true, generation: batchCount, data: { grants, missing: [] } })
      }
      return Response.json({ ok: true, generation: 1, data: {} })
    })
    const queue = new SpatialMediaQueue(expiringRpc, { urlTtlMs: 25 })
    const digest = `sha256:${'f'.repeat(64)}`
    const url1 = await queue.requestUrl(digest, 'image/png')
    expect(url1).toContain('tok_1')
    expect(queue.getUrlSync(digest)).toContain('tok_1')
    await new Promise((r) => setTimeout(r, 40))
    expect(queue.getUrlSync(digest)).toBeUndefined()
    const url2 = await queue.requestUrl(digest, 'image/png')
    expect(url2).toContain('tok_2')
    queue.dispose()

    // 2. Waterfall loads media URLs past 128 cards (150 items -> card 149 gets media URL)
    const manyItems = makeItems(150)
    const { rpc: wfRpc, actions: wfActions } = makeBatchRpc()
    function WaterfallFocusHarness({
      focusId,
      onCopyCb,
      customItems,
    }: {
      focusId?: string
      onCopyCb?: () => void
      customItems: readonly SpatialCanvasItem<{ idx: number }>[]
    }) {
      const [mode, setMode] = useState<SpatialLayoutMode>('waterfall')
      const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
      return (
        <div className="mw-dsh-root">
          <SpatialCanvas
            items={customItems}
            rpc={wfRpc}
            t={t}
            storageKey="test.spatial.wf150.v1"
            mode={mode}
            onModeChange={setMode}
            selectedIds={selected}
            onSelectionChange={setSelected}
            focusItemId={focusId}
            onCopyAgentLinks={onCopyCb}
          />
        </div>
      )
    }
    const { container: wfContainer, rerender: wfRerender } = render(
      <WaterfallFocusHarness customItems={manyItems} focusId="card-2" />,
    )
    await waitFor(() => {
      const card149Img = wfContainer.querySelector('[data-spatial-card-id="card-149"] img.mw-sc-card-img')
      expect(card149Img?.getAttribute('src')).toContain('/api/muweave-dsh/media?token=')
    })
    expect(wfActions.filter((a) => a === 'media.token.issue_batch').length).toBeGreaterThanOrEqual(3)

    // 3. Re-focusing same focusItemId after clearing (id -> undefined -> id) works cleanly
    expect(wfContainer.querySelector('[data-spatial-card-id="card-2"]')?.getAttribute('data-selected')).toBe('true')
    fireEvent.click(wfContainer.querySelector('[data-spatial-action="clear-selection"]') as HTMLElement)
    expect(wfContainer.querySelector('[data-spatial-card-id="card-2"]')?.getAttribute('data-selected')).toBe('false')
    wfRerender(<WaterfallFocusHarness customItems={manyItems} focusId={undefined} />)
    wfRerender(<WaterfallFocusHarness customItems={manyItems} focusId="card-2" />)
    expect(wfContainer.querySelector('[data-spatial-card-id="card-2"]')?.getAttribute('data-selected')).toBe('true')

    // 4. Hero Zoom stepping to an offscreen item requests its media URL and renders hero img
    fireEvent.doubleClick(wfContainer.querySelector('[data-spatial-card-id="card-2"]') as HTMLElement)
    await waitFor(() => {
      expect(wfContainer.querySelector('.mw-hero-img')).toBeTruthy()
    })
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    await waitFor(() => {
      const heroImg = wfContainer.querySelector('.mw-hero-img') as HTMLImageElement
      expect(heroImg?.getAttribute('alt')).toBe('参考图 3')
      expect(heroImg?.getAttribute('src')).toContain('/api/muweave-dsh/media?token=')
    })
    cleanup()

    // 5. handleCopyAgentLinks fail-closed: onCopyAgentLinks is NOT invoked when redaction rejects
    const onCopySpy = vi.fn()
    const unsafeItem: SpatialCanvasItem<{ idx: number }> = {
      ...makeItems(1)[0]!,
      id: 'unsafe-0',
      agentRef: {
        elementId: 'eikona-bad',
        owner: 'eikona',
        sourceRef: 'eikona://runs/r1',
        title: 'Leak sk-1234567890abcdefghijklmnop',
      },
    }
    const { container: badContainer } = render(
      <WaterfallFocusHarness customItems={[unsafeItem]} onCopyCb={onCopySpy} />,
    )
    fireEvent.click(badContainer.querySelector('[data-spatial-card-id="unsafe-0"]') as HTMLElement)
    fireEvent.click(badContainer.querySelector('[data-spatial-action="copy-agent-links"]') as HTMLElement)
    await waitFor(() => {
      expect(badContainer.querySelector('[data-copy-kind="error"]')).toBeTruthy()
    })
    expect(onCopySpy).not.toHaveBeenCalled()

    // 6. Spatial keymap scope isolates v10 spatial shortcuts cleanly from Desk v8 stage scope & Alt+1..9
    const grouped = groupBindings(MUWEAVE_KEYMAP)
    expect(grouped.spatial.map((b) => `${b.id}:${b.keys.join(' ')}`)).toEqual([
      'spatial-reset:mod+0',
      'spatial-toggle-infinite:shift+i',
    ])
    expect(grouped.global.filter((b) => /^room-[1-9]$/.test(b.id))).toHaveLength(9)
  })
})
