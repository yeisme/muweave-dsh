` 到 `<!-- TECH-SPEC:END -->`）。
- **批准后动作**：① 将 BEGIN/END 之间内容原样写入 `/Users/yeisme/workspace/muweave-dsh/docs/design/refocus-v11/TECH-SPEC.md`；② 按 §5.4 执行 WO-1.0（基线集成 + OpenSpec 骨架，agy 亲自执行）后，按 §5.3 协议把 WO-1.1 起的工单派给 Codex 隔离 worktree。规划期间未修改任何业务源码。
- **验证方式**：每个工单的机判断言 + §5.8 验收总表（静态门禁、样式门禁、包预算、协议计数、隐私扫描、3082 实机冒烟、OpenSpec 校验）。

<!-- TECH-SPEC:BEGIN -->
# MuWeave DSH v11 技术架构与前端重构设计规格（TECH-SPEC）

> **落盘目标**：`docs/design/refocus-v11/TECH-SPEC.md`｜**状态**：待评审（2026-11-29）｜**产品边界**：以 [PRODUCT-BRIEF.md](./PRODUCT-BRIEF.md) 为准，本文不做范围取舍。
> **代码基线**：`develop@38f945a` + 主仓未提交的 v10（`spatial-canvas/`、`agent-ref.ts`、`muweave_ref_resolve`，2026-11-28 离线实机 E2E `20261128055402162-muweave-dsh-9d3cc948` 通过）+ `wt/header-arch@dd8b577`。
> **宿主基线**：已安装 `@deepseek-ai/dsh@0.2.2-rc.3`（`engines.dsh: >=0.2.2-rc.2 <0.3.0` 不变）。
> **硬约束（全文适用）**：`.muweave/` 只读物化视图；不读写 `.eikona/** .auctra/** .scaena/**`；Host API 只走 `/api/muweave-dsh/*` 缓冲路由；浏览器包外部化 `react`/`react-dom` 等 seed 模块；启动不调 `selectPanel`；零明文凭据/宿主机绝对路径/原始 Prompt/思考链；`tests/styles-static.test.ts` 全绿；联调只用 `~/.dsh-test`（3082）。

**目录**：§0 前端盘点与瘦身核算 · §1 目标包拓扑与迁移矩阵 · §2 协议/Schema/RPC/MCP 增量 · §3 DSH 原生插槽接线 · §4 状态/图表/资产库/画布契约 · §5 风险、回滚与 Phase 1–4 工单

## 0. 前端代码盘点与瘦身核算

### 0.1 实测体量基线（工作区 = `38f945a` + 未提交 v10）

| 包 | `src` 行数 | 主要文件（行） | `lib/client.js`（B） |
| --- | --- | --- | --- |
| `muweave-bundle` | 3,226 | compiler 1,714 · agent-ref 508（v10 未提交）· schema 417 · consumer 336 · cli 246 | —（node + browser consumer） |
| `dsh-muweave-core` | 35,588 | **client 20,528 / 47 文件**（styles.ts 7,995 · spatial-canvas/ 3,608 · theater/ 1,256 · index.tsx 718 · workspace-shell 611 · floating-agent 597 …）；host 侧 15,060（host.ts 2,760 · mcp/server.ts 1,259 · protocol.ts 965 · drama-export 938 · cli 797 · project-store 792 · custom-adapters 714 …） | 591,575（ESM 供外部消费者，DSH 不加载） |
| `dsh-muweave-workbench` | 4,093 | client 1,686 · stage-workbench 524 · claim-wizard 364 · diagnosis-panel 360 · stage-map 291 · binding-inspector 240 · project-panel 229 · compare-pane 176 · stage-axis 135 · index 88 | 749,110 |
| `dsh-muweave-drama` | 4,482 | client 1,924 · assets-view 948 · shot-inspector 766 · timeline-view 642 · side-by-side-view 190 | 772,143 |
| `dsh-muweave-eikona` | 2,399 | client 2,387 | 686,732 |
| `dsh-muweave-kit` | 2,030 | client 1,247 · index 539 · bot-tools 244 | 502,344 |
| `dsh-muweave-schedule` | 1,522 | client 986 · schedule-layout 282 · project-scope 162 · interactions 79 | 504,206 |
| `dsh-muweave-stage3d` | 1,178 | client 732 · projection3d 433 | 489,514 |
| `dsh-muweave-canvas` | 856 | client 843 | 479,753 |
| `dsh-muweave-script` | 810 | client 798 | 483,687 |
| `dsh-muweave-audio` | 670 | client 657 | 472,380 |
| `dsh-muweave-assets` | 520 | client 507 | 465,123 |
| **合计** | **57,374** | | **5,604,992**（10 插件） |

宿主侧规模：`RPC_ACTIONS` 65 个（`protocol.ts:128–194`，与 host switch 逐一对应）+ capability/job 12 个（`capabilities/service.ts:422–441`）+ bot/task 12 个 = **89 个 action**；MCP **23 工具 / 12 静态资源 / 1 资源模板 / 3 prompts**；kit 原生工具 **18 个**（`index.ts` 14 + `bot-tools.ts` 4），`muweave-creator` 预设无工具白名单（`muweave-kit-agent` 行全量注册）。

### 0.2 真实耦合事实（审计结论，决定拆分方式）

1. **core 被复制 10 份（浏览器）+ 10 份（宿主）**：`build-all.mjs` 把 core alias 到源码，客户端每包内嵌完整 core client（≈455 KB/份，CSS 字面量 167,381 B，11 个 `lib/client.js` 全部含 `.mw-s3d-*`）；宿主每包 `lib/index.js` 也内嵌完整 core（`build-all.mjs:139–153`）。
2. **跨副本状态全靠 `globalThis` 单例**：`__YEISME_MUWEAVE_THEATER__`、`_STYLES__`、`_FLOAT_STORE__`、`_GENERATION__`、`_SESSION_LOG__`、`_TABS__`（`module-manager.ts:81,128`）+ 宿主 `__YEISME_MUWEAVE_DSH_HOST_BUS__ = {service, routeRefCount, disposeRpc, disposeMedia}`（`host.ts:2679–2699`）。**首个副本构造唯一 `CreatorHostService`，其后副本的 options 被忽略**；样式、剧场座位同为先到先得。RPC client 与媒体缓存**不共享**（`rpc-client.ts:206`、`media-queue.ts:293`、`media.tsx:67`）。独立 MCP 桥（`mcp/server.ts:66–77`）另建一个服务实例写同一 pluginDataDir。
3. **注册面**：10 个插件都走 `registerMuweaveCreatorPlugin`；`pane.stageTabs` 全部传 `[]`（真实 Tab 写在各自 `WorkspaceShell` 内）；`CreatorPaneSpec` 的 `stageTabs/renderLeftTree/renderRightInspector/renderRightbarCompanion/companionId/companionTitle` 从未被读取；assets/audio 把 `group` 写进 `pane` 被忽略（`index.tsx:306`）。
4. **四处插件清单 + 三处 alias + 一处测试包清单各自维护**：`build-all.mjs:122–133`、`pack-plugins.mjs:12–23`、`run-integration-e2e.mjs:112–123`、`inner-e2e-runner.mjs:108–120`；`tsconfig.json` paths（无 project references，stage3d/audio 在 L78–89）、`vitest.config.ts`、`build-all.mjs` aliasMap；`styles-static.test.ts` `PACKAGES`（L11–23，删目录即 `readdirSync` 抛错）。
5. **工具双实现**：`drama_shots_list`、`drama_review_set`、`drama_export`、`project_diagnose`、`ref_resolve` 在 kit 与 MCP 各写一遍；kit `muweave_drama_review_set` 读 `data.record` 而宿主返回 `{review}`（`kit/src/index.ts:449` vs `host.ts:1727`），恒为 `undefined`。
6. **预设双清单且全部引用待删 room**：宿主 `workspace-tabs-store.ts:13–134`（default 显式列 11 个 room）与客户端 `module-manager.ts:21–64`（default `[]` = 全部）不一致；宿主对未知 room id 只做正则校验原样存取，客户端渲染期按已注册 room 过滤（`module-manager.ts:203–207,290–304`）。
7. **`.pi/` 采集门**：`bindings.piIncludeWorkspace`（`compiler.ts:1546`，`emptyBindings` 默认 `true` L364，已有 manifest 均为 `true`，无 CLI/RPC 可改；consumer 要求该字段为 boolean，`consumer.ts:74–76`）；DSH 工具工件（`compiler.ts:1552–1575`）**不受任何门控**；`ingestElementsUnlocked`（1303–1393）只合并不清理，关门后旧 `harness.*` 与 `ownerStates.pi` 仍在；唯一清理路径 `cleanAndRebuildBundle`（1696–1714）会连 CAS 一起清空且未暴露到 CLI；`sync` CLI 只有全局 `--workspace/--json/--agent`，且布尔 flag 会吞掉其后的位置参数（`cli.ts:21–44`）。
8. **已坏功能（v11 顺带处置）**：assets「绑定到镜头」缺 `handle` 必败（`assets/client.tsx:249–253` vs `host.ts:1528–1531`）、缩略图读不存在的 `mediaRefs`（`:198`）、四轴从未实现（`:103`）；script「采纳候选提案」无 `onClick`（`script/client.tsx:750–752`）；`muweave_bundle_overview` 标称只读却经 `recordDshToolArtifact`（`host.ts:643–665`）每次写一个 `harness.dsh_tool_artifact` 并整包 sync（也是 `dsh-artifacts` 页唯一数据来源）；⌘K 在 `.mw-dsh-root` 内被 `floating-agent.tsx:576` 与 `workspace-shell.tsx:194` 双处理；`keymap.ts` `calendar` 作用域无处理器；`ShortcutsHelpModal` 硬编码「Alt+1…7」；`pendingFocusRef` 无过期。

### 0.3 DELETE / MERGE / DECOMPOSE / REUSE 核算表（文件级）

**包级**

| 范围 | 动作 | 去向 | 行数 | Phase | 依据 |
| --- | --- | --- | --- | --- | --- |
| `packages/dsh-muweave-stage3d/**` | DELETE | —（noemi-director 承接；其 CAS 灰模快照作为镜头 `reference` 媒体继续留在资产库） | 1,178 | P1 | `stage3d.scene.get/save/reset`、`stage3d.snapshot.save` |
| `packages/dsh-muweave-audio/**` | DELETE | —（sonora 工具 + 剪映/FCPXML 承接） | 670 | P1 | `audio.mix.get/save/reset` |
| `packages/dsh-muweave-script/**` | MERGE → drama | `drama/src/script/{use-script-room.ts,DualTimeline.tsx,SceneCards.tsx,ContextGraph.tsx,CandidateDiff.tsx}` | 迁 ≈650 / 删 ≈160 | P1 | 删 `apply`/`index.ts`、重复 episode bar（305–341）、DOM 点击切 Tab（290–293）；修采纳按钮 |
| `packages/dsh-muweave-eikona/**` | MERGE → assets | `assets/src/vault/{candidates,masters,review,inspector}.tsx` | 迁并重构 ≈1,900 / 删 ≈480 | P2 | 删 `evaluateCandidateSpec`（448–477，重复 bundle `validateEikonaGenerationSpec`）、`index.ts`、与 vault 重复的 Hero/drop 装配 |
| `dsh-muweave-assets/src/client.tsx` 主体 | DELETE（保留 `apply` 注册） | vault 取代 | ≈470 | P2 | §0.2-8 三处缺陷 |
| `dsh-muweave-drama/src/assets-view.tsx` | MERGE → assets | `assets/src/vault/readiness.tsx`（四轴卡/表/空间墙） | 948 | P2 | 四轴实现 218–227 复用；子串启发式 `findImpactedShots`（72–86）由 §4.3 取代 |

**workbench**

| 范围 | 动作 | 去向 | 行数 | Phase |
| --- | --- | --- | --- | --- |
| Pi/DSH 工件：`client.tsx` 89–90、110、980–981、1017、1033、1296–1297、1309–1318 + `tabPiArtifacts/tabDshArtifacts/domainHarness` 键（专属 CSS 为 0） | DELETE | — | ≈60 | P1 |
| compare 接线：`client.tsx` 365、565–591、635–640、1236；死函数 `compareValue` 1221–1229 | DELETE | — | ≈45 | P1 |
| `compare-pane.tsx` | DELETE | 连带 `stage-compare`（`c`）`keymap.ts:37`、`stage-workbench.tsx:44,302`、`VariantBand` pin 189–198 | 176 | P1 |
| 成稿房间 `client.tsx` 1368–1640 + 12 个专用 import + ≈22 个 `draft*` 键 | MERGE → canvas | P1 原样迁 `canvas/src/flow-legacy.tsx`（`flow` 段）；P3 由 `deriveStoryFlow` + lanes 取代；删 `:1477` 自动 sync | 273 | P1/P3 |
| `stage-axis.tsx` | REUSE | 改造为 6 里程碑步进条 | 135 | P2 |
| `stage-workbench.tsx` | REUSE（部分） | `VariantBand/QueueRow/useJobs` → 做剧总览「进行中作业」 | 524 | P2 |
| `stage-map.ts` | DECOMPOSE | `groupElements` 保留；阶段判定 → `core/projections/guided.ts`；删 `harness → inspiration` 映射（L12） | 291 | P1/P2 |
| `project-panel / claim-wizard / binding-inspector / diagnosis-panel.tsx` | REUSE | `binding` / `diagnosis` 段 | 1,193 | 不动 |
| `index.ts` `muweave_bundle_overview` | MODIFY | 删 `recordDshToolArtifact` 调用（真正只读）；`domain` 枚举去 `harness` | ≈15 | P1 |

**drama / canvas / kit**

| 范围 | 动作 | 去向 | 行数 | Phase |
| --- | --- | --- | --- | --- |
| `drama/client.tsx` | MODIFY | 4 段 `scenes/storyboard/compare/handoff`；`assets` 段 P1 保留、P2 迁出 | 1,924 | P1/P2 |
| `drama/timeline-view.tsx` | REUSE | `handoff`（`drama.export.manifest` 8 格式 + 审阅导入） | 642 | — |
| `drama/side-by-side-view.tsx` · `shot-inspector.tsx` | REUSE | `compare` 段 · 分镜/资产库 Hero 详情 | 956 | — |
| `canvas/client.tsx` 自动布局与看板 UI（238–436、619–630） | DELETE | SpatialCanvas `lanes`/`pinned` 取代 | ≈450 | P3 |
| `canvas/client.tsx` outline（726–803） | REUSE | 画布侧栏「大纲与 Mermaid 导出」 | ≈80 | P3 |
| `canvas/client.tsx` `buildMermaidLocal`（129–141） | DELETE | 复用 core `exportCanvasMermaid` | 13 | P3 |
| kit 与 MCP 重复的 5 个工具定义 | DECOMPOSE | `core/src/tools/definitions.ts` 单一定义（顺带修 `review_set` 读错字段） | 删 ≈250 | P2 |
| kit `muweave_sync_bundle` | MODIFY | 更名 `muweave_bundle_sync` | — | P2 |
| kit `client.tsx:1237` `domains:['harness']` | MODIFY | 改为 `[]` | 1 | P1 |

**core client**

| 范围 | 动作 | 行数 | Phase |
| --- | --- | --- | --- |
| `styles.ts` → `styles/*.css.ts` 14 块（§0.6） | DECOMPOSE | 7,995 | P1 |
| └ stage3d `.mw-s3d-*` 6876–7058 + 尾段 7254–7257、7274–7279、7285–7287 | DELETE | 196 | P1 |
| └ audio `.mw-aud-*` 7059–7184 + 7258–7259、7269 + token 96–98 | DELETE | 132 | P1 |
| └ compare `.mw-compare-*` 4219–4429 + 4457–4468 + keyframes 2318–2321（壳层 395–447 通用分栏仍被 eikona/script 使用，保留） | DELETE | ≈227 | P1 |
| └ 成稿 `.mw-script-scene/.mw-draft-layout` 2537–2554 | MERGE → `canvas.css.ts` | 18 | P1 |
| └ 审计列出的死选择器（§0.6 清单） | DELETE | ≈150（估） | P1 |
| └ `.mw-sv-*`（1644–1854 段内仅 `DramaSessionView` 使用的部分） | DELETE | ≈120（估） | P1 |
| └ `.mw-ast-*` 7185–7251 · `.mw-canvas-*` 6760–6875 | DELETE（vault/spatial 块取代） | 67 · 116 | P2 · P3 |
| `session-view.tsx`（`DramaSessionView`，room id 硬编码 124/174/271） | DELETE | 292 | P1 |
| `composer-actions.ts`（零消费者） | DELETE | 182 | P1 |
| `composer-chips.tsx` 130–151 · `generation-jobs.tsx` `OrchestrationHealthBanner`（376–）· `editorial.tsx` `QuoteCard`（182–）· `tool-catalog.ts:76` `toolOwnerLabel` · `density.ts:52` `densityToCssVars` · `keymap.ts:46` 别名 | DELETE（零引用） | ≈150 | P1 |
| `command-palette.tsx:25–39` `THEATER_QUICK_ROOMS`（含 draft/stage3d/audio）；`workspace-shell.tsx:335–345` 把未注册 id 塞进 ⌘K | MODIFY（只列已注册 room） | ≈15 | P1 |
| `theater/module-manager.ts` 预设 21–64、`STUDIO_ROOM_IDS` 84 | MODIFY（v11 预设 + 迁移；与宿主共用一份定义） | ≈60 | P1 |
| `triggers.ts:126,177` harness 标签与 `AT_BARE_DOMAINS` | MODIFY | ≈4 | P1 |
| `workspace-shell.tsx` `CreatorPaneSpec` 6 个死字段 | DELETE | ≈25 | P1 |
| `index.tsx` `'drama-digest'` 分支、`export * from './spatial-canvas'` | MODIFY | ≈40 | P1/P2 |
| `shortcuts-modal.tsx:30–74` 硬编码清单 | DECOMPOSE（由 keymap 绑定表派生） | ≈45 | P1 |
| `keymap.ts` `calendar` 作用域；⌘K 双处理 | DELETE / MODIFY | ≈10 | P1 |
| `theater/registry.ts` `pendingFocusRef` | MODIFY（30s TTL） | ≈10 | P1 |
| 媒体 URL 缓存按副本隔离 | DECOMPOSE（版本化 `globalThis.__YEISME_MUWEAVE_MEDIA__`，只存 `{sha256→{url,expiresAt}}`） | ≈40 | P2 |
| `spatial-canvas/*` | REUSE + DECOMPOSE（引擎接口化、`SpatialIndex` 接 `SpatialTopologyV2`、note 节点 `agentRef` 可选） | 3,608 | P3 |

**core host / bundle**

| 范围 | 动作 | 行数 | Phase |
| --- | --- | --- | --- |
| `stage3d-store.ts` · `audio-mix-store.ts` | DELETE | 392 · 241 | P1 |
| `host.ts` 73–74、437–440、462–463、847–848、1968–2052（含 CAS 3D 快照 1993–2031） | DELETE（7 个 action 改返回 `muweave/action_retired`） | ≈100 | P1 |
| `host.ts` `dshToolArtifacts`（396–407）、`recordDshToolArtifact`（643–665）及 4 处带工件的 sync 传参（472、659、1086、1520） | DELETE（唯一调用方已删） | ≈40 | P1 |
| `protocol.ts` 183–189（RPC 名）、638（`visual_3d`）、705–836（`Stage3d*` / `Audio*`） | DELETE / MODIFY | ≈140 | P1 |
| `mcp/server.ts` 412、437–470、555–566、880–892、984–993 | DELETE（23→21 工具、12→10 资源） | ≈60 | P1 |
| `cli.ts` 10、15、26、92、94–95、448–479 | DELETE / MODIFY | ≈40 | P1 |
| `index.ts` 8–9 · `workspace-tabs-store.ts` 17、23–134 · `host.ts` 1930–1932 | DELETE / MODIFY（预设、迁移、default = 已注册全量） | ≈90 | P1 |
| `host.ts`（2,760 行单文件） | DECOMPOSE → `src/host/{bus,dispatch}.ts` + `handlers/<prefix>.ts`（零行为变化，降低 P2–P4 并行冲突） | 2,760 | P1 |
| `muweave-bundle/src/compiler.ts` 364、1182–1281、1546、1552–1575 | MODIFY（`includeHarness` 统一门控 `.pi/` 与 DSH 工件，默认关；新增显式 `--prune-harness`） | ≈40 | P1 |
| `muweave-bundle/src/cli.ts:21–44,178–193` | MODIFY（布尔 flag 白名单；`sync --include-harness/--prune-harness`） | ≈25 | P1 |
| `compiler.ts:185–201,330,733,819` 摘要色 | MODIFY（写 `toneSource:'digest_placeholder'`） | ≈6 | P2 |
| `agent-ref.ts` | REUSE（焦点 token / Lasso 载荷） | 508 | — |

### 0.4 预计净减（±15%，按上表行段累计）

| 阶段 | 删除/合并去重 | 新增 | 净变化 | 插件数 | 浏览器包（估） |
| --- | --- | --- | --- | --- | --- |
| P1 减法与基线 | −4,860 | +700（manifest、迁移、部署/预算脚本、4 Tab、surface、host 拆分胶水） | **−4,160（−7.3%）** | 10 → 7 | ≈2.9 MB（删 3 包 + 压缩） |
| P2 引导 + 工具卡 + 资产库 | −1,670 | +4,900 | +3,230 | 7 → 6 | ≈2.2 MB |
| P3 统一画布 | −850 | +1,180 | +330 | 6 | ≈2.3 MB |
| P4 图表 | −200 | +2,400 | +2,200 | 6 | ≈2.5 MB |
| **累计** | **≈ −7,580** | **≈ +9,180** | **≈ +1,600（+2.8%）** | **10 → 6** | **5.6 MB → ≈2.5 MB（−55%）** |

结论：纯瘦身去掉约 7,600 行（13%）；四大支柱新增约 9,200 行全部落在投影层与 owner 插件内，**浏览器下发字节减半以上**。

### 0.5 `dsh-muweave-core` 目标模块结构

```text
packages/dsh-muweave-core/src/
  protocol.ts            # +MUWEAVE_PROTOCOL_REVISION=11、Guided*/Chart*/Impact*/Vault* 类型；−Stage3d*/AudioMix*/visual_3d
  projections/           # NEW 纯函数（host + MCP + browser 共用，零 Node/React/DOM）
    measured.ts production-index.ts guided.ts impact.ts cost-meta.ts vault.ts histogram.ts story-flow.ts charts/{types,c1…c8}.ts
  tools/                 # NEW 工具单一事实源：names.ts、definitions.ts（kit 原生 + MCP 共用）、card-meta.ts（MuweaveToolCardMetaV1 + sanitizeCardText）
  host/                  # DECOMPOSE 自 host.ts：bus.ts（protocolRevision + 旧副本检测）、dispatch.ts、handlers/{bundle,media,project,eikona,script,drama,jobs,schedule,canvas,tabs,bot,guided,charts,impact,vault}.ts
  host.ts                # 兼容桶：re-export host/*（外部 import 路径不变）
  tabs-presets.ts        # NEW 宿主与客户端共用的 v11 预设与 room 迁移表（纯数据 + 纯函数）
  vault-overlay-store.ts vault-ledger-store.ts   # NEW（pluginDataDir 下 *.v1.json，0600 + temp/rename 原子写）
  mcp/server.ts          # 工具表改为引用 tools/definitions.ts
  client/
    index.tsx            # 瘦主桶：注册助手、剧场座位、浮动 Agent、壳组件
    surface.tsx view-router.ts register-once.ts   # NEW（§3.1）
    styles.ts + styles/*.css.ts                   # §0.6
    spatial-canvas/      # 引擎：+model.ts、engines/{radial,lanes,pinned}.ts、edges-layer.tsx、cluster.ts
    theater/ …           # 现有（预设改读 tabs-presets.ts）
```
子路径导出（`package.json#exports` + 三处 alias，由 `scripts/workspace-manifest.mjs` 统一）：`./client`、`./client/spatial`、`./client/styles/*`、`./projections`、`./protocol`、`./tools`。

### 0.6 `styles.ts` 拆分方案（保持 `tests/styles-static.test.ts` 零改动通过）

- 现状：`packages/dsh-muweave-core/src/client/styles.ts` 7,995 行 / 169 KB，其中 `MUWEAVE_CORE_CSS` 模板字面量 **167 KB**，被 10 个插件包各复制一份（≈1.67 MB 重复字节）；`mountMuweaveCoreStyles()`（文件尾 L7973 起）以 `globalThis.__YEISME_MUWEAVE_STYLES__` 引用计数挂载，**首个副本胜出**；全文件 **0 处** `prefers-reduced-transparency`；z-index 为 20+ 处字面值。
- 目标结构（每块是 `export const XXX_CSS = \`…\`` 纯字符串模块，无副作用）：

```text
packages/dsh-muweave-core/src/client/styles/
  tokens.css.ts      # --mw-* token 块（含 --mw-accent: #0A84FF、--mw-z-*、--mw-ch-*、--mw-edge-*）、深浅色、reduced-motion/transparency 全局规则
  base.css.ts        # .mw-dsh-root、按钮/输入/卡片原语、focus-visible
  shell.css.ts       # WorkspaceShell / RoomHero / stage tab / compare 3 栏 / .mw-session-studio-view
  theater.css.ts     # .mw-room-* / .mw-mod-* / 剧场页 / 会话头动作
  agent.css.ts       # shell.overlay 浮动 Agent、@ chip、/ trigger、进度条
  spatial.css.ts     # .mw-sc-* / .mw-hero-*（v10）+ v11 lanes/edges/notes
  guided.css.ts      # 推进条、开剧脚手架、hero chip（v11 新）
  charts.css.ts      # .mw-ch-*（v11 新）
  toolview.css.ts    # .mw-tc-* 工具卡（v11 新）
  vault.css.ts       # 资产库（吸收原 eikona / assets / drama assets-view 选择器）
  drama.css.ts       # .dr-* 剧本与分镜（吸收原 script 选择器）
  workbench.css.ts / schedule.css.ts / kit.css.ts / canvas.css.ts
  index.ts           # STYLE_CHUNKS = { tokens, base, … } 与 MUWEAVE_CORE_CSS = Object.values(STYLE_CHUNKS).join('\n')
packages/dsh-muweave-core/src/client/styles.ts  # 兼容桶：export { MUWEAVE_CORE_CSS, mountMuweaveCoreStyles, mountMuweaveStyleChunks } from './styles/index'
```

- 挂载：`mountMuweaveStyleChunks(chunks: readonly { id: StyleChunkId; css: string }[])`——每块一个 `<style data-mw-style-chunk="vault" data-mw-style-hash="<fnv1a>">`，全局表按 chunkId 记 `{hash, refCount}`；**新 hash 替换旧节点**（修 R2 首挂载者胜出）。`registerMuweaveCreatorPlugin` 默认挂 `tokens/base/shell/theater/agent`，插件经新选项 `styleChunks` 传入自己 import 的块常量（如 assets 传 `VAULT_CSS_CHUNK`、`SPATIAL_CSS_CHUNK`），未 import 的块被 esbuild 摇树剔除。全部 CSS 仍集中在 core `styles/`，静态门禁一处扫描即可覆盖。`mountMuweaveCoreStyles()` 保留为「挂全部」兼容入口（测试与旧调用点）。
- 顺带修复：`.mw-hero-title` 在 L1928（RoomHero）与 L7863（Hero 门户）重复定义且同优先级，后者覆盖前者——门户侧改名 `.mw-hz-title`；同时删除审计确认无引用的死选择器（`mw-tilt`、`mw-parallax`、`mw-spring-in`、`mw-metric(s)`、`mw-view-switch`、`mw-cmdk-menu`、`mw-dsh-badge`、`mw-stage-card*`、`dr-batch-count`、`dr-filter-group/-select`、`dr-import-feedback-panel`、`dr-media-slot-preview`、`dr-readiness-bar/-meta/-seg`、`mw-bible-swatch(es)`、`sc-reader-scene`、`sched-cal-header-title`、`mw-canvas-shell/-inspector/-mermaid/-node-head/-node-body`）。
- 删除：stage3d、audio、Pi 工件 / DSH 工件 / compare-pane、独立成稿房间专属选择器整段删除（精确行段见 §0.3 styles 行）。
- 新增静态断言（追加到 `tests/styles-static.test.ts`，原 11 条不改）：① `@media (prefers-reduced-transparency: reduce)` 存在且其中把所有毛玻璃面改为不透明 token 底；② `z-index:` 只允许 `var(--mw-z-…)` 或 `≤3`；③ 每个 `STYLE_CHUNKS` 块单独通过「无字面色 / 无 px>2 / 无橙色」检查（防止拼接掩盖问题）；④ `PACKAGES` 列表改为从 `scripts/workspace-manifest.mjs` 读取（删除包后不再漏扫/误扫）。

### 0.7 DSH 懒加载 CJS 包体积控制（外部化 React/ReactDOM + 预算机判）

实测基线（`packages/*/lib/client.js`，未压缩）：workbench 749,110 · eikona 686,732 · script 483,687 · drama 772,143 · canvas 479,753 · stage3d 489,514 · audio 472,380 · assets 465,123 · kit 502,344 · schedule 504,206 → **10 包合计 5,604,992 B**；其中每包 ≈ 455 KB 为 core 副本（assets 自有代码仅 507 行即达 465 KB）。已验证所有插件包均含 `require("react")`/`require("react-dom")` 且 **0 处** `__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED`（React 未被打包）。

| 杠杆 | 做法 | 预期 |
| --- | --- | --- |
| L1 删包删码 | stage3d / audio / script（并入 drama）/ eikona（并入 assets）+ 死代码段 | 插件数 10 → 6 |
| L2 压缩 | `build-all.mjs` 插件客户端构建加 `minifyWhitespace: true, minifySyntax: true`（保留标识符，栈可读）；新增 esbuild `onLoad` 插件对 `styles/*.css.ts` 模板字面量做 `transform({loader:'css', minify:true})`（仅构建产物，源码与静态测试不变） | 单包 −30%~−40% |
| L3 样式分块 | §0.6，插件只打包自己用到的块 | 非视觉插件 CSS −60% |
| L4 子路径入口 + 无副作用 | core 新增 `@yeisme/dsh-muweave-core/client/spatial`、`/client/styles/<chunk>`、`/projections`（纯函数）子路径（`build-all.mjs` aliasMap、`tsconfig.json` paths、`vitest.config.ts` alias 三处同步，统一由 `scripts/workspace-manifest.mjs` 生成并由测试校验无漂移）；`packages/dsh-muweave-core/package.json` 加 `"sideEffects": false`；主桶 `client/index.tsx` 删除 `export * from './spatial-canvas'`（审计：88 个符号仅 10 个有插件引用）；特性 UI（推进条/图表/资产库/画布泳道/工具卡）放在各 owner 插件包内，不进 core 主桶 | schedule/kit 不再携带画布/资产库/图表代码 |
| L5 可观测 | 插件客户端构建开 `metafile: true`，写 `.work/bundle-report.json`（每包 top-20 输入模块字节） | 回归可定位 |

预算机判（NEW `scripts/check-bundle-budget.mjs`，挂在 `pack:plugins` 末尾；预算存 `scripts/bundle-budget.json`，**只降不升的棘轮**，每个 Phase 验收后写入实测值 +5%）：

| 阶段 | 插件数 | 单包上限 | 合计上限 |
| --- | --- | --- | --- |
| Phase 1 结束 | 7 | 650 KB | 3.6 MB |
| Phase 2 结束 | 6 | 560 KB | 2.6 MB |
| Phase 3/4 结束 | 6 | 620 KB | 2.9 MB |

同一脚本断言：① 每个插件 `client.js` 以 `window.__ModuleLoader__.load({id:"@yeisme/…"` 开头；② 含 `require("react")`、不含 React 内部标记；③ 不含 `node:` 内置模块 require；④ 每包 `id` ∈ manifest 插件清单且无已删除包 id。

### 0.8 整合基线步骤（v10 未提交 + `wt/header-arch@dd8b577` → 干净集成分支）

冲突预判（已用 `git diff -U1` 核对 hunk 位置）：

| 文件 | v10 未提交改动 | `dd8b577` 改动 | 结论 |
| --- | --- | --- | --- |
| `packages/dsh-muweave-core/src/client/index.tsx` | import 区（L1–40）、`openTheater`（L170–216）、导出区（L549–634） | `RegisterCreatorPluginOptions.sessionView`（L134–144）、`sessionView` 渲染分支（L454–489） | hunk 不重叠，预期自动合并 |
| `packages/dsh-muweave-core/src/client/styles.ts` | L25、L97 两处小插入 + **L7256 尾部追加 672 行**（`--mw-sc-*`/`--mw-hero-*`） | **L7254–7256 尾部追加 14 行**（`.mw-session-studio-view`） | **必冲突**（同一尾部锚点）；解决 = 两段都保留，v10 段在前、`.mw-session-studio-view` 段在后 |
| `packages/dsh-muweave-{canvas,stage3d,audio,assets}/src/client.tsx` | 无 | 各加 1 行 `sessionView` | 无冲突（stage3d/audio 将在 WO-1.2 整包删除） |
| `tests/v9-modular-studio-ui.test.tsx` | 无 | +52 行 header tab 用例 | 无冲突；WO-1.2 改写为 v11 4-Tab 断言 |

步骤（由 agy/Claude 在主仓执行，**不派给 Codex**，因为涉及提交主仓未提交工作）：

```bash
cd /Users/yeisme/workspace/muweave-dsh
git switch -c feat/v10-spatial-canvas                    # 携带工作区未提交改动
git add packages/ scripts/ tests/ openspec/changes/muweave-dsh-spatial-reference-canvas-v10/ \
        docs/design/spatial-reference-canvas-v10.md docs/design/README.md docs/design/tab-room-mapping.md
git commit -m "feat(core,ui,mcp): v10 spatial reference canvas, agent refs and muweave_ref_resolve"
git add docs/design/refocus-v11/ && git commit -m "docs(design): v11 refocus product brief, handoff and tech spec"
#   docs/design-agent-bots-design.md 与 v11 无关：单独 docs 提交或保持未跟踪，不进入代码基线
pnpm install --frozen-lockfile && pnpm typecheck && pnpm build && pnpm test && pnpm pack:plugins   # Gate B0
git switch -c integration/v11 && git cherry-pick 4d70def dd8b577
#   styles.ts 冲突按上表解决 → git add → git cherry-pick --continue
pnpm typecheck && pnpm build && pnpm test && pnpm pack:plugins                                     # Gate B1
git worktree add ../muweave-dsh-worktrees/v11-p1 integration/v11                                   # Codex 施工起点
```

- 机判：`git log --oneline develop..integration/v11` 恰含 4 个提交（v10、v11 docs、`4d70def`、`dd8b577` 的 cherry-pick）；`git status --porcelain` 为空；Gate B0/B1 四条命令退出码均为 0；`rg -n "mw-session-studio-view" packages/dsh-muweave-core/src/client/styles.ts` 命中 1 次且 `rg -c "mw-sc-" …styles.ts` > 0。
- 其它 worktree 处置：`wt/header-assets`、`wt/header-canvas`、`wt/header-audio`、`wt/header-stage3d` 均只含一份 docs 设计 brief（已被 v11 取代）→ 不合并，v11 完成后归档；`wt/p0-visual`（基于 2026-11-26 `b38b414`，落后 develop 16 个提交，与 v10 的 eikona/workbench 改动大面积重叠）→ **不进基线**，其 `verdict-panel` / `stage-spine` 思路仅作 Phase 2/4 参考。
- 测试 profile 当前指向 `muweave-dsh-worktrees/header-arch/.work/*.tgz`；Phase 1 部署改指 `v11-p1/.work/`（见 §1.5 运行手册）。

## 1. 目标 Monorepo 包拓扑与迁移 / 合并矩阵

### 1.1 目标拓扑（12 包 → 8 包；10 个 DSH 插件 → 6 个）

```text
@yeisme/muweave-bundle ── schema · compiler（--include-harness）· consumer · agent-ref       ← CLI 权威物化视图
        ▲
@yeisme/dsh-muweave-core ── host/（总线·dispatch·handlers）· mcp · tools/（单一工具定义）· projections/（纯函数）
        │                   client/（注册助手·剧场·浮动 Agent·surface·spatial 引擎·styles 分块）
        ▲  esbuild alias 打包进每个插件（宿主包 + 浏览器 lazy-CJS 包）
 ┌──────┼───────────────┬────────────────┬─────────────────┬──────────────┬──────────────┐
workbench          canvas            assets             drama             kit            schedule
「做剧总览」        「创作画布」        「资产库」           「剧本与分镜」      Agent 引擎      排期（可选）
+推进条/开剧脚手架   +泳道/连线/便签     +统一 Vault（吸收    +原 Script 4 视图   +5 张工具卡     +「更多」入口行
+8 张图表 UI        （含原成稿）        eikona/assets-view） +导出移交           +PTC 预设/技能   （无 Header Tab）
```

### 1.2 包职责边界

| 包 | v11 职责 | 明确不做 |
| --- | --- | --- |
| `muweave-bundle` | `.muweave/` schema、CLI 采集（owner `--json`/handoff）、consumer SDK、agent-ref 编解码 | 不写 owner 私有库；默认不采 `.pi/` |
| `dsh-muweave-core` | 宿主 RPC/媒体路由与总线、MCP、工具单一定义、纯投影层、客户端共享引擎（剧场壳、浮动 Agent、`@`/`/`、SpatialCanvas 引擎、surface、样式分块） | 不放任何单一插件专属 UI |
| `dsh-muweave-workbench` | 做剧总览：6 阶段引导页、项目绑定/认领/诊断、8 图表 UI、`conversation.input.dock`、`conversation.hero.frame/options` | 不再展示 Pi/DSH 工件、不再有对比栏与成稿房间 |
| `dsh-muweave-canvas` | 创作画布：参考墙/故事流双模式装配、看板持久化（`canvas.board.*`）、便签、大纲与 Mermaid 导出 | 不再自带独立看板渲染器 |
| `dsh-muweave-assets` | 资产库：统一 Vault（口袋/叠/分诊/View 弹层/检查器/Hero 盲审/批量撤销）、四轴、跨集引用与影响 | 不做混音、不做 3D |
| `dsh-muweave-drama` | 剧本与分镜：场次与双时间轴（原 Script）、分镜表（QC/审阅/Animatic/粗剪）、剧本-分镜对照、导出移交 | 资产墙 P2 起迁出 |
| `dsh-muweave-kit` | `muweave-creator` PTC 预设、运行时技能、模板槽位表单（含 4 个开剧模板）、白名单 CLI 卡、`tool.call.toolview` 卡片 | 不提供批准类工具 |
| `dsh-muweave-schedule` | 可选排期 room + 「更多」入口 | 不占对话 Header |

### 1.3 合并策略对比与选型

**Script + Drama**

| 方案 | 做法 | 兼容性 | 包体积 | 结论 |
| --- | --- | --- | --- | --- |
| A. 包合并进 drama | script 源码迁入 `drama/src/script/`，删除 `@yeisme/dsh-muweave-script` | 需卸载 1 个 pluginId；room `muweave-script` 重定向到 `muweave-drama`（§1.4）；drama 的 `conversation.view` id 不变 | −1 份 core（≈455 KB 原始） | **选用**：一个 Tab 一个 owner，去掉 episode bar/场次阅读/DOM 切 Tab 三处重复 |
| B. 两包并存、drama 直接 import script 组件 | alias 打包 | pluginId 不变 | script 代码被打包两份 + 2 份 core | 否：纯增重 |
| C. 两包并存、script 向 drama 的分段注册表登记 | `globalThis` 分段注册表 | pluginId 不变 | 2 份 core | 否：再引入一个跨副本单例与版本错配面 |

**Eikona → Assets**：方向按 Brief 锁定（assets 的 pluginId/room `muweave-assets`/「资产库」名保留），但**代码基座取 eikona + drama `assets-view`**（assets 自身 UI 三处缺陷，§0.2-8），assets 原 `client.tsx` 只保留注册壳。

### 1.4 迁移矩阵（room / stage tab / pluginId）

| 旧 room（order / group） | 旧 stage tab | v11 room（order / group） | v11 段 | Phase | 处置 |
| --- | --- | --- | --- | --- | --- |
| `muweave-workbench`（41 / core） | `overview` · `bind-wizard` · `pi-artifacts` · `dsh-artifacts` | `muweave-workbench`（41 / core） | `guide` · `binding` · —（删）· —（删） | P1 段名、P2 内容 | P1 先改名不改内容 |
| `muweave-draft`（44.5，workbench extraRoom） | `draft` | `muweave-canvas` | `flow` | P1 | 原样迁入，P3 重做 |
| `muweave-eikona`（42 / core） | `gallery` · `masters` · `scores` · `spec-guard` | `muweave-assets`（43 / core） | `candidates` · `masters` · `candidates`（按分数排序）· `candidates`（`spec:'anomaly'` 过滤） | P2 | P1 期间 eikona room 原样保留（无 Header Tab） |
| `muweave-script`（43 / core） | `dual-timeline` · `scene-cards` · `context-graph` · `candidate-diff` | `muweave-drama`（44 / core） | `scenes`（段内 4 子视图同名） | P1 | 包合并 |
| `muweave-drama`（44 / core） | `storyboard` · `assets` · `timeline` · `side-by-side` | `muweave-drama` | `storyboard` · →`muweave-assets:masters`（P2）· `handoff` · `compare` | P1/P2 | |
| `muweave-canvas`（44.6 / studio） | `board` · `outline` | `muweave-canvas`（42 / core） | `wall` / `flow`（+ 侧栏大纲） | P3 | P1 保留 `board`/`outline` |
| `muweave-assets`（44.9 / studio） | `catalog` · `usage` | `muweave-assets` | `masters` · `usage` | P2 | |
| `muweave-stage3d`（44.7）/ `muweave-audio`（44.8） | `director-stage` · `camera-sheet` / `mixer` · `cues` | — | — | P1 | 删除 |
| `muweave-kit`（45 / ops）· `muweave-schedule`（46 / ops）· `muweave-modules` | 不变 | 不变 | 不变 | — | |

- 计数：v9/v10「10 插件 / 12 房间 / 29 tab」→ P1「7 插件 / 8 房间（含模块台）/ 20 tab」→ **v11 终态「6 插件 / 7 房间 / 17 tab」**；`conversation.view` MuWeave Tab：v10 1 个（做剧）/ header-arch 5 个 → v11 恰好 4 个。`docs/design/tab-room-mapping.md` 与本表同提交更新。
- `TheaterRoomGroup`：4 个创作 room 归 `core`，kit/schedule 归 `ops`；`studio` 不再有成员（类型值保留一个版本，标 deprecated）；`STUDIO_ROOM_IDS` 清空，删 assets/audio 的 `pane.group` 误用。
- 重定向表（`core/src/tabs-presets.ts`，宿主与客户端共用的纯函数）：

```ts
export const ROOM_REDIRECTS: Readonly<Record<string, string | null>> = {
  'muweave-draft': 'muweave-canvas', 'muweave-script': 'muweave-drama', 'muweave-eikona': 'muweave-assets',
  'muweave-stage3d': null, 'muweave-audio': null,
}
export const STAGE_TAB_REDIRECTS: Readonly<Record<string, { room: string; segment: string; params?: Record<string, string> }>> = {
  'muweave-script:dual-timeline': { room: 'muweave-drama', segment: 'scenes', params: { view: 'timeline' } },
  'muweave-eikona:spec-guard': { room: 'muweave-assets', segment: 'candidates', params: { spec: 'anomaly' } },
  'muweave-drama:assets': { room: 'muweave-assets', segment: 'masters' },
  'muweave-drama:timeline': { room: 'muweave-drama', segment: 'handoff' },
  'muweave-drama:side-by-side': { room: 'muweave-drama', segment: 'compare' },
  // …其余按上表逐条列出
}
export function migrateTabsConfig(cfg: WorkspaceTabsConfigV1, registered: readonly string[]): WorkspaceTabsConfigV1
```

### 1.5 升级兼容（`~/.dsh-test/profiles/web` 实测状态 + 用户本地配置）

| 对象 | 现状（已核实） | v11 策略 |
| --- | --- | --- |
| profile 插件清单 | `package.json` 的 `dependencies` 与 `dsh.profile.bundles` 都列着 10 个 `@yeisme/dsh-muweave-*`，tgz 指向 `muweave-dsh-worktrees/header-arch/.work/` | `scripts/deploy-test-profile.mjs` 同步改写两处（下方运行手册）；P1 退役 stage3d/audio/script，P2 退役 eikona |
| `workspace-tabs.v1.json`（pluginDataDir） | 例：`presetId:'director'`，`pinnedRoomIds` 含 `muweave-stage3d`/`muweave-draft`，`roomOrder` 含 11 个 room | **读时内存迁移**（`migrateTabsConfig`：重定向→去 null→去重保序；`visual_3d`→`director`；已注册但未出现的 room 追加到末尾且可见）；**首次保存才写回**并 bump `revision`；未知 id 保留在文件中但不渲染（插件临时卸载不丢配置）；预设语义改为「固定（pin）集合」，只有 `hiddenRoomIds` 能隐藏 room（修 §0.2-6 隐患）；宿主 `default` 改为 `[]` = 已注册全量 |
| 预设 id | 宿主/客户端各一份，均引用待删 room | 合并为 `tabs-presets.ts` 单一份：`default=[]`、`director=[workbench,drama,canvas,assets]`、`writer=[workbench,drama,canvas]`、`full_studio=[]`、`custom`；`visual_3d` 读写均映射为 `director`（MCP/CLI 输出 deprecation 提示，不再抛 `muweave/invalid_tabs_input`） |
| localStorage | `muweave.theater.room`、`muweave.theater.tabs.v1`、`muweave.cmdk.recent.v1`、`muweave.spatial.{workbench,eikona,drama-assets}.v1` 等 | `theater.room`/`tabs.v1`/`cmdk.recent` 读时重定向或过滤；`spatial.eikona`/`spatial.drama-assets` P2 起不再读取（纯视口偏好，无需迁移）；新增 `muweave.guided.dock.v1`、`muweave.vault.view.v1:<projectKey>`、`muweave.canvas.view.v1:<projectKey>`（均不含路径/令牌/会话 id） |
| 会话 View 偏好（DSH 持有） | 可能为 `muweave-drama`/`muweave-stage3d` 等 | 无需处理：`resolveActiveView` 对未注册 id 回落 Chat（§3.0-1） |
| 旧数据文件 | `stage3d-scenes.v1.json`、`audio-mix.v1.json`；stage3d 快照写入的 CAS PNG + 镜头 `reference` 链接 | 原样保留不读；`muweave doctor` 输出 `legacy_studio_data_present`（info 级）；CAS 参考图照常在资产库展示 |
| `.muweave/` 旧 `harness.*` | 已有 bundle 含 `pi_goal/pi_plan/dsh_tool_artifact` | 可读不展示；`sync --prune-harness` 显式清理（§2.4） |
| 混装风险 | 未卸载的旧包会持有宿主总线 | §5.1 R1：检测 + 阻断横幅，不接管 |

部署运行手册（NEW `scripts/deploy-test-profile.mjs`，只作用于测试实例）：

```bash
node scripts/deploy-test-profile.mjs --phase 1 --worktree ../muweave-dsh-worktrees/v11-p1 --dry-run   # 打印 dependencies / bundles 差异
node scripts/deploy-test-profile.mjs --phase 1 --worktree ../muweave-dsh-worktrees/v11-p1             # 执行
#  1) realpath(DSH_HOME) 必须等于 ~/.dsh-test，否则 exit 1（拒绝 ~/.dsh）；只操作 profiles/web；只重启 com.yeisme.dsh-web-test（3082）
#  2) 备份 package.json → package.json.bak-v11-<ts>
#  3) stale = 已装 @yeisme/dsh-muweave-* − manifest(phase)；DSH_HOME=~/.dsh-test dsh plugin --profile web remove <stale…>
#  4) 改写 dsh.profile.bundles：删 stale，按 manifest 顺序补齐 desired（非 MuWeave 条目位置不动）
#  5) dsh plugin --profile web add <worktree>/.work/<desired>.tgz …
#  6) launchctl kickstart -k gui/$(id -u)/com.yeisme.dsh-web-test；轮询 http://127.0.0.1:3082 的 host.info
#  7) 断言：dependencies 与 bundles 的 @yeisme/* 集合相等；protocolRevision===11；staleServiceDetected===false
node scripts/deploy-test-profile.mjs --rollback <ts>                                               # 还原备份并重装备份中的 tgz
```

可选（若对外分发）：为退役包各发布一个「墓碑版本」（`apply()` 只 `console.info('retired in v11')`，不挂路由、不注册 UI），覆盖安装即可让旧代码不再加载。

## 2. 协议、Schema 与 Host RPC / MCP 增量契约

### 2.1 版本与兼容原则

1. **只增不改**：已有 RPC/MCP/schema 字段语义不变；新增字段一律可选；删除只针对 stage3d/audio 与 Pi/DSH 工件 UI。
2. **退役而非 500**：被删 action 在 dispatch 层返回 `rpcFail('muweave/action_retired', { retiredIn: 'v11', action })`，MCP 被删工具返回标准 `unknown tool`。
3. **数据不迁移、不删除**：`stage3d-scenes.v1.json`、`audio-mix.v1.json` 留在 pluginDataDir 原样不读；stage3d 写入的 CAS PNG 与镜头 `reference` 媒体链接属正常视觉参考，继续在资产库可见；`.muweave/` 中旧 `harness.*` 元件可读不展示（§2.4）。
4. **诚实数据**：所有聚合字段缺失 = `Measured.unknown`，费用缺 `amount` = 未知；`computeDominantToneFromDigest` 产出的颜色只能用于 LOD 占位。

### 2.2 Host RPC 删除清单（P1）

| action | 读/写 | 位置 | 替代 |
| --- | --- | --- | --- |
| `stage3d.scene.get` / `.save` / `.reset` | R / M / M | `host.ts:1968–1992`，store `stage3d-store.ts` | 退役（noemi-director） |
| `stage3d.snapshot.save` | M（CAS PNG ≤2 MiB + 镜头 `reference` 链接） | `host.ts:1993–2031` | 退役；参考图改由 owner CLI 入库后 `bundle sync` |
| `audio.mix.get` / `.save` / `.reset` | R / M / M | `host.ts:2033–2052`，store `audio-mix-store.ts` | 退役（sonora 工具 + 剪映/FCPXML） |
| 内部：`recordDshToolArtifact` / `dshToolArtifacts` | 内存写 + 整包 sync | `host.ts:396–407,643–665` | 删除（唯一调用方 `muweave_bundle_overview` 改为纯读） |

保留（易误删）：`MEDIA_MIME_TYPES` 中的音频类型（`host.ts:244`）、Sonora SFX 模板（202–215）、`drama.export.manifest` 的字幕格式——它们不属于混音台。`RPC_ACTIONS` 65 → 58（P2–P4 再新增 9 个，见 §2.3）。

### 2.3 新增宿主 RPC（全部经 `POST /api/muweave-dsh/rpc`，`try/catch` → `{ ok, data, error }`）

| action | 读/写 | 请求 | 响应 `data` | 错误码 |
| --- | --- | --- | --- | --- |
| `host.info` | 读 | `{}` | `{ protocolRevision: 11, servedBy: string /*包名@版本*/, staleServiceDetected: boolean, retired: string[] /*已退役 action*/ }` | — |
| `guided.eligibility` | 读 | `{ workspaceId?: string /*宿主 workspace.list 的 id*/, cwd?: string /*仅内存比对 realpath，不回显、不落日志*/ }` | `{ bound: boolean; projectTitle?: string; bundleRevision?: string }`（不回传路径） | `muweave/workspace_unknown` |
| `guided.projection` | 读 | `{ workspaceId?, episodeRef?, sinceRevision? }` | `GuidedProjectionV1` 或 `{ unchanged: true, revision }` | `muweave/not_bound` |
| `guided.checkup` | 读 | `{ workspaceId? }` | `{ revision, doctor: { ok: boolean; findings: {code, severity, message}[] }, qc: { passRate: Measured<number>; red: number; yellow: number }, top: GuidedBlocker[] /*≤3*/ }` | `muweave/not_bound` |
| `impact.preview` | 读 | `{ target: ImpactTarget }` | `ImpactPreviewV1` | `muweave/ref_not_found` |
| `charts.projection` | 读 | `{ charts: ChartId[] /*≤8*/, episodeRef?, sinceRevision? }` | `{ revision, models: Partial<Record<ChartId, ChartModel>> }` | `muweave/batch_limit_exceeded` |
| `vault.overlay.get` | 读 | `{ projectId }` | `VaultOverlayV1 { revision, pockets: {pocketId,label,itemIds}[], archived: string[] }` | — |
| `vault.batch.apply` | 写 | `{ batchId /*idempotencyKey*/, ops: VaultOp[] /*≤200*/, expectedRevision }` | `{ batch: VaultBatchV1, revision }` | `muweave/revision_conflict`、`muweave/batch_limit_exceeded`、owner 透传码 |
| `vault.batch.undo` | 写 | `{ batchId, expectedRevision }` | `{ batch: VaultBatchV1, revision }` | `muweave/undo_conflict`、`muweave/not_undoable` |

- 投影计算全部调用 §4 纯函数（`buildProductionIndex` → `derive*`），宿主按 `(bundleRevision, ledgerRevision, overlayRevision)` 缓存最近 1 份 `ProductionIndex`，`sinceRevision` 命中返回 `{unchanged:true}`。
- 新增稳定错误码：`muweave/action_retired`（已删除的 `stage3d.*`、`audio.mix.*`，附 `retiredIn: 'v11'`）、`muweave/not_bound`、`muweave/revision_conflict`、`muweave/undo_conflict`、`muweave/not_undoable`、`muweave/workspace_unknown`。
- `protocol.ts` 新增 `export const MUWEAVE_PROTOCOL_REVISION = 11`；总线条目扩展为 `{ service, routeRefCount, disposeRpc, disposeMedia, protocolRevision, servedBy, staleServiceDetected }`，`CreatorHostService` 新增幂等 `dispose()`（停 `JobEngine` 轮询、清内存令牌）。总线已被无修订号/低修订号服务持有时**只标记不接管**（理由与守卫见 §5.1 R1）。

### 2.4 `muweave-bundle` 增量（100% 向后兼容）

- **harness 默认关闭（P1）**：
  - 新增 `MuweaveCompileOptions.includeHarness?: boolean`（默认 `false`），**同时门控 `.pi/` 采集（`compiler.ts:1546`）与 DSH 工具工件摄入（1552–1575）**；manifest 字段 `bindings.piIncludeWorkspace` 保留为 boolean（consumer 校验要求），语义改为「最近一次 sync 是否包含 harness」，新 bundle 写 `false`（`emptyBindings` L364）。
  - CLI：`muweave-bundle sync --include-harness`（开发者调试）与 `sync --prune-harness`（显式删除 `elements/harness/*`、对应 index 行与 `ownerStates.pi|dsh`，**不动 CAS**）；修复布尔 flag 吞位置参数的解析缺陷（`cli.ts:21–44` 改为布尔 flag 白名单）。
  - 默认 sync **不清理**已存在的 `harness.*`（避免对既有 bundle 做隐式破坏性改写）；DSH 侧 `bundle.elements.list` 默认过滤 `domain==='harness'`（`includeHarness:true` 才返回），`@` 触发源、Workbench、Demo 不再展示；MCP `muweave_elements_list` 保留 `harness` 作为显式过滤值（只读兼容）。
- **色调来源（P2）**：`MuweaveMediaBlobRefV1` 新增可选 `toneSource?: 'owner' | 'digest_placeholder'`；compiler 走 `computeDominantToneFromDigest`（`compiler.ts:185–201`，色相 85–355、低彩度的哈希色）时写 `'digest_placeholder'`，owner meta 提供时写 `'owner'`；consumer 导出 `isDigestPlaceholderTone(blob)`（缺 `toneSource` 的旧 bundle 以「与摘要重算结果深相等」判定）。分镜表 `mediaBlobs` 本就无尺寸与色调（1077–1082）→ C1 一律走客户端像素实测（§4.4）。
- **schema 事实约束**：四轴字段名为 `axes{scaenaAdmission, subjectFreeze, productionAcceptance, currentUsability}`（仅 `bundle.refs.resolve` 输出更名为 `fourAxes`）；「已锁母版」= `subjectFreeze` 就绪；候选分数用 `candidates[].overallScore`（`assessment_card.scores` 为 owner 原始未归一化数组，不得直接比较 85）；`candidates[].promptExcerpt` 是原始提示词，**任何 UI / 工具卡 / Agent 引用都不得输出**；跨集复用计数须由 `bindings.shotMedia` 推导（同 `host.ts:1323–1327`）；`drama.qc.report`、`timing.projection` 是 RPC 结果而非元件。
- **派生投影字段（只读、可重建、可缺省）**：consumer 读模型提供 `shotState(shot): 'ready'|'missing_media'|'pending_review'|'qc_red'|'unknown'`、`plannedDurationOf(shot): Measured<number>`；宿主侧 `costMeta`（§4.4 `CostMetaV1`）由 Job Ledger 计算，**不写入 `.muweave/`**。
- `bundle.refs.resolve` / `muweave_ref_resolve` 输出新增可选 `continuityNotes?: string`（来自连续性圣经，脱敏、≤2 KiB）。

### 2.5 MCP Server 增减

| 阶段 | 工具 | 静态资源 | 资源模板 | prompts |
| --- | --- | --- | --- | --- |
| 现状 | 23 | 12 | 1（`muweave://element/{elementId}`） | 3 |
| P1 | 删 `muweave_stage3d_scene`（437–453）、`muweave_audio_mix`（455–470）→ **21**；`muweave_workspace_tabs` 预设枚举去 `visual_3d`（入参仍接受并映射为 `default`）；`muweave_bundle_sync` 新增 `includeHarness?: boolean` | 删 `muweave://stage3d/scenes`、`muweave://audio/mix` → **10** | 1 | 3 |
| P2 | 新增只读 `muweave_guided_status`（= `guided.projection`）、`muweave_impact_preview`（= `impact.preview`）→ **23**；5 个与 kit 重名工具改由 `tools/definitions.ts` 生成 | 新增 `muweave://guided/status` → **11** | 1 | 3 |
| P4 | — | — | 新增 `muweave://chart/{chartId}`（只读 `ChartModel`）→ **2** | 3 |

始终保持：**零 `job.approve` 工具**（`tests/muweave-mcp-server.test.ts:56`）；`mcp/http.ts` 默认仅回环、非回环必须 token（90–95）。已知存量风险（不在 v11 改动范围）：未配置 origin 列表时 CORS 回显任意来源（48–62）——记入 §5.1 R11。

### 2.6 Kit 原生工具与单一定义

- `packages/dsh-muweave-core/src/tools/definitions.ts`：每个工具一条 `{ name, description, parameters (JSON Schema), output: { schema, render, presentationMeta }, rpc: (args) => {action, params}, mutates: boolean }`；kit `reg()`（`kit/src/index.ts:232–233`）与 MCP 工具表都从这里生成，消除 5 个重名工具的双实现（顺带修复 `review_set` 读 `data.record` 的缺陷）。
- 工具清单变化：kit 18 → 19（P2 新增 `muweave_drama_qc_report`；`muweave_sync_bundle` 更名 `muweave_bundle_sync`，toolview 仍认旧 key）；`muweave_bundle_overview` 去写副作用（P1）；`muweave_job_request` 在同一 anchor 重复申请时传 `requester.parentJobId`（为 C7 返工链补真实血缘，增量字段）。
- `muweave-creator` 运行时技能（drama-router / eikona-visual / storyboard-breakdown）新增「分叉点用 `ask_user_question` 给 2–4 个结构化选项」「修改已冻结母版前先调 `muweave_impact_preview`」两条约束；`muweave_sync_bundle` 字样同步更新。

## 3. DSH 原生插槽技术接线（以已安装 `@deepseek-ai/dsh@0.2.2-rc.3` 真实 `.d.ts` 与运行时注册实证为准）

### 3.0 契约核对表

| Slot | kind / scope | owner props（`.d.ts` 原文） | 已安装宿主中的真实注册实证 | MuWeave 用途 |
| --- | --- | --- | --- | --- |
| `conversation.view` | `list` / `session` | `ConvViewOwnerProps { inspectCall?, viewRequest: {view, focus} \| null, openView(view, focus), completeViewRequest() }` + Session 标准 props（`useConversation` / `useInput` / `inputActions`） | ui-chat `{id:'chat',order:0}`；ui-trajectory `{id:'trajectory',order:10}`（开发者工具关闭时被 `viewTabs()` 过滤）；experimental-stats `{id:'stats',order:40}`；均为 `{name,id,order,locale,label:()=>t(..),inject:sessionId=>..}` | 4 个创作 Tab |
| `conversation.input.dock` | `list` / `session` | `InputZone { session: SessionSnapshot, input: InputState }`；注释：fixed 浮层必须 portal 到 `document.body` | ui-goal `{name,id:'goal',order:10,locale,inject:sessionId=>({hooks})}` | 1 行制片推进条 |
| `conversation.hero.frame` | `hoc` / `root` | `HeroFrameOwnerProps { hero: boolean }`（+`children`） | brand-official `{name,id:'pixel-whale'}`，组件签名 `({hero, children})`，`hero` 为真时才画层并始终透传 `children` | 开剧 4 路径脚手架 |
| `conversation.hero.options` | `list` / `session` | 无专属 owner 字段；「rendered only with a Session」 | — | 紧凑状态 chip（关联/未关联） |
| `tool.call.toolview` | `keyed` / `session` | `ToolCallOwnerProps = ToolCallCommonProps & ({phase:'preparing',block:PreparingToolCall} \| {phase:'start',block:StartedToolCall} \| {phase:'result',block:ToolResultNode})` | action-cards `{name,key:'propose_action',locale}`；ui-skill `{name,key:'skill',locale}`；「a typo never renders / unclaimed keys use the generic row」 | 5 张卡（6 个 key） |
| `conversation.session.header.views.actions` | `list` / `root` | `{ entries, onOpen(id), onPinnedChange(id,pinned), onDismiss() }` | entry-customization `{name,id:'entry-customization',locale,inject}` | 排期 / 剧场「更多」入口行 |

关键运行时事实（全部已在安装包中核实）：

1. View Tab 名称由 `resolveSlotLabel(entry.options.label) ?? entry.options.id` 得出；每会话偏好 `readConversationViewPreference(sessionId)` 经 `resolveActiveView(tabs, preferred)` 解析，**已注销的 view id 自动回落 Chat**；超宽 Tab 折入 More，pin 状态仅存内存（插件重载即复位）。
2. `ToolCallCommonProps = { useDisclosure, callId, toolName, cwd?, home?, openFile, loadImage, inspect? }`；`ToolResultNode = { name, args: PartialArguments, call:{name,argsRaw}|null, content: ContentBlock[], isError, error?, meta?: unknown, parentCallId?, subCalls }`；`PartialArguments` 读器为 `keys/has/complete/text/textPrefix/value/stringLength/closed/invalid`，preparing 阶段参数可能不完整。
3. `muweave-creator` 预设挂载 `@deepseek-ai/dsh-tool-executor-ptc`：**只有 `run_code` 可被模型直调**，`muweave_*` 均以嵌套 SDK 调用出现（带 `parentCallId`），其 settle 事件保留「rendered result + 冻结的 presentation metadata」→ 即 `block.meta`。因此 toolview 必须按嵌套调用的 wire name 注册，并优先读 `block.meta`。
4. `inputActions`（Session 标准 props）提供 `captureInsertion(): TokenSpan`、`insertText(text, span): boolean`（修订号 CAS，草稿变化或提交锁定时返回 false）、`insertQuote(text, summary?)`、`setDraft(text)`、`submit()`。`QuoteSummary` 类型位于未随包发布的 primitives 类型中 → `insertQuote` 仅作特性探测的增强路径，`insertText` 为保证路径。
5. 根作用域（hero.frame）没有 `inputActions`；宿主公开的等价路径是 `ctx.uiWorkspace.startSession(workspaceId?, { agentPreset, prompt, whenDraftExists: 'replace'|'append'|'keep' })`（「Open the Workspace blank `connectWorkspace` resolves」，entry-customization 以 `agentPreset:'cordis', whenDraftExists:'append'` 使用）。
6. `ConversationBinding.activate(target)` 只激活 target 快照计算，**不切换可见 Tab**；宿主没有给插件「从 View 外选择 View」的公开 API，唯一入口是 View 自己收到的 `openView`。
7. Session 行（`ctx.sessions.list.getSnapshot().byId[sid]`）含 `blank`、`cwd`、`retainedBy.mainView`、`projectionValues.agentPreset`（core 现有 `resolveCreatorSessionId` 已在用）。

### 3.1 统一挂载基础设施（core）

- **`MuweaveSurface` 上下文**（NEW `packages/dsh-muweave-core/src/client/surface.tsx`）——所有「定位 / @ 派活」动作只调它，组件不再关心自己在剧场还是对话里：

```ts
export type MuweaveViewId = 'muweave-workbench' | 'muweave-canvas' | 'muweave-assets' | 'muweave-drama'
export interface MuweaveNavTarget { view: MuweaveViewId; focus?: MuweaveFocusToken; segment?: string }
/** muweave://element/... agent-ref URI，或 `mwf1:` + base64url(JSON{v:1,segment?,elementId?,subRef?,shotRef?,assetRef?,chart?,anomalyId?})；≤ 2048 字符 */
export type MuweaveFocusToken = string
export interface StageRefsOptions { header?: string; templateId?: string; mode?: 'structured' | 'uri_only' }
export type StageRefsResult = { ok: true; channel: 'composer' | 'floating-agent'; count: number; truncated: number } | { ok: false; reason: 'empty' | 'over_budget' | 'locked' }
export type MuweaveSurface =
  | { kind: 'theater'; roomId: string; navigate(t: MuweaveNavTarget): void; stageRefs(refs: readonly MuweaveAgentRefV1[], o?: StageRefsOptions): StageRefsResult }
  | { kind: 'conversation'; sessionId: string; viewId: MuweaveViewId; navigate(t: MuweaveNavTarget): void; stageRefs(refs: readonly MuweaveAgentRefV1[], o?: StageRefsOptions): StageRefsResult; request: { view: string; focus: string } | null; completeRequest(): void; inspectCall?(callId: string): void }
