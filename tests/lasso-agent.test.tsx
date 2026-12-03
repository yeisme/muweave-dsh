import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import {
  clearFloatingAgentStaged,
  closeGeneration,
  createFallbackTranslator,
  createMuweaveRpcClient,
  getGenerationSnapshot,
  MuweaveSurfaceProvider,
  openGeneration,
  publishPendingFocusRef,
  consumePendingFocusRef,
  registerMuweaveCreatorPlugin,
  stageRefsForSurface,
  type DshClientContextLike,
  type MuweaveRpcClient,
  type MuweaveSurface,
} from '@yeisme/dsh-muweave-core/client'
import { SpatialCanvas, radialLayoutEngine, type SpatialCanvasItem } from '@yeisme/dsh-muweave-core/client/spatial'
import { parseAgentRefUris, type MuweaveAgentRefV1 } from '@yeisme/muweave-bundle/consumer'
import { CanvasMainPage, CanvasCompanionPane, apply as applyCanvas } from '../packages/dsh-muweave-canvas/src/client'
import { RefCapsuleCard } from '../packages/dsh-muweave-kit/src/toolviews/RefCapsuleCard'

afterEach(() => {
  cleanup()
  closeGeneration()
  clearFloatingAgentStaged()
  consumePendingFocusRef()
})

function makeRef(i: number, extra: Partial<MuweaveAgentRefV1> = {}): MuweaveAgentRefV1 {
  return {
    elementId: `el_${i}`,
    owner: 'eikona',
    sourceRef: `char:c${i}`,
    artifactId: `art_${i}`,
    digest: `sha256:${String(i).padStart(12, '0')}`,
    title: `角色卡 ${i}`,
    ...extra,
  }
}

