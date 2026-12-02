# MuWeave DSH 设计文档索引

先按问题查阅。状态是文档治理标记，不等同于功能交付状态。

## v13.2 入口

| 查阅问题 | 当前依据 |
| --- | --- |
| 哪个房间或 Header Tab 负责这个界面？ | [六插件与七房间](../architecture/muweave-bundle-and-dsh-surfaces.md) |
| Go 如何推进关卡与跨集偏好，何时交给 Studio v12？ | [Go 内核与 Studio 图解](../architecture/go-kernel-and-studio-bridge-v13.md) |
| 哪个创作技能或工程 Agent 接单？ | [技能、触发词与工具路由](../architecture/skills-and-agent-workflows.md) |
| 怎样拆分 worktree、合并和验收 3082？ | [Herdr 流程与六层门禁](../architecture/dev-workflow-and-gates.md) |

## 历次交付与专题设计

| 文件 | 状态 | 一句话作用 | 何时读它 |
| --- | --- | --- | --- |
| [desk-v8-spec.md](./desk-v8-spec.md) | 现行 | v8 的调研依据、交付清单、验收状态和后续待做项 | 需要核对 P0/P1/P2、M1-M4、F1/F2/F3 或 arch P2 状态时 |
| [desk-v8-proposal.md](./desk-v8-proposal.md) | 现行 | v8 工作台的结构线与功能线方案及取舍 | 需要理解 v8 为什么按双轨推进时 |
| [project-features-next.md](./project-features-next.md) | 现行 | F1、F2、F3 的事实、状态映射与剩余边界 | 需要查看项目管理功能的事实、判断和依赖时 |
| [f3-spec.md](./f3-spec.md) | 现行 | F3 项目诊断的只读契约、异常映射和交互验收 | 需要核对已交付诊断契约或后续评审时 |
| [project-management-arch.md](./project-management-arch.md) | 现行 | 项目注册表、RPC 边界、P0-P2 架构验收 | 需要核对项目数据边界、错误码和长期兼容预留时 |
| [refocus-v11/TECH-SPEC.md](./refocus-v11/TECH-SPEC.md) | 现行 | v11 Phase 1–4 的 surface、协议、迁移、脚本和验收契约 | 需要核对 4 个 Header Tab、协议修订号 11、WO 边界或 3082 验收时 |
| [tab-room-mapping.md](./tab-room-mapping.md) | 历史快照 | v11 Phase 1 的 7 插件 / 8 剧场 room / 20 stage tab 与 4 个 Header Tab 源码映射 | 需要追溯 Phase 1 的 room、插件与 stage tab ID 时 |
| [drama-studio-v2.md](./drama-studio-v2.md) | 现行 | Drama Studio v2/v3 导演审片、6 轨媒体、Animatic、粗剪导出与多 Agent P3 规格 | 需要核对 `muweave-drama` v2/v3 RPC 契约、导出格式、UI 交互或 P3 级联取消时 |
| [tri-surface-cli-mcp-v5.md](./tri-surface-cli-mcp-v5.md) | 现行 | v5 三端合一（Creator CLI、Demo 种子、本地 stdio / 远程 HTTP MCP 与 UX 升级）规格 | 需要核对 `muweave` CLI、MCP 工具/鉴权或 Kit 接入向导时 |
| [orchestration-ecosystem-v6.md](./orchestration-ecosystem-v6.md) | 现行 | v6 多 Agent 编排控制面、能力预检、`demo.image.preview` 本地适配器与视觉收口规格 | 需要核对编排面板、`muweave doctor --capabilities` 或零费用本地适配器时 |
| [bridge-cut-export-v7.md](./bridge-cut-export-v7.md) | 现行 | v7 自定义引擎 Bridge、多集无损粗剪层与 FCPXML 1.10 / 剪映便携导出规格 | 需要核对 `adapter.custom.*` SSRF/零密钥围栏、`drama.cut.*` 或 `--bundle-dir` 导出时 |
| [qc-bible-review-deck-v8.md](./qc-bible-review-deck-v8.md) | 现行 | v8 连续性圣经、自动交付质检闸、离线甲方审片包 HTML、字幕导出与 9:16 安全区规格 | 需要核对 `project.bible.*`、`drama.qc.report`、`drama.shot.review.import` 或安全区叠加层时 |
| [modular-studio-tabs-v9.md](./modular-studio-tabs-v9.md) | 参考（历史） | v9 模块化顶栏与模块台的历史规格，当前清单见 v13.2 表面文档 | 需要追溯 `workspace.tabs.*` 迁移或模块台来源时 |
| [spatial-reference-canvas-v10.md](./spatial-reference-canvas-v10.md) | 参考（历史） | v10 无限空间参考墙与 `muweave://element/...` Agent 引用规格，当前入口见 v13.2 表面文档 | 需要追溯空间画布引擎或 Eikona/Drama 空间视图来源时 |
| [f1-delivery.md](./f1-delivery.md) | 参考（不改） | F1 的实现范围、证据、提交和已知未做项 | 需要核对 F1 已交付事实或验证数字时 |
| [schedule-v2-delivery.md](./schedule-v2-delivery.md) | 参考（不改） | 已交付的排期项目维度、legacy 处理与验证数字 | 需要核对排期归属判定依据时 |
| [f2-delivery.md](./f2-delivery.md) | 参考（不改） | F2 的实现范围、证据、提交和已知未做项 | 需要核对 F2 认领向导事实或验证数字时 |
| [README.md](./README.md) | 现行 | 本目录的阅读入口和时效性索引 | 进入 docs/design 目录时 |

