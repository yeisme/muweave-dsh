# MuWeave DSH v10：无限空间参考墙与 Agent 资产权威引用设计规格

> 对应 OpenSpec 变更：[muweave-dsh-spatial-reference-canvas-v10](../../openspec/changes/muweave-dsh-spatial-reference-canvas-v10/proposal.md)  
> 房间与 Tab 权威映射：[tab-room-mapping.md](./tab-room-mapping.md)（严格维持 **10 个 DSH 插件包 / 12 个房间 / 29 个插件 stage tab** 不变）。

## 1. 目标与架构定位

v10 针对漫剧/短剧工业化制作中「300+ Eikona 视觉参考/候选图风格普查」「数十项 Scaena 四轴资产空间检视」「受控拖拽绑定」与「Agent 权威资产引用出口」四大痛点，在 `@yeisme/dsh-muweave-core/client/spatial-canvas/` 下沉了一套零第三方依赖的**空间参考墙引擎**，并在 `@yeisme/muweave-bundle` / Host RPC / MCP / Kit 建立脱敏、可双向定位的 **`muweave://element/...` Agent 引用协议**。

### 与 v9 工作室插件的清晰边界
- **不新增插件包或剧场房间**：`SpatialCanvas` 作为共享画布引擎嵌入既有房间 **`muweave-eikona`（`gallery`）**、**`muweave-drama`（`assets`）** 与 **`muweave-workbench`（`overview`）**；
- **零回归 v9 `dsh-muweave-canvas` 与 `dsh-muweave-assets`**：`muweave-canvas` 继续专注于世界观/分镜节点有向连线图与 Mermaid 导出，`muweave-assets` 继续承担跨集资产台账与双向引用矩阵。

## 2. 核心设计决策（已锁定 5 项）

| 决策项 | 锁定方案 |
| --- | --- |
| 1. 快捷键与视图模式 | **保留 `Alt+1..9`（`global` 作用域）与 Desk v8 `stage` 作用域（7 项快捷键）零改动**；在 `keymap.ts` 新增独立 **`'spatial'` 作用域**（`KeymapScope` 扩展为 `'global' \| 'calendar' \| 'palette' \| 'stage' \| 'spatial'`），注册 `spatial-reset`（`⌘0` / `Ctrl+0` / `mod+0`）双语义复位（有选中飞向选中包围盒，无选中回原点 `(0, 0)` `zoom=1`）与 `spatial-toggle-infinite`（`Shift+I`，非输入态）并与页内分段切换器 1:1 切换无限画布；Infinite 模式下 `WorkspaceShell` 启用 `immersiveCanvas` 收拢 `RoomHero` 最大化视口。 |
| 2. `<55%` Overview LOD + 批量媒体签发 | **Hybrid DOM + 零依赖 Canvas2D 双层渲染**：`zoom >= 0.55` 渲染 1024px Chunk 虚拟化 DOM 卡片；`zoom < 0.55`（手势回升 2% 滞回至 `0.57`）切为单层 `<canvas data-spatial-lod="overview">` 绘制 OKLCH `dominantTone` 色块与 `<=160px` LRU `ImageBitmap`（上限 512），共用 `SpatialIndex` 命中检测并在 jsdom 优雅降级。宿主新增 **`media.token.issue_batch`**（单批上限 64，超限 `muweave/batch_limit_exceeded`，缺失摘要进 `missing`），客户端 `SpatialMediaQueue` 微任务合批 + 12 并发解码 + 仅内存令牌。 |
| 3. 单滑块 `gap` ↔ 圆角/环/堆叠/Hero 联动 | 单滑块 `gap ∈ [0, 48]`（默认 `8px`，双击左侧图标复位 `8px`），支持 `⇧ + 捏合` / `⌘ + 滚轮` / 滑块实时调节。`effectiveGap = gap * min(1, zoom)`，`t = clamp(effectiveGap / 8, 0, 1)`，同步驱动 `cardRadiusPx = 12 * t`、`ringRadiusPx = cardRadiusPx + 2 * t`、`ringOffsetPx = 2 * t`、`stackEdgeOffsetPx = 4 * t`、`heroStartRadiusPx = cardRadiusPx`，在 `waterfall` 与 `infinite` 两种模式下 `<8px` 均平滑收敛至 `0px` 无缝直角马赛克。 |
| 4. 未裁切整卡 Hero Zoom + 受控拖拽绑定 Dock | 双击任意卡片（含半裁切卡片及 `<55%` Canvas2D 命中卡片）基于世界坐标与相机参数反算完整未裁切屏幕矩形，挂载于 `.mw-dsh-root` 顶层 Portal 执行 FLIP 飞出（`←/→` 切卡、`Esc` 返还焦点、`prefers-reduced-motion` 即时切换），直通 Eikona 详情 / 2-up & 4-up 对比台与 Drama `ShotInspector`。拖卡（`>6px`）浮现位于悬浮 Agent 安全区之上的 Bind Target Dock（配键盘/按钮对等操作）：角色/场景母版槽走受控 `eikona.asset.bind`（含 `idempotencyKey`）、镜头槽走 `shot.media.link`、对比/`@` 槽零写入。 |
| 5. 「Copy link for agents」与双向 Agent 闭环 | 默认输出紧凑 `[MuWeaveRef uri=muweave://element/... owner=... ref=... digest=sha256:12hex ...]`（多选输出带头部的 Markdown 列表，受 `32768` 字节上限与截断计数约束），并提供次要 `uri_only` 模式；全程 fail-closed 拦截密钥、宿主机路径、原始 `promptExcerpt` 与临时媒体令牌，剪贴板失败提供可复制回执浮层。一键 `@` 注入（`<=8` 逐枚注入，`>8` 折叠为受 `32 KiB` 约束的分组芯片）+ `pendingFocusRef` 反向回跳定位居中。 |

