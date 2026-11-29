# MuWeave DSH v11 Phase 1 room / stage tab 映射

> 状态：v11 Phase 1 现行事实映射。清单由仓库中的 `workspace-manifest.mjs`、剧场注册表和各插件 `stageTabs` 实现共同核对。
>
> Phase 1 清单为 **7 个 DSH 插件、8 个剧场 room（含内置 `muweave-modules`）、20 个 stage tab、4 个 MuWeave `conversation.view` Header Tab**。

## Header Tab

MuWeave 只注册以下 4 个 `conversation.view` Header Tab。顺序位于 DSH 原生会话视图之后，插件 room 与 Header Tab 共用同一 room id。

| order | Header Tab | view / room id | owner plugin |
| ---: | --- | --- | --- |
| 20 | 做剧总览 / Production | `muweave-workbench` | `@yeisme/dsh-muweave-workbench` |
| 21 | 创作画布 / Canvas | `muweave-canvas` | `@yeisme/dsh-muweave-canvas` |
| 22 | 资产库 / Assets | `muweave-assets` | `@yeisme/dsh-muweave-assets` |
| 23 | 剧本与分镜 / Script & Shots | `muweave-drama` | `@yeisme/dsh-muweave-drama` |

`muweave-eikona`、`muweave-kit`、`muweave-schedule` 只有剧场 room，不注册 MuWeave Header Tab。

## 剧场 room 与 stage tab

| room | group | plugin owner | stage tab ID | 注册证据 |
| --- | --- | --- | --- | --- |
| `muweave-workbench` | `core` | `@yeisme/dsh-muweave-workbench` | `overview`、`bind-wizard` | `packages/dsh-muweave-workbench/src/client.tsx` |
| `muweave-eikona` | `core` | `@yeisme/dsh-muweave-eikona` | `gallery`、`masters`、`scores`、`spec-guard` | `packages/dsh-muweave-eikona/src/client.tsx` |
| `muweave-drama` | `core` | `@yeisme/dsh-muweave-drama` | `storyboard`、`scenes`、`assets`、`handoff`、`compare` | `packages/dsh-muweave-drama/src/client.tsx` |
| `muweave-canvas` | `core` | `@yeisme/dsh-muweave-canvas` | `board`、`outline`、`flow` | `packages/dsh-muweave-canvas/src/client.tsx` |
| `muweave-assets` | `core` | `@yeisme/dsh-muweave-assets` | `catalog`、`usage` | `packages/dsh-muweave-assets/src/client.tsx` |
| `muweave-kit` | `ops` | `@yeisme/dsh-muweave-kit` | `templates`、`skills`、`cli-cards` | `packages/dsh-muweave-kit/src/client.tsx` |
| `muweave-schedule` | `ops` | `@yeisme/dsh-muweave-schedule` | `board` | `packages/dsh-muweave-schedule/src/client.tsx` |
| `muweave-modules` | 内置 | `@yeisme/dsh-muweave-core` | 内置模块管理视图，不计入插件 stage tab | `packages/dsh-muweave-core/src/client/theater/ModuleManagerPage.tsx` |

插件 stage tab 合计为 20。`muweave-modules` 是剧场内置管理 room，因此 room 合计为 8。`muweave-modules` 支持预设、置顶和排序，但没有插件 stage tab。

## 退役入口与重定向

旧入口只在迁移和兼容层出现，不再作为当前 room 或 stage tab 渲染。迁移实现位于 `packages/dsh-muweave-core/src/tabs-presets.ts`。

| 旧入口 | Phase 1 处置 | 目标 |
| --- | --- | --- |
| `muweave-draft` room / `draft` tab | room 与 tab 重定向 | `muweave-canvas` / `flow` |
| `muweave-script` room | room 重定向 | `muweave-drama` / `scenes` |
| `muweave-script:dual-timeline` | stage tab 重定向 | `muweave-drama:scenes`，subview `dual-timeline` |
| `muweave-script:scene-cards` | stage tab 重定向 | `muweave-drama:scenes`，subview `scene-cards` |
| `muweave-script:context-graph` | stage tab 重定向 | `muweave-drama:scenes`，subview `context-graph` |
| `muweave-script:candidate-diff` | stage tab 重定向 | `muweave-drama:scenes`，subview `candidate-diff` |
| `muweave-workbench:pi-artifacts` | stage tab 退役 | 无渲染目标 |
| `muweave-workbench:dsh-artifacts` | stage tab 退役 | 无渲染目标 |
| `muweave-stage3d` room 与 `director-stage` / `camera-sheet` | room 和 stage tab 退役 | RPC 返回 `muweave/action_retired` |
| `muweave-audio` room 与 `mixer` / `cues` | room 和 stage tab 退役 | RPC 返回 `muweave/action_retired` |

兼容数据保留在原处，读取时只做内存迁移。`.muweave/` 仍由 CLI 物化，插件不直接读取 owner 的内部数据库。

## Phase 2–4 演进目标

- **Phase 2** 把 Eikona 的候选与母版能力并入 `muweave-assets`，建立统一资产库、引导推进条、原生工具卡和共享媒体缓存。
- **Phase 3** 把 `muweave-canvas` 的 `board` / `outline` 过渡为 `wall` / `flow` 空间画布，接入套索引用、反向聚焦和固定布局。
- **Phase 4** 在 `muweave-workbench` 的 `charts` 段落落地 C1–C8 决策图表、Chart-to-Agent 定位和脱敏验收。

## 维护规则

新增或重命名 room、Header Tab 或 stage tab 时，同一提交必须同步源码注册、`workspace-manifest.mjs`、本表、对应 OpenSpec 任务和 E2E 选择器。映射表只记录仓库内可验证的注册事实，不记录外部 DSH 设备、provider 或 3082 实例状态。
