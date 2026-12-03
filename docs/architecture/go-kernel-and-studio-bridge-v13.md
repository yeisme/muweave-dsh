# v13–v13.3 本地 Go 内核与 Frame Studio v12

本机 `~/.yeisme/bin/muweave` 管理项目的五阶段闭环、圣经锁定、开销台账、跨集偏好和 Producer 会话。DSH 提供对话、待办与窄工具入口。Frame Studio v12 负责针对所选场次、分镜或母版的深度编辑。两端都以 Go 返回的项目、版本和审批状态作为推进依据。

```mermaid
flowchart LR
    Creator[创作者] --> DSH[DSH 剧场 / 对话 / 控制抽屉]
    Creator --> Studio[Frame Studio v12]
    DSH -->|RPC / SSE / media| Host[CreatorHostService]
    Host -->|loopback HTTP| Serve[Go muweave serve]
    Host -->|go.mcp.call| Bridge[GoMcpStdioBridge]
    MCP[DSH MCP 客户端] -->|38 个工具| Federation[联邦 MCP 服务]
    Federation -->|Go 工具| Bridge
    Bridge -->|stdio / 11 个工具| Binary[Go muweave mcp]
    Serve --> State[(.muweave/ Go 项目状态)]
    Binary --> State
    Studio --> Serve
    DSH -.->|安全深链| Studio
```

## Loopback Go Kernel Proxy 与工作区

`GoKernelHttpClient` 仅接受无用户信息、路径、查询或 fragment 的 loopback HTTP origin。默认 `http://127.0.0.1:4196`，可用 `MUWEAVE_KERNEL_URL` 指定。`/api/v1/project` 探测成功后，`closure.status` 汇总 `/api/v1/bible`、`/api/v1/cost`、`/api/v1/taste-rules` 和 assistant capabilities。传输不可达显示 `offline`，项目响应缺失必需字段显示 `unavailable`。媒体经 `/api/muweave-dsh/media?source=go-kernel` 转发指定缩略图，保留 ETag / HTTP 304 语义。[HTTP 客户端](../../packages/dsh-muweave-core/src/go-kernel/client.ts)

**`projectMatch` 关系到下一次操作作用于哪个项目。** 宿主先读所选工作区的 `.muweave/project.json` 中的 `project_id`，再回退到 `bundle.v1.json` 的 `projectId`，与服务端的 `project.project_id` 比对。`matched` 表示 ID 相符，`mismatch` 会在控制抽屉与关卡卡片提示，`unbound` 表示缺少工作区 ID。Go 离线时可能没有此字段。遇到不一致或未绑定，应先切换工作区或挂载目标项目并重读快照。这个提示负责发现串项目风险；审批请求另有 HTTP 校验。[宿主比对](../../packages/dsh-muweave-core/src/host/service.ts)

### v13.3 只读项目目录

`closure.projects.list({ workspaceId? })` 经宿主代理 loopback `GET /api/v1/projects`。客户端只投影公开字段：每项包含 `project_id`、标题和 `active`，可附阶段、集号、版本、时间、计数及金额。宿主过滤路径和凭据，再按 `active_project_id` 与现有工作区绑定计算 `projectMatch`。传入不安全的工作区标识会返回 `muweave/invalid_workspace`。[项目摘要解析](../../packages/dsh-muweave-core/src/go-kernel/types.ts) · [目录 RPC](../../packages/dsh-muweave-core/src/host/handlers/closure.ts)

成功信封内的 `status` 描述 Go 端的实际可用性。在线时返回 `ready`、`available: true` 和项目数组，目录可以为空。连接失败或超时返回 `offline`，旧版缺少该接口、服务报错或结构无效返回 `unavailable`。这两类响应均带 `available: false`、空列表、`active_project_id: null` 及脱敏原因。抽屉与工作台用目录辅助核对项目。遇到 `mismatch` 或 `unbound`，创作者可选择对应工作区，或经校验的 Studio `#/projects` 链接切换 Go 项目。DSH 查询只读取已有绑定，项目激活由 Studio 发起。[HTTP 客户端](../../packages/dsh-muweave-core/src/go-kernel/client.ts) · [Studio 深链](../../packages/dsh-muweave-core/src/studio-link.ts)

### v13.3 六步阶段显示契约

