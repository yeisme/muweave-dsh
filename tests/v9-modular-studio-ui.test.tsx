import type { ComponentType } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  ModuleManagerPage,
  createFallbackTranslator,
  createMuweaveRpcClient,
  getModuleLayoutState,
  resetModuleLayout,
  type MuweaveRpcClient,
} from '@yeisme/dsh-muweave-core/client'
import { getTheaterRooms, registerTheaterRoom } from '../packages/dsh-muweave-core/src/client/theater/registry'
import { getFloatingAgentSnapshot } from '../packages/dsh-muweave-core/src/client/floating-agent'
import { CanvasMainPage } from '../packages/dsh-muweave-canvas/src/client'
import { AssetsMainPage, apply as applyAssets } from '../packages/dsh-muweave-assets/src/client'
import { apply as applyCanvas } from '../packages/dsh-muweave-canvas/src/client'
import { apply as applyWorkbench } from '../packages/dsh-muweave-workbench/src/client'
import { apply as applyDrama } from '../packages/dsh-muweave-drama/src/client'

afterEach(() => {
  cleanup()
  resetModuleLayout()
})

interface RpcLog {
  action: string
  payload: Record<string, unknown>
}

describe('MuWeave DSH v9 Modular Studio UI (Module Manager, Canvas, Assets)', () => {
  it('supports ModuleManagerPage presets, pin/unpin, reorder, and reset', async () => {
    const unsubs = [
      registerTheaterRoom({ id: 'muweave-workbench', order: 41, group: 'core', title: () => '总览', description: () => '总览', domains: [], icon: () => null, Main: () => null, Companion: () => null }),
      registerTheaterRoom({ id: 'muweave-drama', order: 44, group: 'core', title: () => '分镜', description: () => '分镜', domains: ['drama'], icon: () => null, Main: () => null, Companion: () => null }),
      registerTheaterRoom({ id: 'muweave-canvas', order: 42, group: 'core', title: () => '画布', description: () => '画布', domains: [], icon: () => null, Main: () => null, Companion: () => null }),
      registerTheaterRoom({ id: 'muweave-kit', order: 45, group: 'ops', title: () => '工具箱', description: () => '工具箱', domains: [], icon: () => null, Main: () => null, Companion: () => null }),
    ]
    try {
      const rpc = createMuweaveRpcClient(async () => Response.json({ ok: true, generation: 1, data: {} }))
      render(<ModuleManagerPage rpc={rpc} t={createFallbackTranslator('zh')} rooms={getTheaterRooms()} />)

      expect(document.querySelector('[data-muweave-module-manager="true"]')).not.toBeNull()

      // Switch preset to full_studio
      fireEvent.click(document.querySelector('[data-module-preset="full_studio"]')!)
      expect(getModuleLayoutState().preset).toBe('full_studio')

      // Unpin muweave-canvas
      const pinBtn = document.querySelector('[data-module-pin="muweave-canvas"]') as HTMLButtonElement | null
      expect(pinBtn).not.toBeNull()
      fireEvent.click(pinBtn!)
      expect(getModuleLayoutState().pinnedRoomIds).not.toContain('muweave-canvas')

      fireEvent.click(document.querySelector('[data-module-up="muweave-kit"]')!)
      const { orderIds } = getModuleLayoutState()
      expect(orderIds.indexOf('muweave-kit')).toBe(orderIds.indexOf('muweave-drama') - 1)

      // Reset to default
      fireEvent.click(document.querySelector('[data-module-reset="true"]')!)
      expect(getModuleLayoutState().preset).toBe('default')
    } finally {
      for (const u of unsubs) u()
    }
  })

  it('supports Canvas auto-layout, adding a note, saving board, and Mermaid outline export', async () => {
    const calls: RpcLog[] = []
    const rpc: MuweaveRpcClient = createMuweaveRpcClient(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { action: string; payload?: Record<string, unknown> }
      calls.push({ action: body.action, payload: body.payload ?? {} })

      if (body.action === 'bundle.elements.list') {
        return Response.json({
          ok: true,
          generation: 1,
          data: {
            elements: [
              {
                elementId: 'el_sc_01',
                domain: 'script',
                kind: 'script.scene_card',
                sourceOwner: 'auctra',
                sourceRef: 'scene:ep01:s01',
                title: '雨夜街口',
                status: 'ready',
                stale: false,
                digest: 'sha256:sc01',
                updatedAt: '2026-11-28T00:00:00Z',
              },
            ],
          },
        })
      }
      if (body.action === 'canvas.board.get') {
        return Response.json({
          ok: true,
          generation: 1,
          data: { board: { schema: 'muweave.canvas-board.v1', workspaceId: 'ws', nodes: [], edges: [], revision: '1', updatedAt: '2026-11-28T00:00:00Z' } },
        })
      }
      if (body.action === 'canvas.board.save') {
        return Response.json({
          ok: true,
          generation: 2,
          data: { board: { ...(body.payload ?? {}), revision: '2', updatedAt: '2026-11-28T00:00:00Z' } },
        })
      }
      return Response.json({ ok: true, generation: 1, data: {} })
    })

    render(<CanvasMainPage rpc={rpc} t={(k) => k} coreT={createFallbackTranslator('zh')} />)

    fireEvent.click(screen.getByRole('tab', { name: 'flowRoomTitle' }))
    await waitFor(() => {
      expect(document.querySelector('[data-canvas-board="true"]')).not.toBeNull()
    })

    fireEvent.click(document.querySelector('[data-canvas-add-note="true"]')!)
    const noteArea = document.querySelector('[data-canvas-note-editor="true"] textarea') as HTMLTextAreaElement
    expect(noteArea).not.toBeNull()
    fireEvent.change(noteArea, { target: { value: '分镜备注测试' } })
    await act(async () => {
      fireEvent.submit(document.querySelector('[data-canvas-note-editor="true"]')!)
    })
    await act(async () => {
      fireEvent.click(document.querySelector('[data-canvas-save="true"]')!)
    })
    await waitFor(() => {
      expect(calls.some((c) => c.action === 'canvas.board.save')).toBe(true)
    })

    fireEvent.click(document.querySelector('[data-canvas-outline-toggle="true"]')!)
    const mermaidBtn = await waitFor(() => {
      const btn = document.querySelector('[data-canvas-mermaid="true"]') as HTMLButtonElement | null
      expect(btn).not.toBeNull()
      return btn!
    })
    fireEvent.click(mermaidBtn)
    await waitFor(() => {
      expect(document.querySelector('[data-canvas-mermaid-output="true"]')?.textContent).toContain('flowchart')
    })
  })

  it('supports Asset Vault catalog filtering, bind-to-shot, @ staging, and bidirectional usage matrix', async () => {
    const calls: RpcLog[] = []
    const rpc: MuweaveRpcClient = createMuweaveRpcClient(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { action: string; payload?: Record<string, unknown> }
      calls.push({ action: body.action, payload: body.payload ?? {} })

      if (body.action === 'bundle.elements.list') {
        return Response.json({
          ok: true,
          generation: 1,
          data: {
            elements: [
              {
                elementId: 'el_char_linwu',
                domain: 'eikona',
                kind: 'eikona.character_master',
                sourceOwner: 'eikona',
                sourceRef: 'char:linwu',
                title: '林雾定妆母版',
                status: 'ready',
                stale: false,
                digest: 'sha256:char1',
                updatedAt: '2026-11-28T00:00:00Z',
              },
              {
                elementId: 'el_sb_vault',
                domain: 'drama',
                kind: 'drama.storyboard_table',
                sourceOwner: 'scaena',
                sourceRef: 'breakdown:ep01',
                title: '第 1 集分镜',
                status: 'ready',
                stale: false,
                digest: 'sha256:sbv',
                updatedAt: '2026-11-28T00:00:00Z',
              },
            ],
          },
        })
      }
      if (body.action === 'bundle.element.get') {
        return Response.json({
          ok: true,
          generation: 1,
          data: {
            element: {
              elementId: 'el_sb_vault',
              payload: {
                rows: [{ shotRef: 'shot:ep01:s01:01', sceneRef: 'scene:ep01:s01', order: 1, plannedDurationMicros: 3_000_000, linkedMedia: [] }],
              },
            },
          },
        })
      }
      if (body.action === 'project.bible.get') {
        return Response.json({
          ok: true,
          generation: 1,
          data: { bible: { characterAnchors: [{ name: '陆沉', wardrobe: '黑大衣', immutableTraits: '怀表' }] } },
        })
      }
      if (body.action === 'eikona.asset.bind') {
        return Response.json({ ok: true, generation: 2, data: { bound: true } })
      }
      return Response.json({ ok: true, generation: 1, data: {} })
    })

    render(<AssetsMainPage rpc={rpc} t={(k) => k} coreT={createFallbackTranslator('zh')} />)

    await waitFor(() => {
      expect(document.querySelector('[data-assets-catalog="true"]')).not.toBeNull()
      expect(document.querySelector('[data-asset-card="el_char_linwu"]')).not.toBeNull()
    })

    fireEvent.click(document.querySelector('[data-assets-cat="character"]')!)
    expect(document.querySelector('[data-asset-card="el_char_linwu"]')).not.toBeNull()

    expect(document.querySelector('[data-asset-bind-btn="el_char_linwu"]')).toBeNull()

    fireEvent.click(document.querySelector('[data-asset-stage-btn="el_char_linwu"]')!)
    expect(getFloatingAgentSnapshot().staged.some((s) => s.ref === 'el_char_linwu')).toBe(true)

    // Switch to Usage Matrix tab
    fireEvent.click(screen.getByRole('tab', { name: 'tabUsage' }))
    await waitFor(() => {
      expect(document.querySelector('[data-assets-usage="true"]')).not.toBeNull()
      expect(document.querySelector('[data-asset-unused="true"]')).not.toBeNull()
      expect(document.querySelector('[data-shot-missing="true"]')).not.toBeNull()
    })
  })

  it('registers Canvas and Assets directly as native conversation.view header tabs', () => {
    const viewRegs: Array<{ id: string; label: string; Component: ComponentType<any> }> = []
    const dicts = new Map<string, Record<string, string>>()
    const ctx = {
      effect(fn: () => void | (() => void)) {
        fn()
      },
      locale: {
        register(ns: string, d: { zh: Record<string, string> }) {
          dicts.set(ns, d.zh)
          return () => dicts.delete(ns)
        },
        bind: (ns: string) => (k: string) => dicts.get(ns)?.[k] ?? k,
      },
      slots: {
        inject(_key: string, cb: () => void) {
          return cb()
        },
        register(opts: Record<string, any>, comp: ComponentType<any>) {
          if (opts.name === 'conversation.view') {
            viewRegs.push({ id: opts.id, label: opts.label(), Component: comp })
          }
          return () => undefined
        },
      },
    }

    applyWorkbench(ctx as any)
    applyCanvas(ctx as any)
    applyAssets(ctx as any)
    applyDrama(ctx as any)

    expect(viewRegs.map((v) => [v.id, v.label])).toEqual([
      ['muweave-workbench', '做剧总览'],
      ['muweave-canvas', '创作画布'],
      ['muweave-assets', '资产库'],
      ['muweave-drama', '剧本与分镜'],
    ])

    // Render first conversation.view studio component directly
    const CanvasView = viewRegs.find((v) => v.id === 'muweave-canvas')!.Component
    render(<CanvasView muweaveSessionId="sess_test" />)
    expect(document.querySelector('[data-muweave-session-studio="muweave-canvas"]')).not.toBeNull()
  })
})