export function MuweaveSurfaceProvider(p: { value: MuweaveSurface; children: ReactNode }): JSX.Element
export function useMuweaveSurface(): MuweaveSurface
export function encodeFocusToken(t: Omit<MuweaveNavTarget, 'view'>): MuweaveFocusToken
export function decodeFocusToken(token: string): { elementId?: string; subRef?: string; segment?: string; chart?: string; anomalyId?: string; rawRef?: string } | null
```

- `stageRefs` 实现：对话面 = `formatAgentRefsClipboard(refs, { mode, maxBytes: 32768 })`（v10 `agent-ref.ts` 编解码器，fail-closed 脱敏）→ `span = inputActions.captureInsertion()` → `insertText(text, span)`；返回 false 时以新 span 重试 1 次，仍失败回落 `stageItemsToFloatingAgent` 并 Toast。剧场面 = 现有 `stageItemsToFloatingAgent`（≤8 逐枚、>8 折叠分组芯片）。**绝不自动 `submit()`**。
- `openView` 能力缓存：对话 View 首次渲染时把 `props.openView` 记入 `globalThis.__YEISME_MUWEAVE_VIEW_ROUTER__`（`Map<sessionId, openView>`，会话移除时清理）；推进条 / 工具卡这类非 View 入口导航时优先用缓存的 `openView`，无缓存则回落 `openTheater(layout, { roomId, ref })` + `publishPendingFocusRef`（用户触发，非启动期 `selectPanel`）。
- 单一 owner 原则（**不新增 seat**）：每个新插槽只由一个插件注册——推进条与开剧脚手架 = workbench（`src/guided/`），工具卡 = kit（`src/toolviews/`），「更多」行 = schedule，4 个 Tab = 各自 owner。现有 `joinTheaterSeat` 只继续承载 v9/v10 共享座位（剧场页、浮动 Agent、`@`/`/` 触发源、会话头动作）。core 新增 `registerOnce(key, register)`（`globalThis.__YEISME_MUWEAVE_ONCE__`）只防同一插件重复 `apply`/HMR 双注册。

### 3.2 `conversation.view`：4 个精简顶部 Tab 与剧场双向路由

| view `id`（= 剧场 room id） | `order` | `label`（zh / en） | `locale` | owner 插件 | 页内分段（`segment`，即 WorkspaceShell stage tab id） |
| --- | --- | --- | --- | --- | --- |
| `muweave-workbench` | 20 | 做剧总览 / Production | `muweaveWorkbench` | `@yeisme/dsh-muweave-workbench` | `guide` 引导 · `charts` 决策图表 · `diagnosis` 诊断 · `binding` 项目绑定 |
| `muweave-canvas` | 21 | 创作画布 / Canvas | `muweaveCanvas` | `@yeisme/dsh-muweave-canvas` | `wall` 参考墙 · `flow` 分镜故事流（Phase 1 过渡期：`board` 看板 · `outline` 大纲 · `flow` = 原「成稿」页原样迁入） |
| `muweave-assets` | 22 | 资产库 / Assets | `muweaveAssets` | `@yeisme/dsh-muweave-assets` | `masters` 正式资产与母版 · `candidates` 候选池与定妆 · `usage` 跨集引用与影响 |
| `muweave-drama` | 23 | 剧本与分镜 / Script & Shots | `muweaveDrama` | `@yeisme/dsh-muweave-drama` | `scenes` 场次与双时间轴 · `storyboard` 分镜表 · `compare` 剧本-分镜对照 · `handoff` 导出移交 |

规则：
1. `order` 取 20–23：位于宿主 `chat(0)` / `trajectory(10)` 之后、`stats(40)` 之前；`muweave-drama` 由 v10 的 20（「做剧」摘要）改为 23。
2. `locale = options.pluginNamespace`，`label = () => pluginT('roomTitle')`（**每个插件用自己的词典**，避免 seat 持有者是旧版本 core 副本时缺 key）；4 个插件的 `roomTitle` 统一改为上表产品名，剧场 room 名与对话 Tab 名一致。
3. 渲染沿用 `dd8b577` 的 `mode: 'main'`：`<div class="mw-session-studio-view" data-muweave-session-studio={id}>` 内套 `MuweaveSurfaceProvider({kind:'conversation',…})` 再渲染 `MainComponent`；v11 删除 `'drama-digest'` 分支与 `DramaSessionView`（进度线并入做剧总览页头与推进条）。
4. 焦点请求：`useConversationFocus(props, id)` —— 当 `props.viewRequest?.view === id` 时 `decodeFocusToken` → 切 segment / 设 `focusItemId` → `props.completeViewRequest()`（用 ref 防 StrictMode 二次执行；解码失败也必须 complete）。
5. 双向路由矩阵：

| 起点 → 终点 | 机制 |
| --- | --- |
| 对话 Tab → 对话 Tab | `surface.navigate()` → `props.openView(view, token)`；目标 View 消费 `viewRequest` |
| 对话 → 剧场 | `openTheater(layout, { roomId, ref })`（仅用户点击） |
| 剧场 → 剧场 room | `setActiveTheaterRoom` + `publishPendingFocusRef`（v10 现有），room 内 `usePendingFocusRef` / `consumePendingFocusRef` |
| 剧场 → 对话 | `uiWorkspace.openSession(sid)` + `publishPendingConversationRoute({ sessionId, view, focus, expiresAt: now+30s })`；目标 Tab 挂载时消费。**宿主无公开 API 从 View 外切 Tab**，故不伪造自动切换（记为已知限制） |
| 推进条 / 工具卡 → Tab | §3.1 `openView` 能力缓存；无缓存回落剧场 |

6. 旧偏好兼容：持久化为 `muweave-drama` 的会话现在落在「剧本与分镜」；持久化为 `muweave-stage3d` / `muweave-audio`（仅 header-arch 测试 profile 出现过）的会话由宿主 `resolveActiveView` 自动回落 Chat，无需迁移代码。

### 3.3 `conversation.input.dock`：1 行制片推进条

- 注册（owner = workbench）：`{ name: 'conversation.input.dock', id: 'muweave.guided-dock', order: 20, locale: 'muweaveWorkbench', inject: (sessionId) => ({ muweaveSessionId: sessionId }) }`，组件 `GuidedDock`（NEW `packages/dsh-muweave-workbench/src/guided/GuidedDock.tsx`）。order 20 排在 ui-goal（10）之后。
- 门控 `isMuweaveSession(sessionId)`：会话行 `projectionValues.agentPreset === 'muweave-creator'` **或** `guided.eligibility` 判定其工作区已绑定 `.muweave/`（结果按 workspaceId 缓存 60s）。不满足 → `return null`（零 DOM）。
- 版式：单行 ≤ `2.25rem`：`[①…⑥ 里程碑点] [当前里程碑名] [唯一「下一步」CTA] [折叠]`。只突出 1 个 CTA；进度条可用系统蓝，CTA 按钮仅在「生成批准 / 锁定母版」语义时用 primary，其余中性。
- 折叠持久化：`localStorage['muweave.guided.dock.v1'] = {"v":1,"collapsed":boolean}`（全局，不含会话 id / 路径）；折叠态只留 6 点 + CTA 图标。
- 数据：`useGuidedProjection(rpc, sessionId)` → `guided.projection`（只读，带 `sinceRevision`，未变返回 `{unchanged:true}`）；刷新时机：挂载、`visibilitychange`、`publishMuweaveDataChanged()`（工具卡收到变更类工具结果、本插件变更类 RPC 成功后发出）、可见时 20s 兜底轮询。
- CTA 执行：`agent_prompt` → `inputActions.insertText`（草稿为空时 `setDraft`），**不自动提交**；`open_view` → §3.1 导航；`estimate_batch` → `openGeneration({ capabilityId?, anchors })`（core `generation-store.ts` 的 `GenerationOpenRequest` 新增可选 `anchors?: readonly ProductionAnchorV1[]`，`generation.tsx` 按 anchor 逐项零调用估价），估价→申请→**UI 批准**链路不变；`sync` → 插入「同步 .muweave/」提示词。
- Portal / z-index：推进条本体不得 `position: fixed`；里程碑详情弹层 `createPortal(<div class="mw-dsh-root mw-portal" data-mw-portal="dock">…</div>, document.body)`；新增 z 轴 token：`--mw-z-portal`、`--mw-z-hero`、`--mw-z-toast`（替换 styles.ts 现有 20+ 处字面 z-index），并加静态断言「`z-index:` 只能取 `var(--mw-z-*)` 或 ≤ 3 的局部值」。
- 无障碍：`role="region" aria-label="制片推进"`；CTA `aria-describedby` 指向原因文案；`prefers-reduced-motion` 下无脉冲。

### 3.4 `conversation.hero.frame` / `conversation.hero.options`：开剧 4 路径脚手架

- `hero.frame`（owner = workbench，NEW `packages/dsh-muweave-workbench/src/guided/HeroScaffold.tsx`）：`{ name: 'conversation.hero.frame', id: 'muweave.hero-scaffold' }`，组件 `MuweaveHeroFrame({ hero, children })`。
  - 门控：`hero === true` ∧ 存在 `retainedBy.mainView > 0 && blank === true` 的当前会话行 ∧（`agentPreset === 'muweave-creator'` ∨ `guided.eligibility(workspaceId).bound`）。
  - 门控为假：`return <>{children}</>`——不包任何 wrapper，DOM/布局零变化（单测断言 `container.innerHTML` 与只渲染 children 时完全一致）。HOC 链与其它 hero 层（如 pixel-whale）共存，children 原样透传。
  - 门控为真：`children` 之后渲染 `<section class="mw-dsh-root mw-hero-scaffold" data-muweave-hero="true">` 4 张卡；定位用 token 化的 `position:absolute; inset-inline:0; inset-block-end:var(--mw-s-8)`，仅卡片接收指针事件；1440×900 与 390×844 实机截图验收。
- 4 张卡（全部只「写草稿」，不提交、不花钱）：

| 卡 | 输入 | 动作 |
| --- | --- | --- |
| 一句话开新剧 | 题材（≤80 字）、集数（1–100，默认 10）、画幅（默认 `9:16`）、单集时长（默认 60s） | 模板 `guided.new-series.v1` 填槽 → `uiWorkspace.startSession(wsId, { agentPreset:'muweave-creator', prompt, whenDraftExists:'replace' })` |
| 长文/小说拆集 | 粘贴原文（≤64 KiB，内存态，不落盘不记日志） | 模板 `guided.novel-breakdown.v1`：拆 3 秒钩子 / 场次卡 / 角色·场景·道具清单并经 owner CLI 入库 |
| 续拍下一集 | 读 `guided.projection`（需已绑定） | 模板 `guided.next-episode.v1`，附已冻结「角色母版 + 场景圣经」的 `[MuWeaveRef …]`（≤32 KiB） |
| 已有项目体检补洞 | 读 `guided.checkup`（只读：doctor + `drama.qc.report` 汇总） | 展示 Top 3 阻塞项，每项「一键修复」= 带 refs 的修复模板 |

- 模板来源：kit 的 `template-registry.catalog.v1` 槽位表单所读的 core `src/host-safe-catalog.ts`（`BUILTIN_CREATOR_TEMPLATES`）新增 4 个 guided 模板；Agent 侧由 `muweave-creator` 技能约束「分叉点给 2–4 个结构化选项」（决策分叉确认卡走宿主 `ask_user_question` 原生面板，不自造 UI）。
- `hero.options`：`{ name: 'conversation.hero.options', id: 'muweave.hero-status', order: 50, locale: 'muweaveWorkbench' }` → 紧凑 chip「MuWeave · 已关联 <项目名>」/「未关联 · 绑定」；点击切换脚手架折叠（共享 store）或跳剧场 `muweave-workbench` 的 `binding` 段。门控同上，否则 `null`。
- 红线：不自动选中 MuWeave 预设；启动期不调 `selectPanel`；非 MuWeave 会话零渲染。

### 3.5 `tool.call.toolview`：5 张高频工具卡（6 个目标 key + 3 个兼容 key）三阶段契约

- 注册方：`@yeisme/dsh-muweave-kit` 客户端（kit = Agent 引擎：预设 + 工具 + 工具卡），每个 key 一条：`ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({ name: 'tool.call.toolview', key: TOOL, locale: 'muweaveKit' }, Card))`。`TOOL` 常量与宿主 `tools.register({ name })` 及 MCP 工具名**从同一常量模块导入**（`packages/dsh-muweave-core/src/tools/names.ts`，NEW），杜绝 R7。
- 卡片组件位于 `packages/dsh-muweave-kit/src/toolviews/`（只有 kit 打包）；脱敏函数 `sanitizeCardText` 与 `MuweaveToolCardMetaV1` zod schema 位于 core（宿主 `presentationMeta` 与客户端卡片共用）。
- **wire name 现状核对**（`muweave-creator` 下的 DSH 原生工具 = kit `index.ts` / `bot-tools.ts` 注册；MCP 工具 = `mcp/server.ts`，两套名字不完全一致）：

| 卡片目标名（PRODUCT-BRIEF） | kit 原生（PTC 嵌套调用的真实 wire name） | MCP 工具 | v11 处置 |
| --- | --- | --- | --- |
| `muweave_capability_estimate` | ✅ `index.ts:261` | ✅ `server.ts:292` | 直接注册 |
| `muweave_job_request` | ✅ `index.ts:282`（另有 `muweave_job_status` `:294`） | `muweave_job_request_or_status` `:306` | 卡片同时注册 `muweave_job_request`、`muweave_job_status`、`muweave_job_request_or_status` 三个 key |
| `muweave_drama_qc_report` | ❌ 不存在 | ✅ `server.ts:393` | kit 新增只读原生工具（后端 `drama.qc.report`） |
| `muweave_ref_resolve` | ✅ `index.ts:506` | ✅ `server.ts:472` | 直接注册 |
| `muweave_drama_shots_list` | ✅ `index.ts:376` | ✅ `server.ts:197` | 直接注册 |
| `muweave_bundle_sync` | ❌（kit 名为 `muweave_sync_bundle` `:155`） | ✅ `server.ts:162` | kit 工具更名为 `muweave_bundle_sync`（与 MCP/Brief 收敛）；卡片额外注册旧 key `muweave_sync_bundle` 以渲染历史会话 |

| key（wire name） | 卡片 | `preparing` | `start` | `result` | 主操作 |
| --- | --- | --- | --- | --- | --- |
| `muweave_capability_estimate` | `CostApprovalCard`（估价态） | 骨架 + 已流出的 `capabilityId` / `slots`（`args.text/value`） | 「估价中」+ 能力标题、槽位数 | 金额（`fmtCost`，未知显示「无法定价」而非 0）、`costClass` 徽章、Sunburst `WxH` 规格徽章、`planLines`（已脱敏）、`expiresAt` 倒计时 | 「打开审批」→ 生成抽屉 |
| `muweave_job_request` | `CostApprovalCard`（作业态，复用 core `ApprovalCard`） | 骨架 | 「已申请」 | 作业状态、估价 vs 上限、槽位列表与回执缩略图（`media.token.issue_batch`，≤64，令牌仅内存） | **批准**（系统蓝；仅 UI 发 `job.approve`，宿主同源校验；未知费用须勾选 `acceptUnknownCost`） |
| `muweave_drama_qc_report` | `QcTrafficLightCard` | 骨架 | 「质检中」 | 通过率、红/黄/绿计数、Top 阻塞项（可点 → `navigate` 剧本与分镜 `storyboard` 段聚焦该镜） | 定位 |
| `muweave_ref_resolve` | `RefCapsuleCard` | 骨架（引用数） | 「解析 N 个引用」 | 每条胶囊：缩略图、标题、owner、四轴点、`linkedShots` 数；点击 → `navigate` 画布/资产库飞移 | 定位 |
| `muweave_drama_shots_list` | `ShotFilmstripCard` | 骨架 | 「读取分镜」 | 紧凑胶片条：镜号、时长、关键帧缩略图、就绪点，溢出「+N」 | 定位 |
| `muweave_bundle_sync` | `SyncStatusBar` | 骨架 | 进度态 | revision 前→后、元件增量、耗时、告警数；成功后 `publishMuweaveDataChanged()` | — |

数据通道与回退（按序尝试，任何一步失败即进入下一步）：
1. `block.meta`（宿主 `tools.register` 的 `output.presentationMeta(args, value)` 产出，PTC 嵌套调用同样保留）→ zod（DSH seed 外部依赖，零体积）校验 `MuweaveToolCardMetaV1 = { v: 1; card: 'estimate'|'job'|'qc'|'refs'|'shots'|'sync'; …精简字段 }`，单条 ≤ 8 KiB；
2. `block.content` 中 text 块按工具输出 schema 解析（≤ 256 KiB，`try/catch`）；
3. 通用紧凑行：工具中文名 + 状态 + 「查看详情」（`inspect?.()`），**绝不渲染原始 JSON**。
`meta.v > 1`、`block.isError`、`args.invalid` 均走对应降级态；`MuweaveToolCardBoundary`（ErrorBoundary）兜底渲染第 3 级。

安全与展示：
- 所有字符串经 `sanitizeCardText()`（复用 `@yeisme/muweave-bundle` 的 `findPlaintextCredential` / `containsHostPath` + 媒体令牌查询参数剥离），命中即替换为「〔已隐藏〕」；提示词只显示 `promptDigest` 前 8 位；`cwd`/`home` 永不展示（仅按契约显示 `~` 相对路径）。
- `preparing` 阶段零网络、只读 `args` 读器；`start` 阶段不预取；`result` 阶段才批量签发媒体令牌。
- 嵌套调用（`block.parentCallId` 存在）用紧凑密度 `data-density="compact"`，展开用 `useDisclosure()`。
- 宿主侧：上述 6 个工具的 `tools.register` 定义补齐 `output.presentationMeta`（工作台 `muweave_bundle_overview` 已有同形用法），输出不含提示词/路径/令牌。

### 3.6 Schedule 与「更多」入口

- `dsh-muweave-schedule` 不注册 `conversation.view`；保留剧场 room（`ops` 组）。
- schedule 插件自行注册 `{ name:'conversation.session.header.views.actions', id:'muweave.more', locale: 'muweaveSchedule' }`，行组件列出「剧场 · 排期」「剧场 · 工具箱（Kit）」→ `openTheater(layout, { roomId })` 后 `onDismiss()`。
- 会话头 `conversation.session.header.actions`（`muweave.theater`，order 60）保留。

## 4. 客户端状态、图表算子、统一资产库与画布引擎

> 分层铁律：**纯函数投影层**（`packages/dsh-muweave-core/src/projections/**`，零 React / 零 Node 内置 / 零 DOM，宿主 RPC、MCP、浏览器三端共用）→ **宿主只读聚合 RPC**（§2.3）→ **客户端渲染层**（`client/guided|charts|vault|canvas`）。所有数值聚合用 `Measured<T>`，缺失即 `unknown`，**任何位置不得以 0 代替未知**。

```ts
// packages/dsh-muweave-core/src/projections/measured.ts
export type Measured<T> = { kind: 'value'; value: T } | { kind: 'unknown'; reason: DataGapReason }
export type DataGapReason = 'unbound' | 'not_synced' | 'owner_missing' | 'field_absent' | 'not_measured' | 'not_reported' | 'unit_mismatch'
export interface DataGap { reason: DataGapReason; scope: 'project' | 'episode' | 'scene' | 'shot' | 'asset' | 'job'; ref?: string; count: number }
```

### 4.1 统一生产索引（Production Index）

```ts
// projections/production-index.ts
export interface ProductionIndexInput {
  bundle: MuweaveBundleReadModel | null      // consumer SDK 读出的 .muweave/ 元件（按 kind 分桶）
  jobs: readonly JobRecordV1[]               // Host Job Ledger（capability-protocol.ts）
  qc?: DramaQcReportV1 | null                // drama.qc.report
  bible?: ContinuityBibleV1 | null           // project.bible.*
  overlay?: VaultOverlayV1 | null            // §4.5 资产库整理覆盖层（口袋/归档）
  measuredTones?: ReadonlyMap<string, MuweaveOklchToneV1>  // sha256 → 客户端像素实测色调（§4.4 C1）
}
export interface ProductionIndex {
  revision: string                            // = hash(bundleRevision, ledgerRevision, overlayRevision)
  bound: boolean
  episodes: readonly EpisodeNode[]            // 按 storyboard 顺序
  shotsInOrder: readonly ShotNode[]           // { shotRef, episodeRef, sceneRef, index, plannedDurationMicros: Measured<number>, characterRefs, masterRefs, media: ShotMediaEntryV1[], review, qc }
  assets: readonly AssetNode[]                // { assetRef, kind: 'character'|'scene'|'prop'|'visual_ref'|'voice_ref', fourAxes, locked, episodeRefs, shotRefs }
  candidates: readonly CandidateNode[]        // { artifactId, groupId?, shotRef?, capabilityId?, score: Measured<number>, review, spec: SpecCheck }
  jobsByAnchor: ReadonlyMap<string, readonly JobRecordV1[]>
  gaps: readonly DataGap[]
}
export function buildProductionIndex(input: ProductionIndexInput): ProductionIndex
```

### 4.2 6 阶段里程碑与「下一步建议」推导器

```ts
// projections/guided.ts
export type GuidedMilestoneId = 'project_bible' | 'script_pacing' | 'masters' | 'storyboard' | 'generation_qc' | 'handoff'
export type GuidedMilestoneStatus = 'done' | 'active' | 'blocked' | 'todo'
export interface GuidedBlocker { id: string; severity: 'blocking' | 'warning'; rule: string; count: number; refs: readonly MuweaveAgentRefV1[] }
export interface GuidedMilestone { id: GuidedMilestoneId; status: GuidedMilestoneStatus; progress: Measured<number> /*0..1*/; blockers: readonly GuidedBlocker[] }
export type GuidedCta =
  | { kind: 'agent_prompt'; templateId: string; slots: Record<string, string | number> }
  | { kind: 'open_view'; target: MuweaveNavTarget }
  | { kind: 'estimate_batch'; capabilityKind: CapabilityKind; anchors: readonly ProductionAnchorV1[] }
  | { kind: 'sync' }
  | { kind: 'bind' }
