import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  GO_KERNEL_MCP_TOOL_NAMES,
  GoMcpStdioBridge,
  MCP_TOOLS,
} from '@yeisme/dsh-muweave-core'
import { containsHostPath, findPlaintextCredential } from '@yeisme/muweave-bundle'

const bridges: GoMcpStdioBridge[] = []
const tempDirs: string[] = []

afterEach(async () => {
  while (bridges.length) bridges.pop()?.dispose()
  while (tempDirs.length) {
    const dir = tempDirs.pop()!
    await rm(dir, { recursive: true, force: true })
  }
})

const goBin = process.env.MUWEAVE_BIN?.trim() || path.join(homedir(), '.yeisme', 'bin', 'muweave')
const hasLiveGoBin = existsSync(goBin)

describe('GoMcpStdioBridge: live 11-tool parity, allowlist, path fence & redaction', () => {
  it('verifies zero naming collision between GO_KERNEL_MCP_TOOL_NAMES and TS MCP_TOOLS', () => {
    const tsNames = new Set(MCP_TOOLS.map((t) => t.name))
    expect(GO_KERNEL_MCP_TOOL_NAMES).toHaveLength(11)
    for (const name of GO_KERNEL_MCP_TOOL_NAMES) {
      expect(tsNames.has(name)).toBe(false)
      expect(/approve/i.test(name)).toBe(false)
    }
  })

  it('rejects unallowlisted tools, credential-bearing args, and paths outside workspace roots', async () => {
    const ws = await mkdtemp(path.join(tmpdir(), 'mw-mcp-fence-'))
    tempDirs.push(ws)
    const bridge = new GoMcpStdioBridge({ binPath: '/nonexistent/muweave' })
    bridges.push(bridge)

    const unallowlisted = await bridge.callTool('muweave_approve_spend', {}, {
      allowedRoots: [ws],
      resolveWorkspaceDir: () => ws,
    })
    expect(unallowlisted).toMatchObject({ ok: false, code: 'muweave/tool_not_allowlisted' })

    const credBlocked = await bridge.callTool('muweave_intake_m2', { script: 'Bearer sk-secret1234567890' }, {
      allowedRoots: [ws],
      resolveWorkspaceDir: () => ws,
    })
    expect(credBlocked).toMatchObject({ ok: false, code: 'muweave/plaintext_credential_rejected' })

    const escapedPath = await bridge.callTool('muweave_project_status', { project_dir: '/etc/passwd' }, {
      allowedRoots: [ws],
      resolveWorkspaceDir: () => ws,
    })
    expect(escapedPath).toMatchObject({ ok: false, code: 'muweave/path_outside_workspace' })
  })

  it.skipIf(!hasLiveGoBin)('matches live ~/.yeisme/bin/muweave mcp --stage all 11 tools and executes sanitized operators_list', async () => {
    const ws = await mkdtemp(path.join(tmpdir(), 'mw-mcp-live-'))
    tempDirs.push(ws)
    const bridge = new GoMcpStdioBridge({ binPath: goBin })
    bridges.push(bridge)

    const listed = await bridge.listTools()
    expect(listed.ok).toBe(true)
    if (!listed.ok) return
    const liveNames = listed.tools.map((t) => t.name).sort()
    expect(liveNames).toEqual([...GO_KERNEL_MCP_TOOL_NAMES].sort())

    const ops = await bridge.callTool('muweave_operators_list', {}, {
      allowedRoots: [ws],
      resolveWorkspaceDir: () => ws,
    })
    expect(ops.ok).toBe(true)
    if (!ops.ok) return
    expect(ops.isError).toBe(false)
    expect(containsHostPath(ops.rawText)).toBe(false)
    expect(findPlaintextCredential(ops.rawText)).toBeUndefined()
  })
})
