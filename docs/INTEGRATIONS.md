# 配套引擎与外部服务

> 本仓库是**编排层**：界面、审核、账本、能力网关。真正出图 / 出片 / 出声 / 写剧本的引擎是独立的 owner CLI，**目前不开源，计划后续开源**。
>
> 没有引擎时插件不是不能用，而是未安装的引擎会在能力目录里显示为 `OWNER_NOT_INSTALLED`——能规划、能审核、能排期，装上 CLI 后 30 秒探针 TTL 内自动恢复（无需重启宿主）。

## 1 为什么切成「编排层 + 引擎」

生成能力换得比界面快。把模型调用钉死在插件里，等于每次换供应商都要重写 UI。所以这里只做三件事：

1. **能力目录**：插件知道「这台机器上有什么能做、要花多少钱、免费还是付费、输入参数是什么」；
2. **安全闸**：付费动作默认关闭，agent 只能发起申请不能自行批准，每笔付费提交都带费用上限与幂等键；
3. **账本与防幻觉门禁**：每次生成、审阅、退回、绑定都留痕，入库 CAS 前统一校验魔数、非零字节、SHA-256 与音视频容器/流结构。

引擎那边只需要提供一个**能被验证的 CLI**：带 `--dry-run` 估价、带 `--max-cost-usd` 封顶、带幂等参数、输出 `--json`。

## 2 引擎一览（10/10 能力已全部解锁）

各 owner 在自己的工作区写领域产物，`muweave-bundle doctor` 通过标记判断工作区完整度。bundle 编译器把 owner 引用物化到 `.muweave/`，本地 Go 内核在该目录中另行维护项目闭环、费用和偏好状态。

| 引擎 | 做什么 | 工作区标记 | 提供的能力 | 集成状态 | 开源状态 |
| --- | --- | --- | --- | --- | --- |
| **eikona** | 图像生成：角色定妆、场景、候选图组、2-up/4-up 对比与评估分 | `.eikona/` | `eikona.image.generate` ✅ | 全部可用（已核对 CLI 契约） | 计划开源 |
| **sonora** | 声音：音效（SFX）、配音（TTS）、配乐（Music） | `.sonora/` | `sonora.sfx.generate` ✅<br>`sonora.voice.tts` ✅<br>`sonora.music.generate` ✅ | 3/3 全部可用（Phase 4 契约） | 计划开源 |
| **scaena** | 分镜与成片：镜头绘制状态机编排、镜头生成视频、剪辑会话 | `.scaena/` | `scaena.shot.draw` ✅（本地免费状态机）<br>`scaena.shot.video` ✅（全模型封顶+下载） | 2/2 全部可用（Phase 4 契约） | 计划开源 |
| **auctra** | 剧本工程与 Sidecar 候选生成：不覆盖正文 | `.auctra/` | `auctra.text.generate` ✅<br>另有 `auctra.scene_card.save/submit` RPC | 读写与候选生成均可用 | 计划开源 |
| **anatomia** | 参考视频/音频受约束拆解：结构、节奏、镜头分析 | `.anatomia/` | `anatomia.reference.analyze` ✅ | 全部可用（Phase 4 契约） | 计划开源 |
| **pinax** | 笔记与灵感箱：把想法收进可检索的本地 Markdown 知识库 | `.pinax/` | `pinax.inbox.capture` ✅（免费） | 全部可用（未安装显示 `OWNER_NOT_INSTALLED`） | 计划开源 |
| **manju-hotlist** | 漫剧热榜：选题与题材的行情参考 | — | `manju-hotlist.research.query` ✅（只读免费） | 全部可用（未安装显示 `OWNER_NOT_INSTALLED`） | 计划开源 |
| **promptrepo** | 提示词模板库：以 `promptrepo://` URI 引用成体系的出图/写作模板 | — | 模板引用（非生成能力） | 模板引用已就绪 | 计划开源 |

> 公开后各引擎仓库地址会补在这张表里；在此之前表里写「计划开源」就是字面意思，不要去找。

