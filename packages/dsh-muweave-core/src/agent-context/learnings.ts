import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { AgentContextInputError, atomicWriteJson0600, detectSensitiveContent } from './memory'
import type {
  LearningEntryV1,
  LearningsDeleteInputV1,
  LearningsDeleteResultV1,
  LearningsListInputV1,
  LearningsListResultV1,
  LearningsRecordInputV1,
  LearningsRecordResultV1,
} from './types'

export const LEARNINGS_SCHEMA = 'muweave.learnings.v1' as const
export const LEARNINGS_MAX_ENTRIES = 200 as const

interface PersistedLearningsFile {
  schema: typeof LEARNINGS_SCHEMA
  revision: number
  learnings: LearningEntryV1[]
}

function cloneLearning(entry: LearningEntryV1): LearningEntryV1 {
  return {
    ...entry,
    checklistSteps: [...entry.checklistSteps],
  }
}

function requireSafeText(value: unknown, field: string, maxLen: number): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new AgentContextInputError('muweave/invalid_payload', `${field} must be a non-empty string`)
  }
  const trimmed = value.trim()
  if (trimmed.length > maxLen) {
    throw new AgentContextInputError('muweave/invalid_payload', `${field} exceeds max length ${maxLen}`)
  }
  return trimmed
}

function normalizeChecklist(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new AgentContextInputError('muweave/invalid_payload', 'checklistSteps must be a non-empty array of strings')
  }
  if (raw.length > 20) {
    throw new AgentContextInputError('muweave/invalid_payload', 'checklistSteps supports at most 20 steps')
  }
  const out: string[] = []
  for (let i = 0; i < raw.length; i += 1) {
    out.push(requireSafeText(raw[i], `checklistSteps[${i}]`, 256))
  }
  return out
}

export class LearningsStore {
  private readonly file: string
  private revision = 0
  private learnings: LearningEntryV1[] = []

  constructor(pluginDataDir: string) {
    this.file = path.join(pluginDataDir, 'learnings.v1.json')
    this.load()
  }

  private load(): void {
    if (!existsSync(this.file)) {
      this.revision = 0
      this.learnings = []
      return
    }
    try {
      const parsed = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<PersistedLearningsFile>
      if (parsed.schema !== LEARNINGS_SCHEMA || !Array.isArray(parsed.learnings)) return
      const next: LearningEntryV1[] = []
      for (const raw of parsed.learnings) {
        if (!raw || typeof raw !== 'object') continue
        const r = raw as Partial<LearningEntryV1>
        if (
          typeof r.learningId !== 'string' ||
          typeof r.title !== 'string' ||
          typeof r.domain !== 'string' ||
          typeof r.triggerCondition !== 'string' ||
          !Array.isArray(r.checklistSteps) ||
          typeof r.verifiedCount !== 'number' ||
          !Number.isInteger(r.verifiedCount) ||
          r.verifiedCount < 1 ||
          typeof r.lastVerifiedAt !== 'string' ||
          r.userConfirmed !== true ||
          typeof r.revision !== 'number' ||
          !Number.isInteger(r.revision) ||
          r.revision < 1 ||
          typeof r.createdAt !== 'string' ||
          typeof r.updatedAt !== 'string'
        ) {
          continue
        }
        if (detectSensitiveContent(r, { rejectRawPrompts: true })) continue
        next.push({
          learningId: r.learningId,
          title: r.title,
          domain: r.domain,
          triggerCondition: r.triggerCondition,
          ...(typeof r.recommendedPlaybookId === 'string' && r.recommendedPlaybookId
            ? { recommendedPlaybookId: r.recommendedPlaybookId }
            : {}),
          checklistSteps: r.checklistSteps.filter((s): s is string => typeof s === 'string').slice(0, 20),
          verifiedCount: r.verifiedCount,
          lastVerifiedAt: r.lastVerifiedAt,
          userConfirmed: true,
          revision: r.revision,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
        })
        if (next.length >= LEARNINGS_MAX_ENTRIES) break
      }
      this.revision = typeof parsed.revision === 'number' && Number.isInteger(parsed.revision) && parsed.revision >= 0
        ? parsed.revision
        : next.length
      this.learnings = next
    } catch {
      // Fail closed on corrupt learnings file.
    }
  }

  private persist(): void {
    const body: PersistedLearningsFile = {
      schema: LEARNINGS_SCHEMA,
      revision: this.revision,
      learnings: this.learnings.map(cloneLearning),
    }
    atomicWriteJson0600(this.file, body)
  }

  list(input: LearningsListInputV1 = {}): LearningsListResultV1 {
    this.load()
    const domain = typeof input.domain === 'string' && input.domain.trim() ? input.domain.trim().toLowerCase() : ''
    const query = typeof input.query === 'string' ? input.query.trim().toLowerCase() : ''
    const limit = typeof input.limit === 'number' && Number.isInteger(input.limit) && input.limit > 0
      ? Math.min(LEARNINGS_MAX_ENTRIES, input.limit)
      : LEARNINGS_MAX_ENTRIES

    const filtered = this.learnings
      .filter((entry) => !domain || entry.domain.toLowerCase() === domain)
      .filter((entry) => {
        if (!query) return true
        return (
          entry.title.toLowerCase().includes(query) ||
          entry.triggerCondition.toLowerCase().includes(query) ||
          entry.checklistSteps.some((s) => s.toLowerCase().includes(query))
        )
      })
      .slice(0, limit)
      .map(cloneLearning)

    return {
      schema: LEARNINGS_SCHEMA,
      revision: this.revision,
      learnings: filtered,
      count: filtered.length,
    }
  }

