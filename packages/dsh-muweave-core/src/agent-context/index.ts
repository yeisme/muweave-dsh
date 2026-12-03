import { LearningsStore } from './learnings'
import { MemoryStore } from './memory'

export class AgentContextStore {
  readonly memory: MemoryStore
  readonly learnings: LearningsStore

  constructor(pluginDataDir: string) {
    this.memory = new MemoryStore(pluginDataDir)
    this.learnings = new LearningsStore(pluginDataDir)
  }
}

export * from './types'
export {
  AgentContextInputError,
  MEMORY_SCHEMA,
  MemoryStore,
  atomicWriteJson0600,
  detectSensitiveContent,
} from './memory'
export { LEARNINGS_MAX_ENTRIES, LEARNINGS_SCHEMA, LearningsStore } from './learnings'
export { buildAgentSnapshot, type SnapshotContextLike } from './snapshot'
export {
  classifyBatchError,
  executeBatchQuery,
  isBatchQueryAllowedAction,
  type BatchRpcDispatcher,
} from './batch-query'
export { CREATOR_CHINESE_SKILLS_GUIDE, buildSkillGuide } from './skill-guide'