### Local Go Single Binary · 本地闭环内核

Go 可执行文件默认位于 `~/.yeisme/bin/muweave`，可由 `MUWEAVE_BIN` 指定。它管理本项目的圣经锁定、分镜 lint、开销票据、跨集 `taste_rules` 和导出。仓内的 `pnpm muweave` 启动 TypeScript Creator CLI。接入时分别核对 HTTP 服务与 stdio 工具的可用性。

```bash
# 在目标 Go 项目根目录启动 HTTP 内核和 Frame Studio
~/.yeisme/bin/muweave serve --addr 127.0.0.1:4196 --project-dir "$PWD"

# stdio 客户端 / 宿主使用的独立 MCP 入口
~/.yeisme/bin/muweave mcp --stage all
```

- **HTTP** 默认连 `127.0.0.1:4196`。使用 `MUWEAVE_KERNEL_URL` 指定其他 loopback origin，Studio 的公开 origin 使用 `MUWEAVE_STUDIO_URL`。DSH 用 `closure.status` 探测当前项目与 `projectMatch`，用 `/api/muweave-dsh/events` 接收事件，3 秒未建连则转游标轮询。不可达时显示 offline。
- **MCP** 桥接 11 个 Go 工具，DSH 联邦目录共 38 个。Kit 中的 `muweave_producer_ask` 另走 HTTP assistant，会返回脱敏步骤和可打开的 Studio 动作。
- **人工交接** 遇到 Go HTTP 409 的 `waiting_bible_lock` 或 `waiting_spend_approval`，使用返回的 Studio v12 `#/app/<id>` 链接处理，Producer 入口为 `#/agent`。DSH 费用批准需要同源人工动作，校验失败返回 HTTP 403。[桥接架构与时序图](./architecture/go-kernel-and-studio-bridge-v13.md)

## 3 安全闸与媒体防幻觉门禁

全部 10 项能力进入执行前必须通过以下统一门禁：

| 闸 | 要求 | 实现机制 |
| --- | --- | --- |
| **费用与审批闸** | 免费能力使用 `costUnit: 'none'`（无需打开 `paidEnabled`）；付费能力默认关闭，必须经 UI 人工批准且上限不低于估价；未知成本返回 `amount: undefined` 并强制 `acceptUnknownCost: true` | `CapabilityService.approveLocked` + 全局预算互斥锁 |
| **参数防注入** | 所有位置参数前加 `--`；`provider`/`voiceModel`/`target`/`model`/`framework`/`engine`/`slot`/`query` 均做白名单正则或禁止前导 `-` 校验 | 各适配器入口校验（拒绝注入参数） |
| **输出隔离与 SHA-256** | 落盘产物统一写入受管目录 `owner-out/<jobId>/`，严禁读取引擎内部私有数据库；读不到字节或 SHA-256 不一致绝不静默返回 `done` | `ownerOutputDir` + `JobEngine.startupCleanup` |
| **CAS 媒体防幻觉探针** | 写入 CAS 前强制校验非零字节、拒绝 JSON/HTML 伪装二进制、校验 PNG/JPEG/WebP/WAV/MP3/OGG/MP4/WebM 魔数与容器结构，并在宿主机具备 `ffprobe` 时核验音视频流与正时长 | `probeMediaBeforeCas`（`jobs.ts` 入库门禁） |
| **进程组与环境隔离** | `defaultCliRunner` 启用进程组超时回收（`detached` + `-pid`）、按 owner 隔离环境变量白名单与 stderr 凭据脱敏 | `packages/muweave-bundle/src/compiler.ts` |

目录中可能出现的状态码（原样显示在界面上，不静默失败）：

- `OWNER_NOT_INSTALLED`：PATH 上找不到该 CLI（探针先试 `--version`，非 `ENOENT` 失败时自动回退 `version` 子命令以兼容 `anatomia`/`pinax`/`manju-hotlist`；探针失败缓存 30s 自动重试，也支持手动刷新）
- `MARKER_MISSING`：工作区缺少对应标记目录
- `PAID_DISABLED_BY_HOST`：宿主关闭了付费生成

