import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  CreatorHostService,
  MEMORY_MAX_ENTRIES,
  MEMORY_MAX_ENTRY_BYTES,
  type LearningsListResultV1,
  type LearningsRecordResultV1,
  type MemoryDeleteResultV1,
  type MemoryListResultV1,
  type MemoryUpsertResultV1,
} from '@yeisme/dsh-muweave-core'

describe('Wave A2: 3-tier Creator Memory & Distilled Learnings', () => {
  it('supports 3 tiers, expectedRevision CAS, 1024B/200-entry limits, and atomic 0600 persistence', async () => {
    const ws = await mkdtemp(path.join(tmpdir(), 'muweave-memory-'))
    const dataDir = path.join(ws, 'plugin-data')
    try {
      const host = new CreatorHostService({ defaultWorkspaceDir: ws, pluginDataDir: dataDir })
      try {
        // Create across all 3 tiers
        const r1 = await host.handleRpcAction('memory.upsert', {
          tier: 'studio_prefs',
          key: 'aspect_ratio',
          content: '9:16 vertical drama default',
          tags: ['format', 'vertical'],
          expectedRevision: 0,
        })
        expect(r1.ok).toBe(true)
        const d1 = (r1 as { ok: true; data: MemoryUpsertResultV1 }).data
        expect(d1.created).toBe(true)
        expect(d1.entry.revision).toBe(1)

        const r2 = await host.handleRpcAction('memory.upsert', {
          tier: 'project_memory',
          workspaceId: 'ws_demo',
          key: 'palette_rule',
          content: 'Neon cyan rim light against warm tungsten interiors',
        })
        expect(r2.ok).toBe(true)

        const r3 = await host.handleRpcAction('memory.upsert', {
          tier: 'episode_notes',
          episodeRef: 'episode:01',
          key: 'opening_hook',
          content: 'Watch stopped at 03:15 closeup in first 3 seconds',
        })
        expect(r3.ok).toBe(true)

        // Verify 0600 file permissions on memory.v1.json
        const memFile = path.join(dataDir, 'memory.v1.json')
        expect(existsSync(memFile)).toBe(true)
        const st = await stat(memFile)
        expect(st.mode & 0o777).toBe(0o600)

        // CAS conflict check
        const staleUpdate = await host.handleRpcAction('memory.upsert', {
          tier: 'studio_prefs',
          key: 'aspect_ratio',
          content: '16:9 widescreen',
          expectedRevision: 0,
        })
        expect(staleUpdate.ok).toBe(false)
        if (!staleUpdate.ok) {
          expect(staleUpdate.error.code).toBe('muweave/revision_conflict')
        }

        const goodUpdate = await host.handleRpcAction('memory.upsert', {
          tier: 'studio_prefs',
          key: 'aspect_ratio',
          content: '9:16 Sunburst 1152x2048',
          expectedRevision: 1,
        })
        expect(goodUpdate.ok).toBe(true)
        expect((goodUpdate as { ok: true; data: MemoryUpsertResultV1 }).data.entry.revision).toBe(2)

        // Tier filtering
        const epList = await host.handleRpcAction('memory.list', {
          tier: 'episode_notes',
          episodeRef: 'episode:01',
        })
        expect(epList.ok).toBe(true)
        expect((epList as { ok: true; data: MemoryListResultV1 }).data.entries).toHaveLength(1)

        // 1024 B limit check (1024 succeeds, 1025 fails)
        const exactMax = await host.handleRpcAction('memory.upsert', {
          tier: 'studio_prefs',
          key: 'max_ok',
          content: 'a'.repeat(MEMORY_MAX_ENTRY_BYTES),
        })
        expect(exactMax.ok).toBe(true)

        const tooBig = await host.handleRpcAction('memory.upsert', {
          tier: 'studio_prefs',
          key: 'too_big',
          content: 'a'.repeat(MEMORY_MAX_ENTRY_BYTES + 1),
        })
        expect(tooBig.ok).toBe(false)
        if (!tooBig.ok) expect(tooBig.error.code).toBe('MEMORY_SIZE_EXCEEDED')

        // Delete with CAS
        const delFail = await host.handleRpcAction('memory.delete', {
          memoryId: d1.entry.memoryId,
          expectedRevision: 1,
        })
        expect(delFail.ok).toBe(false)
        if (!delFail.ok) expect(delFail.error.code).toBe('muweave/revision_conflict')

        const delOk = await host.handleRpcAction('memory.delete', {
          memoryId: d1.entry.memoryId,
          expectedRevision: 2,
        })
        expect(delOk.ok).toBe(true)
        expect((delOk as { ok: true; data: MemoryDeleteResultV1 }).data.deleted).toBe(true)

        // 200-entry capacity check (currently 3 entries left: r2, r3, exactMax)
        for (let i = 3; i < MEMORY_MAX_ENTRIES; i += 1) {
          const res = await host.handleRpcAction('memory.upsert', {
            tier: 'studio_prefs',
            key: `cap_${i}`,
            content: `item ${i}`,
          })
          expect(res.ok).toBe(true)
        }
        const capFail = await host.handleRpcAction('memory.upsert', {
          tier: 'studio_prefs',
          key: 'cap_overflow',
          content: 'overflow',
        })
        expect(capFail.ok).toBe(false)
        if (!capFail.ok) expect(capFail.error.code).toBe('MEMORY_CAPACITY_EXCEEDED')
      } finally {
        host.dispose()
      }
    } finally {
      await rm(ws, { recursive: true, force: true })
    }
  })

  it('rejects credentials and host paths in memory.upsert without writing to disk', async () => {
    const ws = await mkdtemp(path.join(tmpdir(), 'muweave-memory-sec-'))
    const dataDir = path.join(ws, 'plugin-data')
    try {
      const host = new CreatorHostService({ defaultWorkspaceDir: ws, pluginDataDir: dataDir })
      try {
        const unsafePayloads = [
          { tier: 'studio_prefs', key: 'k1', content: 'use key sk-1234567890abcdefghijklmnop' },
          { tier: 'studio_prefs', key: 'k2', content: 'token ghp_abcdefghijklmnopqrstuvwxyz' },
          { tier: 'studio_prefs', key: 'k3', content: 'Authorization Bearer mySecretToken123456' },
          { tier: 'project_memory', key: 'k4', content: 'look in /Users/alice/private/script.txt' },
          { tier: 'project_memory', key: 'k5', content: 'saved at /home/bob/.ssh/id_rsa' },
          { tier: 'episode_notes', key: 'k6', content: 'path C:\\Users\\alice\\secret.json' },
          { tier: 'episode_notes', key: 'k7', content: 'check ~/secrets/api.env' },
        ]
        for (const payload of unsafePayloads) {
          const res = await host.handleRpcAction('memory.upsert', payload)
          expect(res.ok).toBe(false)
          if (!res.ok) {
            expect(res.error.code).toBe('MEMORY_SENSITIVE_CONTENT_REJECTED')
          }
        }
        // Rejections must NEVER create or write memory.v1.json
        expect(existsSync(path.join(dataDir, 'memory.v1.json'))).toBe(false)
      } finally {
        host.dispose()
      }
    } finally {
      await rm(ws, { recursive: true, force: true })
    }
  })

  it('records user-confirmed learnings with 0600 atomic write and rejects credentials, host paths, and raw prompts', async () => {
    const ws = await mkdtemp(path.join(tmpdir(), 'muweave-learnings-'))
    const dataDir = path.join(ws, 'plugin-data')
    try {
      const host = new CreatorHostService({ defaultWorkspaceDir: ws, pluginDataDir: dataDir })
      try {
        // Reject unconfirmed learning
        const unconfirmed = await host.handleRpcAction('learnings.record', {
          title: 'Unconfirmed recipe',
          domain: 'drama',
          triggerCondition: 'when shot lacks keyframe',
          checklistSteps: ['Check master binding', 'Run capability estimate'],
          userConfirmed: false,
        })
        expect(unconfirmed.ok).toBe(false)
        if (!unconfirmed.ok) {
          expect(unconfirmed.error.code).toBe('LEARNING_CONFIRMATION_REQUIRED')
        }

        // Reject sensitive content & raw prompts
        const rejectedInputs = [
          {
            title: 'Leak key',
            domain: 'eikona',
            triggerCondition: 'sk-1234567890abcdefghijklmnop',
            checklistSteps: ['step'],
            userConfirmed: true,
          },
          {
            title: 'Leak path',
            domain: 'eikona',
            triggerCondition: 'missing asset',
            checklistSteps: ['open /Users/alice/raw.png'],
            userConfirmed: true,
          },
          {
            title: 'Raw prompt flag',
            domain: 'eikona',
            triggerCondition: 'generate portrait',
            checklistSteps: ['cinematic neon rain --ar 9:16 --cfg 7.5'],
            userConfirmed: true,
          },
          {
            title: 'Raw prompt field',
            domain: 'eikona',
            triggerCondition: 'generate portrait',
            checklistSteps: ['check style'],
            promptExcerpt: 'full raw prompt text',
            userConfirmed: true,
          },
        ]
        for (const bad of rejectedInputs) {
          const res = await host.handleRpcAction('learnings.record', bad)
          expect(res.ok).toBe(false)
          if (!res.ok) {
            expect(res.error.code).toBe('LEARNING_SENSITIVE_CONTENT_REJECTED')
          }
        }
        expect(existsSync(path.join(dataDir, 'learnings.v1.json'))).toBe(false)

        // Valid user-confirmed learning
        const rec1 = await host.handleRpcAction('learnings.record', {
          title: '角色定妆三视图前先校验 Sunburst 1152x2048 规格',
          domain: 'eikona',
          triggerCondition: '生成角色母版三视图前',
          recommendedPlaybookId: 'rel_char_turnaround_v1',
          checklistSteps: ['核对连续性圣经服装锚点', '校验 1152x2048 像素规格', '估算费用后提交人类审批'],
          userConfirmed: true,
        })
        expect(rec1.ok).toBe(true)
        const d1 = (rec1 as { ok: true; data: LearningsRecordResultV1 }).data
        expect(d1.created).toBe(true)
        expect(d1.learning.verifiedCount).toBe(1)
        expect(d1.learning.recommendedPlaybookId).toBe('rel_char_turnaround_v1')
        expect(Date.parse(d1.learning.lastVerifiedAt)).not.toBeNaN()

        const learnFile = path.join(dataDir, 'learnings.v1.json')
        expect(existsSync(learnFile)).toBe(true)
        const st = await stat(learnFile)
        expect(st.mode & 0o777).toBe(0o600)
        const rawDisk = await readFile(learnFile, 'utf8')
        expect(rawDisk).not.toContain('promptExcerpt')

        // Re-verify increments verifiedCount
        const rec2 = await host.handleRpcAction('learnings.record', {
          learningId: d1.learning.learningId,
          title: d1.learning.title,
          domain: d1.learning.domain,
          triggerCondition: d1.learning.triggerCondition,
          recommendedPlaybookId: d1.learning.recommendedPlaybookId,
          checklistSteps: d1.learning.checklistSteps,
          userConfirmed: true,
          expectedRevision: 1,
        })
        expect(rec2.ok).toBe(true)
        expect((rec2 as { ok: true; data: LearningsRecordResultV1 }).data.learning.verifiedCount).toBe(2)

        const listRes = await host.handleRpcAction('learnings.list', { domain: 'eikona' })
        expect(listRes.ok).toBe(true)
        expect((listRes as { ok: true; data: LearningsListResultV1 }).data.learnings).toHaveLength(1)

        const delRes = await host.handleRpcAction('learnings.delete', {
          learningId: d1.learning.learningId,
          expectedRevision: 2,
        })
        expect(delRes.ok).toBe(true)
        expect((await host.handleRpcAction('learnings.list', {}) as { ok: true; data: LearningsListResultV1 }).data.learnings).toHaveLength(0)
      } finally {
        host.dispose()
      }
    } finally {
      await rm(ws, { recursive: true, force: true })
    }
  })
})
