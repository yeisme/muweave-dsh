# MuWeave DSH v11 产品重构与差异化规划（Product Brief）

> **状态**：产品边界已锁定（2026-11-28）  
> **角色定位**：Agent-Native AI 制片指挥舱（**对话原生的制片控制台**）——把重 3D、重 DAW 混音、重剪辑和内部 harness 调试工件彻底移出 DSH 插件；全力做透 **「引导做剧 × 制片决策图表 × 统一空间画布 × 中央资产库 × 原生工具卡片」**。

---

## 一、一句话定位与差异化矩阵

**MuWeave DSH 不做精剪时间线、伪 3D 人偶或波形混音台；它是住在高推理 Agent 宿主里的“AI 制片指挥舱”，帮个人与 3–20 人小工作室把「创意大纲 → 角色/场景定妆锁版 → 节奏/色彩/完备度过检 → 可控局部返工 → 移交精剪」做到最省心、最透明。**

| 对比维度 | 云端 SaaS 做剧平台（Seko / 即梦短剧 / 可灵灵动画布 / TapNow / LTX Studio） | 独立专业重端（`muweave-frame-studio` / `noemi-director` / 剪映） | **MuWeave DSH 插件（v11 锁定定位）** |
| --- | --- | --- | --- |
| **交互重心** | 云端封闭表单 + 绑定单一模型生图生视频 | 帧级 NLE 精剪、3D 机位打光、多轨音频母带 | **对话原生 + 画布选区双向引用 + 决策图表直接派活 + 受控 CLI/MCP 编排** |
| **工作流优势** | 在线零部署快速抽卡 | 精细后期交付与帧级控制 | **本地真源（`eikona`/`auctra`/`scaena`/`sonora`）+ 自带模型/BYOK + 跨集局部返工影响预览** |
| **明确边界** | — | 承担精剪、3D 导演预演、多轨混音 | **不与重客户端抢精剪/3D/DAW**；只做“从想法到资产与分镜锁版、质检并标准移交” |

---

## 二、明确砍掉的内容与归属转移（Cut List）

以下四类能力彻底离开创作者主视角，避免「样样都有、样样像玩具」：

| 移除项 | 涉及模块与契约 | 处置方式 | 正确归属 |
| --- | --- | --- | --- |
| **Pi 工件**（`pi-artifacts`） | `dsh-muweave-workbench`、`muweave-bundle` 默认 `.pi/` 采集 | 从创作者 UI、导航、Demo 展示和默认 `bundle sync` 中移除；`muweave-bundle` 仅保留历史只读兼容及显式 `--include-harness` 调试参数 | DSH 原生文件预览 / 开发者 CLI |
| **DSH 工件**（`dsh-artifacts`） | `dsh-muweave-workbench`、`compare-pane` | 从创作者 UI 中移除，不再维护重复的 JSON 工件对比页 | DSH 原生「轨迹」「上下文」Tab |
| **3D 导演台** | `packages/dsh-muweave-stage3d`、`stage3d-store.ts`、`stage3d.*` RPC、`muweave_stage3d_scene` MCP、`visual_3d` 预设 | **整体下线删除**（代码、Store、Host RPC、MCP 工具与打包清单） | 独立专业端 `noemi-director`；其渲染灰模成图作为视觉参考入资产库 |
| **音画台** | `packages/dsh-muweave-audio`、`audio-mix-store.ts`、`audio.mix.*` RPC、`muweave_audio_mix` MCP | **整体下线删除**（代码、Store、Host RPC、MCP 工具与打包清单） | 配音/音效通过 `sonora` 工具调用与审批卡完成；混音精剪导出交由 `muweave-frame-studio` / 剪映 FCPXML |

---

## 三、已锁定的信息架构与包整合决策（A1–A3）

1. **对话页顶部 Header（`conversation.view`）保持极简 4 个 MuWeave 创作 Tab**（A2）：
   - **`做剧总览`**：6 阶段制片引导、项目诊断与 8 张可行动制片决策图表、项目绑定抽屉（取代旧 Workbench `overview/pi-artifacts/dsh-artifacts`）；
   - **`创作画布`**：融合 v10 `SpatialCanvas` + 原 `dsh-muweave-canvas` 关系连线 + 原 `muweave-draft` 便签区的唯一空间画布；
   - **`资产库`**：彻底收编 `dsh-muweave-eikona` 与原 `drama/assets-view`、原 `dsh-muweave-assets` 的唯一中央资产库（A1）；
   - **`剧本与分镜`**：合并 `Script` 与 `Drama`（页内切「场次与双时间轴｜分镜表｜剧本-分镜对照｜导出移交」）（A2）。