export interface GuidedNextAction { id: string; milestone: GuidedMilestoneId; severity: 'blocking' | 'warning' | 'info'; title: string; detail: string; counts: Readonly<Record<string, number>>; refs: readonly MuweaveAgentRefV1[] /* ≤16 */; cta: GuidedCta }
export interface GuidedProjectionV1 { v: 1; revision: string; bound: boolean; current: GuidedMilestoneId; milestones: readonly GuidedMilestone[]; nextAction: GuidedNextAction | null; gaps: readonly DataGap[] }
export function deriveGuidedMilestones(index: ProductionIndex): readonly GuidedMilestone[]
export function deriveNextAction(milestones: readonly GuidedMilestone[], index: ProductionIndex): GuidedNextAction | null
export function deriveGuidedProjection(index: ProductionIndex): GuidedProjectionV1   // = 组合上两者
```

完成判据（只用真实字段；缺字段 → 该判据 `unknown`，里程碑不得判 `done`）：

| 里程碑 | `done` 判据 |
| --- | --- |
| ① 立项与圣经 `project_bible` | 工作区已绑定且已同步 ∧ ≥1 集 ∧ 连续性圣经含 ≥1 角色与 ≥1 场景 ∧ 存在视觉风格锚点 |
| ② 剧本与节奏 `script_pacing` | 范围内每集 ≥1 张带 `beats` 的场次卡 ∧ 无 `blocking` 节奏异常（C2 规则） |
| ③ 角色/场景定妆 `masters` | 每个主角（出镜 ≥2 镜或圣经标记 principal）与每个场景地点都有已锁母版（四轴就绪） |
| ④ 分镜与画布 `storyboard` | 每场有分镜表且每镜有 `plannedDurationMicros` 与母版引用 |
| ⑤ 生成与质检 `generation_qc` | 每镜关键帧（及要求的视频/配音）已挂载 ∧ `drama.qc.report` 无红灯 ∧ 无待审候选 |
| ⑥ 导出移交 `handoff` | 最新 revision 之后已生成粗剪/FCPXML/审片包之一 |

状态：第一个非 `done` 的里程碑为 `current`（有 `blocking` 阻塞时 `blocked`，否则 `active`），之前为 `done`，之后为 `todo`。下一步建议按固定优先级取**唯一** 1 条（同级按里程碑序 → `count` 降序 → id 字典序）：

| 优先级 | 规则 | CTA |
| --- | --- | --- |
| P0 | 未绑定 / bundle 落后于 owner（`not_synced`） | `bind` / `sync` |
| P1 | 当前集 QC 红灯 | `open_view` → 剧本与分镜 `storyboard` 段聚焦首个红灯镜 |
| P2 | 主角缺冻结母版（「2 个主角缺冻结母版 → 派 Agent 补三视图」） | `agent_prompt: guided.fix-masters.v1` + refs |
| P3 | 镜头缺关键帧（「3 镜缺关键帧 → 估价并提交审批」） | `estimate_batch`（UI 估价→申请→UI 批准） |
| P4 | 候选待定妆审阅 | `open_view` → 资产库 `candidates` 段 |
| P5 | 前 3 秒无钩子 / 中段闷镜 | `agent_prompt: guided.fix-pacing.v1` |
| P6 | 未导出移交 | `open_view` → 剧本与分镜 `handoff` 段 |

性质测试（`tests/guided-projection.test.ts`）：确定性（同输入深相等）、单调性（新增已锁母版不降低 ③ 进度）、无伪造（空 bundle → 全部 `todo`、`progress.kind==='unknown'`、`nextAction.cta.kind==='bind'`）。

### 4.3 修改影响半径（局部返工护栏）

```ts
// projections/impact.ts
export type ImpactTarget = { kind: 'master_asset'; assetRef: string } | { kind: 'scene_line'; sceneRef: string; lineId?: string }
export interface ImpactPreviewV1 {
  v: 1; target: ImpactTarget; revision: string
  affected: { episodes: readonly string[]; shots: readonly { shotRef: string; reason: 'inherits_master' | 'first_last_frame' | 'voice_line' }[]; voiceLines: Measured<number> }
  untouched: { shots: number; frozenAssets: number }          // 明确展示「保持冻结」
  rerun: readonly { capabilityKind: CapabilityKind; count: number; unitEstimate: CostMetaV1 }[]
  gaps: readonly DataGap[]
}
export function deriveImpactPreview(index: ProductionIndex, target: ImpactTarget): ImpactPreviewV1
```

- 纯只读；不调用 `capability.estimate`（避免产生估价记录）。用户在护栏弹层点「估算」时才逐项调用 UI 侧零调用估价。
- 触发点：资产库检查器「锁定为正式母版 / 替换母版」、剧本场次卡改已配音台词（`expectedRevision` 保存前）。护栏弹层确认后才发出原受控写；未受影响素材不做任何写操作。

### 4.4 8 张轻量 SVG 图表：统一数据投影 + Chart-to-Agent 契约

```ts
// projections/charts/types.ts
export type ChartId = 'c1_color_script' | 'c2_pacing' | 'c3_readiness' | 'c4_asset_health' | 'c5_dual_timeline' | 'c6_character_share' | 'c7_take_quality' | 'c8_cost_ledger'
export interface ChartDatumRef { kind: 'episode' | 'scene' | 'shot' | 'asset' | 'candidate' | 'character' | 'job'; id: string; label: string; agentRef?: MuweaveAgentRefV1 }
export interface ChartAnomaly { id: string; rule: string; severity: 'blocking' | 'warning' | 'info'; message: string; refs: readonly ChartDatumRef[] }
export interface ChartEmptyState { reason: DataGapReason | 'no_episode' | 'no_storyboard' | 'no_jobs' | 'no_assessment'; guidance: string; cta?: GuidedCta }
export interface ChartModel<D> { id: ChartId; v: 1; revision: string; status: 'ready' | 'partial' | 'empty'; data: D; anomalies: readonly ChartAnomaly[]; empty?: ChartEmptyState; gaps: readonly DataGap[] }
export function deriveChart<K extends ChartId>(id: K, index: ProductionIndex, opts?: ChartOptions): ChartModel<ChartDataMap[K]>
export type ChartAction =
  | { type: 'locate'; target: MuweaveNavTarget }
  | { type: 'stage_to_agent'; refs: readonly MuweaveAgentRefV1[]; templateId: string; context: { chart: ChartId; anomalyId?: string } }
  | { type: 'batch_estimate'; capabilityKind: CapabilityKind; anchors: readonly ProductionAnchorV1[] }
