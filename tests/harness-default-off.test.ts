import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  atomicWriteJson,
  buildElement,
  ingestElementsIntoBundle,
  initBundle,
  muweaveRoot,
  putCasBlob,
  readBundleIndexFromDisk,
  readBundleManifestFromDisk,
  readCasBlobVerified,
  runMuweaveBundleCli,
  syncBundle,
  validateBundleOnDisk,
} from '@yeisme/muweave-bundle'
import { CreatorHostService, createMuweaveMcpServer } from '@yeisme/dsh-muweave-core'
import { createMuweaveElementAtSource, getFloatingAgentSnapshot, publishKnownElementsForTriggers } from '@yeisme/dsh-muweave-core/client'
import { apply as applyWorkbench } from '../packages/dsh-muweave-workbench/src/index'

const upstreamPayloads = {
  dshArtifacts: [{ artifactId: 'fixture', toolName: 'fixture_tool', title: 'Tool result', status: 'completed', summary: {} }],
}

let workspaceDir: string

beforeEach(async () => {
  workspaceDir = await mkdtemp(path.join(tmpdir(), 'muweave-harness-'))
  await mkdir(path.join(workspaceDir, '.pi', 'goals'), { recursive: true })
  await writeFile(path.join(workspaceDir, '.pi', 'goals', 'fixture.md'), '# Fixture goal\n- [ ] Confirm stage readiness\n')
})

afterEach(async () => {
  vi.restoreAllMocks()
  await rm(workspaceDir, { recursive: true, force: true })
})

async function cliSync(...flags: string[]) {
  const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
  try {
    expect(await runMuweaveBundleCli(['sync', '--json', ...flags, workspaceDir])).toBe(0)
    expect(JSON.parse(String(stdout.mock.calls[0]?.[0]))).toMatchObject({ ok: true, command: 'muweave-bundle.sync' })
  } finally {
    stdout.mockRestore()
  }
  return readBundleIndexFromDisk(workspaceDir)
}

async function casFiles() {
  const dir = path.join(muweaveRoot(workspaceDir), 'cas', 'sha256')
  const entries = await readdir(dir, { recursive: true, withFileTypes: true })
  return entries.filter((entry) => entry.isFile()).map((entry) => entry.name).sort()
}