## 4 已核对的 Phase 4 CLI 契约（10/10）

### eikona（`eikona.image.generate`）

```bash
# 估价（不产生费用）
eikona generate --input <file> --count N [--aspect A] [--model M] --dry-run --json

# 提交（封顶 + 幂等 + 后台 + 受管输出目录）
eikona generate --input <file> --count N \
  --max-cost-usd C --approval-cost-usd C --approve-cost \
  --background --run-id <由幂等键派生> --output-dir <owner-out>/<run-id> \
  [--allow-unknown-cost] --json

# 轮询 / 取消 / 审阅
eikona status --json -- <run>
eikona cancel --json -- <run>
eikona feedback accept|reject --artifact <id> --reason composition --json -- <run>
```

### sonora（`sonora.sfx.generate` / `sonora.voice.tts` / `sonora.music.generate`）

```bash
# 音效（必须显式指定 --target）
sonora sfx estimate --target <target> --text-file <f> [--duration-seconds D] --json
sonora sfx generate --target <target> --text-file <f> [--duration-seconds D] \
  --confirm-live --idempotency-key K --max-cost-usd C [--confirm-unknown-price] --json
sonora sfx job get --json -- <job-id>

# 配音 TTS（1 slot，产物写入 owner-out/<jobId>/output.wav|mp3）
sonora tts generate --text-file <f> [--provider P] [--voice V] --dry-run --json
sonora tts generate --text-file <f> [--provider P] [--voice V] \
  [--confirm-external-call] --idempotency-key K --max-cost-usd C \
  --output-file <owner-out>/<jobId>/output.wav --overwrite --json
sonora tts job get --json -- <job-id>

# 配乐 Music（统一单次编排入口，支持 cancel）
sonora music generate --prompt-file <f> [--provider P] [--output-format F] [--duration-sec N] --dry-run --json
sonora music generate --prompt-file <f> [--provider P] [--output-format F] [--duration-sec N] \
  --max-cost-usd C --idempotency-key K [--confirm-external-call] [--confirm-unknown-price] \
  --wait --output-file <owner-out>/<jobId>/output.wav --overwrite --json
sonora music job status --json -- <job-id>
sonora music job list --json
sonora music job cancel --json -- <job-id>
```

### scaena（`scaena.shot.video` / `scaena.shot.draw`）

```bash
# 镜头视频（--no-remote 避免被远程 profile 拦截；全模型费用封顶 + 幂等键 + 工作区暂存下载并转入 owner-out + 容器校验 + cancel）
# --task-mode 支持: text | reference | edit | extend | frames
scaena video generate --no-remote --model <id> --prompt-file <f> --duration <sec> --ratio <aspect> --task-mode <mode> --dry-run --json
scaena video generate --no-remote --model <id> --prompt-file <f> --duration <sec> --ratio <aspect> --task-mode <mode> \
  --max-cost-usd C --idempotency-key K [--allow-unknown-cost] --json
scaena video task show --no-remote --model <id> --task <task_id> --json
scaena video task download --no-remote --model <id> --task <task_id> --output .muweave/tmp-downloads/<jobId>/output.mp4 --overwrite --max-download-bytes 67108864 --json
scaena video task cancel --no-remote --model <id> --task <task_id> --json

# 镜头绘制编排（本地 ProductionWorkflowGraph 状态机，cost_class=free, cost_unit=none；真实生图归属 eikona）
scaena draw plan --no-remote --slot <slot> --count N [--graph G] --json
scaena draw run --no-remote --slot <slot> --count N [--graph G] --confirm --json
scaena draw status --no-remote --shot <shot_ref> [--graph G] --json
```

### anatomia（`anatomia.reference.analyze`）

```bash
anatomia decompile --framework <fw> --engine <eng> --dry-run --json -- <source>
anatomia decompile --framework <fw> --engine <eng> --max-cost-usd C \
  --idempotency-key K --output-file <owner-out>/<jobId>/output.json --json -- <source>
anatomia jobs get --json -- <job-id>
anatomia jobs get --idempotency-key <key> --json
```