export function chartActionsFor(chart: ChartId, target: ChartDatumRef | ChartAnomaly | readonly ChartDatumRef[]): readonly ChartAction[]
```

| 图 | 数据源（真实字段） | 异常规则（默认阈值，可配） | 空态 |
| --- | --- | --- | --- |
| **C1** 色彩光影光谱带 | 分镜表顺序 × 关键帧色调；色调来源优先级：owner 提供（`toneSource:'owner'`）> 客户端像素实测（`measuredTones`）。**`computeDominantToneFromDigest` 生成的摘要占位色（`compiler.ts:330/733/819`）永不进入 C1** | 同场相邻镜 ΔE_OK > 0.12 → 跳色；场均色相偏离圣经调色板 > 25° → 偏色（无圣经调色板则规则关闭并记 gap） | 未测色单元格画斜纹 + 「N 镜未测色」 |
| **C2** 节奏与时长曲线 | `plannedDurationMicros` 累积为 x、单镜时长为 y；`script.scene_card` 的 `beats/turn/stakes` 作标记 | 前 3,000,000µs 无钩子 beat；中段（10%–90%）单镜 > max(8s, p90×1.5) 且无 beat → 闷镜 | 时长缺失镜不画、计入 gap |
| **C3** 镜头×媒体完备度矩阵 | 行=镜（集序），列=关键帧/视频/配音/审阅/QC；`linkedMedia`（`ShotMediaEntryV1.role`）+ 候选审阅态 + `drama.qc.report` | 缺媒体、QC 红黄灯、待审 | 无分镜 → 引导去「剧本与分镜」 |
| **C4** 资产四轴健康漏斗 + 跨集复用 | `drama.asset_readiness.assets[].axes{scaenaAdmission→subjectFreeze→productionAcceptance→currentUsability}` + 由 `bindings.shotMedia` 推导的资产→镜/集引用计数 | `subjectFreeze` 未就绪且被 ≥2 集引用 → 高危复用；0 引用且未归档 → 废图 | 无资产 → 引导开剧/入库 |
| **C5** 双时间轴与伏笔闭合 | `script.timeline`（叙事序 vs 故事时间）+ `setupPayoff` 弧 | 范围末集仍未回收的伏笔 | 无时间轴 → 引导场次卡 |
| **C6** 角色戏份与对手戏共现 | 角色出镜 = Σ含该角色镜头时长（`characters` / `context_graph` 关系 + 镜头时长） | 主角戏份 < 15% 或配角 > 主角 | 时长未知镜计 gap |
| **C7** 抽卡质量分布与返工热点 | 候选 `overallScore`（`assessment_card.scores` 为未归一化原始数组，仅在声明量纲时归一）；返工 = 同 `(anchor.shotRef, capabilityId)` 作业数 − 1（派生，标注「同镜同能力重复作业」）+ `requester.parentJobId` 链（现有 kit 路径从不设置，v11 起补写，见 §2.6）。账本**无重试计数字段**，不得声称「重试次数」 | 镜头返工 ≥3；分数 < 70 占比 > 40% | 无评估 → 引导评分 |
| **C8** 单集成本与耗时账本 | Host Job Ledger：`actualCost`（已确认实付）/ 活跃作业 `approvedCeiling` 或 `estimate`（待批预估）/ 无 `amount` 或 `costClass:'unknown'`（未知）；汇总复用 `computeBudget`（`capabilities/settings.ts:69–89`）。耗时只取 `timing.projection` 跨度（`host.ts:2443–2493`）；作业记录本身只有 `createdAt/updatedAt/approvedAt`，`updatedAt−approvedAt` 仅可作「近似（批准→结束）」并显式标注。`jobs.v1.json` 只保留 200 条 → 页头常驻「统计窗口：最近 200 个作业」 | 未知费用作业数 > 0 时页头常驻提示；不同 `unit` 分栏绝不相加 | 无作业 → 「尚无作业记录」 |

```ts
// projections/cost-meta.ts —— C8、估价卡、影响半径共用
export interface CostMetaV1 { state: 'confirmed' | 'estimated' | 'unknown' | 'free'; unit: CostUnit; amount?: number /* state==='unknown' 时必须缺省 */; source: 'actualCost' | 'approvedCeiling' | 'estimate' | 'none'; jobIds: readonly string[] }
export function costMetaOf(job: JobRecordV1): CostMetaV1
export function sumCostMeta(items: readonly CostMetaV1[]): { byUnit: Record<CostUnit, { confirmed?: number; estimated?: number }>; unknownCount: number }   // 不同 unit 绝不相加
```

渲染与合规（`packages/dsh-muweave-workbench/src/charts/`：`ChartFrame.tsx`、`svg.tsx`、`C1ColorScript.tsx` … `C8CostLedger.tsx`；样式块 `core/src/client/styles/charts.css.ts`）：
- 零第三方图表依赖；SVG `viewBox` 无单位坐标；颜色只经 CSS 类（`.mw-ch-*`）与 token（`--mw-ch-ok|warn|bad|na|grid|ink`）；数据色（C1 色调）只允许 `style={{ '--mw-ch-tone': formatOklchColor(t) }}`（命中 `styles-static.test.ts` 允许的 `'--mw-…'` 自定义属性模式）。
- 交互：每个数据元素是 `<g role="button" tabIndex={0} aria-label=…>`；单击/Enter = `locate`；`@` 按钮或 `@` 键 = `stage_to_agent`（经 `surface.stageRefs` 注入 `[MuWeaveRef …]` + 模板文本）；C3 `⇧+拖` 框选 → 悬浮条「批量估价 / @ 发给助手」。选中态中性（禁止 accent），`:focus-visible` 2px accent 环。
- 预算：单图 ≤ 2,000 个 SVG 节点；C3 超过 400 镜按场聚合并行虚拟化。
- 新静态门禁 `tests/charts-static.test.ts`：`packages/*/src` 禁止 import `recharts|d3|chart\.js|echarts|victory|@nivo|visx`；charts TSX 禁止 `fill="#`/`stroke="#`/`fill="rgb`；空索引渲染全部 8 图不出现 `NaN` 且不出现以 0 冒充 unknown 的文本（快照断言 `data-measured="unknown"`）。

### 4.5 统一资产库（Asset Vault）交互与状态契约

```ts
// packages/dsh-muweave-assets/src/vault/state.ts（UI 状态；纯推导器在 core/src/projections/vault.ts）
export type VaultCategory = 'all' | 'character' | 'scene' | 'prop' | 'visual_ref' | 'voice_ref'   // voice_ref 仅元数据与试听
export type FourAxis = 'scaenaAdmission' | 'subjectFreeze' | 'productionAcceptance' | 'currentUsability'   // 与 drama.asset_readiness.axes 同名
export type AxisState = 'ready' | 'blocked' | 'pending' | 'unknown'
export type VaultSubView = 'masters' | 'candidates' | 'usage'
export type VaultLayout = 'grid' | 'masonry' | 'infinite' | 'matrix'
export type PocketsMode = 'hide' | 'tiles' | 'compact'
export type VaultSort = 'recent' | 'name' | 'score' | 'episode' | 'readiness'
export interface VaultItemInfoFlags { name: boolean; versionSize: boolean; score: boolean; tags: boolean; toneBar: boolean; fourAxes: boolean }
export interface VaultViewPrefsV1 { v: 1; layout: VaultLayout; size: number /*卡片世界宽 120–360，默认 220*/; spacing: number /*0–48，默认 8*/; pockets: PocketsMode; sort: VaultSort; itemInfo: VaultItemInfoFlags; triageOpen: boolean; inspectorOpen: boolean }
export interface VaultQueryState { category: VaultCategory; subView: VaultSubView; pocketPath: readonly string[]; search: string; filters: { toneNear?: MuweaveOklchToneV1; axes?: Partial<Record<FourAxis, AxisState>>; spec?: 'ok' | 'anomaly' }; slice?: SmartSliceId }
export interface VaultSessionState { selection: ReadonlySet<string>; expandedPileIds: ReadonlySet<string>; compare: { mode: '2up' | '4up'; ids: readonly string[] } | null; heroId: string | null }
export const VAULT_PREFS_STORAGE_KEY = (projectKey: string) => `muweave.vault.view.v1:${projectKey}`   // projectKey = projectId 的短哈希；不存路径/令牌
```

`VaultViewPrefsV1` 持久化到 localStorage（版本不符或字段越界 → 丢弃回默认）；`VaultSessionState` 仅内存。7 项交互：

1. **主体口袋** `deriveSubjectPockets(index, overlay): SubjectPocket[]`，`SubjectPocket = { pocketId; kind: 'character'|'scene'|'prop'|'style_pack'|'episode'|'custom'; label; count; peek: readonly string[] /*≤3，已锁母版优先，其次最高分*/; lockedMasterId?; axes: { ready: number; total: number; worst: AxisState } }`。`hide` 拉平不显示口袋；`tiles` 网格前置口袋卡（半透明袋身 + 3 张真实缩略图探出 + 左下数量 + 右下四轴点）；`compact` 单行胶囊。拖入口袋 = 批量操作 `pocket.assign`（可撤销）。
2. **抽卡候选叠** `deriveCandidatePiles(index): CandidatePile[]`，分组键 = `eikona.candidate_group` id，缺省回落 `${shotRef}:${capabilityId}:${round}`；`cover = 已采纳母版 ?? 最高分 ?? 最新`；默认折叠（右上角叠数徽章），单击原地展开（`expandedPileIds`）进入 2-up/4-up 盲审；「设为母版」走受控 `eikona.asset.bind`（`idempotencyKey` + Sunburst `WxH` 校验，统一调用 `@yeisme/muweave-bundle` 的 `validateEikonaGenerationSpec`，删除 eikona 客户端重复实现 `evaluateCandidateSpec` `client.tsx:448-477`），「驳回其余」为同一批次（`eikona.feedback.decide`）。
3. **制片分诊侧栏** `deriveTriageCounts(index, overlay): TriageCountsV1 = { all: { items; piles }; pendingReview; unfrozenHighRisk; unreferenced; shotsMissingMedia; archived; slices: { lockedMasters; highScore85; specAnomaly; crossEpisode2 } }`——全部为纯函数计数，渲染格式「全部资产（1,284 项 · 312 叠）」（中文全角括号）。
4. **浮动毛玻璃工具条 + View 弹层**：资产库不再渲染 180px `RoomHero`（`WorkspaceShell` 新增 `chrome="toolbar"` 模式）；单行 ≤ `2.75rem`：口袋面包屑（含全角括号计数）｜搜索（拼音首字母 + 镜头号 `EP01-S03-K02`）｜色调/四轴/规格过滤｜「视图」弹层｜检查器开关。弹层：4 布局分段、`Size` 滑块（改布局输入 → 重建拓扑）与 `Spacing 0–48` 滑块（只改 gap，复用 v10 `computeDensityMetrics`，`<8px` 圆角/选框/堆叠边收敛为直角马赛克）**完全解耦**、Pockets 三态、排序、Item info 6 开关。拼音首字母用零依赖 `Intl.Collator('zh-CN')` 边界字表法（`packages/dsh-muweave-assets/src/vault/pinyin.ts`，≤ 60 行）。
5. **滑出式导演检查器**：大图；6 色主色板（客户端中位切分，作用于 160px 缩略图；点色块 → 以 OKLCH ΔE ≤ 0.08 过滤**已测色**条目并提示未测色数量）；规格 + Sunburst 校验 + `muweave://` 复制/定位；四轴状态条；唯一系统蓝主按钮「锁定为正式母版」（先过 §4.3 护栏）；跨集引用镜头列表 + 影响半径；标签（来自 owner 评估，不做客户端 LLM 调用）+ 导演连续性备注（存连续性圣经，`bundle.refs.resolve` 脱敏后回传 ≤ 2 KiB 供 Agent 读取）；直方图：

