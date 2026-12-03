# MuWeave Agent Bots 机制设计

日期：2026-11-26  
范围：只读审阅 `/Users/yeshugen/workspace/muweave-dsh`，基于 HEAD `a4e5433` 的源码与测试。

## 1. 结论先行

我建议把 bot 定义成“**一个有稳定身份和权限边界的 DSH 会话 + 一条宿主任务账本**”，而不是在插件里再造一套 LLM 运行时。

- 用户平时只和一个 **管理 bot** 对话。
- 管理 bot 可以把“工作目标”拆成 task，交给一个或多个 worker bot；task 是可追踪的业务单位，生成作业 job 只是 task 的一个执行叶子。
- 用户可以通过 bot 列表、`@bot-id` 或任务卡直接进入某个 worker bot 的会话；直连是恢复该 bot 的会话，不是复制一段提示词开启匿名会话。
- 任何会花钱的能力仍沿用现有 `estimate → job.request → UI approve → JobEngine` 链路。bot 可以估价和申请，不能批准。
- 第一阶段先交付“可用的管理 bot + 2~6 个受控 worker + 任务账本 + 直连/回执”，不做无人值守付费执行。

这条路线复用现有 DSH 会话、能力和审批设施，新增的是身份、委派、任务、审计和 UI 投影；不会把第二个 provider 或第二个 JobEngine 塞进 MuWeave。

## 2. 现状：底座已经有什么

### 2.1 会话和 preset 已存在，但 bot 身份不存在

`packages/dsh-muweave-kit/cordis.patch.yml:8-19` 注册了 `muweave-creator` preset；该 preset 带 persona、工具、计划模式等插件。`cordis.patch.yml:90-121` 还挂载了 `subagent`、`subagent_fork`、`ask-user` 和 `todo` 工具。因此，当前系统能在一个 DSH 会话里思考、拆解和临时委派。

但这些能力没有形成产品级 bot：仓库没有 bot roster、botId、manager/worker 角色、委派边或 bot 会话绑定的 RPC。`packages/dsh-muweave-core/src/client/index.tsx:84-109` 暴露的会话接口只有列出会话、打开会话、按 preset 启动会话；`resolveCreatorSessionId`（同文件 `147-155`）只是按 `agentPreset === 'muweave-creator'` 找一个会话，无法区分两个具名 bot。

### 2.2 能力、付费审批和作业生命周期已经有硬边界

能力目录定义了 owner、kind、成本类别和可用性（`packages/dsh-muweave-core/src/capability-protocol.ts:47-70`）。作业记录包含 `jobId`、workspace、能力、`requestedBy: 'ui' | 'agent'`、幂等键、状态和输出槽（同文件 `139-166`）。Agent 请求入口明确只有 request，没有 approve 对应物（`packages/dsh-muweave-core/src/capabilities/service.ts:269-272`）。

审批闸在 HTTP 层检查 `job.approve` 必须来自同源浏览器（`packages/dsh-muweave-core/src/host.ts:1614-1621`）。所以“管理 bot 安排任务”可以落到现有能力请求，但“管理 bot 自动花钱”会改变当前安全性质，不应混进第一期。

作业还有重启语义：`waiting_approval` 重启后变为 `ESTIMATE_EXPIRED`，`queued/running` 变为 `reconcile_required`，且永不盲目重提交（`packages/dsh-muweave-core/src/jobs.ts:112-151`）。这是 bot 任务需要继承的可靠性规则。

### 2.3 现有 RPC 是白名单式的，尚无 bot/task 动词

动作白名单在 `packages/dsh-muweave-core/src/protocol.ts:122-159`，能力动作在 `packages/dsh-muweave-core/src/capability-protocol.ts:7-20`。当前没有 `bot.*`、`task.*`、`trace.*` 或 `delegation.*`。宿主统一在 `host.ts:867` 附近分派动作，未知动作返回 `muweave/unsupported`（`host.ts:1565`）。新增 bot 机制应继续走这条精确白名单和 `{ok,data,error}` envelope，不在前端私自读文件。

### 2.4 持久化和并发写模式可复用，但需要独立账本

宿主已有 plugin-data 目录和原子 ledger 恢复（`packages/dsh-muweave-core/src/host.ts:330-343`）。`.muweave` 编译器有按 workspace 的异步锁（`packages/muweave-bundle/src/compiler.ts:357-377`），同步入口也经过该锁（同文件 `1414-1416`）。

这能保护 bundle 和现有 operation ledger，但不能替代 bot/task 账本。现有 `JobEngine` 会在超过上限时删除旧的终态 job（`packages/dsh-muweave-core/src/jobs.ts:159-173`），而幂等查询依赖这张内存表（`jobs.ts:224-226`）。因此任务历史、幂等索引和审计事件不能只寄托在 jobs 文件上。