工作台、双闸卡、控制抽屉与浮动 Producer 共用 `formatLocalStageLabel`。`LOCAL_PRODUCTION_STEPS` 定义六步顺序，`resolveProductionStepIndex` 返回从 0 开始的索引。下表是中文版的显示值，英文界面使用同一契约的英文文案。[阶段映射与 Studio 路由](../../packages/dsh-muweave-core/src/go-kernel/stage-labels.ts)

| 六步进度 | 主阶段键 | 显示文案 | 同一步的细分状态 |
| --- | --- | --- | --- |
| 1/6 | `bible_lock` | 圣经锁定 | `intake` 立项拆解，`script_breakdown` / `breakdown` 剧本拆镜，`waiting_bible_lock` 待圣经锁定 |
| 2/6 | `spend_approval` | 预算批复 | `waiting_spend_approval` 待预算批复 |
| 3/6 | `camera_video` | 分镜成片 | `generation` 分镜成片，`frames_qa` 抽帧审计，`ready` 就绪 |
| 4/6 | `review` | 逐镜审片 | |
| 5/6 | `animatic` | 动态预演 | |
| 6/6 | `export` | 交付导出 | `exported` 已导出，`completed` 已完成，完成态索引为 6 |

未知阶段默认显示「制作中」，步骤索引回退到 2。推荐工坊按实际阶段选择：立项进入作品研读，剧本拆镜进入写作台，其余进入分镜台。

## SSE 首帧与轮询回退

```mermaid
sequenceDiagram
    participant UI as DSH 浏览器
    participant Relay as GoKernelEventRelay
    participant Go as Go HTTP
    UI->>Relay: GET /api/muweave-dsh/events?sinceSeq=N
    Relay-->>UI: 立即写入 connected 注释与可重放事件
    Relay->>Go: 共享一条 GET /api/v1/events 上游连接
    Go-->>Relay: project.switched / bible.locked / cost.updated / assistant.step
    Relay-->>UI: 过白名单、脱敏、带 seq 的事件
    alt 3 秒未打开或连续两次错误
        UI->>Relay: closure.events.poll(sinceSeq, limit=50)
        Relay-->>UI: events, latestSeq, connected
        loop 回退期间每 4 秒
            UI->>Relay: 携带最近游标轮询
        end
    end
```

首个注释帧是 `: connected seq=…`。即使暂时没有业务事件，浏览器也能收到响应；上游是否在线仍以实际连接与项目探测判断。宿主为订阅者共享 200 项脱敏环形缓冲，并发送 keepalive。客户端在 **3 秒建连超时** 后立即发起第一次 poll，随后间隔 4 秒。环形缓冲提供近期事件；重进房间时可用 `closure.status` 读取当前快照。[事件中继](../../packages/dsh-muweave-core/src/go-kernel/events.ts) · [浏览器传输](../../packages/dsh-muweave-core/src/client/closure-events.ts)

创作者在 Studio 切换活跃项目后，Go 发出 `project.switched`。SSE 与回退轮询共用事件处理逻辑，浏览器调用 `publishMuweaveDataChanged({ source: 'go-kernel' })` 通知订阅界面重读快照、目录和工作区匹配状态。[事件消费](../../packages/dsh-muweave-core/src/client/closure-events.ts)

## MCP 联邦与 Producer 路由

`muweave-dsh-mcp` 的 `tools/list` 注册 27 个 DSH 工具和 11 个 Go 工具，共 **38** 个。宿主通过 `MUWEAVE_BIN` 或默认的 `~/.yeisme/bin/muweave` 启动并复用 `mcp --stage all` 子进程。桥接层检查工具白名单、解析 `workspaceId`、校验文件参数的规范路径落在允许的工作区根目录内，并过滤凭据及输出中的宿主路径。需要确认二进制实际可用时读取 `go.mcp.list` 的 live 响应。[联邦注册](../../packages/dsh-muweave-core/src/mcp/server.ts) · [Go 工具与路径校验](../../packages/dsh-muweave-core/src/go-kernel/mcp-bridge.ts)

| 路由 | Go stdio 工具 |
| --- | --- |
| 环境与算子 | `muweave_doctor`、`muweave_operators_list` |
| 剧本 / 参考视频摄入 | `muweave_intake_m2`、`muweave_intake_m4` |
| 连续性审计 / 音频响度 | `muweave_audit_check`、`muweave_enhance_loudnorm` |
| 项目与分镜 | `muweave_project_status`、`muweave_lint_shots` |
| 费用申请 / 跨集偏好 / 导出 | `muweave_request_spend_approval`、`muweave_list_taste_rules`、`muweave_export_jianying` |