```ts
// projections/histogram.ts（纯函数，jsdom/Node 可测）
export interface HistogramResultV1 { luma: Uint32Array /*256*/; r: Uint32Array; g: Uint32Array; b: Uint32Array; total: number; clippedShadows: number /*0..1*/; clippedHighlights: number /*0..1*/ }
export function computeHistogram(rgba: Uint8ClampedArray, opts?: { shadowMax?: number /*默认 2*/; highlightMin?: number /*默认 253*/ }): HistogramResultV1
// luma = Rec.709（0.2126R+0.7152G+0.0722B，作用于显示值）；clippedShadows = max(R,G,B) ≤ shadowMax 的像素占比；clippedHighlights = 任一通道 ≥ highlightMin 的占比
```
输入来自 `SpatialMediaQueue` 的 ≤160px `ImageBitmap` → canvas `getImageData`（≤25,600 像素）；性能断言：160×160 合成数组 50 次中位数 < 2ms（CI 容差 5ms）；无 canvas 环境显示「直方图不可用」。

6. **全屏连续翻页 + 未裁切 Hero Zoom + 键盘盲审**：复用 v10 `HeroZoomPortal` / `computeUnclippedHeroRect`（FLIP、半遮挡不裁切、`prefers-reduced-motion` 即时）；`keymap.ts` 新增 `'vault'` 作用域（仅 Hero/审阅打开时激活，`isEditableTarget` 时不触发）：`←/→` 翻页、`C` 切 2-up/4-up、`A` 采纳、`X` 驳回、`@` 发给 Agent、`Esc` 飞回。`A/X` 走批量台账（可撤销）。
7. **批量操作可撤销 + 多选悬浮栏**：`⇧+拖` 框选 / `⌘` 多选 → 底部毛玻璃动作栏（@ 发给助手 / 2-up·4-up / 归入口袋 / 绑定镜头 / 批量归档）。