  record(input: LearningsRecordInputV1): LearningsRecordResultV1 {
    const sensitive = detectSensitiveContent(input, { rejectRawPrompts: true })
    if (sensitive) {
      throw new AgentContextInputError(
        'LEARNING_SENSITIVE_CONTENT_REJECTED',
        `Learning rejected: ${sensitive} detected`,
      )
    }
    if (input.userConfirmed === false) {
      throw new AgentContextInputError(
        'LEARNING_CONFIRMATION_REQUIRED',
        'Distilled workflow recipes require user confirmation',
      )
    }
    const title = requireSafeText(input.title, 'title', 160)
    const domain = requireSafeText(input.domain, 'domain', 64)
    const triggerCondition = requireSafeText(input.triggerCondition, 'triggerCondition', 256)
    const checklistSteps = normalizeChecklist(input.checklistSteps)
    const recommendedPlaybookId =
      typeof input.recommendedPlaybookId === 'string' && input.recommendedPlaybookId.trim()
        ? requireSafeText(input.recommendedPlaybookId, 'recommendedPlaybookId', 128)
        : undefined

    if (input.expectedRevision !== undefined) {
      if (typeof input.expectedRevision !== 'number' || !Number.isInteger(input.expectedRevision) || input.expectedRevision < 0) {
        throw new AgentContextInputError('muweave/invalid_payload', 'expectedRevision must be a non-negative integer')
      }
    }

    this.load()
    const idInput = typeof input.learningId === 'string' && input.learningId.trim() ? input.learningId.trim() : undefined
    const existingIdx = idInput ? this.learnings.findIndex((l) => l.learningId === idInput) : -1
    const existing = existingIdx >= 0 ? this.learnings[existingIdx]! : undefined
    const currentRevision = existing ? existing.revision : 0

    if (input.expectedRevision !== undefined && input.expectedRevision !== currentRevision) {
      throw new AgentContextInputError(
        'muweave/revision_conflict',
        `Learning revision conflict: expected ${input.expectedRevision}, actual ${currentRevision}`,
        { currentRevision },
      )
    }
    if (idInput && !existing && input.expectedRevision === undefined && this.learnings.length >= LEARNINGS_MAX_ENTRIES) {
      throw new AgentContextInputError('LEARNING_CAPACITY_EXCEEDED', `Learnings store reached max ${LEARNINGS_MAX_ENTRIES} entries`)
    }
    if (!existing && this.learnings.length >= LEARNINGS_MAX_ENTRIES) {
      throw new AgentContextInputError('LEARNING_CAPACITY_EXCEEDED', `Learnings store reached max ${LEARNINGS_MAX_ENTRIES} entries`)
    }

    const now = new Date().toISOString()
    const learning: LearningEntryV1 = existing
      ? {
          ...existing,
          title,
          domain,
          triggerCondition,
          ...(recommendedPlaybookId ? { recommendedPlaybookId } : {}),
          checklistSteps,
          verifiedCount: existing.verifiedCount + 1,
          lastVerifiedAt: now,
          userConfirmed: true,
          revision: existing.revision + 1,
          updatedAt: now,
        }
      : {
          learningId: idInput ?? `learn_${randomUUID().slice(0, 12)}`,
          title,
          domain,
          triggerCondition,
          ...(recommendedPlaybookId ? { recommendedPlaybookId } : {}),
          checklistSteps,
          verifiedCount: 1,
          lastVerifiedAt: now,
          userConfirmed: true,
          revision: 1,
          createdAt: now,
          updatedAt: now,
        }

    if (existingIdx >= 0) {
      this.learnings[existingIdx] = learning
    } else {
      this.learnings.push(learning)
    }
    this.revision += 1
    this.persist()

    return {
      learning: cloneLearning(learning),
      revision: this.revision,
      created: !existing,
    }
  }

  delete(input: LearningsDeleteInputV1): LearningsDeleteResultV1 {
    const sensitive = detectSensitiveContent(input, { rejectRawPrompts: true })
    if (sensitive) {
      throw new AgentContextInputError(
        'LEARNING_SENSITIVE_CONTENT_REJECTED',
        `Learning delete rejected: ${sensitive} detected`,
      )
    }
    const learningId = typeof input.learningId === 'string' ? input.learningId.trim() : ''
    if (!learningId) {
      throw new AgentContextInputError('muweave/invalid_payload', 'learningId is required')
    }
    if (input.expectedRevision !== undefined) {
      if (typeof input.expectedRevision !== 'number' || !Number.isInteger(input.expectedRevision) || input.expectedRevision < 0) {
        throw new AgentContextInputError('muweave/invalid_payload', 'expectedRevision must be a non-negative integer')
      }
    }

    this.load()
    const idx = this.learnings.findIndex((l) => l.learningId === learningId)
    const existing = idx >= 0 ? this.learnings[idx]! : undefined
    const currentRevision = existing ? existing.revision : 0
    if (input.expectedRevision !== undefined && input.expectedRevision !== currentRevision) {
      throw new AgentContextInputError(
        'muweave/revision_conflict',
        `Learning delete revision conflict: expected ${input.expectedRevision}, actual ${currentRevision}`,
        { currentRevision },
      )
    }

    if (!existing) {
      return { deleted: false, learningId, revision: this.revision }
    }

    this.learnings.splice(idx, 1)
    this.revision += 1
    this.persist()
    return {
      deleted: true,
      learningId,
      revision: this.revision,
    }
  }
}