### 2.5 当前 UI 有输入托盘和元素触发器，不是 bot 选择器

浮动 agent 组件只保存 draft 和 staged chips，并把内容交给 native session（`packages/dsh-muweave-core/src/client/floating-agent.tsx`；跳转逻辑见 `client/index.tsx:307-329`）。`@`/`/` 触发器当前搜索的是 `.muweave` 元素、模板和技能（`packages/dsh-muweave-core/src/client/triggers.ts:159-224`），没有 bot 候选源。作业卡展示的“owner”是能力 owner（`packages/dsh-muweave-core/src/client/generation-jobs.tsx:307-316`），不是请求它的 bot。

## 3. 设计目标和非目标

### 目标

1. 用户有一个稳定入口：管理 bot 能看到项目上下文、已派任务、阻塞和待审批事项。
2. 委派可解释：每个 task 都能回答“谁派给谁、为什么、用了什么权限、产生了哪些 job”。
3. 直连可恢复：用户进入 worker 后，看到该 bot 自己的上下文和任务视图。
4. 预算和审批不绕过现有闸；失败、重启、断网和未知结果都有明确状态。
5. 事件记录可脱敏：不保存原始提示词、token、绝对路径或完整 provider payload。

### 非目标

- 不在插件内实现新的模型调用、上下文编排或 provider 适配器。
- 不允许 bot 自己修改 roster、权限、预算或审批规则。
- 不在第一期支持默认无人值守付费。
- 不把 botId 加进现有 `CapabilityOwner` 枚举；owner 表示能力提供方，bot 是请求主体。

## 4. 核心模型

### 4.1 Bot

```ts
interface BotRecordV1 {
  botId: string                 // 稳定、不含秘密的 opaque id
  displayName: string
  role: 'manager' | 'worker'
  presetRef: string             // 例如 muweave-creator 或受控子 preset
  sessionRef: string            // DSH 可恢复会话标识
  capabilityGrants: string[]   // capabilityId 白名单
  workspaceScopes: string[]
  state: 'active' | 'paused' | 'read_only' | 'circuit_open'
  revision: number
}
```

一个 workspace 默认只有一个 manager；worker 数量设上限（建议 6 个）。bot 的权限是 grant，不是“能调用当前目录里所有工具”。

### 4.2 Task、Job、Event 的关系

```text
用户 -> manager bot -> Task(parent) -> worker bot -> 0..N capability Job -> artifact/review
```

- **Task** 是管理和恢复的脊柱：`taskId`、`parentTaskId`、`assignedBy`、`assignedTo`、目标摘要、状态、`depth`、`deadline`、`idempotencyKey`、`traceId`。
- **Job** 是付费或 owner 执行叶子，保留现有生命周期；新增可选 `requester { botId, sessionRef, taskId }` 和 `traceId`，不改变旧记录必需字段。
- **Event** 是追加事件流：状态变化、委派拒绝、审批等待、reconcile、断路器动作。只存摘要和 digest，不存原始 prompt。

Task 状态建议：`planned → assigned → running → waiting_human → completed | failed | cancelled | orphaned`。`waiting_human` 表示用户需要决定；job 的 `waiting_approval` / `waiting_for_human` 保持原语义，不强行合并。

### 4.3 委派边和权限求交

```ts
interface DelegationRuleV1 {
  fromBotId: string
  toBotId: string
  workspaceId: string
  allowedCapabilityIds?: string[]
  requiresApproval: true
}
```

创建 task 时必须同时满足：

1. 调用方是 manager，或是被明确授予 `canDelegate` 的 worker；默认 worker 不能再派。
2. `fromBotId !== toBotId`，深度 `depth <= 3`，单 task 扇出 `<= 4`。
3. 能力属于 `from grants ∩ to grants ∩ capability catalog available ∩ workspace scope`。
4. 目标 bot、workspace、preset 和规则都来自宿主账本，不能由请求体自报后生效。
5. 成功、拒绝、超时都写事件；拒绝返回稳定错误码而非自然语言猜测。

## 5. 用户如何使用

### 5.1 默认路径：和管理 bot 对话

入口仍是 DSH 原生会话。首次进入 MuWeave 时，宿主确保当前 workspace 有一个 manager bot，并把其会话绑定到 `sessionRef`。管理 bot 的 system/preset 只描述职责、可派能力和审批边界；项目事实仍从 `.muweave` 和各 owner 的官方 JSON/handoff 读。

用户说“把本集拆镜头、检查角色母版、给我一个待审批清单”时，manager 先返回计划，再调用 `task.create/assign`。界面显示任务树、每个 worker 的状态和下一步。需要付费时，worker 调 `capability.estimate`/`job.request`，任务停在“待主人审批”，管理 bot 只能解释预算和风险。

