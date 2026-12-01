import pkg from '../../package.json'
import { BOT_TASK_RPC_ACTIONS } from '../bot-task/protocol'
import { CAPABILITY_RPC_ACTIONS } from '../capability-protocol'
import { CHART_IDS } from '../projections'
import { MUWEAVE_PROTOCOL_REVISION, RPC_ACTIONS } from '../protocol'
import {
  BATCH_QUERY_ALLOWLIST,
  BATCH_QUERY_MAX_CALLS,
  DEFAULT_SNAPSHOT_MAX_CHARS,
  MEMORY_MAX_ENTRIES,
  MEMORY_MAX_ENTRY_BYTES,
  MEMORY_TIERS,
  SNAPSHOT_VIEWS,
  type AgentSkillGuideResultV1,
  type SkillGuideSkillEntryV1,
} from './types'

/**
 * Host-safe mirror of `CREATOR_CHINESE_SKILLS` from `client/triggers.ts` (zero React/DOM imports).
 * Kept tested in sync against `CREATOR_CHINESE_SKILLS`.
 */
export const CREATOR_CHINESE_SKILLS_GUIDE: readonly SkillGuideSkillEntryV1[] = [
  {
    skillName: 'muweave-drama-router',
    zhLabel: '漫剧创作路由总控',
    zhKeywords: '漫剧 做剧 短剧 路由 立项 导演',
    description: '选择最窄做剧阶段技能与上下文包，连接 Eikona / Auctra / Scaena 契约',
  },
  {
    skillName: 'muweave-eikona-visual',
    zhLabel: '角色定妆与视觉母版生图',
    zhKeywords: '生图 角色 三视图 定妆 eikona 母版 画面',
    description: '遵循 Sunburst 像素规格生成或检视 Eikona 角色/场景候选并回写 .muweave/',
  },
  {
    skillName: 'muweave-script-scene',
    zhLabel: '剧本场次精修与钩子诊断',
    zhKeywords: '剧本 场次 对白 钩子 冲突 反转 auctra',
    description: '围绕目标、阻碍、代价与反转生成 Auctra 候选场次卡，不直接覆盖正式稿',
  },
  {
    skillName: 'muweave-storyboard-breakdown',
    zhLabel: '竖屏分镜拆解与资产核对',
    zhKeywords: '分镜 拆镜 镜头 景别 资产 四轴 scaena',
    description: '核对剧本场次与 Scaena 分镜摘要表、四轴资产就绪度及时间线时长',
  },
  {
    skillName: 'muweave-schedule-plan',
    zhLabel: '发布排期与档期规划',
    zhKeywords: '排期 档期 发布 日历 上线 节奏 schedule',
    description: '按场次与成稿状态排发布档期，检查空档与过密，回写排期板',
  },
]