```ts
// protocol.ts（新增）
export type VaultOp =
  | { op: 'pocket.assign' | 'pocket.unassign'; itemIds: readonly string[]; pocketId: string }   // 覆盖层
  | { op: 'archive.set'; itemIds: readonly string[]; archived: boolean }                          // 覆盖层
  | { op: 'shot.media.link' | 'shot.media.unlink'; link: ShotMediaLinkV1 }                        // 既有受控写
  | { op: 'candidate.review'; artifactId: string; decision: 'accept' | 'reject' }                 // eikona 受控写
  | { op: 'master.bind'; assetRef: string; artifactId: string; previousArtifactId?: string }      // eikona 受控写
export interface VaultBatchV1 { batchId: string /*= idempotencyKey*/; label: string; ops: readonly VaultOp[]; inverse: readonly VaultOp[]; undoable: boolean; baseRevision: string; createdAt: string; state: 'applied' | 'undone' | 'partial' | 'failed' }
```
- `vault.batch.apply({ batchId, ops, expectedRevision })`：覆盖层操作原子提交；owner 受控写逐条执行并即时记录逆操作，第 k 条失败则逆序补偿 0..k−1 并返回 `partial`；**owner 不支持逆操作的写（如某些 eikona 评审不可撤回）标记 `undoable:false`，UI 改为执行前确认，绝不展示假撤销**。
- `vault.batch.undo({ batchId, expectedRevision })`：只在被触及条目的 revision 未变时执行逆操作，否则 `muweave/undo_conflict`。
- 台账存宿主 plugin-data `vault-ledger.v1.json`（最近 50 批，无提示词/路径）；覆盖层存 `vault-overlay.v1.json`（口袋成员、归档标记）——均为可丢弃的插件侧整理态，不写 `.muweave/`、不碰 owner 私有库。
- 客户端：`⌘Z`（`'vault'` 作用域，非编辑态）撤销最近一批；5 秒撤销 Toast；`prefers-reduced-motion` 下 Toast 无滑入。

### 4.6 统一 `SpatialCanvas`：参考墙 ↔ 分镜故事流双模式

```ts
// packages/dsh-muweave-core/src/client/spatial-canvas/model.ts（引擎层，扩展 v10 types.ts，向后兼容 SpatialCanvasItem；泳道/连线/便签的业务装配在 packages/dsh-muweave-canvas/src/）
export type CanvasMode = 'reference_wall' | 'story_flow'
export type CanvasNodeKind = 'media' | 'master' | 'shot' | 'scene_frame' | 'note'
export interface CanvasNode<T = unknown> extends Omit<SpatialCanvasItem<T>, 'agentRef'> { kind: CanvasNodeKind; agentRef?: MuweaveAgentRefV1 /* kind !== 'note' 时必填 */; laneId?: string; sceneRef?: string; shotIndex?: number; frameId?: string; noteText?: string /*≤2 KiB*/; pinned?: SpatialRect /*看板固定坐标*/ }
export type CanvasEdgeKind = 'inherits_master' | 'first_last_frame' | 'impact' | 'relation'
export interface CanvasEdge { id: string; from: string; to: string; kind: CanvasEdgeKind; label?: string; source: 'derived' | 'board' }
export interface CanvasDocumentV1 { v: 1; mode: CanvasMode; nodes: readonly CanvasNode[]; edges: readonly CanvasEdge[] }
export type ClusterBy = 'none' | 'hue' | 'score' | 'character'

// 布局引擎接口化（v10 buildRadialTopology 成为 'radial' 实现）
export interface SpatialTopologyV2 { count: number; rectAt(index: number, gapPx: number): SpatialRect; boundsAt(gapPx: number): SpatialBounds; frames?: readonly { id: string; label: string; rectAt(gapPx: number): SpatialRect }[] }
export interface SpatialLayoutEngine { id: 'radial' | 'lanes' | 'pinned'; build(nodes: readonly CanvasNode[], opts: { cardWidth: number }): SpatialTopologyV2 }
export function clusterNodes(nodes: readonly CanvasNode[], by: ClusterBy): { order: readonly string[]; clusters: readonly { key: string; label: string; ids: readonly string[] }[] }
export function deriveCanvasEdges(index: ProductionIndex, boardEdges: readonly CanvasEdge[]): readonly CanvasEdge[]
```

- **参考墙**：保留 v10 全部能力（单滑块 `gap 0↔48`、`<55%`/`0.57` 滞回 Canvas2D LOD、未裁切 Hero、2-up/4-up、BindDock）；新增一键聚类（色相 30° 分箱，未测色单列；评分 ≥85/70–84/<70/无评分；角色）。
- **分镜故事流**：`lanes` 引擎——顶部母版栏（角色→场景→道具），其下每场一个 `scene_frame`，帧内镜头左→右；拓扑与 gap 解耦（`x = base + i·(w+gap)`），O(n) 构建。
- **连线**：`inherits_master`（镜→母版）、`first_last_frame`（相邻镜首尾帧衔接）、`impact`（选中母版时高亮 §4.3 影响链）、`relation`（原 `dsh-muweave-canvas` 用户连线，`source:'board'`）。Detail LOD 用世界坐标 SVG 层，只画至少一端在视口内的边；Overview LOD 在 Canvas2D 画发丝线（>2,000 条按场聚束）。
- **便签与成稿**：原 `dsh-muweave-canvas` 看板的 `note` 节点（`CanvasBoardV1.nodes[].kind === 'note'`）即便签，作为 `kind:'note'` 节点（`agentRef` 可选，其余 kind 必填）以固定坐标钉在画布上；原 `muweave-draft`「成稿」房间（`workbench/client.tsx:1368-1640`，场次→镜头+媒体+就绪+审阅的阅读视图，自身不持久化任何数据）正是故事流的雏形，其场次/镜头装配逻辑（`loadDraft` 1425-1464）下沉为 `deriveStoryFlow(index)`，UI 由 `scene_frame` 泳道取代。**删除**其「`mediaRevision` 变化即自动 `bundle.sync`」的视图内写副作用（`:1477`），改为推进条 P0「需同步」CTA。
- **固定坐标与看板持久化**：新增第三个引擎 `pinned`——任何带看板坐标（`CanvasBoardNodeV1.x/y/width/height`）的节点在 `lanes`/`radial` 之上以固定矩形覆盖（与 gap 无关）；拖拽/连线/便签编辑经既有 `canvas.board.save`（`expectedRevision`）保存；看板边 `kind: flow|ref|conflict` → `relation` 边的子类型标签；Mermaid 导出统一复用 core `exportCanvasMermaid`（`canvas-board-store.ts:246-263`），删除 canvas 包内格式不一致的 `buildMermaidLocal`（`client.tsx:129-141`）；缩放上下限统一为 v10 相机的 `0.25–2.5`。
- `SpatialIndex` 改为接受 `SpatialTopologyV2`（保留 `rebuild(topos, gap)` 适配器以零回归 v10 测试）。
- **Lasso-to-Agent 协议**：`⇧+拖` 套索 / `⌘` 点选 → `SpatialSelectionBar`：`@ 发给助手` = `surface.stageRefs(refs, { header: 'MuWeave 画布选区（N 项 · story_flow · EP02）' })`，载荷为 v10 结构化行 `[MuWeaveRef uri=muweave://element/<id>?artifact=<id> owner=… ref=… digest=sha256:<12hex> …]`（≤8 逐条，>8 头部 + 列表，总 ≤ 32 KiB，超限截断计数）；Agent 以 `muweave_ref_resolve`（≤64/批）还原。`2-up/4-up`（≤4）零写入；`BindDock` 受控写（`idempotencyKey`）；`批量重绘估价` = `batch_estimate`。
- **反向聚焦**：工具卡 `RefCapsuleCard` / 图表 `locate` → `navigate({ view:'muweave-canvas', focus: uri })` → 画布 `focusItemId` → `computeModZeroTarget` 平滑飞移高亮（`⌘0` 语义：有选中飞选中包围盒，无选中回原点）。剧场内沿用 `pendingFocusRef`。可选增强（特性探测 `ctx.uiConversation?.userText?.register`）：把已发送用户消息里的 `[MuWeaveRef …]` 渲染为可点击胶囊。
- 性能断言：1,000 卡 radial 建拓扑+建桶+100 次视口查询 < 50ms（v10 既有）；1,000 镜 lanes 构建 < 30ms；1440×900 Detail LOD 同屏 DOM 卡 ≤ 250；Overview 1,000 项单帧绘制调用数断言（mock ctx 计数）。

