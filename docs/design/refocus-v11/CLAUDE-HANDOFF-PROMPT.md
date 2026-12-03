# Claude 技术方案交接单（Technical Design Handoff — MuWeave DSH v11）

请以 **技术架构师** 身份（严格保持 `--model opus --permission-mode plan` 只读规划模式，**不得修改任何业务代码**），基于已锁定的产品方案输出完整技术设计规格，落盘至：

- 输出目标文件：`/Users/yeisme/workspace/muweave-dsh/docs/design/refocus-v11/TECH-SPEC.md`

---

## 一、必读上下文

1. 产品需求与锁定边界：[PRODUCT-BRIEF.md](./PRODUCT-BRIEF.md)
2. 仓库规范与禁区：[AGENTS.md](../../../AGENTS.md)
3. 现有 v10 空间画布规格：[spatial-reference-canvas-v10.md](../spatial-reference-canvas-v10.md)
4. 现有房间/Tab 映射：[tab-room-mapping.md](../tab-room-mapping.md)
5. Worktree `wt/header-arch`（commit `dd8b577` at `/Users/yeisme/workspace/muweave-dsh-worktrees/header-arch`）中关于 `conversation.view` 直接渲染 Studio 的修改
6. 已安装的 DSH 宿主客户端插槽真实 `.d.ts` 契约：
   - `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/types/client/contract/slots.d.ts`
   - `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-client-ui-tool/lib/types/client/contract/slots.d.ts`
7. 资产库交互参考拆解（Sooty 1.7.0 与 Refto 对比分析）：
   - `/Users/yeisme/Documents/deepseek-harness/default-workspace/sooty-211128/ANALYSIS.md`
   - `/Users/yeisme/Documents/deepseek-harness/default-workspace/refto-211127/PRODUCT-STYLE.md`

---

## 二、要求产出的内容（写入 `TECH-SPEC.md`）

0. **前端代码盘点与瘦身核算（Frontend Codebase Audit & Reconciliation）**：
   - 全量盘点当前 12 个包的前端代码体量与真实耦合（`dsh-muweave-core` ~35.5k 行含超大 `styles.ts`、`dsh-muweave-workbench` ~4.1k、`dsh-muweave-drama` ~4.5k、`dsh-muweave-eikona` ~2.4k、`dsh-muweave-kit` ~2.0k、`dsh-muweave-schedule` ~1.5k、`dsh-muweave-stage3d` ~1.2k、`dsh-muweave-canvas` ~0.86k、`dsh-muweave-script` ~0.81k、`dsh-muweave-audio` ~0.67k、`dsh-muweave-assets` ~0.52k，以及主仓未提交的 `v10 spatial-canvas` 与 `wt/header-arch` `dd8b577`）。
   - 给出精确到模块/文件级的 **`DELETE / MERGE / DECOMPOSE / REUSE` 核算表**与预计净减代码行数，明确 `dsh-muweave-core` 与 `styles.ts` 的模块拆分和 DSH 懒加载 CJS 包体积控制方案（确保外部化 React/ReactDOM 且通过 `tests/styles-static.test.ts`）。
   - 给出整合基线步骤：如何无损合入主仓未提交的 `v10 spatial-canvas` 与 `wt/header-arch` `dd8b577` 到干净集成分支后，再立刻拆出 Phase 1 Codex 施工单。
1. **目标 Monorepo 包拓扑与迁移/合并矩阵**：
   - 明确哪些包删除（`dsh-muweave-stage3d`、`dsh-muweave-audio`）、哪些包合并（`dsh-muweave-eikona` → `dsh-muweave-assets`；`dsh-muweave-script` + `dsh-muweave-drama` → 统一「剧本与分镜」Tab 或包合并策略，对比兼容性选最优）、以及 `dsh-muweave-workbench` / `dsh-muweave-schedule` / `dsh-muweave-kit` / `dsh-muweave-core` 的职责边界。
   - 处理已安装测试/用户 `~/.dsh-test/profiles/web` 升级兼容策略（旧 pluginId / `workspace.tabs` 配置 / 旧 `stage3d` & `audio` 数据静默忽略与迁移）。
2. **协议、Schema 与 Host RPC / MCP 增量契约**：
   - `packages/muweave-bundle`：如何保留 `harness.*` 历史兼容性同时默认关闭 `.pi/` 采集（`--include-harness` 可选），以及图表/引导需要补充的派生投影字段（如 `dominantTone`、镜头状态、费用元数据 `costMeta` 等，严禁伪造 0）。
   - `dsh-muweave-core` Host RPC & MCP Server：需移除的 `stage3d.*` / `audio.mix.*` 接口与工具，需新增或扩展的只读聚合接口（例如 `guided.projection` / `impact.preview` / 费用与返工统计字段）。
3. **DSH 原生插槽技术接线设计**（必须核对宿主 `.d.ts` 真实签名与约束）：
   - `'conversation.view'`：4 个精简顶部 Tab（`做剧总览`、`创作画布`、`资产库`、`剧本与分镜`）的 `id` / `order` / `locale` 与剧场房间双向路由。
   - `'conversation.input.dock'`：1 行制片推进条的挂载、折叠态持久化与 Portal/z-index 约束。
   - `'conversation.hero.frame'` / `'conversation.hero.options'`：空白新会话开剧 4 路径脚手架仅在选中 MuWeave 预设/关联工作区时触发，不污染无关会话。
   - `'tool.call.toolview'`：5 个高频 `muweave_*` 工具卡片的 `preparing / start / result` 三阶段 UI 契约、安全脱敏展示与回退机制。
4. **客户端状态、图表算子、统一资产库与画布引擎设计**：
   - 6 阶段里程碑 & 下一步建议推导器纯函数签名；
   - P0（C1–C4）与 P1（C5–C8）共 8 张轻量 SVG 图表的统一数据投影层 + Chart-to-Agent 点击/框选动作契约 + `styles-static.test.ts` 合规方案；
   - **统一资产库（Asset Vault）交互与状态契约**：主体口袋分组与三态（`Hide / Tiles / Compact`）布局、抽卡候选叠（`Candidate Piles`）折叠/原地展开状态模型、分诊计数（Triage Counts）纯函数推导、`Size` 与 `Spacing` 解耦的 View 弹层配置与持久化、纯前端 Canvas2D 亮度/RGB 直方图 + 死黑/过曝裁切计算、以及批量整理 Batch Undo 台账与回滚契约；
   - 统一 `SpatialCanvas` 的「参考墙 ↔ 分镜故事流」双模式数据模型与 Lasso-to-Agent 协议。
5. **风险、回滚策略与 Phase 1 → Phase 4 Codex 施工工单拆分**：
   - 每个 Phase 给出文件级变更范围（MODIFY / NEW / DELETE）、依赖顺序和**可机判验收断言**，使 `agy` 可直接把 Phase 1 拆给 `codex` 隔离 worktree 实施。

> 注意：不要做产品范围取舍（已在 `PRODUCT-BRIEF.md` 锁定），专注架构、契约、兼容性与可实施拆解；**严禁修改任何业务源码**。如当前 `plan mode on` 下只允许写计划文件或只读输出，请确保在最终计划回复或允许的计划文件内完整输出上述全部章节的 Markdown 内容（标注建议落盘目标 `/Users/yeisme/workspace/muweave-dsh/docs/design/refocus-v11/TECH-SPEC.md`），便于 `agy` 回收落盘。