## 3. 数据契约、宿主 RPC、MCP 与 Kit 扩展

### 3.1 `@yeisme/muweave-bundle`（100% 向后兼容）
- **`schema.ts` & `consumer.ts`**：`MuweaveMediaBlobRefV1` 新增可选字段 `aspectRatio?: number`（`[0.1, 10]`）与 `dominantTone?: MuweaveOklchToneV1`（`{ l, c, h }`）；旧 v1 bundle 缺省时完全兼容。
- **`compiler.ts`**：在 `putCasBlob` 与 `normalizeEikonaPayload` 中使用纯 TypeScript 轻量图片头解析（PNG `IHDR`、JPEG `SOF0/SOF1/SOF2`、WebP `VP8/VP8L/VP8X`，零原生依赖）推导宽高与 `aspectRatio`，并生成非橙色低彩度（`c <= 0.05`，色相避开 `[30, 80]`）确定性 `dominantTone`；绝不直读 `.eikona/**` / `.auctra/**` / `.scaena/**` SQLite，随时可由 `muweave-bundle sync` 完整重建。
- **`agent-ref.ts`（零 Node 依赖，经 `consumer.ts` 与 `index.ts` 重导出）**：提供 `MUWEAVE_AGENT_REF_SCHEME`、`formatAgentRefUri`、`formatAgentRefLine`、`formatAgentRefsClipboard` 与 `parseAgentRefUris`。

### 3.2 `@yeisme/dsh-muweave-core` Host RPC、MCP（23 Tools）与 Kit PTC
- **Host RPC（继续复用唯一缓冲路由 `POST /api/muweave-dsh/rpc`）**：
  - `media.token.issue_batch`：单批上限 64 条，校验 `isSha256Digest`、`MEDIA_MIME_TYPES`、`sec-fetch-site` 与 CAS 存在性，媒体字节继续 100% 走 `GET /api/muweave-dsh/media` Range 服务；
  - `bundle.refs.resolve`：单批解析最多 64 条 `muweave://element/...` 引用，仅读取 `.muweave/` 物化元件并匹配子项（Eikona candidate / Scaena asset / shot），剥离宿主机路径、密钥与原始提示词，补充 `linkedShots` 与 `fourAxes`。
- **MCP Server（23 Tools / 12 静态 Resources + 1 动态 Resource Template）**：
  - 新增第 23 个只读工具 **`muweave_ref_resolve`**（仍 **零 `job.approve`**）；
  - 新增 `resources/templates/list` 暴露 `muweave://element/{elementId}`，并在 `resources/read` 支持动态读取 `muweave://element/...`（含 query 参数）。
- **Kit（`@yeisme/dsh-muweave-kit`）**：为 `muweave-creator` PTC Agent 注册只读工具 `muweave_ref_resolve`，并更新 `muweave-drama-router`、`muweave-eikona-visual`、`muweave-storyboard-breakdown` 运行时技能。

## 4. 空间布局算法与静态样式合规

- **双前沿径向均衡列布局（`layout.ts`）**：固定卡片世界宽度 `220`，按自然宽高比（钳位 `[0.35, 3.0]`，缺省 `0.75`）自 `(0, 0)` 以宽屏权重（`alphaX = 1.35`, `alphaY = 1.0`）上下双前沿均衡生长；拓扑元信息与 `gap` 解耦，拖动 `gap` 时 $O(1)$ 解析定位零列跳变，`gap = 0` 严丝合缝。
- **性能与样式门禁**：1,000 张卡建拓扑 + 1024px Chunk 建桶 + 100 次视口查询 `< 50ms`；全部动态坐标、间隙、圆角、选框与占位色调均换算为 `rem` 经 `--mw-sc-*` / `--mw-hero-*` 自定义属性注入，100% 通过 `tests/styles-static.test.ts`（零字面色、零 `px > 2`、零橙色色相、中性选中态、毛玻璃 `@supports` 包裹、`prefers-reduced-motion` 与 `:focus-visible`）。
- **单测与 E2E 验证证据包**：
  - 单元测试与 UI 集成测试：`tests/agent-ref.test.ts`、`tests/spatial-host-rpc.test.ts`、`tests/spatial-canvas-math.test.ts`、`tests/spatial-canvas-ui.test.tsx`、`tests/spatial-eikona-ui.test.tsx`、`tests/spatial-drama-workbench-ui.test.tsx`（及既有 `tests/muweave-mcp-server.test.ts`、`tests/kit.test.ts`、`tests/styles-static.test.ts`、`tests/keymap.test.ts`、`tests/stage-keyboard.test.tsx`）。
  - 实机 Playwright E2E（`scripts/fixture-workspace.mjs`、`scripts/make-demo-workspace.mjs`、`scripts/inner-e2e-runner.mjs`）：使用 320 张合成多宽高比 PNG 候选图离线 fixture 在 Chromium `1440×900` 实测瀑布流（`gap=8`）、马赛克（`gap=0`）、无限画布、`<55%` Overview LOD、未裁切 Hero Zoom、Drama `assets-view` 无限墙与 Agent Link → MCP `muweave_ref_resolve` 闭环，并输出 6 文件脱敏证据包至 `temp/integration-test-runs/<run-id>/`。