## 5. 风险、回滚策略与 Phase 1 → Phase 4 Codex 施工工单

### 5.1 风险登记

| # | 风险 | 触发条件 / 证据 | 缓解 | 机判守卫 |
| --- | --- | --- | --- | --- |
| R1 | **残留旧插件劫持宿主总线** | 测试 profile 的 `dependencies` 与 `dsh.profile.bundles` 同时列着 10 个 tgz；宿主总线首个副本构造唯一 `CreatorHostService`、后续 options 被忽略（`host.ts:2679–2760`）；旧 stage3d/audio/script/eikona 副本若先加载，会以旧 core 处理全部 `/api/muweave-dsh/rpc` 并让 `stage3d.*` 继续存活 | **不做接管**（旧服务自带 3s `JobEngine` 轮询器且无 `dispose()`，接管会双写 `jobs.v1.json`）：v11 总线条目新增 `protocolRevision/servedBy/dispose()`；v11 副本挂载时发现总线由无修订号/低修订号服务持有 → 记 `staleServiceDetected` 并 `console.warn`；v11 客户端启动时调 `host.info`，失败（旧服务返回未知 action）或 `protocolRevision < 11` → 全局阻断横幅「检测到旧版 MuWeave 插件，请运行部署脚本移除」；部署脚本清理两处清单是唯一修复路径；v11 起服务实现 `dispose()`，v12+ 可安全接管 | `host.info` → `{ protocolRevision: 11, staleServiceDetected: false }`；3082 冒烟断言；`tests/host-bus.test.ts` 模拟「旧总线先到」→ 不接管 + 标记 |
| R2 | **样式首挂载者胜出导致版本错配** | `mountMuweaveCoreStyles` 用 `globalThis.__YEISME_MUWEAVE_STYLES__` 引用计数，先加载的副本 CSS 生效 | 样式分块按 `chunkId@hash` 注册，新 hash 替换旧 `<style>`（§0.6） | `tests/styles-mount.test.ts`：先挂旧 hash 再挂新 hash → DOM 只剩新 hash |
| R3 | `dsh.profile.bundles` 残留已卸载包 id | `dsh plugin --profile web remove` 只是转发 `pnpm remove`，不改 `dsh.profile.bundles` | `scripts/deploy-test-profile.mjs` 同步改写两处并先备份 `package.json.bak-v11-<ts>` | 脚本 dry-run 输出差异；部署后 `bundles` 与 `dependencies` 的 `@yeisme/*` 集合完全相等 |
| R4 | 误伤正式 profile | 部署命令缺 `DSH_HOME` | 部署脚本解析 `DSH_HOME`，若 realpath 为 `~/.dsh` 或端口 ≠ 3082 立即退出 1 | 脚本单测 `tests/deploy-guard.test.ts` |
| R5 | C1 使用摘要占位色 = 伪造数据 | `compiler.ts:330/733/819` 用 `computeDominantToneFromDigest(sha)` 填 `dominantTone` | `toneSource` 字段 + `isDigestPlaceholderTone()` 判定；C1 只吃 owner/像素实测色调 | `tests/charts-c1.test.ts`：仅含摘要色的 fixture → C1 全部 `unmeasured` |
| R6 | 合并期功能空窗（draft/assets-view 搬迁） | 独立房间先删、目标页后建 | Phase 1 机械搬迁（原组件原样挂到新宿主页的分段），Phase 2/3 再重做交互 | 3082 截图：Phase 1 结束时「创作画布」可见 `flow`（原成稿）段、「剧本与分镜」可见 `scenes`（原 Script 4 视图）段 |
| R7 | 工具卡 wire name 不匹配 → 静默回落通用行 | keyed slot「a typo never renders」 | key 常量从 kit 工具注册表同一常量导入；单测比对 | `tests/toolviews.test.tsx`：注册 key 集合 == kit 注册工具名中 5 卡子集 |
| R8 | 6 份 core 副本仍偏大 | 每个插件 alias 打包整份 core client | 子路径入口 + `sideEffects:false` + 样式分块 + 体积预算（§0.7） | `scripts/check-bundle-budget.mjs`（`pack:plugins` 尾部执行） |
| R9 | 宿主插槽在 rc.2 缺失 | `engines.dsh` 下限 rc.2 | 所有新插槽注册包在 `try/catch` + `ctx.slots.inject` 等待声明；缺失即不渲染 | 单测：mock ctx 不声明 slot 时零异常 |
| R10 | 批量撤销对不可逆 owner 写给出假承诺 | eikona 评审/绑定未必可逆 | `undoable:false` 明示 + 执行前确认 | `tests/vault-batch.test.ts` |
| R11 | MCP HTTP 未配 origin 列表时 CORS 回显任意来源（存量，`mcp/http.ts:48–62`） | 远程 MCP 暴露在局域网 | 不在 v11 范围内修改行为；文档与 `muweave doctor` 提示「远程模式必须配置 origin 列表」 | doctor 单测：无 origin 配置时输出 warning |
| R12 | 双写同一 pluginDataDir | 独立 MCP 桥另建 `CreatorHostService`（`mcp/server.ts:66–77`）与 DSH 宿主同时写 | 新增 `vault-overlay` / `vault-ledger` store 沿用 0600 + temp/rename 原子写与 `revision` 校验；冲突返回 `muweave/revision_conflict` 而非覆盖 | `tests/vault-batch.test.ts` 双实例并发用例 |

### 5.2 回滚策略

- **代码**：每个 WO 一个提交、每个 Phase 一个合并点（`integration/v11` 上打 tag `v11-p1-done` …）；回滚 = `git revert -m 1 <phase-merge>`，禁止 `reset --hard` 共享分支。
- **部署**：`scripts/deploy-test-profile.mjs --rollback <backup-ts>` 还原 `~/.dsh-test/profiles/web/package.json` 备份并重装备份中记录的 tgz 路径（Phase 1 前的 10 个 header-arch tgz 保留在 `muweave-dsh-worktrees/header-arch/.work/`，Phase 1 完成验收前不得清理）。
- **数据**：v11 不删除、不改写任何已有数据文件——`.muweave/` 由 CLI 重建；plugin-data 中旧 `stage3d`/`audio` 相关状态与 `workspace-tabs.v1.json` 旧字段**原样保留、读取时忽略**（迁移只在内存进行，首次保存时才写新 revision，且保留未知字段）；回滚到 v10 包后旧文件仍可读。
- **协议**：新增 RPC/MCP 全部为增量；删除的 `stage3d.*` / `audio.mix.*` 返回结构化 `muweave/action_retired`（而非 500），旧客户端降级为错误提示。

### 5.3 Codex 派单协议（全部工单通用）

- **隔离**：每个工单一个 worktree / 分支：`git worktree add ../muweave-dsh-worktrees/v11-<wo> -b wo/<wo> integration/v11`（依赖工单合入后再开）；Codex 只在该 worktree 内提交**一个**提交，由 agy 审阅后 `--no-ff` 合入 `integration/v11`。
- **工单简报模板**（agy 直接粘贴）：「目标 / 独占文件（只能改这些）/ 禁止触碰 / 步骤 / 机判断言（逐条贴命令输出）/ 不做的事」。通用禁令：不改 `~/.dsh/**`；不运行 `-race`；不读写 `.eikona/** .auctra/** .scaena/**`；不在测试证据中留明文凭据/宿主绝对路径/原始 Prompt；不调用付费 provider；不新增第三方依赖（图表、拼音、zod 以外的 schema 库均禁止）。
- **通用门禁**（每个工单末尾必须全绿，输出贴回）：`pnpm typecheck && pnpm build && pnpm test && pnpm pack:plugins`；涉及 E2E 的工单另跑 `pnpm test:integration` 并产出 `temp/integration-test-runs/<run-id>/` 6 文件脱敏证据包。
- **冲突纪律**：同一 Phase 内，「拆分类」工单（WO-1.6 styles 拆分、WO-1.7 host 拆分）必须排在其文件所有内容型修改之后；共享文件按下表划分 hunk 所有权，越界即退回。

| 共享文件 | P1 hunk 所有权 |
| --- | --- |
| `core/src/host.ts` | 1.2（stage3d/audio）→ 1.3（DSH 工件）→ 1.4（`workspace.tabs.*` 1930–1942）→ 1.7（整体拆分，最后） |
| `core/src/client/styles.ts` | 1.2（`.mw-s3d/.mw-aud`）· 1.3（`.mw-compare`）· 1.5b（成稿 CSS 迁出）· 1.5c（`.mw-sv-*`）→ 1.6（整体拆分，最后） |
| `core/src/mcp/server.ts` | 1.2（stage3d/audio 工具与资源）· 1.3（`bundle_sync.includeHarness`）· 1.4（tabs 预设枚举） |
| `workbench/src/client.tsx` | 1.3（Pi/DSH/compare）· 1.5b（成稿迁出）· 1.5c（`sessionView` 一行） |
| `drama/src/client.tsx` · `canvas/src/client.tsx` | 1.5a / 1.5b（主体）· 1.5c（`apply()` 内 `sessionView` 一行） |
| `tests/v9-modular-studio-ui.test.tsx` | 1.2（删 stage3d/audio 用例）→ 1.5c（重写 Header 用例） |

### 5.4 Phase 1：减法与基线合并

依赖与并行泳道：`WO-1.0 →` { 泳道 A：`1.1 → 1.2 → 1.4 → (1.5a ∥ 1.5b) → 1.5c` ｜ 泳道 B：`1.1 → 1.3`（与 1.2 并行，1.4 前合入）｜ 泳道 C：`1.1 → 1.8` } `→ 1.6 → 1.7 → 1.9`。

**WO-1.0 基线集成 + OpenSpec 骨架**（agy 执行，不派 Codex）
- 执行 §0.8；创建 `openspec/changes/muweave-dsh-refocus-v11/{.openspec.yaml,proposal.md,design.md,tasks.md,specs/dsh-creator-surfaces/spec.md,specs/muweave-bundle/spec.md}`（design 引用本 TECH-SPEC，tasks = 本节工单清单）。
- 断言：Gate B0/B1 通过；`openspec validate muweave-dsh-refocus-v11 --strict --no-interactive` 退出 0；`git log --oneline develop..integration/v11 | wc -l` = 4（+1 个 OpenSpec 提交 = 5）。

**WO-1.1 单一清单（Workspace Manifest）**
| 文件 | 动作 |
| --- | --- |
| `scripts/workspace-manifest.mjs` | NEW：`PLUGINS`（id、dir、roomId、order）、`CORE_SUBPATHS`、`aliasMap(rootDir)` |
| `scripts/build-all.mjs` · `pack-plugins.mjs` · `run-integration-e2e.mjs` · `inner-e2e-runner.mjs`（108–120） | MODIFY：插件清单与 aliasMap 改为 import manifest |
| `vitest.config.ts` · `tsconfig.json`（paths） | MODIFY：alias 与 manifest 一致 |
| `tests/styles-static.test.ts`（仅 L11–23） | MODIFY：`PACKAGES` 取自 manifest |
| `tests/workspace-manifest.test.ts` | NEW：tsconfig paths / vitest alias / build / pack / e2e 清单与 manifest 完全相等；manifest 中每个插件目录存在且 `package.json#dsh.client` 存在 |
- 断言：通用门禁；新测试通过；`rg -n "dsh-muweave-(stage3d|audio)" scripts/*.mjs` 只命中 `workspace-manifest.mjs`。

**WO-1.2 删除 3D 导演台与音画台（端到端）**
| 文件 | 动作 |
| --- | --- |
| `packages/dsh-muweave-stage3d/**` · `packages/dsh-muweave-audio/**` · `core/src/stage3d-store.ts` · `core/src/audio-mix-store.ts` | DELETE |
| `core/src/host.ts`（73–74、437–440、462–463、847–848、1968–2052） | MODIFY：删处理器；7 个 action 走 `muweave/action_retired` |
| `core/src/protocol.ts`（183–189、705–836） | MODIFY：删类型；新增 `RETIRED_RPC_ACTIONS` |
| `core/src/mcp/server.ts`（437–470、555–566、880–892、984–993） | MODIFY |
| `core/src/cli.ts`（10、15、26、94–95、448–479）· `core/src/index.ts`（8–9）· `core/src/client/command-palette.tsx`（33–34） | MODIFY |
| `core/src/client/styles.ts`（stage3d/audio 行段，§0.3） | MODIFY |
| `scripts/workspace-manifest.mjs` · `tsconfig.json` · `scripts/inner-e2e-runner.mjs`（939–973 循环去 stage3d/audio） | MODIFY |
| `tests/v9-modular-stores.test.ts`（9–24、80–206 中 stage3d/audio 部分）· `tests/v9-modular-studio-ui.test.tsx`（13–20、146–237 等）· `tests/muweave-mcp-server.test.ts`（54、138：23→21 工具、12→10 资源） | MODIFY |
| `tests/retired-actions.test.ts` | NEW：7 个退役 action 均返回 `muweave/action_retired` |
| `README.md`（37–40）· `CHANGELOG.md` | MODIFY |
- 断言：`ls packages` = 10 个目录（不含 stage3d/audio）；`rg -n "Stage3d|stage3d-store|audio-mix-store|AudioMix|muweave_stage3d|muweave_audio_mix|mw-s3d|mw-aud" packages tests scripts -g '!**/lib/**'` 仅命中 `protocol.ts` 的 `RETIRED_RPC_ACTIONS` 与 `tests/retired-actions.test.ts`；MCP 测试断言 21 工具 / 10 资源 / 3 prompts / 0 `job.approve`；`muweave_workspace_tabs` 预设枚举暂不动（归 1.4）。

**WO-1.3 移除 Pi/DSH 工件 UI、对比栏；harness 默认关闭**
| 文件 | 动作 |
| --- | --- |
| `workbench/src/client.tsx`（Pi/DSH 与 compare 行段，§0.3）· `workbench/src/compare-pane.tsx` · `tests/compare-pane.test.tsx` | MODIFY / DELETE / DELETE |
| `workbench/src/stage-workbench.tsx`（44、189–198、302）· `core/src/client/keymap.ts`（37 `stage-compare`）· `workbench/src/stage-map.ts`（12 harness 映射） | MODIFY |
| `workbench/src/index.ts` | MODIFY：`muweave_bundle_overview` 删 `recordDshToolArtifact`，`domain` 枚举去 `harness` |
| `core/src/host.ts`（396–407、643–665；472、659、1086、1520 传参）· `core/src/client/triggers.ts`（126、177）· `kit/src/client.tsx:1237` · `core/src/client/styles.ts`（compare 行段） | MODIFY |
| `muweave-bundle/src/compiler.ts`（364、1546、1552–1575 + 新 `pruneHarness`）· `muweave-bundle/src/cli.ts`（21–44 布尔 flag 白名单；`sync --include-harness/--prune-harness`） | MODIFY |
| `core/src/host.ts` `bundle.elements.list` 默认过滤 harness · `core/src/mcp/server.ts` `muweave_bundle_sync.includeHarness` | MODIFY |
| `tests/bundle.test.ts`（183–192、339：显式 `includeHarness:true`）· `tests/plugins.test.tsx`（94–100、123、215–222）· `tests/spatial-drama-workbench-ui.test.tsx`（169–170、186、477–490、535、874–882、965–1032）· `tests/stage-axis.test.tsx`（41–45、89） | MODIFY |
| `scripts/fixture-workspace.mjs`（212–217 `.pi/` 夹具改为仅 `--include-harness` 场景、397–406 删 DSH 工件注入）· `scripts/inner-e2e-runner.mjs`（453 正则去 `.pi` 首选项） | MODIFY |
| `tests/harness-default-off.test.ts` | NEW：默认 sync 不产生 harness；`--include-harness` 产生；`--prune-harness` 删除元件且 CAS 文件数不变；旧 manifest `piIncludeWorkspace:true` + 不带 flag → 不采集；`sync --json /pos` 位置参数不再被吞 |
- 断言：`rg -n "pi-artifacts|dsh-artifacts|tabPiArtifacts|tabDshArtifacts|ComparePane|compare-pane|recordDshToolArtifact|dshToolArtifacts" packages tests scripts -g '!**/lib/**'` = 0；`muweave_bundle_overview` 单测：调用前后 `.muweave/index.v1.json` 字节不变。

**WO-1.4 预设与 room 迁移（单一定义）**
| 文件 | 动作 |
| --- | --- |
| `core/src/tabs-presets.ts` | NEW：v11 预设、`ROOM_REDIRECTS`（P1 版：draft/script/stage3d/audio）、`STAGE_TAB_REDIRECTS`、`migrateTabsConfig()` |
| `core/src/workspace-tabs-store.ts`（13–134）· `core/src/client/theater/module-manager.ts`（21–64、84、203–207、290–304） | MODIFY：改读 `tabs-presets.ts`；pin 语义；`hiddenRoomIds` 唯一隐藏手段；`visual_3d`→`director` |
| `core/src/host.ts`（1930–1942）· `core/src/mcp/server.ts:412` · `core/src/cli.ts:92` | MODIFY：default=`[]`；枚举/帮助去 `visual_3d`（入参兼容） |
| `core/src/client/command-palette.tsx:25–39` · `workspace-shell.tsx:335–345` · `theater/registry.ts`（活动 room 重定向、`pendingFocusRef` 30s TTL） | MODIFY |
| `tests/tabs-migration.test.ts` | NEW：以测试 profile 真实配置为金样（`director`，pinned `[workbench,script,drama,stage3d,draft]`，roomOrder 11 项）→ 期望 v11 输出；读不写盘；未知 id 文件内保留、渲染过滤；新注册 room 追加可见 |
| `tests/theater.test.tsx`（178–200）· `tests/v9-modular-stores.test.ts`（48）· `tests/product-polish-v4.test.tsx`（504–514） | MODIFY |
- 断言：`rg -n "visual_3d" packages -g '!**/lib/**'` 只命中 `tabs-presets.ts` 的兼容映射；客户端与宿主预设来自同一模块（单测比对引用相等）。

**WO-1.5a Script 并入 Drama（「剧本与分镜」`scenes` 段）**
| 文件 | 动作 |
| --- | --- |
| `packages/dsh-muweave-script/**` | DELETE（源码迁移后） |
| `drama/src/script/{use-script-room.ts,DualTimeline.tsx,SceneCards.tsx,ContextGraph.tsx,CandidateDiff.tsx}` | NEW（自 `script/client.tsx` 拆出：加载/保存 170–219、4 个 Tab 体 355–759） |
| `drama/src/client.tsx` | MODIFY：新增 `scenes` 段（4 子视图分段控件）；`timeline`→`handoff`、`side-by-side`→`compare`（id 变更同步 `#mw-tab-*` 选择器与测试）；合并 43 个 script 词条；episode bar 只留一份 |
| 「采纳候选提案」 | 若候选载荷含完整拟改字段 → 接 `auctra.scene_card.save`（`expectedRevision` + `idempotencyKey`）；否则删除按钮（不留死控件） |
| `workspace-manifest.mjs` · `tsconfig.json` · 引用 script client 的测试 | MODIFY |
- 断言：`ls packages` 不含 `dsh-muweave-script`；`rg -n "dsh-muweave-script|SCRIPT_LOCALE_NS" packages tests scripts -g '!**/lib/**'` = 0；drama 单测覆盖 4 子视图渲染与 `auctra.scene_card.save/submit` 的 `expectedRevision` 透传。

