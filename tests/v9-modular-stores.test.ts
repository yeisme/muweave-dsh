import { describe, expect, it } from 'vitest'
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { containsHostPath, findPlaintextCredential } from '@yeisme/muweave-bundle/consumer'
import {
  CanvasBoardInputError,
  CanvasBoardStore,
  CreatorHostService,
  createMuweaveMcpServer,
  exportCanvasMermaid,
  runMuweaveCli,
  seedDemoWorkspace,
  WorkspaceTabsInputError,
  WorkspaceTabsStore,
} from '@yeisme/dsh-muweave-core'

async function execCli(argv: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  let stdout = ''
  let stderr = ''
  const code = await runMuweaveCli(argv, {
    stdout: (s) => { stdout += s },
    stderr: (s) => { stderr += s },
  })
  return { code, stdout, stderr }
}

describe('v9 Modular Studio Stores, CLI & MCP', () => {
  it('WorkspaceTabsStore & CanvasBoardStore enforce optimistic locks, 0600 writes, corrupt backups, and Mermaid export', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'muweave-v9-stores-'))
    try {
      // 1. WorkspaceTabsStore
      const tabs = new WorkspaceTabsStore(dir)
      const t1 = tabs.save('ws_1', { presetId: 'director', expectedRevision: '0' })
      expect(t1.revision).toBe('1')
      expect(t1.pinnedRoomIds).toEqual(['muweave-workbench', 'muweave-drama', 'muweave-canvas', 'muweave-assets'])
      expect((await stat(path.join(dir, 'workspace-tabs.v1.json'))).mode & 0o777).toBe(0o600)

      expect(() => tabs.save('ws_1', { presetId: 'writer', expectedRevision: '0' })).toThrowError(WorkspaceTabsInputError)
      await writeFile(path.join(dir, 'workspace-tabs.v1.json'), '{bad', 'utf8')
      const tabsRecovered = new WorkspaceTabsStore(dir)
      expect(tabsRecovered.corruptFile).toContain('workspace-tabs.v1.corrupt-')

      // 2. CanvasBoardStore + exportCanvasMermaid
      const canvas = new CanvasBoardStore(dir)
      const b1 = canvas.save('ws_1', {
        nodes: [
          { id: 'n1', kind: 'character', title: '林深', x: 100, y: 120 },
          { id: 'n2', kind: 'scene', title: '钟表铺', x: 320, y: 120 },
        ],
        edges: [{ id: 'e1', from: 'n1', to: 'n2', label: '前往', kind: 'flow' }],
        expectedRevision: '0',
      })
      expect(b1.revision).toBe('1')
      expect((await stat(path.join(dir, 'canvas-board.v1.json'))).mode & 0o777).toBe(0o600)
      expect(() => canvas.save('ws_1', { nodes: [], expectedRevision: '0' })).toThrowError(CanvasBoardInputError)

      const mermaid = exportCanvasMermaid(b1)
      expect(mermaid).toContain('flowchart LR')
      expect(mermaid).toContain('n_n1["[character] 林深"]')
      expect(mermaid).toContain('n_n1 -->|"前往"| n_n2')
      expect(containsHostPath(mermaid)).toBe(false)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('wires tabs and canvas through CLI commands and MCP tools', async () => {
    const ws = await mkdtemp(path.join(tmpdir(), 'muweave-v9-rpc-'))
    const dataDir = path.join(ws, 'plugin-data')
    const baseFlags = ['--workspace', ws, '--data-dir', dataDir]
    try {
      await seedDemoWorkspace(ws, { pluginDataDir: dataDir })
      const svc = new CreatorHostService({ defaultWorkspaceDir: ws, pluginDataDir: dataDir })

      const tabsPreset = await execCli(['tabs', 'preset', 'director', ...baseFlags, '--json'])
      expect(tabsPreset.code).toBe(0)
      expect(JSON.parse(tabsPreset.stdout).config.presetId).toBe('director')

      const canvasMermaid = await execCli(['canvas', 'export-mermaid', ...baseFlags, '--json'])
      expect(canvasMermaid.code).toBe(0)
      expect(JSON.parse(canvasMermaid.stdout).mermaid).toContain('flowchart LR')

      const mcp = createMuweaveMcpServer({ host: svc })
      for (const toolName of ['muweave_workspace_tabs', 'muweave_canvas_board']) {
        const res = await mcp.handleJsonRpc({
          jsonrpc: '2.0',
          id: toolName,
          method: 'tools/call',
          params: { name: toolName, arguments: { action: 'get' } },
        })
        const txt = (res?.result as { content: Array<{ text: string }> }).content[0]!.text
        expect(containsHostPath(txt)).toBe(false)
        expect(findPlaintextCredential(txt)).toBeUndefined()
      }
      svc.dispose()
    } finally {
      await rm(ws, { recursive: true, force: true })
    }
  })
})