## 想了解 v8 的专项设计与视觉依据

| 文件 | 状态 | 一句话作用 | 何时读它 |
| --- | --- | --- | --- |
| [desk-v8-p1-compare.md](./desk-v8-p1-compare.md) | 参考（不改） | P1 并排对比的专门交互与验收稿 | 需要追溯对比栏行为或差异摘要规则时 |
| [motion-spec.md](./motion-spec.md) | 参考（不改） | M1-M4 动效、reduced-motion 与死 hook 处置规格 | 需要核对动效约束或 M1-M4 证据时 |
| [mockup-v8.html](./mockup-v8.html) | 参考（不改） | v8 工作台的高保真静态稿 | 需要查看视觉意图而不是当前实现契约时 |

## 想了解较早版本或基础方向

| 文件 | 状态 | 一句话作用 | 何时读它 |
| --- | --- | --- | --- |
| [desk-v7.md](./desk-v7.md) | 已归档（被 desk-v8-spec.md 取代） | v7 项目管理、composer、工具集成和排期收尾记录 | 需要追溯 v8 之前的项目条、排期和工具目录背景时 |
| [desk-v6.md](./desk-v6.md) | 已归档（被 desk-v7.md 取代） | v6 macOS 视觉、keymap 和引用渲染方案 | 需要追溯 v6 的交互基础时 |
| [desk-v5.md](./desk-v5.md) | 已归档（被 desk-v6.md 取代） | v5 动效、排期手速和命令面板方案 | 需要追溯旧动效和排期交互时 |
| [desk-v4.md](./desk-v4.md) | 已归档（被 desk-v5.md 取代） | v4 排期、触发器、@/ 和悬浮分层方案 | 需要追溯房间与悬浮层的初始边界时 |
| [desk-v3.md](./desk-v3.md) | 已归档（被 desk-v4.md 取代） | v3 全宽 Desk、筛选浮层和命令面板方案 | 需要追溯工作台从卡片布局转向画布时 |
| [project-management-plan.md](./project-management-plan.md) | 已归档（被 project-management-arch.md 取代） | 项目管理候选方案、推荐方案和优先级 | 需要理解为什么采用独立项目注册表时 |
| [visual-polish-v1.md](./visual-polish-v1.md) | 已归档（被 visual-macos-v6.md 取代） | 首版视觉 token、外壳和共享原语 | 需要追溯视觉系统的初始约束时 |
| [editorial-v2.md](./editorial-v2.md) | 参考（不改） | editorial 视觉方向和五个房间的版式探索 | 需要理解 editorial 方向的来源时 |
| [visual-macos-v6.md](./visual-macos-v6.md) | 参考（不改） | macOS 液态玻璃 token 与边界 | 需要核对 v6 视觉 token 或玻璃使用边界时 |
| [theater-v1.md](./theater-v1.md) | 参考（不改） | 做剧剧场入口、座位交接和会话视图基础 | 需要理解剧场壳层和会话视图来源时 |
| [creator-platform-v1.md](./creator-platform-v1.md) | 参考（不改） | 创作者平台能力目录、估价、审批和 owner 交接边界 | 需要核对生成任务安全边界和 owner CLI 约束时 |

`已归档` 只表示该文档不再作为对应主题的主入口。交付报告和专项稿保留为事实证据，按索引中的“参考（不改）”读取。