2. **周边模块收口**（A3）：
   - **`muweave-draft`**：便签与灵感区融入「创作画布」，不再占独立包或房间；
   - **`dsh-muweave-schedule`**：保留为可选运维排期模块（剧场/更多入口可见，**默认不占对话顶部 Header**）；
   - **`dsh-muweave-kit`**：定位为底层 Agent 引擎（`muweave-creator` PTC 预设、运行时做剧引导技能、Template Registry 槽位表单、原生工具卡片与白名单 CLI 卡）。
3. **Phase 1 合并基线**：
   - 将主仓库未提交的 `spatial-reference-canvas-v10`（`packages/dsh-muweave-core/src/client/spatial-canvas/`、`packages/muweave-bundle/src/agent-ref.ts`、`muweave_ref_resolve`）与 `wt/header-arch`（commit `dd8b577`）的 `conversation.view` `mode: 'main'` 渲染机制合入统一基线。

---

## 四、四大核心支柱用户流程与功能要求

### 支柱 1：引导做剧能力（Guided Drama Production）

- **空白会话「开剧起手式」**（DSH `'conversation.hero.frame'` / `'conversation.hero.options'`）：
  - 当选中 MuWeave 创作者预设打开空白新会话时，展示 4 个一键启动卡：
    1. **一句话开新剧**：输入题材、集数、画幅（默认 9:16 60 秒）→ 引导 Agent 走「大纲 → 角色表 → 视觉圣经 → EP01 场次」；
    2. **长文/小说拆集**：粘贴原文 → 拆出 3 秒钩子、场次卡与角色/场景/道具清单写入资产库；
    3. **续拍下一集（复用资产）**：锁定上集已冻结「角色母版 + 场景圣经」，仅增量制作新集分镜；
    4. **已有项目体检补洞**：一键跑 `doctor` + `drama.qc.report`，给出 Top 3 阻塞项与一键修复动作。
- **输入框上方「1 行制片推进 Dock」**（DSH `'conversation.input.dock'`，可折叠）：
  - 实时由 `.muweave/` 与 Host 状态计算当前里程碑：
    `① 立项与圣经` → `② 剧本与节奏` → `③ 角色/场景定妆` → `④ 分镜与画布` → `⑤ 生成与质检` → `⑥ 导出移交`
  - 仅突出 **1 个最高优「下一步建议」CTA**（如「2 个主角缺冻结母版 → 派 Agent 补三视图」或「3 镜缺关键帧 → 估价并提交审批」）。
- **「修改影响半径」局部返工护栏**：
  - 修改已冻结母版或已配音场次台词前，展示下游受影响集数/镜头数/配音数及局部重跑估算，未受影响素材保持冻结。
- **决策分叉结构化确认卡**：
  - 通过 `muweave-creator` 技能约束 Agent 在题材基调、画风锚点、定妆 4 选 1 等分叉点给出紧凑结构化选项，而非长篇大论反问。

### 支柱 2：8 张 100% 真实数据驱动、可点击派活的制片图表

> **铁律**：全部字段直接源自 `.muweave/` 已有数据与 Host Ledger，缺失时显示明确空态引导，**严禁造假数据**；全部采用零第三方图表库依赖的纯轻量 SVG + 语义 Token（符合 `styles-static.test.ts`）；**每张图均支持点击定位画布/资产库或 `@` 注入对话派 Agent 修复**。

- **P0（首批交付 4 张）**：
  1. **C1 全集色彩与光影光谱带（Color Script Strip）**：基于 `mediaBlobs[].dominantTone`（OKLCH）与 `drama.storyboard_table` 顺序渲染，抓出跳色/偏色镜头；
  2. **C2 单集节奏与时长曲线图（Episode Pacing & Beat Chart）**：基于 `plannedDurationMicros` 与 `script.scene_card`（`beats / turn / stakes`），抓出前 3 秒无钩子、中段超长闷镜；
  3. **C3 镜头 × 媒体完备度热力矩阵（Shot Readiness Matrix）**：基于 `linkedMedia` + 审阅状态 + `drama.qc.report`，一屏定位缺失关键帧/视频/配音/QC 红灯并支持框选批量估价审批；
  4. **C4 资产四轴健康漏斗与跨集复用图（Asset Health & Reuse）**：基于 `drama.asset_readiness` 四轴与引用计数，揪出未冻结高危复用资产与未挂载废图。