**WO-1.5b 成稿房间迁入「创作画布」`flow` 段**
| 文件 | 动作 |
| --- | --- |
| `canvas/src/flow-legacy.tsx` | NEW：原 `workbench/client.tsx:1368–1640` 原样迁入（含 12 个 import 与 ≈22 个词条） |
| `workbench/src/client.tsx` | MODIFY：删 `extraRooms`（`muweave-draft`）与成稿代码 |
| `canvas/src/client.tsx` | MODIFY：新增 `flow` 段；删除 `mediaRevision` 变化自动 `bundle.sync`（改为「需同步」提示） |
| `core/src/client/styles.ts`（2537–2554） | MODIFY：迁入 canvas 段落（1.6 再分块） |
| `tests/generation-ui.test.tsx`（13、271）· `scripts/inner-e2e-runner.mjs`（505–512、978–1043） | MODIFY |
- 断言：`rg -n "muweave-draft|WorkbenchDraftPage|DRAFT_PANEL_ID" packages tests scripts -g '!**/lib/**'` 只命中 `tabs-presets.ts` 重定向；单测：`flow` 段渲染场次→镜头，且挂载/媒体变更不触发任何 `bundle.sync` 调用（rpc mock 计数 = 0）。

**WO-1.5c 4 个 Header Tab + surface 基座**
| 文件 | 动作 |
| --- | --- |
| `core/src/client/index.tsx` | MODIFY：`sessionView` 只保留 `mode:'main'`（`id/order/label` 必填，`locale = pluginNamespace`）；包 `MuweaveSurfaceProvider`；捕获 `openView` 入 view-router |
| `core/src/client/session-view.tsx` · `.mw-sv-*` 摘要专属 CSS | DELETE |
| `core/src/client/{surface.tsx,view-router.ts,register-once.ts}` | NEW（§3.1；`stageRefs` 对话面 `inputActions.insertText`，剧场面浮动 Agent） |
| `workbench|canvas|assets|drama/src/client.tsx` 的 `apply()` | MODIFY：`sessionView: { id: '<room id>', order: 20|21|22|23, label: () => t('roomTitle'), mode: 'main' }`；`roomTitle` 改为 做剧总览 / 创作画布 / 资产库 / 剧本与分镜（en：Production / Canvas / Assets / Script & Shots） |
| `tests/v9-modular-studio-ui.test.tsx`（header 用例）→ 迁为 `tests/v11-header-tabs.test.tsx` | NEW/MODIFY：恰好 4 条 `conversation.view` 注册，`[id, order, label]` 逐项相等；渲染任一 Tab 存在 `[data-muweave-session-studio]` 且不调用 `layout.selectPanel` |
| `tests/surface.test.tsx` | NEW：`stageRefs` 对话面调用 `captureInsertion/insertText`、绝不调用 `submit`；`insertText` 返回 false 时重试 1 次后回落浮动 Agent；>32 KiB 截断计数 |
| `assets/src/client.tsx`（249–253 绑定按钮、198 缩略图） | MODIFY（过渡期）：隐藏必败的「绑定到镜头」按钮、缩略图改读 `mediaBlobs[].blobDigest`；P2 由 Vault 整体取代 |
| `scripts/inner-e2e-runner.mjs`（「做剧」view 检查） | MODIFY：改为 4 Tab 检查 |
- 断言：`rg -n "DramaSessionView|drama-digest|sessionViewLabel" packages -g '!**/lib/**'` = 0；`rg -n "selectPanel\(" packages/*/src` 新增命中全部位于用户事件回调内（单测 spy：注册与首渲染期调用数 = 0）。

**WO-1.6 core 死代码清理 + `styles.ts` 分块**
| 文件 | 动作 |
| --- | --- |
| `core/src/client/styles/*.css.ts`（14 块）+ `styles.ts` 兼容桶 | NEW / MODIFY（§0.6） |
| 死选择器、`.mw-hero-title` 撞名（门户改 `.mw-hz-title`，同步 `hero-zoom.tsx`）、z-index token 化、`prefers-reduced-transparency` 块 | MODIFY |
| `composer-actions.ts` · `composer-chips.tsx`（130–151）· `generation-jobs.tsx`（`OrchestrationHealthBanner`）· `editorial.tsx`（`QuoteCard`）· `tool-catalog.ts:76` · `density.ts:52` · `keymap.ts:46` 别名与 `calendar` 作用域 | DELETE |
| `workspace-shell.tsx`（6 个死字段、⌘K 单一处理器）· `floating-agent.tsx:576` · `shortcuts-modal.tsx`（改由 keymap 派生） | MODIFY |
| `index.tsx` | MODIFY：删 `export * from './spatial-canvas'`，改为显式导出审计列出的 10 个符号；新增 `./client/spatial`、`./client/styles/*` 子路径（manifest 同步） |
| `core/package.json` | MODIFY：`"sideEffects": false`、`exports` 子路径 |
| `tests/styles-static.test.ts`（追加 4 条，§0.6）· `tests/styles-mount.test.ts`（NEW：新 hash 替换旧节点、引用计数归零移除）· `tests/keymap.test.ts` · `tests/shortcuts-modal.test.tsx`（NEW） | MODIFY / NEW |
- 断言：`MUWEAVE_CORE_CSS.length` ≤ 147,000（基线 167,381，−12%）；`rg -c "prefers-reduced-transparency" packages/dsh-muweave-core/src/client/styles` ≥ 1；`rg -n "z-index:\s*([4-9]|[1-9][0-9]+)\b" packages/dsh-muweave-core/src/client/styles` = 0；原 11 条静态断言零改动通过。

**WO-1.7 宿主拆分 + 协议修订号 + 旧副本检测**
| 文件 | 动作 |
| --- | --- |
| `core/src/host/{bus.ts,dispatch.ts,handlers/*.ts}` · `core/src/host.ts`（兼容桶） | NEW / MODIFY（机械搬移，零行为变化） |
| `core/src/protocol.ts` | MODIFY：`MUWEAVE_PROTOCOL_REVISION = 11`；`host.info` 类型 |
| `CreatorHostService.dispose()` · 总线扩展字段 · `host.info` 处理器 | NEW |
| core client：启动 `host.info` 探测 → 剧场页、4 个 Tab 顶部共用的阻断横幅组件 `StaleHostBanner` | NEW |
| `tests/host-bus.test.ts` · `tests/host-info.test.ts` · `tests/rpc-action-set.test.ts` | NEW：旧总线先到 → 不接管且 `staleServiceDetected=true`；可分发 action 集合 = (`RPC_ACTIONS` ∪ capability ∪ bot) − 退役（快照） |
- 断言：`wc -l packages/dsh-muweave-core/src/host.ts` ≤ 80；任一 `host/handlers/*.ts` ≤ 600 行；既有 `core-host`、`spatial-host-rpc`、`jobs`、`capabilities`、`bot-*` 测试零改动通过。

**WO-1.8 包体积控制 + 测试实例部署脚本**
| 文件 | 动作 |
| --- | --- |
| `scripts/build-all.mjs` | MODIFY：插件客户端 `minifyWhitespace/minifySyntax`、CSS 模板压缩 `onLoad` 插件、`metafile` → `.work/bundle-report.json` |
| `scripts/check-bundle-budget.mjs` · `scripts/bundle-budget.json` | NEW（§0.7 四条断言 + 棘轮预算）；`package.json#scripts.pack:plugins` 末尾调用 |
| `scripts/deploy-test-profile.mjs` · `tests/deploy-guard.test.ts` | NEW（§1.5；纯函数 `guardDshHome/computeStale/rewriteBundles` 可单测，临时假 `DSH_HOME` 夹具） |
- 断言：`pnpm pack:plugins` 打印预算表并退出 0；把预算临时调低 1 B 时退出 1（测试内模拟）；`DSH_HOME=~/.dsh node scripts/deploy-test-profile.mjs --dry-run` 退出 1。

**WO-1.9 文档、映射表、E2E 与 3082 验收**
| 文件 | 动作 |
| --- | --- |
| `docs/design/tab-room-mapping.md`（v11 P1 事实表）· `docs/design/README.md` · `README.md` · `CHANGELOG.md` · OpenSpec `tasks.md` 勾选 | MODIFY |
| `scripts/inner-e2e-runner.mjs` | MODIFY：4 个 Header Tab；每个 Tab 与剧场 room 的 DOM 文本不含禁用词 |
| `scripts/smoke-3082.mjs` | NEW：Playwright 打开 `http://127.0.0.1:3082`，新建 `muweave-creator` 会话，遍历 4 个 Tab 与全部剧场 room，断言 `innerText` 不含 `3D导演台|音画台|Pi 工件|Pi工件|DSH 工件|DSH工件`，截图入证据包 |
- 断言：`pnpm test:integration` 通过并输出 6 文件证据包；agy 执行 `deploy-test-profile.mjs --phase 1` 后 `node scripts/smoke-3082.mjs` 退出 0；`openspec validate muweave-dsh-refocus-v11 --strict --no-interactive` 退出 0。

**Phase 1 验收**：`pnpm typecheck && pnpm build && pnpm test && pnpm pack:plugins` 全绿 · `pnpm test:integration` 全绿 · 3082 冒烟无禁用词 · 插件 7 个、room 8 个、MuWeave Header Tab 恰好 4 个 · 包预算达标 · 打 tag `v11-p1-done`。

### 5.5 Phase 2：引导做剧 + 原生工具卡 + 统一资产库

依赖：`2.1 → (2.2 ∥ 2.6) → (2.3 ∥ 2.4 ∥ 2.5) → 2.7`。

| WO | 范围（主要文件） | 机判断言 |
| --- | --- | --- |
| **2.1 投影层地基** | NEW `core/src/projections/{measured,production-index,guided,impact,cost-meta,vault,histogram}.ts` + 测试；fixture 复用 `scripts/fixture-workspace.mjs` 生成的 bundle | `tests/guided-projection.test.ts` 三条性质（确定性/单调/无伪造）；`tests/cost-meta.test.ts`（缺 `amount` → `unknown`、跨 unit 不相加）；`tests/vault-derivers.test.ts`（口袋 peek ≤3 且锁版优先、叠封面优先级、分诊计数）；`tests/histogram.test.ts`（全黑/全白/渐变金样，160×160 中位耗时 < 2ms，CI 容差 5ms）；`rg -n "from 'node:|from 'react" packages/dsh-muweave-core/src/projections` = 0 |
| **2.2 宿主 RPC + 工具单一定义** | `core/src/host/handlers/{guided,impact,vault}.ts`、`host.info` 扩展、`vault-overlay-store.ts`、`vault-ledger-store.ts`；`core/src/tools/{names,definitions,card-meta}.ts`；kit `index.ts` 改为由定义生成、`muweave_bundle_sync` 更名、新增 `muweave_drama_qc_report`、6 工具 `presentationMeta`、`requester.parentJobId`；MCP +2 工具 +1 资源 | `tests/guided-rpc.test.ts`、`tests/vault-batch.test.ts`（原子覆盖层、owner 写失败补偿、`undoable:false`、`undo_conflict`）；`tests/kit.test.ts` 工具清单 = 19 项快照；`tests/muweave-mcp-server.test.ts` = 23 工具 / 11 资源；kit 与 MCP 同名工具的 schema 来自同一对象（引用相等）；`presentationMeta` 输出经 `findPlaintextCredential`/`containsHostPath` 扫描为 0 命中 |
| **2.3 工具卡（kit）** | NEW `kit/src/toolviews/{CostApprovalCard,QcTrafficLightCard,RefCapsuleCard,ShotFilmstripCard,SyncStatusBar,ToolCardBoundary}.tsx`；`kit/src/client.tsx` 注册 9 个 key（6 个目标名 + `muweave_job_status`、`muweave_job_request_or_status`、`muweave_sync_bundle`） | `tests/toolviews.test.tsx`：每张卡 × `preparing/start/result` × {正常、`isError`、`meta.v=2`、`args.invalid`、PTC 嵌套} 快照；脱敏夹具（`sk-…`、`Bearer …`、`/Users/…`、`promptExcerpt`、`?token=`）渲染文本 0 命中；注册 key 集合 == `TOOL_CARD_KEYS` 常量；批准按钮只在 `job.status==='waiting_approval'` 出现且只发 `job.approve` |
| **2.4 引导 UI（workbench）** | NEW `workbench/src/guided/{GuidedDock,HeroScaffold,HeroStatusChip,useGuidedProjection}.tsx`；`stage-axis.tsx` 改 6 里程碑；做剧总览 `guide`/`diagnosis` 段；core `host-safe-catalog.ts` +4 个 guided 模板；core `generation-store.ts`/`generation.tsx` 支持 `anchors[]` 批量预填 | `tests/guided-dock.test.tsx`：非 MuWeave 会话零 DOM、折叠持久化键与值、CTA 永不 `submit()`、`open_view` 无缓存时回落剧场；`tests/hero-scaffold.test.tsx`：门控为假 `innerHTML` 与纯 children 一致、4 卡调用 `uiWorkspace.startSession(ws,{agentPreset:'muweave-creator',whenDraftExists:'replace'})`、粘贴原文不写 localStorage |
| **2.5 统一资产库（assets）** | NEW `assets/src/vault/*`（7 项交互 + `readiness.tsx` + `pinyin.ts`）；eikona 源码迁入后 DELETE `packages/dsh-muweave-eikona/**`；drama 删 `assets` 段；`tabs-presets.ts` 加 `muweave-eikona` 重定向；`keymap.ts` 新 `'vault'` 作用域；`WorkspaceShell` `chrome="toolbar"` | `tests/vault-ui.test.tsx`（三态口袋、叠原地展开、View 弹层 Size/Spacing 独立且持久化、`<8px` 收敛数据属性、`A/X/C/@/Esc/←/→` 键盘流、⌘Z 与 5s Toast）；`ls packages` 不含 eikona；`rg -n "muweaveEikona|dsh-muweave-eikona" packages tests scripts -g '!**/lib/**'` 只命中重定向表 |
| **2.6 媒体缓存共享 + 色调来源** | core 版本化媒体 URL 共享缓存；`muweave-bundle` `toneSource` 与 `isDigestPlaceholderTone` | `tests/media-cache-shared.test.ts`（两个副本同 sha 只签发一次令牌）；`tests/tone-source.test.ts`（旧 bundle 摘要色被识别） |
| **2.7 E2E / 文档 / 预算 / 部署** | inner-e2e：调用 6 个工具出现富卡片而非裸 JSON；资产库「查找→盲审→锁版」同入口闭环；`bundle-budget.json` 降至 P2 值；部署 `--phase 2`（退役 eikona）；映射表更新 | `pnpm test:integration` + 3082 冒烟（对话内工具卡 DOM `[data-mw-toolcard]` 存在；无 `<pre>` 原始 JSON）；预算达标；tag `v11-p2-done` |

### 5.6 Phase 3：产品级统一创作画布

| WO | 范围 | 机判断言 |
| --- | --- | --- |
| **3.1 引擎接口化** | `spatial-canvas/{model.ts,engines/{radial,lanes,pinned}.ts,edges-layer.tsx,cluster.ts}`；`SpatialIndex` 接 `SpatialTopologyV2`（保留旧签名适配）；`types.ts` note 节点 `agentRef` 可选 | v10 既有 `spatial-canvas-math/ui` 测试零改动通过；新增 lanes 1,000 镜构建 < 30ms、radial 1,000 卡 < 50ms、边裁剪只画视口内端点、聚类金样 |
| **3.2 画布工作室（canvas）** | `wall`/`flow` 双模式装配、`deriveStoryFlow` 取代 `flow-legacy.tsx`、看板固定坐标经 `canvas.board.save`、便签、大纲 + core `exportCanvasMermaid`；删旧看板 UI 与 `buildMermaidLocal`、`.mw-canvas-*` CSS | `tests/canvas-studio.test.tsx`（模式切换、`expectedRevision` 透传、便签 ≤2 KiB、Mermaid 与 CLI 输出逐字节一致）；`rg -n "buildMermaidLocal|flow-legacy" packages` = 0 |
| **3.3 Lasso-to-Agent + 反向聚焦** | 选区悬浮条统一走 `surface.stageRefs`；`RefCapsuleCard`/图表 `locate` → `navigate`；焦点 token 编解码；可选 user-text 规则（特性探测） | `tests/lasso-agent.test.tsx`（≤8 逐条、>8 分组、≤32 KiB、`[MuWeaveRef` 行可被 `parseAgentRefUris` 无损解析）；E2E：320+ 卡缩放与 `⌘0`、套索 →「@」→ 会话草稿含引用 → `muweave_ref_resolve` 还原；tag `v11-p3-done` |

### 5.7 Phase 4：做剧决策图表体系（P0 → 验收 → P1）

| WO | 范围 | 机判断言 |
| --- | --- | --- |
| **4.1 C1–C4 投影 + RPC** | `projections/charts/{types,c1,c2,c3,c4}.ts`、`charts.projection`、MCP 模板 `muweave://chart/{chartId}`、客户端 `useMeasuredTones`（像素实测，摘要占位色排除） | `tests/charts-p0.test.ts`：每图「完整 / 部分 / 空」三套金样；仅摘要色夹具 → C1 全部 `unmeasured`；不同 unit 不相加；空索引无 `NaN` |
| **4.2 C1–C4 UI + Chart-to-Agent** | `workbench/src/charts/{ChartFrame,svg,C1…C4}.tsx`、`charts` 段、`chartActionsFor` 接 `surface` | `tests/charts-static.test.ts`（无第三方图表 import、无字面色 `fill/stroke`、选中态中性）；`tests/charts-actions.test.tsx`（点击 → `navigate` 目标正确、`@` → `stageRefs` 带模板、C3 框选 → `openGeneration({anchors})` 且不调 `job.approve`）；P0 验收后 tag `v11-p4a-done` |
| **4.3 C5–C8** | `projections/charts/{c5…c8}.ts` + UI；C8 页头窗口与未知费用提示 | `tests/charts-p1.test.ts`：C8 「已确认 / 待批 / 未知」三栏与夹具逐项相等、未知不显示 0、窗口提示存在；C7 不出现「重试次数」字样 |
| **4.4 E2E 与证据** | inner-e2e：每张图点击异常点 → 精准定位画布/镜头，或 `@` 派给 Agent | `pnpm test:integration`；3082 冒烟；预算达标；tag `v11-done` |

### 5.8 验收总表（每个 Phase 合并前由 agy 复核）

| 检查 | 命令 / 方法 | 通过标准 |
| --- | --- | --- |
| 静态门禁 | `pnpm typecheck && pnpm build && pnpm test && pnpm pack:plugins` | 全部退出 0 |
| 样式门禁 | `tests/styles-static.test.ts`（原 11 条 + v11 新 4 条） | 全绿 |
| 包体积 | `scripts/check-bundle-budget.mjs`（`pack:plugins` 内） | 不超 §0.7 当期预算；React 未打包 |
| 协议 | `tests/rpc-action-set.test.ts`、`tests/muweave-mcp-server.test.ts` | action/工具/资源数与 §2 表一致；0 `job.approve` 工具 |
| 隐私 | 证据包 + 工具卡夹具扫描 `findPlaintextCredential`/`containsHostPath` | 0 命中 |
| 实机 | `deploy-test-profile.mjs --phase N` → `smoke-3082.mjs` | `host.info.protocolRevision===11`、无禁用词、截图入证据包 |
| 规格 | `openspec validate muweave-dsh-refocus-v11 --strict --no-interactive` | 退出 0 |