describe('harness ingestion', () => {
  it('defaults off for both Pi goals and supplied DSH artifacts', async () => {
    const index = await syncBundle({ workspaceDir, upstreamPayloads })
    expect(index.counts.byDomain.harness).toBe(0)
    expect(index.elements).toEqual([])
    expect(await readdir(path.join(muweaveRoot(workspaceDir), 'elements', 'harness'))).toEqual([])
    expect((await readBundleManifestFromDisk(workspaceDir)).bindings.piIncludeWorkspace).toBe(false)
  })

  it('uses a positional directory after boolean flags and ingests Pi only when opted in', async () => {
    const initial = await cliSync()
    expect(initial.counts.byDomain.harness).toBe(0)
    const included = await cliSync('--include-harness')
    expect(included.elements.map((element) => element.kind)).toEqual(['harness.pi_goal'])
    expect((await readBundleManifestFromDisk(workspaceDir)).bindings.piIncludeWorkspace).toBe(true)

    await writeFile(path.join(workspaceDir, '.pi', 'goals', 'new.md'), '# New goal\n')
    const next = await cliSync()
    expect(next.elements).toEqual(included.elements)
    expect((await readBundleManifestFromDisk(workspaceDir)).bindings.piIncludeWorkspace).toBe(false)
  })

  it('ignores the legacy manifest opt-in when no flag is supplied', async () => {
    const manifest = await initBundle(workspaceDir)
    await atomicWriteJson(path.join(muweaveRoot(workspaceDir), 'bundle.v1.json'), {
      ...manifest,
      bindings: { ...manifest.bindings, piIncludeWorkspace: true },
    })
    expect((await cliSync()).counts.byDomain.harness).toBe(0)
  })

  it('prunes harness rows, files, and owner states while preserving CAS blobs and other elements', async () => {
    const initial = await syncBundle({ workspaceDir, includeHarness: true, upstreamPayloads })
    expect(initial.elements.map((element) => element.kind)).toEqual(['harness.dsh_tool_artifact', 'harness.pi_goal'])
    expect(initial.ownerStates).toMatchObject({ pi: 'ready', dsh: 'ready' })
    const bytes = Buffer.from('fixture audio bytes')
    const media = await putCasBlob(workspaceDir, bytes, 'audio/wav', 'voice')
    await ingestElementsIntoBundle(workspaceDir, [buildElement({
      elementId: 'scene-fixture',
      domain: 'script',
      kind: 'script.scene_card',
      sourceOwner: 'auctra',
      sourceRef: 'scene:fixture',
      title: 'Fixture scene',
      status: 'ready',
      mediaBlobs: [media],
      payload: {},
    })])
    const casBefore = await casFiles()
    expect(casBefore).toHaveLength(1)

    const pruned = await cliSync('--prune-harness')
    expect(pruned.elements.map((element) => element.elementId)).toEqual(['scene-fixture'])
    expect(pruned.counts).toEqual({ total: 1, byDomain: { eikona: 0, script: 1, drama: 0, harness: 0 } })
    expect(pruned.ownerStates).not.toHaveProperty('pi')
    expect(pruned.ownerStates).not.toHaveProperty('dsh')
    await expect(readdir(path.join(muweaveRoot(workspaceDir), 'elements', 'harness'))).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await casFiles()).toEqual(casBefore)
    expect(await readCasBlobVerified(workspaceDir, media.blobDigest)).toEqual(bytes)
    expect(await validateBundleOnDisk(workspaceDir)).toMatchObject({ ok: true, verifiedCasBlobs: 1 })
    expect((await cliSync()).ownerStates).toEqual(pruned.ownerStates)
  })

  it('requires an explicit opt-in to list historical harness elements via RPC', async () => {
    const service = new CreatorHostService({ defaultWorkspaceDir: workspaceDir, pluginDataDir: path.join(workspaceDir, 'plugin-data') })
    const server = createMuweaveMcpServer({ host: service })
    async function callTool(name: string, args: Record<string, unknown>) {
      const response = await server.handleJsonRpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
      expect(response?.error).toBeUndefined()
      const result = response?.result as { content: Array<{ text: string }>; isError?: boolean }
      expect(result.isError).toBeUndefined()
      return JSON.parse(result.content[0]!.text)
    }
    try {
      expect(await callTool('muweave_bundle_sync', { includeHarness: true })).toMatchObject({ index: { counts: { byDomain: { harness: 1 } } } })
      expect(await service.handleRpcAction('bundle.elements.list', { domain: 'harness' })).toMatchObject({
        ok: true, data: { elements: [] },
      })
      expect(await service.handleRpcAction('bundle.elements.list', { domain: 'harness', includeHarness: true })).toMatchObject({
        ok: true, data: { elements: [{ kind: 'harness.pi_goal' }] },
      })
      expect(await callTool('muweave_elements_list', { domain: 'harness' })).toMatchObject({ elements: [{ kind: 'harness.pi_goal' }] })
    } finally {
      service.dispose()
    }
  })

  it('excludes historical harness elements from @ suggestions even when cached from a sync receipt', async () => {
    const index = await syncBundle({ workspaceDir, includeHarness: true })
    const previous = getFloatingAgentSnapshot().knownElements
    try {
      publishKnownElementsForTriggers(index.elements)
      const source = createMuweaveElementAtSource()
      expect(await source.candidates({ sessionId: 'fixture' }, { query: 'domain:harness', signal: new AbortController().signal })).toEqual([])
    } finally {
      publishKnownElementsForTriggers(previous)
    }
  })

  it('does not write the bundle when invoking the registered overview tool', async () => {
    const index = await syncBundle({ workspaceDir, includeHarness: true, upstreamPayloads })
    const root = muweaveRoot(workspaceDir)
    const files = ['index.v1.json', 'bundle.v1.json', 'events/sync.jsonl']
    const before = await Promise.all(files.map((file) => readFile(path.join(root, file))))
    const priorBus = globalThis.__YEISME_MUWEAVE_DSH_HOST_BUS__
    const register = vi.fn((_def: Record<string, unknown>) => () => undefined)
    try {
      globalThis.__YEISME_MUWEAVE_DSH_HOST_BUS__ = undefined
      applyWorkbench({
        effect: () => undefined,
        inject: (deps, use) => {
          if (deps.includes('tools')) use({ tools: { register } })
        },
      }, { defaultWorkspaceDir: workspaceDir, pluginDataDir: path.join(workspaceDir, 'plugin-data') })
      const tool = register.mock.calls[0]?.[0] as { name: string; execute(args: object): Promise<unknown> }
      expect(tool.name).toBe('muweave_bundle_overview')
      expect(await tool.execute({})).toEqual({ projectId: index.projectId, revision: index.revision, totalElements: 0, titles: [] })
      expect(await Promise.all(files.map((file) => readFile(path.join(root, file))))).toEqual(before)
    } finally {
      globalThis.__YEISME_MUWEAVE_DSH_HOST_BUS__?.service.dispose()
      globalThis.__YEISME_MUWEAVE_DSH_HOST_BUS__ = priorBus
    }
  })
})