- **P1（第二批 4 张）**：
  5. **C5 双时间轴与伏笔闭合图**（`script.timeline` + `setupPayoff`）；
  6. **C6 角色戏份占比与对手戏共现矩阵**（`characters` + `context_graph` + 镜头时长）；
  7. **C7 抽卡质量分布与返工热点图**（`eikona.assessment_card` + Host Job 重试计数）；
  8. **C8 单集成本结构与耗时账本**（Host Job Ledger + `timing.projection`——**严格区分已确认实付 / 待批预估 / 未知费用，未知绝不填 0**）。

### 支柱 3：产品级统一「创作画布」

- 将 v10 [SpatialCanvas.tsx](file:///Users/yeisme/workspace/muweave-dsh/packages/dsh-muweave-core/src/client/spatial-canvas/SpatialCanvas.tsx)、原 `dsh-muweave-canvas` 语义连线与原 `muweave-draft` 便签整合为单一画布：
  - **参考墙模式**：保留单滑块无缝马赛克（`gap 0↔48`）、`<55%` Canvas2D 鸟瞰 LOD、未裁切 Hero Zoom、2-up/4-up 盲审对比，补充按「色相 / 评分 / 角色」一键聚类；
  - **分镜故事流模式**：按「母版栏 → 场次 Frame → 镜头序列」自动泳道排布，语义连线表达母版继承、首尾帧衔接与修改影响链路；
  - **双向闭环**：套索框选多卡即出悬浮条（`@` 携带 `muweave://element/...` 发给助手 / 2-up 对比 / 受控 BindDock 写入 / 批量重绘估价），对话内点击 `muweave://` 引用可平滑飞移高亮卡片（`pendingFocusRef` + `⌘0`）。

### 支柱 4：原生 DSH 工具卡片 + 统一中央资产库

- **对话流原生工具卡片**（接入 DSH `'tool.call.toolview'`）：
  - `muweave_capability_estimate` / `muweave_job_request` → 内联费用与审批进度卡（模型/Sunburst 规格校验徽章、费用估算、槽位列表、批准入口与回执缩略图）；
  - `muweave_drama_qc_report` → 质检红绿灯卡（通过率与可跳转阻塞项）；
  - `muweave_ref_resolve` → 资产解析缩略图胶囊；
  - `muweave_drama_shots_list` → 紧凑分镜胶片条；
  - `muweave_bundle_sync` → 同步版本状态微条。
- **统一中央资产库**（整合 Eikona 与 Assets，吸收 Sooty 1.7.0 与 Refto 交互精髓并叠加做剧语义）：
  - 分类：`全部 | 角色 | 场景 | 道具 | 视觉参考 | 音色参考（仅元数据与试听，不做混音）`；
  - 三子视图：**正式资产与母版（锁版与四轴状态）**、**候选池与 2-up/4-up 定妆审阅（含 Sunburst WxH 校验）**、**跨集引用与修改影响矩阵**；
  - 7 项核心产品交互升级：
    1. **主体口袋（Subject Pockets）**：角色/场景/道具/视觉风格包与分集（`EP01..N`）以实体半透明口袋呈现（袋口探出 3 张真实缩略图、已锁母版置顶、左下角显示数量、右下角极简四轴状态点），支持 `Hide | Tiles | Compact` 三态与拖拽收纳；
    2. **抽卡候选叠（Candidate Piles）**：同一 `eikona.candidate_group` 或同镜多轮抽卡默认自动折叠为一叠（仅露已采纳母版或最高分候选 + 右上角叠数徽章），单击原地展开进入 `2-up / 4-up` 盲审定妆、一键设为母版升顶或驳回其余；
    3. **制片分诊侧栏（Triage Sidebar）**：可滑出左栏常驻待办清理数字（`全部资产（含叠数）`、`待审阅候选`、`未冻结高危`、`未引用资产`、`缺媒体镜头`、`已归档`）+ 智能切片（`已锁母版`、`高分 ≥85`、`规格异常`、`跨集复用 ≥2 集`）+ 主体口袋树；
    4. **浮动毛玻璃工具条 + 收纳式 View 弹层**：取消占高 180px 的大 `RoomHero`，改用顶部单行浮动工具条（口袋面包屑与中文全角括号计数 + 拼音/镜头号搜索 + 色调/四轴/规格过滤 + `视图` 弹层 + 检查器开关）；View 弹层提供「四视图连续切换（Grid / Masonry / Infinite / Matrix）」「独立 `Size` 与 `Spacing 0–48px` 双滑块（`<8px` 圆角/选框/堆叠边平滑收敛至直角马赛克）」「`Pockets` 三态」「排序」「`Item info` 角标按需开关（名称/版本尺寸/评分/标签/主色条/四轴徽章）」；
    5. **滑出式导演检查器（Slide-Over Inspector）**：大图 + 6 色主色板条（点色块按 OKLCH 相近色筛库）、规格与 Sunburst 校验 + `muweave://` 复制/定位、四轴状态条与克制系统蓝主操作按钮（`锁定为正式母版`）、跨集引用镜头列表与修改影响半径预览、标签 + AI 建议与导演连续性备注（Agent 调 `muweave_ref_resolve` 可读）、纯前端 `<2ms` 亮度/RGB 直方图 + 死黑/过曝裁切预警（`Clipped shadows / Clipped highlights`）；
    6. **全屏连续翻页 + 未裁切 Hero Zoom + 键盘盲审流**：双击（或 `Enter`）整卡 FLIP 飞出（半遮挡不裁切），支持 `← / →` 连续翻页、`C` 切 `2-up / 4-up` 同步对比、`A` 采纳、`X` 驳回、`@` 发给 Agent、`Esc` 飞回原位；
    7. **批量操作可撤销（Batch Undo）+ 多选悬浮栏**：`⇧+拖` 框选或 `⌘` 多选后底部浮出毛玻璃动作栏（`@` 发给助手 / `2-up / 4-up` 对比 / 归入口袋 / 绑定镜头 / 批量归档），所有批量整理动作支持 `⌘Z` 一步回滚与 5 秒撤销 Toast。

---

## 五、不可逾越的架构与安全约束

- **权威真源边界**：`.muweave/` 永远是 CLI 可重建的物化视图；禁止直读或写入 `.eikona/**`、`.auctra/**`、`.scaena/**` 内部 SQLite。
- **DSH 宿主规范**：所有 Host API 走缓冲路由 `/api/muweave-dsh/*`（绝不用 `ctx.connection.rpc.handle`）；浏览器 Bundle 外部化 `react`/`react-dom` 且绝不在启动时调用 `selectPanel`。
- **隐私与安全**：`.muweave/`、UI 存储、日志与测试证据严禁出现明文凭据（`sk-*` / `Bearer` / Cookie）、宿主机绝对路径、原始 Prompt 或思考链。
- **样式门禁**：严格通过 `tests/styles-static.test.ts`（零 `px > 2`、零硬编码颜色字面量、选中态禁止高饱和亮橙高亮、`prefers-reduced-motion`）。
- **视觉工艺规范**：四级灰阶骨架 + 极淡发丝线，卡片无描边无重投影，仅主操作按钮（锁定母版 / 生成批准）与进度条使用克制系统蓝，仅浮动工具条/弹层/检查器使用 `@supports (backdrop-filter)` 轻量毛玻璃，并实现 `prefers-reduced-motion` 与 `prefers-reduced-transparency`。
- **测试隔离**：所有部署与联调只允许使用 `~/.dsh-test`（端口 `3082`），严禁修改用户正式 `~/.dsh/profiles/web`（端口 `3081`）。

---

## 六、分阶段交付与验收准则

| 阶段 | 范围 | 核心验收标志 |
| --- | --- | --- |
| **Phase 1：减法与基线合并** | 合入 v10 `spatial-canvas` + `wt/header-arch`；删除 `stage3d` / `audio` / `Pi&DSH 工件 UI` / `draft` 独立房间；包与 MCP 瘦身 | `pnpm typecheck && pnpm build && pnpm test && pnpm pack:plugins` 全绿；`3082` 实机上无 `3D导演台/音画台/Pi工件/DSH工件` |
| **Phase 2：引导做剧 + 原生工具卡 + 统一资产库** | `conversation.hero.frame` 4 路径脚手架、`conversation.input.dock` 推进条、5 张 `'tool.call.toolview'` 卡片、Eikona 合并入唯一资产库 | 对话中调工具直接显示富卡片而非裸 JSON；资产查找、盲选与锁版在同一入口闭环 |
| **Phase 3：产品级统一创作画布** | 参考墙与分镜故事流双模式合体、场次泳道 Frame、Lasso-to-Agent 多选指令、反向聚焦 | 300+ 图缩放与 `⌘0` 丝滑，框选多图直接 `@` 进对话并可用 `muweave_ref_resolve` 还原 |
| **Phase 4：做剧决策图表体系** | 先交付 P0 四大图（C1~C4），验收后再交付 P1 四大图（C5~C8） | 零假数据，点击任一图表异常点可精准定位画布/镜头或 `@` 派给 Agent |
