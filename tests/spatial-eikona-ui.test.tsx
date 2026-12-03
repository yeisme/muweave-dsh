import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import {
  clearFloatingAgentStaged,
  consumePendingFocusRef,
  createFallbackTranslator,
  createMuweaveRpcClient,
  getFloatingAgentSnapshot,
  getPendingFocusRef,
  publishPendingFocusRef,
  type MuweaveRpcClient,
} from '@yeisme/dsh-muweave-core/client'
import { VaultGalleryPage } from '@yeisme/dsh-muweave-assets/client'

const originalMatchMedia = window.matchMedia

beforeAll(() => {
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

interface RpcCallRecord {
  action: string
  payload: Record<string, unknown>
}

function mockReducedMotion(): void {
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
}

function makeHexDigest(seed: number): string {
  return `sha256:${seed.toString(16).padStart(64, '0')}`
}

function createEikonaSpatialRpc(options: {
  groupCount: number
  candidatesPerGroup: number
  includeMaster?: boolean
  includeMissingHandleCandidate?: boolean
}): { rpc: MuweaveRpcClient; calls: RpcCallRecord[] } {
  const calls: RpcCallRecord[] = []
  const elements: Array<Record<string, unknown>> = []
  const detailsById = new Map<string, Record<string, unknown>>()

  let idx = 1
  for (let g = 0; g < options.groupCount; g += 1) {
    const groupId = `eikona-group-${String(g + 1).padStart(2, '0')}`
    const runId = `run_${String(g + 1).padStart(2, '0')}`
    const candidates: Array<Record<string, unknown>> = []
    const mediaBlobs: Array<Record<string, unknown>> = []

    for (let c = 0; c < options.candidatesPerGroup; c += 1) {
      const digest = makeHexDigest(idx++)
      const artifactId = `art_g${g + 1}_${String(c + 1).padStart(2, '0')}`
      const omitHandle = Boolean(options.includeMissingHandleCandidate && g === 0 && c === 1)
      const width = c % 2 === 0 ? 1152 : 1600
      const height = c % 2 === 0 ? 2048 : 1200
      candidates.push({
        artifactId,
        ...(omitHandle ? {} : { handle: `char-h-${g + 1}-${c + 1}` }),
        uri: `eikona://artifact/${artifactId}`,
        role: c % 2 === 0 ? 'character' : 'scene',
        promptExcerpt: `SECRET_PROMPT_DO_NOT_LEAK_${artifactId} /Users/alice/secret.png sk-test1234567890abcdef`,
        modelRef: 'openai/gpt-image-2.5-sunburst',
        quality: 'high',
        sha256: digest,
        width,
        height,
        overallScore: 88 - (c % 10),
      })
      mediaBlobs.push({
        blobDigest: digest,
        mimeType: 'image/png',
        role: 'candidate',
        width,
        height,
        aspectRatio: Number((width / height).toFixed(4)),
        dominantTone: { l: 0.72, c: 0.03, h: 210 },
      })
    }

    const summary = {
      elementId: groupId,
      domain: 'eikona',
      kind: 'eikona.candidate_group',
      title: `视觉候选组 ${g + 1}`,
      subtitle: `${options.candidatesPerGroup} 张候选`,
      sourceOwner: 'eikona',
      sourceRef: `eikona://runs/${runId}`,
      status: g === 0 ? 'waiting_review' : 'ready',
      digest: makeHexDigest(10_000 + g),
      mediaBlobs,
      updatedAt: '2026-11-28T00:00:00Z',
    }
    elements.push(summary)
    detailsById.set(groupId, {
      ...summary,
      schemaVersion: 'muweave.element.v1',
      payload: { runId, candidates },
    })
  }

  if (options.includeMaster) {
    const masterSummary = {
      elementId: 'eikona-master-linwu',
      domain: 'eikona',
      kind: 'eikona.master_binding',
      title: '主角林雾 · 定妆母版',
      subtitle: 'character master',
      sourceOwner: 'eikona',
      sourceRef: 'eikona://assets/linwu-master',
      status: 'ready',
      role: 'character',
      digest: makeHexDigest(99_001),
      updatedAt: '2026-11-28T00:00:00Z',
    }
    elements.push(masterSummary)
    detailsById.set('eikona-master-linwu', {
      ...masterSummary,
      schemaVersion: 'muweave.element.v1',
      payload: { handle: 'linwu-master', role: 'character' },
    })
  }

  const storyboardSummary = {
    elementId: 'drama-sb-ep01',
    domain: 'drama',
    kind: 'drama.storyboard_table',
    title: 'EP01 分镜表',
    sourceOwner: 'scaena',
    sourceRef: 'breakdown:ep01',
    status: 'ready',
    digest: makeHexDigest(88_001),
    updatedAt: '2026-11-28T00:00:00Z',
  }
  const storyboardDetail = {
    ...storyboardSummary,
    schemaVersion: 'muweave.element.v1',
    payload: {
      rows: [
        { shotRef: 'shot:ep01:s01:01', sceneRef: 'scene:01', order: 1, plannedDurationMicros: 3_000_000 },
        { shotRef: 'shot:ep01:s01:02', sceneRef: 'scene:01', order: 2, plannedDurationMicros: 3_500_000 },
      ],
    },
  }

  const rpc = createMuweaveRpcClient(async (_url, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as { action: string; payload?: Record<string, unknown> }
    calls.push({ action: body.action, payload: body.payload ?? {} })

    if (body.action === 'bundle.elements.list') {
      if (body.payload?.kind === 'drama.storyboard_table') {
        return Response.json({
          ok: true,
          generation: 1,
          data: { projectId: 'proj_spatial', revision: 42, elements: [storyboardSummary] },
        })
      }
      return Response.json({
        ok: true,
        generation: 1,
        data: { projectId: 'proj_spatial', revision: 42, elements },
      })
    }

    if (body.action === 'bundle.element.get') {
      const id = String(body.payload?.elementId ?? '')
      if (id === 'drama-sb-ep01') {
        return Response.json({ ok: true, generation: 1, data: { element: storyboardDetail } })
      }
      const el = detailsById.get(id)
      if (el) {
        return Response.json({ ok: true, generation: 1, data: { element: el } })
      }
      return Response.json({ ok: false, generation: 1, error: { code: 'not_found', message: 'not found' } })
    }

    if (body.action === 'project.bible.get') {
      return Response.json({
        ok: true,
        generation: 1,
        data: {
          bible: {
            revision: '3',
            visualGrammar: { aspectRatio: '9:16', lensStyle: '35mm', lightingRule: 'neon rain', styleDirective: 'anime' },
            characterAnchors: [{ name: '林雾', wardrobe: '深蓝风衣', immutableTraits: '银色耳钉' }],
            negativeGuardrails: [],
            complianceDisclosure: 'AI assisted',
          },
        },
      })
    }

    if (body.action === 'media.token.issue_batch') {
      const items = (body.payload?.items ?? []) as Array<{ blobDigest: string }>
      const grants: Record<string, { token: string; url: string; expiresInMs: number }> = {}
      for (const it of items) {
        grants[it.blobDigest] = {
          token: 'tok_batch_eikona',
          url: `/api/muweave-dsh/media?token=tok_batch_eikona&d=${it.blobDigest.slice(7, 15)}`,
          expiresInMs: 60_000,
        }
      }
      return Response.json({ ok: true, generation: 1, data: { grants, missing: [] } })
    }

    if (body.action === 'timing.projection') {
      return Response.json({
        ok: true,
        generation: 1,
        data: { capturedAt: '2026-11-28T00:00:00Z', activeCount: 0, waitingHumanCount: 0, reconcileRequiredCount: 0, spans: [] },
      })
    }

    return Response.json({ ok: true, generation: 1, data: { ok: true } })
  })

  return { rpc, calls }
}

describe('Phase 3A: Eikona Spatial Reference Wall, Drag-Bind, Hero Zoom <-> Compare & Agent Links', () => {
  it('loads 320 candidates across 20 groups in batches, virtualizes DOM cards in infinite mode, and enters <55% overview LOD', async () => {
    mockReducedMotion()
    const { rpc, calls } = createEikonaSpatialRpc({ groupCount: 20, candidatesPerGroup: 16 })
    const coreT = createFallbackTranslator('zh')

    const { container } = render(<VaultGalleryPage rpc={rpc} t={(k) => k} coreT={coreT} />)

    await waitFor(() => {
      const counter = container.querySelector('[data-eikona-candidate-total="320"]')
      expect(counter).not.toBeNull()
    })

    // Confirms old 12-group cap is gone: all 20 distinct eikona groups were fetched via bundle.element.get
    const fetchedGroupIds = new Set(
      calls
        .filter((c) => c.action === 'bundle.element.get' && String(c.payload.elementId).startsWith('eikona-group-'))
        .map((c) => String(c.payload.elementId)),
    )
    expect(fetchedGroupIds.size).toBe(20)

    // Switch to infinite spatial mode via Shift+I -> immersiveCanvas activates & chunk virtualization mounts << 320 DOM cards
    fireEvent.keyDown(window, { key: 'I', shiftKey: true })
    await waitFor(() => {
      expect(container.querySelector('[data-spatial-mode="infinite"]')).not.toBeNull()
      expect(container.querySelector('.mw-dsh-root')?.getAttribute('data-immersive-canvas')).toBe('true')
    })

    const infiniteDomCards = container.querySelectorAll('[data-spatial-card-id]')
    expect(infiniteDomCards.length).toBeGreaterThan(0)
    expect(infiniteDomCards.length).toBeLessThan(120)

    // Zoom out below 55% (1.0 -> 0.8 -> 0.64 -> 0.512) -> OverviewCanvas LOD mounts with 0 DOM cards
    const zoomOutBtn = container.querySelector('[data-spatial-zoom-out="true"]') as HTMLButtonElement
    expect(zoomOutBtn).not.toBeNull()
    fireEvent.click(zoomOutBtn)
    fireEvent.click(zoomOutBtn)
    fireEvent.click(zoomOutBtn)

    await waitFor(() => {
      const canvasRoot = container.querySelector('[data-spatial-canvas="true"]')
      expect(canvasRoot?.getAttribute('data-spatial-lod')).toBe('overview')
      expect(container.querySelector('canvas.mw-sc-overview-canvas[data-spatial-lod="overview"]')).not.toBeNull()
      expect(container.querySelectorAll('[data-spatial-card-id]')).toHaveLength(0)
    })

    // mod+0 resets back to detail LOD
    fireEvent.keyDown(window, { key: '0', metaKey: true })
    await waitFor(() => {
      expect(container.querySelector('[data-spatial-canvas="true"]')?.getAttribute('data-spatial-lod')).toBe('detail')
      expect(container.querySelectorAll('[data-spatial-card-id]').length).toBeGreaterThan(0)
    })
  })

  it('supports waterfall <-> infinite toggle, 2-up/4-up grid attr, and gap=0 mosaic in both modes', async () => {
    const { rpc } = createEikonaSpatialRpc({ groupCount: 1, candidatesPerGroup: 4 })
    const coreT = createFallbackTranslator('zh')
    const { container } = render(<VaultGalleryPage rpc={rpc} t={(k) => k} coreT={coreT} />)

    await waitFor(() => {
      expect(container.querySelectorAll('[data-spatial-card-id]')).toHaveLength(4)
    })

    expect(container.querySelector('[data-eikona-compare-grid="4"]')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'compare2Up' }))
    expect(container.querySelector('[data-eikona-compare-grid="2"]')).not.toBeNull()

    const canvasRoot = container.querySelector('[data-spatial-canvas="true"]') as HTMLElement
    const slider = container.querySelector('[data-spatial-gap-slider="true"]') as HTMLInputElement
    const resetBtn = container.querySelector('[data-spatial-gap-reset="true"]') as HTMLButtonElement

    // Waterfall gap=0 mosaic
    fireEvent.change(slider, { target: { value: '0' } })
    expect(canvasRoot.getAttribute('data-spatial-mosaic')).toBe('true')
    expect(canvasRoot.style.getPropertyValue('--mw-sc-radius')).toBe('0.0000rem')

    // Switch to infinite mode -> mosaic persists seamlessly and immersiveCanvas turns on
    fireEvent.keyDown(window, { key: 'I', shiftKey: true })
    expect(canvasRoot.getAttribute('data-spatial-mode')).toBe('infinite')
    expect(canvasRoot.getAttribute('data-spatial-mosaic')).toBe('true')
    expect(container.querySelector('.mw-dsh-root')?.getAttribute('data-immersive-canvas')).toBe('true')

    // Switching away to Masters tab clears immersiveCanvas so Continuity Bible scrolls freely; switching back restores it
    fireEvent.click(screen.getByRole('tab', { name: 'tabMasters' }))
    await waitFor(() => {
      expect(container.querySelector('.mw-dsh-root')?.getAttribute('data-immersive-canvas')).toBeNull()
    })
    fireEvent.click(screen.getByRole('tab', { name: 'tabGallery' }))
    await waitFor(() => {
      expect(container.querySelector('.mw-dsh-root')?.getAttribute('data-immersive-canvas')).toBe('true')
    })

    // Double-click gap reset restores 8px
    const resetBtnAfter = container.querySelector('[data-spatial-gap-reset="true"]') as HTMLButtonElement
    const sliderAfter = container.querySelector('[data-spatial-gap-slider="true"]') as HTMLInputElement
    const canvasRootAfter = container.querySelector('[data-spatial-canvas="true"]') as HTMLElement
    fireEvent.doubleClick(resetBtnAfter)
    expect(sliderAfter.value).toBe('8')
    expect(canvasRootAfter.getAttribute('data-spatial-mosaic')).toBe('false')
    expect(canvasRootAfter.style.getPropertyValue('--mw-sc-radius')).toBe('0.7500rem')
  })

  it('binds via drag-to-dock to Character Master (with idempotencyKey), warns gracefully on missing handle, and batch-links Shots', async () => {
    const { rpc, calls } = createEikonaSpatialRpc({
      groupCount: 1,
      candidatesPerGroup: 3,
      includeMissingHandleCandidate: true,
    })
    const coreT = createFallbackTranslator('zh')
    const { container } = render(<VaultGalleryPage rpc={rpc} t={(k) => k} coreT={coreT} />)

    await waitFor(() => {
      expect(container.querySelector('[data-spatial-card-id="eikona-group-01::art_g1_01"]')).not.toBeNull()
    })

    // 1. Pointer drag card 1 (has handle char-h-1-1) onto Continuity Bible character anchor 林雾
    const card1 = container.querySelector('[data-spatial-card-id="eikona-group-01::art_g1_01"]') as HTMLElement
    fireEvent.pointerDown(card1, { button: 0, pointerId: 1, clientX: 80, clientY: 80 })
    fireEvent.pointerMove(window, { clientX: 110, clientY: 110 })

    const dock = container.querySelector('[data-spatial-bind-dock="true"]') as HTMLElement
    expect(dock).not.toBeNull()
    const charSlot = dock.querySelector('[data-bind-target-id="char-anchor:0"]') as HTMLElement
    expect(charSlot).not.toBeNull()
    vi.spyOn(charSlot, 'getBoundingClientRect').mockReturnValue({
      left: 200,
      top: 400,
      width: 160,
      height: 50,
      right: 360,
      bottom: 450,
      x: 200,
      y: 400,
      toJSON: () => ({}),
    })
    fireEvent.pointerMove(window, { clientX: 240, clientY: 420 })
    fireEvent.pointerUp(window, { clientX: 240, clientY: 420 })

    await waitFor(() => {
      const bindCall = calls.find((c) => c.action === 'eikona.asset.bind')
      expect(bindCall).toBeDefined()
      expect(bindCall?.payload).toMatchObject({
        handle: 'char-h-1-1',
        role: 'character',
        idempotencyKey: 'eikona-bind-char-h-1-1',
      })
    })

    // 2. Select card 2 (missing handle) and bind to Character Master via keyboard-accessible Bind menu -> warns without calling eikona.asset.bind again
    const prevBindCount = calls.filter((c) => c.action === 'eikona.asset.bind').length
    const card2 = container.querySelector('[data-spatial-card-id="eikona-group-01::art_g1_02"]') as HTMLElement
    fireEvent.click(card2)
    fireEvent.click(container.querySelector('[data-spatial-action="toggle-bind-menu"]') as HTMLElement)
    fireEvent.click(container.querySelector('[data-bind-menu-target="master:character"]') as HTMLElement)

    await waitFor(() => {
      const notice = container.querySelector('.mw-dsh-notice[data-tone="warn"]')
      expect(notice).not.toBeNull()
      expect(notice?.textContent).toContain('art_g1_02')
    })
    expect(calls.filter((c) => c.action === 'eikona.asset.bind')).toHaveLength(prevBindCount)

    // 3. Multi-select card 1 + card 2 and batch-bind to shot:ep01:s01:01 -> 2 shot.media.link calls + bind receipt
    fireEvent.click(card1, { shiftKey: true })
    fireEvent.click(container.querySelector('[data-spatial-action="toggle-bind-menu"]') as HTMLElement)
    fireEvent.click(container.querySelector('[data-bind-menu-target="shot:shot:ep01:s01:01"]') as HTMLElement)

    await waitFor(() => {
      const linkCalls = calls.filter((c) => c.action === 'shot.media.link')
      expect(linkCalls).toHaveLength(2)
      expect(linkCalls.every((c) => c.payload.shotRef === 'shot:ep01:s01:01' && c.payload.role === 'reference')).toBe(true)
      expect(container.querySelector('[data-eikona-bind-receipt="true"]')).not.toBeNull()
    })
  })

  it('opens Hero Zoom with Sunburst WxH spec & accept action, then promotes cleanly into 2-up / 4-up Multi-Card Compare', async () => {
    mockReducedMotion()
    const { rpc, calls } = createEikonaSpatialRpc({ groupCount: 1, candidatesPerGroup: 4 })
    const coreT = createFallbackTranslator('zh')
    const { container } = render(<VaultGalleryPage rpc={rpc} t={(k) => k} coreT={coreT} />)

    await waitFor(() => {
      expect(container.querySelector('[data-spatial-card-id="eikona-group-01::art_g1_01"]')).not.toBeNull()
    })

    const card1 = container.querySelector('[data-spatial-card-id="eikona-group-01::art_g1_01"]') as HTMLElement
    fireEvent.doubleClick(card1)

    await waitFor(() => {
      const heroDetail = document.querySelector('[data-eikona-hero-detail="art_g1_01"]')
      expect(heroDetail).not.toBeNull()
      expect(heroDetail?.querySelector('[data-hero-dimensions="1152×2048"]')).not.toBeNull()
      expect(heroDetail?.querySelector('[data-hero-spec-status="ok"]')).not.toBeNull()
    })

    // Accept inside Hero Zoom -> eikona.feedback.decide with idempotencyKey
    fireEvent.click(document.querySelector('[data-hero-accept="true"]') as HTMLElement)
    await waitFor(() => {
      const decide = calls.find((c) => c.action === 'eikona.feedback.decide')
      expect(decide?.payload).toMatchObject({
        runId: 'run_01',
        artifactId: 'art_g1_01',
        decision: 'accept',
        idempotencyKey: 'eikona-accept-run_01-art_g1_01',
      })
    })

    // Promote from Hero Zoom to 2-up Compare -> Hero closes & multi-card compare opens with 2 cards
    fireEvent.click(document.querySelector('[data-hero-promote-compare="2"]') as HTMLElement)
    await waitFor(() => {
      expect(document.querySelector('[data-muweave-hero-zoom="true"]')).toBeNull()
      const compare = container.querySelector('[data-eikona-multi-compare="true"]')
      expect(compare).not.toBeNull()
      expect(compare?.getAttribute('data-compare-layout')).toBe('2')
      expect(compare?.querySelectorAll('[data-eikona-compare-card]')).toHaveLength(2)
    })

    // Synchronized zoom toggle cycles 100 -> 150
    fireEvent.click(container.querySelector('[data-compare-zoom-btn="true"]') as HTMLElement)
    expect(container.querySelector('[data-eikona-multi-compare="true"]')?.getAttribute('data-compare-zoom')).toBe('150')

    // Close and test 3-card selection -> 4-up compare
    fireEvent.click(container.querySelector('[data-compare-close="true"]') as HTMLElement)
    expect(container.querySelector('[data-eikona-multi-compare="true"]')).toBeNull()

    fireEvent.click(container.querySelector('[data-spatial-card-id="eikona-group-01::art_g1_01"]') as HTMLElement)
    fireEvent.click(container.querySelector('[data-spatial-card-id="eikona-group-01::art_g1_02"]') as HTMLElement, { shiftKey: true })
    fireEvent.click(container.querySelector('[data-spatial-card-id="eikona-group-01::art_g1_03"]') as HTMLElement, { shiftKey: true })
    fireEvent.click(container.querySelector('[data-spatial-action="open-compare"]') as HTMLElement)

    await waitFor(() => {
      const compare = container.querySelector('[data-eikona-multi-compare="true"]')
      expect(compare?.getAttribute('data-compare-layout')).toBe('4')
      expect(compare?.querySelectorAll('[data-eikona-compare-card]')).toHaveLength(3)
    })
  })

  it('copies sanitized batch Agent Links (structured + URI-only, zero promptExcerpt/host paths), stages @ chips, and copies Master links', async () => {
    const copiedTexts: string[] = []
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi.fn(async (text: string) => {
          copiedTexts.push(text)
        }),
      },
    })

    const { rpc } = createEikonaSpatialRpc({ groupCount: 1, candidatesPerGroup: 3, includeMaster: true })
    const coreT = createFallbackTranslator('zh')
    const { container } = render(<VaultGalleryPage rpc={rpc} t={(k) => k} coreT={coreT} />)

    await waitFor(() => {
      expect(container.querySelector('[data-spatial-card-id="eikona-group-01::art_g1_01"]')).not.toBeNull()
    })

    // Select 2 cards and copy structured Agent Links
    fireEvent.click(container.querySelector('[data-spatial-card-id="eikona-group-01::art_g1_01"]') as HTMLElement)
    fireEvent.click(container.querySelector('[data-spatial-card-id="eikona-group-01::art_g1_02"]') as HTMLElement, { shiftKey: true })

    await act(async () => {
      fireEvent.click(container.querySelector('[data-spatial-action="copy-agent-links"]') as HTMLElement)
    })
    await waitFor(() => expect(copiedTexts.length).toBeGreaterThanOrEqual(1))
    const structuredText = copiedTexts[copiedTexts.length - 1]!
    expect(structuredText).toContain('# MuWeave Agent References (2 items')
    expect(structuredText).toContain('[MuWeaveRef uri=muweave://element/eikona-group-01?')
    expect(structuredText).toContain('artifact=art_g1_01')
    expect(structuredText).toContain('artifact=art_g1_02')
    expect(structuredText).toContain('size=1152x2048')
    expect(structuredText).not.toContain('SECRET_PROMPT_DO_NOT_LEAK')
    expect(structuredText).not.toMatch(/\/Users\/|\/home\/|sk-|token=/)

    // Copy URI-only
    await act(async () => {
      fireEvent.click(container.querySelector('[data-spatial-action="copy-agent-uris"]') as HTMLElement)
    })
    await waitFor(() => expect(copiedTexts.length).toBeGreaterThanOrEqual(2))
    const uriOnlyText = copiedTexts[copiedTexts.length - 1]!
    expect(uriOnlyText).toContain('muweave://element/eikona-group-01?')
    expect(uriOnlyText).not.toContain('[MuWeaveRef')
    expect(uriOnlyText).not.toContain('SECRET_PROMPT_DO_NOT_LEAK')
    expect(uriOnlyText).not.toMatch(/\/Users\/|sk-|token=/)

    // Stage to Floating Agent -> canonical muweave://element/ chips, zero promptExcerpt
    fireEvent.click(container.querySelector('[data-spatial-action="stage-agent"]') as HTMLElement)
    const staged = getFloatingAgentSnapshot().staged
    expect(staged).toHaveLength(2)
    expect(staged[0]?.ref).toContain('muweave://element/eikona-group-01?')
    expect(staged[0]?.serializedLine).not.toContain('SECRET_PROMPT_DO_NOT_LEAK')
    expect(staged[0]?.serializedLine).not.toMatch(/\/Users\/|sk-/)

    // Masters tab: Copy link for agents button works cleanly
    fireEvent.click(screen.getByRole('tab', { name: 'tabMasters' }))
    await waitFor(() => {
      expect(container.querySelector('[data-master-copy-agent-link="eikona-master-linwu"]')).not.toBeNull()
    })
    await act(async () => {
      fireEvent.click(container.querySelector('[data-master-copy-agent-link="eikona-master-linwu"]') as HTMLElement)
    })
    await waitFor(() => expect(copiedTexts.length).toBeGreaterThanOrEqual(3))
    const masterText = copiedTexts[copiedTexts.length - 1]!
    expect(masterText).toContain('muweave://element/eikona-master-linwu')
    expect(masterText).toContain('handle=linwu-master')
    expect(masterText).not.toMatch(/\/Users\/|sk-|token=/)
  })

  it('consumes pendingFocusRef from publishPendingFocusRef, clears conflicting filters, and focuses the matching card', async () => {
    const { rpc } = createEikonaSpatialRpc({ groupCount: 2, candidatesPerGroup: 3 })
    const coreT = createFallbackTranslator('zh')
    const { container } = render(<VaultGalleryPage rpc={rpc} t={(k) => k} coreT={coreT} />)

    await waitFor(() => {
      expect(container.querySelectorAll('[data-spatial-card-id]')).toHaveLength(6)
    })

    // Apply a search filter that temporarily hides group 2
    const searchInput = container.querySelector('[data-eikona-search="true"]') as HTMLInputElement
    fireEvent.change(searchInput, { target: { value: 'art_g1_01' } })
    expect(container.querySelector('[data-spatial-card-id="eikona-group-02::art_g2_02"]')).toBeNull()

    // Publish reverse @ focus for group 2 / art_g2_02
    act(() => {
      publishPendingFocusRef({
        roomId: 'muweave-assets',
        elementId: 'eikona-group-02',
        subRef: 'art_g2_02',
      })
    })

    await waitFor(() => {
      expect(getPendingFocusRef()).toBeUndefined()
      const targetCard = container.querySelector('[data-spatial-card-id="eikona-group-02::art_g2_02"]')
      expect(targetCard).not.toBeNull()
      expect(targetCard?.getAttribute('data-selected')).toBe('true')
    })

    // Clear selection and re-focus the EXACT same card a second time -> reset + microtask re-triggers focus cleanly
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => {
      expect(
        container.querySelector('[data-spatial-card-id="eikona-group-02::art_g2_02"]')?.getAttribute('data-selected'),
      ).toBe('false')
    })
    act(() => {
      publishPendingFocusRef({
        roomId: 'muweave-assets',
        elementId: 'eikona-group-02',
        subRef: 'art_g2_02',
      })
    })
    await waitFor(() => {
      expect(getPendingFocusRef()).toBeUndefined()
      expect(
        container.querySelector('[data-spatial-card-id="eikona-group-02::art_g2_02"]')?.getAttribute('data-selected'),
      ).toBe('true')
    })
  })
})
