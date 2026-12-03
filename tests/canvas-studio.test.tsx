import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import {
  closeGeneration,
  createFallbackTranslator,
  createMuweaveRpcClient,
  notifyShotMediaChanged,
  openGeneration,
  type CanvasBoardV1,
  type MuweaveRpcClient,
} from '@yeisme/dsh-muweave-core/client'
import { exportCanvasMermaid } from '@yeisme/dsh-muweave-core/client/spatial'
import { exportCanvasMermaid as exportCanvasMermaidFromStore } from '../packages/dsh-muweave-core/src/canvas-board-store'
import { CanvasMainPage } from '../packages/dsh-muweave-canvas/src/client'
import { deriveReferenceWall, deriveStoryFlow } from '../packages/dsh-muweave-canvas/src/story-flow'

afterEach(() => {
  cleanup()
  closeGeneration()
})

function makeRpc(options: { board?: CanvasBoardV1; saveConflict?: boolean } = {}) {
  const calls: Array<{ action: string; payload: Record<string, unknown> }> = []
  let savedBoard: CanvasBoardV1 = options.board ?? {
    schema: 'muweave.canvas-board.v1',
    workspaceId: 'ws',
    nodes: [
      { id: 'scene:scene:01', kind: 'scene', title: '雨夜场', x: 88, y: 120, width: 220, height: 293 },
    ],
    edges: [
      { id: 'edge_board_1', from: 'scene:scene:01', to: 'shot:shot:01', kind: 'flow', label: 'lead' },
    ],
    viewport: { x: 0, y: 0, zoom: 1 },
    revision: '5',
    updatedAt: '2026-11-30T00:00:00Z',
  }

  const rpc: MuweaveRpcClient = createMuweaveRpcClient(async (_url, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as { action: string; payload?: Record<string, unknown> }
    calls.push({ action: body.action, payload: body.payload ?? {} })

    if (body.action === 'canvas.board.get') {
      return Response.json({ ok: true, generation: 1, data: { board: savedBoard } })
    }
    if (body.action === 'canvas.board.save') {
      if (options.saveConflict) {
        return Response.json({
          ok: false,
          generation: 2,
          error: { code: 'muweave/canvas_revision_conflict', message: 'conflict' },
        })
      }
      savedBoard = {
        ...savedBoard,
        nodes: (body.payload?.nodes as CanvasBoardV1['nodes']) ?? savedBoard.nodes,
        edges: (body.payload?.edges as CanvasBoardV1['edges']) ?? savedBoard.edges,
        revision: '6',
        updatedAt: '2026-11-30T00:01:00Z',
      }
      return Response.json({ ok: true, generation: 2, data: { board: savedBoard } })
    }
    if (body.action === 'bundle.elements.list') {
      const kind = body.payload?.kind
      if (kind === 'script.scene_card') {
        return Response.json({
          ok: true,
          generation: 1,
          data: {
            revision: 1,
            elements: [
              { elementId: 'sc1', domain: 'script', kind: 'script.scene_card', sourceOwner: 'auctra', sourceRef: 'scene:01', sceneRef: 'scene:01', title: '雨夜场', status: 'ready', stale: false, digest: 'sha256:sc1', updatedAt: '2026-11-30T00:00:00Z' },
            ],
          },
        })
      }
      if (kind === 'drama.storyboard_table') {
        return Response.json({
          ok: true,
          generation: 1,
          data: {
            revision: 1,
            elements: [
              { elementId: 'sb1', domain: 'drama', kind: 'drama.storyboard_table', sourceOwner: 'scaena', sourceRef: 'ep01', episodeRef: 'ep01', title: 'EP01', status: 'ready', stale: false, digest: 'sha256:sb1', updatedAt: '2026-11-30T00:00:00Z' },
            ],
          },
        })
      }
      if (kind === 'eikona.master_binding') {
        return Response.json({
          ok: true,
          generation: 1,
          data: {
            revision: 1,
            elements: [
              {
                elementId: 'm1',
                domain: 'eikona',
                kind: 'eikona.master_binding',
                sourceOwner: 'eikona',
                sourceRef: 'char:linwu',
                title: '林雾',
                role: 'character',
                status: 'ready',
                stale: false,
                digest: 'sha256:m1',
                mediaBlobs: [{ blobDigest: 'sha256:m1', aspectRatio: 0.75, dominantTone: { l: 0.6, c: 0.14, h: 45 }, toneSource: 'owner' }],
                updatedAt: '2026-11-30T00:00:00Z',
              },
            ],
          },
        })
      }
      return Response.json({ ok: true, generation: 1, data: { revision: 1, elements: [] } })
    }
    if (body.action === 'bundle.element.get') {
      const id = body.payload?.elementId
      if (id === 'sc1') {
        return Response.json({ ok: true, generation: 1, data: { element: { elementId: 'sc1', kind: 'script.scene_card', sceneRef: 'scene:01', title: '雨夜场', payload: { goal: '找回怀表', obstacle: '雨夜', turn: '发现线索' } } } })
      }
      if (id === 'sb1') {
        return Response.json({
          ok: true,
          generation: 1,
          data: {
            element: {
              elementId: 'sb1',
              kind: 'drama.storyboard_table',
              sourceRef: 'ep01',
              payload: { rows: [{ episodeRef: 'ep01', sceneRef: 'scene:01', shotRef: 'shot:01', order: 1, cells: { description: '雨夜全景' } }] },
            },
          },
        })
      }
      return Response.json({ ok: true, generation: 1, data: { element: { elementId: id, payload: { assetRef: 'char:linwu' } } } })
    }
    if (body.action === 'bundle.sync') {
      return Response.json({ ok: true, generation: 2, data: { index: { revision: 2, elements: [], counts: { total: 0 } } } })
    }
    return Response.json({ ok: true, generation: 1, data: {} })
  })

  return { rpc, calls, getBoard: () => savedBoard }
}

