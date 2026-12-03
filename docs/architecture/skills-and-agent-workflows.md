# v13.2 创作技能与工程 Agent 工作流

## DSH 的七个 Runtime Creator Skills

Kit 在 `muweave-creator` preset 的 `role: 'agent'` 子插件里，把 `MUWEAVE_RUNTIME_SKILLS` 注册给宿主 skills 服务，把窄工具注册给 PTC。宿主侧的 `role: 'host'` 挂载 RPC。会话中输入 `/` 和中文关键词可以搜索五个带别名的创作技能；选中条目会插入完整的 `/<skill-name>`。CLI/MCP 和 Go 闭环两个技能使用注册名，闭环也可由“做剧”路由引入。[运行时注册](../../packages/dsh-muweave-kit/src/index.ts) · [中文触发词与选择行为](../../packages/dsh-muweave-core/src/client/triggers.ts)

| 技能 | 从对话进入 | 工具路由与停止条件 |
| --- | --- | --- |
| `muweave-drama-router` | `/做剧`、`/导演` | 先确定当前创作阶段。带 `muweave://element/…` 时用 `muweave_ref_resolve`。本地闭环先查 `muweave_project_status`，按需调用 `muweave_lint_shots`、`muweave_producer_ask`。遇到关卡把安全深链交给人。 |
| `muweave-eikona-visual` | `/定妆`、`/母版` | 用 `muweave_validate_eikona_spec` 检查 Sunburst 的完整模型名、像素 `WxH` 和 high quality。估价后申请任务，人工批准后方可生成。审阅与 handoff 完成后用 `muweave_bundle_sync` 刷新投影。 |
| `muweave-script-scene` | `/剧本`、`/钩子` | 先查 `.auctra/`，按官方 Scene Card 契约写草稿或候选。保留 `expectedRevision` 与 `idempotencyKey`，由人决定是否接纳修订。 |
| `muweave-storyboard-breakdown` | `/拆镜`、`/四轴` | 先查 `.scaena/project.json`，读取官方分镜摘要。`muweave_drama_shots_list` 与 `muweave_ref_resolve` 定位镜头和绑定资产，分别核对准入、冻结、验收、当前可用性。 |
| `muweave-schedule-plan` | `/排期`、`/档期` | `muweave_schedule_list` 查当前板，`muweave_schedule_plan` 给真实引用设置日期，`muweave_schedule_clear` 清除档期。同一引用重排会移动日期，操作可逆且无生成费用。 |
| `muweave-cli-mcp-assist` | `/muweave-cli-mcp-assist` | 指导使用 Creator CLI 的 `--json` / `--agent`、demo seed、stdio 或经鉴权的 HTTP MCP。外部客户端从 DSH 联邦 MCP 的 `tools/list` 发现工具，项目闭环状态来自 Go。 |
| `muweave-go-closure-studio` | `/muweave-go-closure-studio`，或从 `/做剧` 转入 | 核对实时 `closure.status` 的 `projectMatch`，用项目状态和 lint 指导 Producer。读 `muweave_list_taste_rules`，只将 active 规则用于本项目后续集。用 `#/app/<id>` 或 `#/agent` 交接人工决策。 |

### 一次费用请求如何停在正确的位置

1. Owner 生成走 `muweave_capability_catalog` → `muweave_capability_estimate` → `muweave_job_request`。向用户展示生成台待审批，再用 `muweave_job_status` 跟踪。不能通过 bash 直接执行 owner generate。
2. Go 项目花费走 `muweave_request_spend_approval`，同一申请带同一幂等键。`waiting_spend_approval` 交给人核对票据和金额；`waiting_bible_lock` 交给人锁定母版。遇到 HTTP 409 或 403，说明实际状态并等待处理。Agent、Bot、MCP 均无批准权限。
3. 仅凭返回的 `safe_refs`、已脱敏摘要和 Studio 深链交接。项目不匹配先校准工作区，Go 离线明确报告。保留 owner 数据库边界，避免将本地路径、原始提示词或凭据写入日志、学习记录或截图。[关卡和 Studio 路由](go-kernel-and-studio-bridge-v13.md)

## 工程与媒体工具链技能

这些技能由开发工作站或指定的媒体执行环境提供。它们的输出进入代码评审、媒体质检或验收证据；安装工程技能不会向创作者 preset 注册新的 PTC 工具。

| 技能 | 何时使用 | 可核验的结果 |
| --- | --- | --- |
| `herdr` | 在同一仓库并行施工，创建独立 Git worktree，将任务送到对应 pane | 工作树的分支、路径、pane ID 与 agent 状态，收回时有 commit 和验证输出 |
| `agent-launch` | 开始技术设计或实现之前，为指定 pane 确定模型、模式和权限 | 核对实际会话。Claude 设计使用 `--model opus --permission-mode plan`；Codex 接收限定文件的实现单 |
| `product-dev-chain` | 确定各角色的决策责任与交接顺序 | AGY 确定产品方向，一个 Claude 串行做技术设计，AGY 分配可验收的 Codex 工单并整合 |
| `consistency-audit` | 用已锁定 Series Bible 参考图逐镜核对后续集候选关键帧 | `consistency-audit.v1.json` 包含角色、服装、道具分数、缺陷和定向重试建议。通过要求总分至少 80 且无 blocker；`muweave_audit_check` 可校验契约 |
| `video-breakdown` | M4 参考视频拆解或研究导演节奏 | ffmpeg 切点和中点关键帧锚定时间码，多模态阅读补充节奏和镜头信息，形成 `beat-blueprint.v1.json`。M4 复用结构，保留原创角色和对白 |
| `dsh-plugin-development` | 新增 DSH 注册、RPC、浏览器 bundle 或插件打包 | 真实宿主 API、精确 fetch 路由、外置 React 和可加载的插件包 |
| `project-integration-test-evidence` | 运行集成或 E2E 验收 | 在 `temp/integration-test-runs/<run-id>/` 保存命令、环境、输出、退出状态及脱敏证据，关联实际运行的提交和目标 |
| `yeisme-frontend-quality-workflow` | 改动房间、浮层、布局、导航或可访问性 | 使用真实渲染检查交互、焦点、断点和主题，留存可复核的截图及失败位置 |

工程执行顺序、工作区清理条件和六层质量门禁见 [并行开发与验收流程](dev-workflow-and-gates.md)。