### auctra（`auctra.text.generate`）

```bash
auctra sidecar generate --prompt-file <f> --driver <d> --dry-run --json
auctra sidecar generate --prompt-file <f> --driver <d> --max-cost-usd C \
  --idempotency-key K --output-file <owner-out>/<jobId>/output.md --json
auctra sidecar job get --json -- <job-id>
```

### pinax & manju-hotlist（免费灵感收集与热榜调研）

```bash
# Pinax（正文经 stdin 传入，标题置于 -- 之后防注入，真实解析 stdout JSON）
pinax inbox capture --stdin --vault <vault> --json -- <title>

# manju-hotlist（只读查询，真实解析 stdout JSON）
manju-hotlist works --query <q> --json
```

## 5 没有引擎时能做什么

四种用法，按投入从低到高：

1. **5 秒零成本全链路体验**：运行 `pnpm muweave demo seed --episodes 2` 生成示例工作区，并显式设置 `MUWEAVE_LOCAL_PREVIEW_ADAPTER=1` 启用零费用本地预览适配器（`demo.image.preview`，默认关闭），无需外部 API 即可走通 `estimate → approve → submit → slot review → linkToShot`；
2. **接入自定义外部引擎 Bridge（零明文密钥）**：在工具箱「外部引擎 Bridge 配置」或 `pnpm muweave adapters` 中登记 `openai_http`（OpenAI 兼容出图/配音）、`comfyui_http`（本地/局域网 ComfyUI）或无 shell `cli_wrapper`（配置持久化于 `pluginDataDir/custom-adapters.v1.json`，仅存环境变量名 `authEnvVar`，全程走 `paidEnabled`、`dailyCap` 与人工审批闸）；
3. **只用规划、连续性圣经、质检与交付**：剧本、分镜、连续性圣经、5 维自动质检（`muweave qc`）、离线甲方审片包 HTML、SRT/WebVTT 字幕、FCPXML/剪映/EDL 导出与排期均不依赖外部引擎；
4. **接入官方 owner CLI 或自建同名 CLI**：按第 4 节契约放进 PATH，运行 `pnpm muweave doctor --capabilities` 即可零费用检查每项能力的可用性与阻塞修复指引。

## 6 自己写一个 owner 适配器

代码位置：`packages/dsh-muweave-core/src/capabilities/`。

1. 新建 `myengine.ts`，实现 `CapabilityAdapter`：`descriptor` / `estimate` / `submit` / `poll`（可选 `cancel`、`review`）；
2. 在 `registry.ts` 的 `CAPABILITY_ADAPTERS` 里注册；
3. 所有位置参数前加 `--`，所有落盘输出写入 `ownerOutputDir(ctx, req.jobId)`，严禁读不到字节时返回 `done`；
4. 补齐单测：断言估价零副作用（`--dry-run`）、提交带封顶与幂等、参数注入拦截、假媒体拦截与超时 reconcile。

适配器**不许**自己读引擎的私有目录、不许绕过 CAS 媒体探针、不许绕过审批直接提交。

## 7 开源计划

| 引擎 | 计划 | 前置 |
| --- | --- | --- |
| eikona | 开源（优先） | 剥离内部部署配置与凭据注入 |
| scaena | 开源 | 生产控制面与视频契约稳定 |
| sonora | 开源 | 音频编排与校验器稳定 |
| auctra | 开源 | 场景工程格式文档化 |
| anatomia / pinax / manju-hotlist | 开源（按需） | 各自依赖清理 |
| promptrepo | 开源 | 模板库与许可确认 |

进度会体现在第 2 节的「开源状态」列与各仓库 README。

## 8 License 与商业边界

本仓库 MIT。引擎各自独立授权（开源后同样会给许可证）。**生成内容的版权与平台合规归使用者**，本仓库不代持、不转售生成能力。