### 5.2 直连某个 bot

提供三个等价入口：

- bot roster 中点击“打开”；
- composer 输入 `@bot-id`，候选显示 bot 名称、职责、状态；
- 任务卡中的“查看执行 bot”。

三者都调用 `bot.session.open`，由宿主验证 bot 对当前 workspace 可见，然后 `openSession(sessionRef)`。若会话不存在或已损坏，显示“需要重建上下文”，创建新的 sessionRef 并保留旧 trace；不静默把用户送到 manager。

直连页面顶部要一直显示 bot 名称、角色、workspace、断路器状态和当前 task。发送给 worker 的消息默认只影响它的会话；要回传 manager，使用 `task.comment` 或“回报管理 bot”动作，自动带上 taskId/traceId。

### 5.3 管理 bot 派活

manager 使用宿主注册的 `bot.list`、`task.create`、`task.assign`、`task.get`、`task.cancel`、`bot.trace` 工具。派活前必须先得到结构化目标：目标、输入引用、验收条件、截止时间、预算上限。缺字段时询问用户，不生成模糊“去看看”。

派活回执至少包含：`taskId`、目标 bot、能力范围、预计成本（如有）、审批要求、当前状态和撤销入口。manager 自己不能伪造“已完成”；只能根据 task/job/event 状态报告。

## 6. 两种可选方案与取舍

### 方案 A：把 bot 做成宿主账本 + 可恢复 DSH 会话（推荐）

新增 bot/task/event 持久模型，复用 DSH 的 `openSession/startSession`、preset、现有 capability/job RPC。bot 不拥有 provider；它只是有身份的会话参与者。

**优点**：改动边界清楚；沿用现有审批、重启 reconcile、`.muweave` 事实边界；能先做 manager/worker 再逐步加预算和审计。  
**代价**：需要把 botId/sessionRef/taskId 贯穿 UI、RPC 和 job 记录；跨会话上下文要显式摘要，不能依赖隐式共享记忆。

### 方案 B：在 MuWeave 内造一个完全托管的 bot runtime

插件自己管理 bot prompt、队列、模型调用、上下文、重试和 provider 结果，再把产物写回 bundle。

**优点**：调度规则可完全自定义，理论上可做无人值守 DAG。  
**不选原因**：会复制 DSH 会话和 JobEngine，产生双重状态；绕过或重复现有 `job.approve` 闸；provider 凭据、重试和未知结果会进入插件边界；一旦 DSH 会话与 MuWeave runtime 分叉，用户看到的“已完成”无法证明真实 owner 已完成。

### 方案 C：只把现有 `subagent` 工具包装成 bot

**优点**：最快，几乎不用新增持久化。  
**不选原因**：subagent 是会话内临时委派；它没有稳定 bot 身份、独立会话入口、跨重启任务状态或可审计的预算归因，无法满足“平时找管理 bot、偶尔直连某 bot”。可作为方案 A 的 worker 执行实现之一，但不能作为产品模型。

## 7. 持久化、RPC 和安全边界

建议在 `pluginDataDir` 下增加：

- `bots.v1.json`：小型 roster，原子写、`revision` CAS。
- `tasks.v1.json`：任务脊柱，保留非终态和最近终态；归档不能影响幂等查询。
- `events.v1.jsonl`：追加事件，启动时按 `traceId/taskId` 可重建视图。
- `idempotency.v1.jsonl`：key 到 task/job 的索引，与 job 裁剪解耦。

协议新增 `bot.list/get/session.open`、`task.create/assign/get/list/cancel/comment`、`bot.trace`。所有动作进入 `RPC_ACTIONS`，由 `host.ts` 的统一 dispatcher 处理；不要开放“任意 action 字符串”或让前端直接读 JSON。

安全要求：

- botId、sessionRef、taskId 都是不透明引用；日志只写 digest 和摘要。
- manager/worker、workspace、capability grant 在宿主侧求交；请求体中的 `fromBotId` 不能授予权限。
- bot 不得调用 `job.approve`，不得修改自己的 grants、预算和委派规则。
- 每个 workspace 限制 bot 数、委派深度、单 task 扇出和墙钟时间；超过即 `circuit_open`。
- 会话重启后，`running` task 标为 `orphaned`/`reconcile_required`，由用户确认后重派；默认不自动复制任务。

## 8. 最容易翻车的地方与熔断