Kit 同时注册这 11 个 PTC 工具，并另提供 `muweave_producer_ask`。后者经 `closure.assistant.turn` 调用 Go `/api/v1/assistant/sessions/*/turns`。DSH 的 `go-producer` 可续接最近会话，向创作者展示脱敏的 `internal_trace[]` 步骤和 `pending_actions[]`，以 `safe_refs` 定位素材。[Kit 工具注册](../../packages/dsh-muweave-kit/src/go-tools.ts)

浮动助手（`FloatingAgentOverlay`）在 `go-producer` 面板复用已有的 `closure.status` 响应。Go 可用时，会话行显示本地化阶段和六步进度，SSE / 轮询连接状态单独显示。面板列出 `/status`（当前进度）、`/plan`（只读规划）、`/audit`（S2 审计）、`/budget`（预算核对）和 `/export`（交付检查）。输入 `/` 可按前缀筛选，点选只填入可编辑草稿，由创作者决定是否发送。[浮动助手](../../packages/dsh-muweave-core/src/client/floating-agent.tsx)

## Dual Hard Gates 与人的决定

```mermaid
sequenceDiagram
    participant Agent as Creator Agent
    participant Host as DSH 宿主
    participant Go as Go 内核
    participant Human as 创作者 / UI
    Agent->>Host: muweave_producer_ask 或申请开销票据
    Host->>Go: 助手 turn 或 Go MCP 请求
    alt 圣经未锁定
        Go-->>Host: 409 waiting_bible_lock（受阻的 turn）
        Host-->>Human: 打开 Studio canvas 的 Bible 视图
        Human->>Go: 审阅并锁定所需条目
    else 开销待批准
        Go-->>Host: pending 票据或 409 waiting_spend_approval
        Host-->>Human: 显示票据、镜头与金额
        Human->>Host: 同源浏览器显式批准该票据
        Host->>Go: closure.spend.approve 转交目标 approvalId
    end
    Go-->>Host: 新状态与事件
    Agent->>Host: 重读项目状态再继续
```

Go HTTP **409** 表示推进依赖人处理的前置条件。宿主将关卡码、上游 HTTP 状态和 Studio 链接放进 RPC 错误详情。`waiting_bible_lock` 导向 `#/app/canvas?view=bible`；`waiting_spend_approval` 导向 `#/app/storyboard?view=cost`。`muweave_request_spend_approval` 使用 `idempotency_key` 创建待审票据，费用分估算和已确认金额。

DSH 的 `closure.spend.approve` 仅接受创作者显式点击触发的同源请求。宿主校验 `Sec-Fetch-Site: same-origin` 与 `X-Muweave-Human-Action: 1`，来源或意图校验失败直接返回 HTTP **403**。Bot grants 禁止 `job.approve`、`closure.spend.approve` 和通配授权；MCP 不发布这两种批准动作。关卡和候选偏好分别进入 P1 与 P2 待办。[RPC 关卡处理](../../packages/dsh-muweave-core/src/host/handlers/closure.ts) · [HTTP 409/403 测试](../../tests/go-kernel-client.test.ts)

## 跨集偏好与 Studio 交接

`taste_rules` 属于 Go 项目。`muweave_list_taste_rules` 区分 `candidate`、`active` 和 `dismissed`。创作者在 UI 审阅来源和摘要，通过同源 `closure.taste_rule.toggle` 激活或弃用候选；`taste_rule.updated` 触发刷新。后续集复用同一项目的 active 规则，已弃用与待审记录保留各自状态。

Studio v12 的五个编辑器是 `#/app/analysis`（作品研读）、`#/app/script`（写作台）、`#/app/breakdown`（文本分镜）、`#/app/canvas`（创作画布）与 `#/app/storyboard`（分镜台）。`#/agent` 属于 Producer 会话入口。深链构造器验证 Studio origin（loopback HTTP 或显式 HTTPS），将裸 `ep02_shot_001` 规范为 `shot:ep02_shot_001` 并编码进 `focus`。只传允许的 route、引用与视图参数，丢弃不安全引用。DSH 只需交接定位信息，编辑与审批完成后再读 Go 状态。[深链实现](../../packages/dsh-muweave-core/src/studio-link.ts) · [v13 OpenSpec](../../openspec/changes/muweave-dsh-go-kernel-v13/specs/go-kernel-bridge/spec.md)