describe('Canvas Studio dual-mode wall / flow (WO-3.2)', () => {
  it('switches between wall and flow modes and clusters reference wall nodes', async () => {
    const coreT = createFallbackTranslator('zh')
    const { rpc } = makeRpc()
    render(<CanvasMainPage rpc={rpc} t={(k) => k} coreT={coreT} />)

    await waitFor(() => {
      expect(document.querySelector('[data-canvas-mode="wall"]')).not.toBeNull()
    })
    const select = document.querySelector('[data-canvas-mode="wall"] select') as HTMLSelectElement
    fireEvent.change(select, { target: { value: 'hue' } })
    expect(select.value).toBe('hue')

    fireEvent.click(screen.getByRole('tab', { name: 'flowRoomTitle' }))
    await waitFor(() => {
      expect(document.querySelector('[data-muweave-canvas-flow="true"]')).not.toBeNull()
    })

    const wallRes = deriveReferenceWall({
      clusterBy: 'score',
      elements: [
        { elementId: 'e1', domain: 'eikona', kind: 'eikona.master_binding', sourceOwner: 'eikona', sourceRef: 'c1', title: 'Alpha', status: 'ready', stale: false, digest: 'sha256:1', updatedAt: '2026-11-30T00:00:00Z' },
        { elementId: 'e2', domain: 'eikona', kind: 'eikona.candidate_group', sourceOwner: 'eikona', sourceRef: 'c2', title: 'Beta', status: 'ready', stale: false, digest: 'sha256:2', updatedAt: '2026-11-30T00:00:00Z' },
      ],
    })
    expect(wallRes.clusters.order.length).toBe(2)
  })

  it('forwards expectedRevision on save and handles revision conflict', async () => {
    const coreT = createFallbackTranslator('zh')
    const okHarness = makeRpc()
    render(<CanvasMainPage rpc={okHarness.rpc} t={(k) => k} coreT={coreT} />)
    fireEvent.click(screen.getByRole('tab', { name: 'flowRoomTitle' }))
    await waitFor(() => expect(document.querySelector('[data-canvas-save="true"]')).not.toBeNull())
    await act(async () => {
      fireEvent.click(document.querySelector('[data-canvas-save="true"]')!)
    })
    const saveCall = okHarness.calls.find((c) => c.action === 'canvas.board.save')
    expect(saveCall?.payload.expectedRevision).toBe('5')

    cleanup()
    const conflictHarness = makeRpc({ saveConflict: true })
    render(<CanvasMainPage rpc={conflictHarness.rpc} t={(k) => k} coreT={coreT} />)
    fireEvent.click(screen.getByRole('tab', { name: 'flowRoomTitle' }))
    await waitFor(() => expect(document.querySelector('[data-canvas-save="true"]')).not.toBeNull())
    await act(async () => {
      fireEvent.click(document.querySelector('[data-canvas-save="true"]')!)
    })
    await waitFor(() => expect(document.body.textContent).toContain('conflict'))
  })

  it('validates <= 2 KiB note length and supports note nodes without agentRef', async () => {
    const coreT = createFallbackTranslator('zh')
    const { rpc, calls } = makeRpc()
    render(<CanvasMainPage rpc={rpc} t={(k) => k} coreT={coreT} />)
    fireEvent.click(screen.getByRole('tab', { name: 'flowRoomTitle' }))
    await waitFor(() => expect(document.querySelector('[data-canvas-add-note="true"]')).not.toBeNull())

    fireEvent.click(document.querySelector('[data-canvas-add-note="true"]')!)
    const form = document.querySelector('[data-canvas-note-editor="true"]') as HTMLFormElement
    const area = form.querySelector('textarea') as HTMLTextAreaElement

    fireEvent.change(area, { target: { value: 'a'.repeat(2049) } })
    fireEvent.submit(form)
    expect(calls.some((c) => c.action === 'canvas.board.save')).toBe(false)
    expect(document.body.textContent).toContain('noteTooLong')

    fireEvent.change(area, { target: { value: '合法便签' } })
    await act(async () => {
      fireEvent.submit(form)
    })
    await waitFor(() => expect(calls.some((c) => c.action === 'canvas.board.save')).toBe(true))
    const savedNodes = calls.find((c) => c.action === 'canvas.board.save')!.payload.nodes as CanvasBoardV1['nodes']
    const noteNode = savedNodes.find((n) => n.kind === 'note')
    expect(noteNode?.subtitle).toBe('合法便签')
  })

  it('preserves pinned coordinates across gap evaluation and exports Mermaid byte-for-byte with CLI store', async () => {
    const { rpc, getBoard } = makeRpc()
    const flow = deriveStoryFlow({ board: getBoard() })
    const pinnedScene = flow.nodes.find((n) => n.id === 'scene:scene:01')
    expect(pinnedScene?.pinned).toEqual({ x: 88, y: 120, width: 220, height: 293 })

    render(<CanvasMainPage rpc={rpc} t={(k) => k} coreT={createFallbackTranslator('zh')} />)
    fireEvent.click(screen.getByRole('tab', { name: 'flowRoomTitle' }))
    await waitFor(() => expect(document.querySelector('[data-canvas-outline-toggle="true"]')).not.toBeNull())
    fireEvent.click(document.querySelector('[data-canvas-outline-toggle="true"]')!)
    fireEvent.click(document.querySelector('[data-canvas-mermaid="true"]')!)
    const rendered = await waitFor(() => {
      const pre = document.querySelector('[data-canvas-mermaid-output="true"]')
      expect(pre).not.toBeNull()
      return pre!.textContent ?? ''
    })
    const expected = exportCanvasMermaidFromStore(getBoard())
    expect(rendered).toBe(expected)
    expect(exportCanvasMermaid(getBoard())).toBe(expected)
  })

  it('never calls bundle.sync automatically on mediaRevision change', async () => {
    const { rpc, calls } = makeRpc()
    render(<CanvasMainPage rpc={rpc} t={(k) => k} coreT={createFallbackTranslator('zh')} />)
    fireEvent.click(screen.getByRole('tab', { name: 'flowRoomTitle' }))
    await waitFor(() => expect(document.querySelector('[data-muweave-canvas-flow="true"]')).not.toBeNull())

    openGeneration()
    closeGeneration()
    act(notifyShotMediaChanged)
    await waitFor(() => expect(document.querySelector('[data-muweave-flow-sync-required="true"]')).not.toBeNull())
    expect(calls.filter((c) => c.action === 'bundle.sync')).toHaveLength(0)
  })
})