describe('Lasso-to-Agent staging, batch_estimate, and reverse focus (WO-3.3)', () => {
  it('stages <=8 refs as individual [MuWeaveRef] lines and >8 refs as grouped header + list within 32 KiB without submitting', () => {
    const insertText = vi.fn((_text: string, _span: unknown) => true)
    const submit = vi.fn()
    const surface = {
      kind: 'conversation',
      sessionId: 'sess_1',
      viewId: 'muweave-canvas',
      navigate: vi.fn(),
      request: null,
      completeRequest: vi.fn(),
      inputActions: { captureInsertion: vi.fn(() => ({})), insertText, submit },
      stageRefs: () => ({ ok: true, channel: 'composer', count: 0, truncated: 0 }),
    } as unknown as MuweaveSurface

    const resSmall = stageRefsForSurface(surface, [makeRef(1), makeRef(2)], {
      header: 'MuWeave 画布选区（2 项 · story_flow · EP02）',
    })
    expect(resSmall).toEqual({ ok: true, channel: 'composer', count: 2, truncated: 0 })
    const smallText = String(insertText.mock.calls[0]?.[0] ?? '')
    expect(smallText.startsWith('# ')).toBe(false)
    expect(parseAgentRefUris(smallText)).toHaveLength(2)

    insertText.mockClear()
    const refs9 = Array.from({ length: 9 }, (_, i) => makeRef(i + 1))
    const resGroup = stageRefsForSurface(surface, refs9, {
      header: 'MuWeave 画布选区（9 项 · story_flow · EP02）',
    })
    expect(resGroup).toEqual({ ok: true, channel: 'composer', count: 9, truncated: 0 })
    const groupText = String(insertText.mock.calls[0]?.[0] ?? '')
    expect(groupText.startsWith('# MuWeave 画布选区（9 项 · story_flow · EP02）')).toBe(true)
    expect(groupText.split('\n').filter((line) => line.startsWith('- [MuWeaveRef '))).toHaveLength(9)
    expect(parseAgentRefUris(groupText)).toHaveLength(9)

    insertText.mockClear()
    const refsOverflow = Array.from({ length: 420 }, (_, i) =>
      makeRef(i + 1, { title: '长标题'.repeat(40) }),
    )
    const resOver = stageRefsForSurface(surface, refsOverflow, {
      header: 'MuWeave 画布选区（420 项 · reference_wall）',
    })
    expect(resOver.ok).toBe(true)
    if (resOver.ok) {
      expect(resOver.truncated).toBeGreaterThan(0)
      const overText = String(insertText.mock.calls[0]?.[0] ?? '')
      expect(new TextEncoder().encode(overText).byteLength).toBeLessThanOrEqual(32_768)
      expect(overText).toContain('more omitted')
      expect(parseAgentRefUris(overText).length).toBe(resOver.count)
    }
    expect(submit).not.toHaveBeenCalled()
  })

  it('triggers batch_estimate via SpatialSelectionBar -> openGeneration({ anchors }) without calling job.approve', async () => {
    const t = createFallbackTranslator('zh')
    const rpcCalls: string[] = []
    const rpc: MuweaveRpcClient = createMuweaveRpcClient(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { action: string }
      rpcCalls.push(body.action)
      return Response.json({ ok: true, generation: 1, data: {} })
    })
    const items: SpatialCanvasItem[] = [
      { id: 'shot:s1', title: 'S1', aspectRatio: 0.75, agentRef: makeRef(1), data: { shotRef: 's1' } },
      { id: 'shot:s2', title: 'S2', aspectRatio: 0.75, agentRef: makeRef(2), data: { shotRef: 's2' } },
    ]
    const onBatchEstimate = vi.fn((ids: readonly string[]) => {
      openGeneration({
        capabilityId: 'eikona.image.generate',
        anchors: ids.map((id) => ({ shotRef: id.replace(/^shot:/, '') })),
      })
    })
    render(
      <SpatialCanvas
        items={items}
        rpc={rpc}
        t={t}
        storageKey="test.lasso.batch.v1"
        mode="infinite"
        onModeChange={() => undefined}
        selectedIds={new Set(['shot:s1', 'shot:s2'])}
        onSelectionChange={() => undefined}
        engine={radialLayoutEngine}
        onBatchEstimate={onBatchEstimate}
      />,
    )

    const batchBtn = document.querySelector('[data-spatial-action="batch-estimate"]') as HTMLButtonElement
    expect(batchBtn).not.toBeNull()
    fireEvent.click(batchBtn)
    expect(onBatchEstimate).toHaveBeenCalledWith(['shot:s1', 'shot:s2'])
    expect(getGenerationSnapshot().open).toBe(true)
    expect(getGenerationSnapshot().request?.anchors).toEqual([{ shotRef: 's1' }, { shotRef: 's2' }])
    expect(rpcCalls).not.toContain('job.approve')
  })

  it('routes RefCapsuleCard canvas refs and flies to focused nodes in both conversation surface and theater', async () => {
    const openView = vi.fn()
    render(
      <RefCapsuleCard
        phase="result"
        toolName="muweave_ref_resolve"
        callId="call_canvas_1"
        openView={openView}
        block={{
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                resolved: [
                  {
                    elementId: 'shot_el_1',
                    title: '镜头 01',
                    domain: 'canvas',
                    uri: 'muweave://element/shot_el_1?shot=shot:01',
                  },
                ],
              }),
            },
          ],
        }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: '定位' }))
    expect(openView).toHaveBeenCalledWith('muweave-canvas', 'muweave://element/shot_el_1?shot=shot:01')

    const rpc = createMuweaveRpcClient(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { action: string; payload?: Record<string, unknown> }
      if (body.action === 'bundle.elements.list' && body.payload?.kind === 'drama.storyboard_table') {
        return Response.json({
          ok: true,
          generation: 1,
          data: {
            revision: 1,
            elements: [
              { elementId: 'sb1', domain: 'drama', kind: 'drama.storyboard_table', sourceOwner: 'scaena', sourceRef: 'ep01', title: 'EP01', status: 'ready', stale: false, digest: 'sha256:sb1', updatedAt: '2026-11-30T00:00:00Z' },
            ],
          },
        })
      }
      if (body.action === 'bundle.element.get' && body.payload?.elementId === 'sb1') {
        return Response.json({
          ok: true,
          generation: 1,
          data: {
            element: {
              elementId: 'sb1',
              kind: 'drama.storyboard_table',
              sourceRef: 'ep01',
              payload: { rows: [{ episodeRef: 'ep01', sceneRef: 'scene:01', shotRef: 'shot:01', order: 1, cells: { description: '街口' } }] },
            },
          },
        })
      }
      if (body.action === 'canvas.board.get') {
        return Response.json({
          ok: true,
          generation: 1,
          data: { board: { schema: 'muweave.canvas-board.v1', workspaceId: 'ws', nodes: [], edges: [], revision: '1', updatedAt: '2026-11-30T00:00:00Z' } },
        })
      }
      return Response.json({ ok: true, generation: 1, data: {} })
    })

    const clearResolvedFocus = vi.fn()
    const convSurface: MuweaveSurface = {
      kind: 'conversation',
      sessionId: 's1',
      viewId: 'muweave-canvas',
      navigate: vi.fn(),
      stageRefs: vi.fn<MuweaveSurface['stageRefs']>(() => ({ ok: true as const, channel: 'composer' as const, count: 0, truncated: 0 })),
      request: null,
      completeRequest: vi.fn(),
      resolvedFocus: { elementId: 'shot_el_1', subRef: 'shot:01', segment: 'flow' },
      clearResolvedFocus,
    }

    render(
      <MuweaveSurfaceProvider value={convSurface}>
        <CanvasMainPage rpc={rpc} t={(k) => k} coreT={createFallbackTranslator('zh')} />
      </MuweaveSurfaceProvider>,
    )

    await waitFor(() => {
      expect(clearResolvedFocus).toHaveBeenCalled()
      expect(document.querySelector('[data-muweave-canvas-flow="true"]')).not.toBeNull()
      expect(document.querySelector('[data-spatial-card-id="shot:shot:01"][data-selected="true"]')).not.toBeNull()
    })

    // Theater pendingFocusRef jump selects the card too
    act(() => {
      publishPendingFocusRef({ roomId: 'muweave-canvas', elementId: 'shot:shot:01', subRef: 'shot:01' })
    })
    await waitFor(() => {
      expect(document.querySelector('[data-spatial-card-id="shot:shot:01"][data-selected="true"]')).not.toBeNull()
    })
  })

  it('safely feature-detects uiConversation.userText via ctx.inject and stays no-op when absent on rc.2', () => {
    const rpc = createMuweaveRpcClient(async () => Response.json({ ok: true, generation: 1, data: {} }))
    const makeCtx = (withUserText: boolean) => {
      const registerUserText = vi.fn(() => () => undefined)
      const effects: Array<() => unknown> = []
      const ctx: DshClientContextLike = {
        effect(fn) {
          effects.push(fn)
        },
        inject(deps, cb) {
          if (deps.includes('uiConversation') && withUserText) {
            cb({
              ...ctx,
              uiConversation: { userText: { register: registerUserText } },
            })
          }
        },
        slots: {
          inject: () => () => undefined,
          register: () => () => undefined,
        },
        locale: {
          register: () => () => undefined,
          bind: () => (k: string) => k,
        },
      }
      return { ctx, effects, registerUserText }
    }

    const withoutSvc = makeCtx(false)
    expect(() =>
      registerMuweaveCreatorPlugin(withoutSvc.ctx, {
        pluginNamespace: 'testNsNoSvc',
        dictionaries: { zh: { a: 'a' }, en: { a: 'a' } },
        pane: { pluginId: 'muweave-test', panelId: 'muweave-test', order: 49, title: () => 't', icon: () => null },
        MainComponent: CanvasMainPage as never,
        CompanionComponent: CanvasCompanionPane as never,
        rpc,
      }),
    ).not.toThrow()
    expect(withoutSvc.registerUserText).not.toHaveBeenCalled()

    const withSvc = makeCtx(true)
    expect(() => applyCanvas(withSvc.ctx)).not.toThrow()
    for (const fx of withSvc.effects) fx()
    expect(withSvc.registerUserText).toHaveBeenCalledTimes(1)
  })
})