export function buildSkillGuide(): AgentSkillGuideResultV1 {
  const pkgVersion = typeof pkg.version === 'string' && pkg.version ? pkg.version : '0.1.0'
  const header = `[muweave:skill] v${pkgVersion} protocol=${MUWEAVE_PROTOCOL_REVISION}`
  const allRpcActions = [...RPC_ACTIONS, ...CAPABILITY_RPC_ACTIONS, ...BOT_TASK_RPC_ACTIONS]

  const lines: string[] = [
    header,
    '',
    '# MuWeave Creator Agent Skill Guide',
    '',
    `- Package Version: \`${pkgVersion}\``,
    `- Protocol Revision: \`${MUWEAVE_PROTOCOL_REVISION}\``,
    `- Core Invariants: \`.muweave/\` is a rebuildable materialized bundle (zero owner SQLite reads); NEVER invoke \`job.approve\` from agents/bots/MCP; ZERO plaintext credentials, host paths, or raw prompts in memory/learnings.`,
    '',
    '## Semantic Snapshot (`agent.snapshot`)',
    '',
    `- Views: \`${SNAPSHOT_VIEWS.join(' | ')}\``,
    `- Default \`maxChars\`: \`${DEFAULT_SNAPSHOT_MAX_CHARS}\`, optional \`episodeRef\`, \`workspaceId\`.`,
    '- Syntax: `{ "action": "agent.snapshot", "payload": { "view": "production", "episodeRef": "episode:01", "maxChars": 4000 } }`',
    '- Assigns deterministic short refs `@1..@N` mapped to `muweave://element/...` and `scene/shot/assetRef` (`stableLocator` emitted only when uniqueness is guaranteed).',
    '',
    '## Declarative Read-Only Batch Query (`agent.batch_query`)',
    '',
    `- Max calls per batch: \`${BATCH_QUERY_MAX_CALLS}\` (>8 returns \`muweave/batch_limit_exceeded\`). Zero JS eval.`,
    `- Allowlisted read-only actions (${BATCH_QUERY_ALLOWLIST.length}): \`${BATCH_QUERY_ALLOWLIST.join('`, `')}\``,
    '- Syntax: `{ "action": "agent.batch_query", "payload": { "calls": [{ "id": "q1", "action": "agent.snapshot", "payload": { "view": "drama" } }, { "id": "q2", "action": "inbox.list" }] } }`',
    '- Failures per item include `errorClass: "transient" | "permanent"`.',
    '',
    '## 3-Tier Creator Memory & Learnings (`memory.*`, `learnings.*`)',
    '',
    `- Memory tiers: \`${MEMORY_TIERS.join(' | ')}\` (max ${MEMORY_MAX_ENTRY_BYTES} B/entry, max ${MEMORY_MAX_ENTRIES} entries, CAS \`expectedRevision\`, rejects credentials/host-paths with \`MEMORY_SENSITIVE_CONTENT_REJECTED\`).`,
    '- Learnings: user-confirmed distilled workflow recipes (`title`, `domain`, `triggerCondition`, `recommendedPlaybookId?`, `checklistSteps[]`, `verifiedCount`, `lastVerifiedAt`), rejecting credentials/host-paths/raw prompts.',
    '',
    '## Local Go Kernel Bridge & Dual Hard Gates',
    '',
    '- 11 bridged `~/.yeisme/bin/muweave` MCP tools (`muweave_project_status`, `muweave_lint_shots`, `muweave_request_spend_approval`, `muweave_list_taste_rules`, `muweave_export_jianying`, `muweave_doctor`, `muweave_operators_list`, `muweave_intake_m2`, `muweave_intake_m4`, `muweave_audit_check`, `muweave_enhance_loudnorm`) + `muweave_producer_ask`.',
    '- Dual Hard Gates (`waiting_bible_lock` / `waiting_spend_approval`): NEVER invoke `closure.spend.approve` or `job.approve` from bots/MCP; always require same-origin human UI action or Studio deep link.',
    '- Studio v12 deep links: `#/app/analysis`, `#/app/script`, `#/app/breakdown`, `#/app/canvas`, `#/app/storyboard`, and `#/agent`.',
    '',
    `## Decision Charts (${CHART_IDS.length})`,
    '',
    ...CHART_IDS.map((id) => `- \`${id}\``),
    '',
    `## Chinese Creator Skills (${CREATOR_CHINESE_SKILLS_GUIDE.length})`,
    '',
    ...CREATOR_CHINESE_SKILLS_GUIDE.map(
      (sk) => `- \`${sk.skillName}\` — **${sk.zhLabel}** (${sk.zhKeywords}): ${sk.description}`,
    ),
    '',
    `## Live RPC Actions (${allRpcActions.length})`,
    '',
    allRpcActions.map((a) => `\`${a}\``).join(', '),
    '',
  ]

  return {
    schema: 'muweave.skill-guide.v1',
    header,
    pkgVersion,
    protocolRevision: MUWEAVE_PROTOCOL_REVISION,
    markdown: lines.join('\n'),
    rpcActions: allRpcActions,
    chartIds: [...CHART_IDS],
    skills: [...CREATOR_CHINESE_SKILLS_GUIDE],
  }
}
