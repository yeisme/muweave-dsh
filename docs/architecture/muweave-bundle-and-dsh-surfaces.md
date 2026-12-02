# v13.2 工作区、插件与 DSH 表面

DSH、Go core 与 Frame Studio v12 指向同一项目工作区。选择一个镜头时，DSH 可以用元件引用读取 owner 投影，用 Go 状态查看当前关卡，再把镜头的安全引用交给 Studio 编辑。三个步骤分别有自己的写入者。

## 工作区数据归属

| 数据 | 写入者 | 消费契约 |
| --- | --- | --- |
| Eikona 视觉资产、Auctra 剧本、Scaena 分镜、Sonora 声音、模板目录 | 对应 owner CLI 或服务 | 先查初始化标记，再读官方 `--json`、`handoff` 或目录 API |
| `.muweave/bundle.v1.json`、`index.v1.json`、`elements/` | `muweave-bundle` CLI / 宿主共享编译器，从绑定和 owner 回执物化，临时文件加 rename 原子写入 | DSH 和 Studio 可复用纯浏览器 SDK `@yeisme/muweave-bundle/consumer` 读取与校验结构化元件 |
| `.muweave/cas/sha256/`、`events/sync.jsonl` | 受控媒体缓存和 bundle 同步器 | 用 SHA-256 核验预览媒体，通过追加的同步回执追溯版本 |
| `.muweave/` 内的 Go 项目状态、关卡、费用和 `taste_rules` | 本机 Go 单二进制 | DSH 经 loopback 代理和限定的 stdio MCP 调用，Studio 通过 Go 接口编辑同一项目 |
| 排期板与宿主运行数据 | DSH 宿主 | `schedule.*` 管理本地引用与日期，状态经 RPC 返回 |

`elements/eikona/` 保存候选与母版摘要，`elements/script/` 保存场次与候选差异，`elements/drama/` 保存分镜与资产就绪度。`elements/harness/` 可承载工具工件投影。要刷新元件，执行 `muweave_bundle_sync`。整个 `.muweave/` 同时包含 Go 权威数据，删除目录会丢失项目状态。[Bundle 编译器](../../packages/muweave-bundle/src/compiler.ts)

## 六个插件、七个房间、四个 Header Tab

| 剧场 room | 所属包 | 会话 Header Tab | 创作者在这里做什么 |
| --- | --- | --- | --- |
| `muweave-workbench` | `dsh-muweave-workbench` | ① 做剧总览 / Production | 看推进步骤、绑定与同步状态、决策图表 |
| `muweave-canvas` | `dsh-muweave-canvas` | ② 创作画布 / Canvas | 在参考墙或流程画布选中元件并带入对话 |
| `muweave-assets` | `dsh-muweave-assets` | ③ 资产库 / Assets | 审候选、查母版、筛待处理资产与镜头引用 |
| `muweave-drama` | `dsh-muweave-drama` | ④ 剧本与分镜 / Script & Shots | 核对场次、镜头、资产四轴、时间线与交接 |
| `muweave-kit` | `dsh-muweave-kit` | — | 调用模板、技能、CLI/MCP 工具与原生工具卡 |
| `muweave-schedule` | `dsh-muweave-schedule` | — | 按元件引用排期，移动或清除档期 |
| `muweave-modules` | `dsh-muweave-core` 内置 | — | 管理模块预设、顺序与可见性 |

`muweave-bundle` 与 `dsh-muweave-core` 是共享包。旧 Eikona room 重定向到 Assets，旧 Script room 重定向到 Drama。会话 Header Tab、剧场 room、房间内的 stage tab 分别注册。打包数以插件清单为准。[打包清单](../../scripts/workspace-manifest.mjs) · [兼容重定向](../../packages/dsh-muweave-core/src/tabs-presets.ts) · [宿主验收清单](../../scripts/smoke-3082.mjs)

## 从 DSH 到 Studio

- 在剧场进入房间，或从 `conversation.view` 打开四个常用页面。会话右栏通过宿主 dockkit 注册，悬浮 Agent 通过 `shell.overlay` 接入当前会话；`@` 引用选中的元件，`/` 选择创作技能或模板。
- 浏览器以 `POST /api/muweave-dsh/rpc` 请求结构化状态，通过 `GET /api/muweave-dsh/media` 读取受控媒体。`GET /api/muweave-dsh/events` 推送 Go 事件，超时后按游标轮询。同一宿主服务处理工作区、脱敏与审批边界。
- DSH 展示需要人处理的关卡、成本与 Producer 摘要。深度编辑使用 Studio v12 的 `#/app/<id>`；`#/agent` 打开 Producer。先核对 `projectMatch`，再交接安全引用。[Go 与 Studio 桥接](go-kernel-and-studio-bridge-v13.md)