| 风险 | 触发条件 | 熔断与可见结果 |
|---|---|---|
| 归因丢失 | 只有 `requestedBy: ui|agent`，作业卡只能显示能力 owner（`capability-protocol.ts:139-150`、`generation-jobs.tsx:307-316`） | P0 给 job 加可选 requester；所有 task/job/event 共享 traceId；UI 同时显示 bot 与能力 owner |
| 幂等被裁剪打穿 | JobEngine 删除旧终态后，`findByIdempotencyKey` 找不到旧 job（`jobs.ts:159-173,224-226`） | 独立 idempotency index；重复请求返回同 task/job 或稳定冲突，不重新派活 |
| 管理 bot 单点故障 | compaction、会话崩溃或电脑重启 | task 落盘独立于 session；超时变 `orphaned`，提示用户恢复/取消，不自动重派 |
| bot 自放大 | manager 递归派活、worker 互相派、扇出过大 | `depth<=3`、`fanout<=4`、禁止自派；连续拒绝或超时打开 circuit，UI 有恢复按钮 |
| 付费越权 | bot 试图代批或伪造“已批准” | HTTP/UI 同源审批闸保持不变；非 UI 请求稳定返回 `APPROVAL_REQUIRED` |
| 重启导致重复 provider 调用 | owner outcome 未知时直接 retry | 继承 `reconcile_required` 语义，先 reconcile，绝不盲重提交（`jobs.ts:120-133`） |
| 上下文污染 | 直连 worker 与 manager 共用未标记历史 | 每个 bot 独立 sessionRef；跨 bot 只传脱敏 task 摘要和引用 |
| 提示词/密钥泄漏 | 事件或 `.muweave` 写入原文 | 事件 schema 禁止 prompt/provider/body/path/token 字段，写入前做敏感字段拒绝 |

## 9. 分期落地

### P0：先让“任务可追踪”成立

1. 增加 Bot/Task/Event/Idempotency 的 schema、原子读写和校验，不接 UI。
2. 给 job 加可选 `requester`/`traceId`，保持旧记录兼容；建立独立幂等索引。
3. 增加 `bot.list`、`task.create/get/list`、`bot.trace` 的只读与最小写 RPC。
4. 在错误、重启、审批等待、reconcile 和取消路径写脱敏事件。
5. 验收：同一幂等键不产生两个 task/job；深度、越权、自派返回稳定错误码；重启后能恢复 task 视图；旧 jobs/operations 文件仍可读。

### P1：管理 bot + 直连 worker 的最小可行产品

1. roster 默认创建 1 个 manager，允许用户创建/暂停最多 6 个 worker；每个 worker 绑定独立 DSH sessionRef。
2. manager 获得结构化 `task.assign` 工具；UI 增加 task tree、bot 状态、待审批和“打开 bot”。
3. `@bot-id` trigger 与现有 `@` 元素 trigger 并列；选择 bot 后调用 `openSession(sessionRef)`，失败必须显式提示。
4. job 卡显示 `requester.botId`，保留能力 owner；进度页通过 trace 连接 task/job/event。
5. 验收：用户可从 manager 派一个免费任务给 worker、直连 worker、看到回执、取消并恢复；付费任务停在 UI 审批；断网/重启不重复提交。

### P2：可信赖编排

级联取消、孤儿任务扫描、人工确认重派、按 manager/task subtree 的预算 envelope、事件查询过滤、worker 的 `read_only/circuit_open` 状态、审计导出。

### P3：无人值守（单独决策，默认不做）

只有在用户明确选择后，才设计预授权预算、硬上限、时间窗、provider allowlist、最大损失、人工 kill switch 和每日对账。此阶段会改变 `host.ts:1614-1621` 所代表的安全假设，不能作为 P1 的“顺手增强”。

## 10. 需要主人拍板的三个产品选择

1. **manager 是否永远不能代批付费？** 我的建议是永远不能；无人值守应是单独的高风险模式。
2. **bot 是不同权限域，还是同一权限域下的不同人格？** 只有需要不同权限、上下文和审计时才建立多个 worker；若只是语气不同，用一个 session/preset 的 persona 变体即可。
3. **跨 bot 上下文是否共享？** 建议独立 session + 显式摘要/引用。共享隐式历史较省 token，但会污染记忆且无法证明是谁做出的决定。

## 11. 验证记录

执行：

```bash
NODE_OPTIONS=--localstorage-file=temp/vitest-localstorage-fresh-20261126.json node_modules/.bin/vitest run
```

结果：`31 passed` 测试文件、`241 passed` 测试、`1 failed` 测试。唯一失败是 `tests/kit.test.ts` 的 `preset-muweave-creator` 与本机安装的 `@deepseek-ai/dsh-web-app/presets/ptc.patch.yml` 对比；当前 Air 未安装该 DSH 包，失败差异是 `tool-office` 与 `tool-plugin-market` 的本机 preset 行不一致。`tests/theater.test.tsx` 单独用新的 localStorage 文件运行通过（4/4）；因此没有把共享 localStorage 残留误判为代码缺陷。

本文件是设计输出，不是实现承诺；未修改源码、schema、preset 或测试。
