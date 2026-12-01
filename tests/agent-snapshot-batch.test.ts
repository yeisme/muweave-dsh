import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  CHART_IDS,
  CreatorHostService,
  MUWEAVE_ERROR_CODES,
  MUWEAVE_PROTOCOL_REVISION,
  RPC_ACTIONS,
  classifyBatchError,
  seedDemoWorkspace,
  type AgentBatchQueryResultV1,
  type AgentSkillGuideResultV1,
  type AgentSnapshotResultV1,
  type SnapshotView,
} from '@yeisme/dsh-muweave-core'
import { CREATOR_CHINESE_SKILLS } from '@yeisme/dsh-muweave-core/client'

describe('Wave A2: agent.snapshot, agent.batch_query, agent.skill.guide', () => {
  it('produces deterministic compact semantic snapshots for all 5 views without mutating state or hijacking focus', async () => {
    const ws = await mkdtemp(path.join(tmpdir(), 'muweave-snapshot-'))
    const dataDir = path.join(ws, 'plugin-data')
    try {
      await seedDemoWorkspace(ws, { pluginDataDir: dataDir })
      const host = new CreatorHostService({ defaultWorkspaceDir: ws, pluginDataDir: dataDir })
      try {
        // Seed a canvas board so canvas view has nodes & edges
        const saveCanvas = await host.handleRpcAction('canvas.board.save', {
          nodes: [
            { id: 'node_char_1', kind: 'character', title: '林深', x: 10, y: 20, elementId: 'eikona-candidates-run_rain_watch_01' },
            { id: 'node_scene_1', kind: 'scene', title: '雨夜街口', x: 120, y: 40, elementId: 'script-scenecard-scene_01' },
          ],
          edges: [{ id: 'edge_1', from: 'node_char_1', to: 'node_scene_1', label: '出场', kind: 'flow' }],
        })
        expect(saveCanvas.ok).toBe(true)
        const genBefore = host.currentGeneration()

        const views: SnapshotView[] = ['production', 'canvas', 'assets', 'drama', 'charts']
        for (const view of views) {
          const r1 = await host.handleRpcAction('agent.snapshot', { view })
          const r2 = await host.handleRpcAction('agent.snapshot', { view })
          expect(r1.ok).toBe(true)
          expect(r2.ok).toBe(true)
          if (!r1.ok || !r2.ok) continue

          const d1 = r1.data as AgentSnapshotResultV1
          const d2 = r2.data as AgentSnapshotResultV1
          expect(d1.schema).toBe('muweave.agent-snapshot.v1')
          expect(d1.view).toBe(view)
          expect(d1.maxChars).toBe(4000)
          expect(d1.charCount).toBeLessThanOrEqual(4000)
          expect(d1.outline.length).toBe(d1.charCount)
          // Deterministic ref ordering across calls
          expect(d1.refs).toEqual(d2.refs)
          expect(Object.keys(d1.refs).length).toBeGreaterThan(0)
          expect(d1.refs['@1']).toBeDefined()
        }

        // Verify episodeRef filtering and maxChars truncation
        const truncRes = await host.handleRpcAction('agent.snapshot', {
          view: 'production',
          episodeRef: 'episode:01',
          maxChars: 240,
        })
        expect(truncRes.ok).toBe(true)
        if (truncRes.ok) {
          const data = truncRes.data as AgentSnapshotResultV1
          expect(data.episodeRef).toBe('episode:01')
          expect(data.truncated).toBe(true)
          expect(data.charCount).toBeLessThanOrEqual(240)
          expect(data.outline).toContain('[truncated]')
        }

        // Zero writes / zero generation bump on read-only snapshot calls
        expect(host.currentGeneration()).toBe(genBefore)
      } finally {
        host.dispose()
      }
    } finally {
      await rm(ws, { recursive: true, force: true })
    }
  })

  it('omits stableLocator whenever uniqueness cannot be guaranteed and never initializes unbound workspaces', async () => {
    const ws = await mkdtemp(path.join(tmpdir(), 'muweave-snapshot-uniq-'))
    const dataDir = path.join(ws, 'plugin-data')
    try {
      const host = new CreatorHostService({ defaultWorkspaceDir: ws, pluginDataDir: dataDir })
      try {
        // Unbound workspace: must succeed gracefully without creating .muweave/.eikona/.auctra/.scaena
        const unbound = await host.handleRpcAction('agent.snapshot', { view: 'production' })
        expect(unbound.ok).toBe(true)
        if (unbound.ok) {
          expect((unbound.data as AgentSnapshotResultV1).bound).toBe(false)
        }
        expect(existsSync(path.join(ws, '.muweave'))).toBe(false)
        expect(existsSync(path.join(ws, '.eikona'))).toBe(false)
        expect(existsSync(path.join(ws, '.auctra'))).toBe(false)
        expect(existsSync(path.join(ws, '.scaena'))).toBe(false)

        // Materialize a bundle with duplicate shotRef rows so uniqueness cannot be guaranteed
        await mkdir(path.join(ws, '.muweave', 'elements', 'drama'), { recursive: true })
        await writeFile(
          path.join(ws, '.muweave', 'bundle.v1.json'),
          JSON.stringify({
            schemaVersion: 'muweave.bundle.v1',
            projectId: 'proj_dup',
            title: 'Dup Test',
            revision: 1,
            createdAt: '2026-12-01T00:00:00Z',
            updatedAt: '2026-12-01T00:00:00Z',
            bindings: {
              eikonaRuns: [],
              eikonaHandles: [],
              eikonaCollections: [],
              eikonaBatches: [],
              auctraSceneRefs: [],
              scaenaEpisodeRefs: [],
              scaenaBreakdownRefs: [],
              scaenaEditSessionRefs: [],
              piIncludeWorkspace: false,
              shotMedia: [],
            },
          }),
        )
        const sbId = 'drama-storyboard-dup'
        const sbElement = {
          schemaVersion: 'muweave.element.v1',
          elementId: sbId,
          domain: 'drama',
          kind: 'drama.storyboard_table',
          title: 'Dup Storyboard',
          sourceOwner: 'scaena',
          sourceRef: 'breakdown:ep01',
          status: 'ready',
          digest: 'sha256:' + 'a'.repeat(64),
          updatedAt: '2026-12-01T00:00:00Z',
          payload: {
            rows: [
              { shotRef: 'shot_dup', sceneRef: 'scene_01', order: 1, plannedDurationMicros: 3_000_000 },
              { shotRef: 'shot_dup', sceneRef: 'scene_01', order: 2, plannedDurationMicros: 3_000_000 },
              { shotRef: 'shot_unique', sceneRef: 'scene_01', order: 3, plannedDurationMicros: 3_000_000 },
            ],
          },
        }
        await writeFile(path.join(ws, '.muweave', 'elements', 'drama', `${sbId}.json`), JSON.stringify(sbElement))
        await writeFile(
          path.join(ws, '.muweave', 'index.v1.json'),
          JSON.stringify({
            schemaVersion: 'muweave.index.v1',
            projectId: 'proj_dup',
            title: 'Dup Test',
            revision: 1,
            generatedAt: '2026-12-01T00:00:00Z',
            ownerStates: { eikona: 'ready', auctra: 'ready', scaena: 'ready', pi: 'empty', dsh: 'empty' },
            counts: { total: 1, byDomain: { eikona: 0, script: 0, drama: 1, harness: 0 } },
            elements: [
              {
                elementId: sbId,
                domain: 'drama',
                kind: 'drama.storyboard_table',
                title: 'Dup Storyboard',
                sourceOwner: 'scaena',
                sourceRef: 'breakdown:ep01',
                status: 'ready',
                digest: 'sha256:' + 'a'.repeat(64),
                updatedAt: '2026-12-01T00:00:00Z',
              },
            ],
          }),
        )

        const snap = await host.handleRpcAction('agent.snapshot', { view: 'drama' })
        expect(snap.ok).toBe(true)
        if (snap.ok) {
          const refs = Object.values((snap.data as AgentSnapshotResultV1).refs)
          const dupRefs = refs.filter((r) => r.shotRef === 'shot_dup')
          const uniqueRefs = refs.filter((r) => r.shotRef === 'shot_unique')
          expect(dupRefs).toHaveLength(2)
          expect(dupRefs.every((r) => r.stableLocator === undefined)).toBe(true)
          expect(uniqueRefs).toHaveLength(1)
          expect(uniqueRefs[0]!.stableLocator).toBe('shot:shot_unique')
        }
      } finally {
        host.dispose()
      }
    } finally {
      await rm(ws, { recursive: true, force: true })
    }
  })

  it('executes declarative read-only agent.batch_query (<= 8 calls), blocks > 8, forbids eval/writes, and classifies errors', async () => {
    const ws = await mkdtemp(path.join(tmpdir(), 'muweave-batch-'))
    const dataDir = path.join(ws, 'plugin-data')
    try {
      await seedDemoWorkspace(ws, { pluginDataDir: dataDir })
      const host = new CreatorHostService({ defaultWorkspaceDir: ws, pluginDataDir: dataDir })
      try {
        // > 8 calls -> muweave/batch_limit_exceeded
        const overLimit = await host.handleRpcAction('agent.batch_query', {
          calls: Array.from({ length: 9 }, (_, i) => ({ id: `c${i}`, action: 'bot.roster' })),
        })
        expect(overLimit.ok).toBe(false)
        if (!overLimit.ok) {
          expect(overLimit.error.code).toBe(MUWEAVE_ERROR_CODES.batchLimitExceeded)
        }

        // Mixed valid read-only calls + disallowed calls + eval injection attempt
        const batchRes = await host.handleRpcAction('agent.batch_query', {
          calls: [
            { id: 'snap', action: 'agent.snapshot', payload: { view: 'production' } },
            { id: 'guided', action: 'guided.status' },
            { id: 'charts', action: 'charts.projection', payload: { charts: ['c1_color_script'] } },
            { id: 'roster', action: 'bot.roster' },
            { id: 'mem', action: 'memory.list' },
            { id: 'approve_attempt', action: 'job.approve', payload: { jobId: 'job_1' } },
            { id: 'eval_attempt', action: 'agent.snapshot', eval: 'process.exit(1)' } as never,
            { id: 'bad_impact', action: 'impact.preview', payload: { target: { kind: 'master_asset', assetRef: 'missing' } } },
          ],
        })
        expect(batchRes.ok).toBe(true)
        if (batchRes.ok) {
          const data = batchRes.data as AgentBatchQueryResultV1
          expect(data.schema).toBe('muweave.agent-batch-query.v1')
          expect(data.results).toHaveLength(8)
          expect(data.succeededCount).toBe(5)
          expect(data.failedCount).toBe(3)

          const approveItem = data.results.find((r) => r.id === 'approve_attempt')!
          expect(approveItem.ok).toBe(false)
          expect(approveItem.error?.code).toBe('muweave/batch_action_not_allowlisted')
          expect(approveItem.error?.errorClass).toBe('permanent')

          const evalItem = data.results.find((r) => r.id === 'eval_attempt')!
          expect(evalItem.ok).toBe(false)
          expect(evalItem.error?.code).toBe('muweave/batch_eval_rejected')
          expect(evalItem.error?.errorClass).toBe('permanent')

          const impactItem = data.results.find((r) => r.id === 'bad_impact')!
          expect(impactItem.ok).toBe(false)
          expect(impactItem.error?.code).toBe('muweave/ref_not_found')
          expect(impactItem.error?.errorClass).toBe('permanent')
        }

        // Go kernel read-only actions are allowlisted in agent.batch_query while spend approval stays rejected
        const goBatch = await host.handleRpcAction('agent.batch_query', {
          calls: [
            { id: 'cs', action: 'closure.status' },
            { id: 'gm', action: 'go.mcp.list' },
            { id: 'spend', action: 'closure.spend.approve', payload: { approvalId: 'a1' } },
          ],
        })
        expect(goBatch.ok).toBe(true)
        if (goBatch.ok) {
          const data = goBatch.data as AgentBatchQueryResultV1
          expect(data.results.find((r) => r.id === 'cs')?.ok).toBe(true)
          const spendItem = data.results.find((r) => r.id === 'spend')!
          expect(spendItem.ok).toBe(false)
          expect(spendItem.error?.code).toBe('muweave/batch_action_not_allowlisted')
        }

        // Transient vs permanent classification checks
        expect(classifyBatchError('muweave/not_bound', false)).toBe('permanent')
        expect(classifyBatchError('ETIMEDOUT', false)).toBe('transient')
        expect(classifyBatchError('muweave/custom_error', true)).toBe('transient')
      } finally {
        host.dispose()
      }
    } finally {
      await rm(ws, { recursive: true, force: true })
    }
  })

  it('emits version-aligned agent.skill.guide reflecting live RPC_ACTIONS, CHART_IDS, and CREATOR_CHINESE_SKILLS', async () => {
    const ws = await mkdtemp(path.join(tmpdir(), 'muweave-skill-guide-'))
    try {
      const host = new CreatorHostService({ defaultWorkspaceDir: ws, pluginDataDir: path.join(ws, 'data') })
      try {
        const res = await host.handleRpcAction('agent.skill.guide', {})
        expect(res.ok).toBe(true)
        if (!res.ok) return
        const guide = res.data as AgentSkillGuideResultV1
        expect(guide.schema).toBe('muweave.skill-guide.v1')
        expect(guide.protocolRevision).toBe(MUWEAVE_PROTOCOL_REVISION)
        expect(guide.header).toMatch(new RegExp(`^\\[muweave:skill\\] v\\d+\\.\\d+\\.\\d+ protocol=${MUWEAVE_PROTOCOL_REVISION}$`))
        expect(guide.markdown.startsWith(guide.header)).toBe(true)

        for (const action of RPC_ACTIONS) {
          expect(guide.rpcActions).toContain(action)
          expect(guide.markdown).toContain(action)
        }
        for (const chartId of CHART_IDS) {
          expect(guide.chartIds).toContain(chartId)
          expect(guide.markdown).toContain(chartId)
        }
        expect(guide.skills).toEqual(CREATOR_CHINESE_SKILLS)
        for (const sk of CREATOR_CHINESE_SKILLS) {
          expect(guide.markdown).toContain(sk.skillName)
          expect(guide.markdown).toContain(sk.zhLabel)
        }
        expect(guide.markdown).toContain('agent.snapshot')
        expect(guide.markdown).toContain('agent.batch_query')
        expect(guide.markdown).toContain('waiting_bible_lock')
        expect(guide.markdown).toContain('waiting_spend_approval')
        expect(guide.markdown).toContain('#/app/storyboard')
      } finally {
        host.dispose()
      }
    } finally {
      await rm(ws, { recursive: true, force: true })
    }
  })
})
