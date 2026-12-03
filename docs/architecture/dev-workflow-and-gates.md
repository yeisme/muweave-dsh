# Herdr + Git Worktree 并行开发与六层验收

## 分工与并行开发 SOP

1. **确定基线与所有者。** AGY 根据 `product-dev-chain` 明确目标、用户流程和验收条件。通常由单机至多一个 Claude 串行产出技术方案，按 `agent-launch` 使用 `--model opus --permission-mode plan` 并核对实际会话。v13.3 因 Claude 额度耗尽，架构设计改由 AGY 使用 `neon` 模型、`xhigh` 推理完成。协调者按冻结的共享契约和基线 SHA 拆工单。每单列出允许修改的路径、排除项、依赖和可执行断言。共享清单、注册表、锁文件各有唯一写入者。
2. **从同一 SHA 创建工作树。** 在集成 checkout 执行下列示例。每个工单使用独立分支、工作树和交互 shell pane。`herdr worktree create` 返回的新 workspace 是该工单的工作区；用 `herdr pane list` 核对 pane ID 和 cwd。`task_branch`、`pane_id` 随工单替换。

   ```bash
   integration_branch=integration/v11
   base_sha=$(git rev-parse "$integration_branch")
   task_branch=wt/v13.2-docs-skills-gates
   herdr worktree create --cwd "$PWD" --branch "$task_branch" --base "$base_sha" --no-focus
   git worktree list --porcelain
   herdr pane list
   ```

3. **并行执行。** 在各自 pane 启动 Codex，待就绪后发送含文件范围和验收命令的任务。多个工单可同时进行，各自提交和记录测试。`herdr agent list` 用于区分 working、blocked 和 done；核对 pane 输出和 commit 才能验收。遇到同文件冲突时交回协调者，保留双方改动。

   ```bash
   herdr agent start "$task_branch" --kind codex --pane "$pane_id"
   herdr agent prompt "$pane_id" "$task_brief"
   herdr agent list
   ```

4. **审计实际 diff。** 协调者在集成 checkout 对照派单路径检查每个分支，核对测试命令、退出码、未验证项和最终 SHA。需要补修时交回原工作树。`node scripts/dev-chain.mjs --json` 汇报当前分支相对本地 `origin/<branch>` 的领先/落后数、worktree 数、同仓活动 agent、tsc 和源码门禁。未发布分支的远端计数为 `null`；要判断远端最新状态，先更新跟踪引用。

   ```bash
   git diff --name-status "$base_sha...$task_branch"
   git diff --check "$base_sha...$task_branch"
   git diff "$base_sha...$task_branch"
   ```

5. **合并并整体验证。** 在干净的集成 checkout 按依赖顺序 `--no-ff` 合入审核过的提交；逐一核对合并目标与审核 SHA。v13.2 的资产、画布、房间和壳层修复合入后，再启用仓库根目录的门禁断言。分支测试用临时通过/失败 fixture，协调者在整合提交上执行实际 `pnpm check:gates` 及下表各层。

   ```bash
   git switch "$integration_branch"
   git merge --no-ff "$task_branch"
   git merge-base --is-ancestor "$task_branch" HEAD
   ```

6. **清理已验收工作树。** 确认分支提交已合入、worker 已停止、对应工作树 `git status --short` 为空。以创建时得到的 worktree workspace ID 执行 `herdr worktree remove --workspace "$task_workspace_id"`，用 `git worktree list --porcelain` 复核。若项目要回收分支，在集成 checkout 使用 `git branch -d "$task_branch"`。保留含未提交工作或未合入提交的工作树。

## 六层质量门禁

| 层 | 在当前验收提交执行 | 判定依据 |
| ---: | --- | --- |
| 1 | `pnpm typecheck` | 工作区 `tsc -b tsconfig.json` 成功，覆盖共享包、插件和测试的类型契约 |
| 2 | `pnpm check:gates` | 扫描真实源码，逐文件报告 triage 原始 ID、画布英文标签、抽屉排列与层级、顶栏收缩、工作台空间画布依赖、RPC/MCP 禁用入口及必需文档。违规退出 1 |
| 3 | `pnpm test tests/styles-static.test.ts` 作定向检查，`pnpm test` 跑全量 | 静态样式规则、组件、宿主协议、Kit 注册和门禁 fixture 全部通过。记录因环境而跳过的测试 |
| 4 | `pnpm build && pnpm pack:plugins` | 六个插件可打包，`check-bundle-budget.mjs` 按当前激活的预算同时检查单插件体积和总字节数。预算见 [bundle-budget.json](../../scripts/bundle-budget.json) |
| 5 | `pnpm test:integration` | 在隔离的 DSH profile 运行离线 Playwright，使用测试数据和本地响应；检查不同视口、房间与浮层，确认 provider calls 为 0，生产 profile 指纹一致 |
| 6 | 在已装载验收提交的测试实例运行 `DSH_HOME="$HOME/.dsh-test" DSH_PORT=3082 node scripts/smoke-3082.mjs` | 真实浏览器逐一打开四个 Header Tabs、七个 rooms 和控制抽屉。审阅截图中的文字、焦点、遮挡及布局，核对实际 host / Go 状态和错误记录。生产 `3081` 与 `~/.dsh/profiles/web` 属于保护范围 |

`pnpm verify:all` 串行执行前四层（`styles-static` 已包含在全量测试中）。OpenSpec 契约另跑 `openspec validate muweave-dsh-go-kernel-v13 --strict --no-interactive`。将离线 E2E 和 live smoke 分别记录为 PASS、FAIL 或 BLOCKED，缺少测试宿主或截图时写明哪一层未验收。

### v13.3 并行期与合流验收

Lane 1 的共享契约合入 `c63c05a` 后，Lane 2 负责 Workbench 与 Kit，Lane 3 负责门禁、文档与 smoke。第二层静态门禁新增三组检查。[门禁实现](../../scripts/check-ui-gates.mjs) · [隔离 fixture](../../tests/ui-gates.test.ts)

- `DualGateCard`、Workbench、`AgentControlDrawer` 和 `FloatingAgentOverlay` 的源码各自调用 `formatLocalStageLabel`。门禁检查 JSX 可见文字和裸阶段表达式（含 `gk.stage`），保留数据属性和条件判断中的协议键。
- `stage-labels.ts` 提供五个具名运行时导出 `LOCAL_STAGE_LABELS`、`LOCAL_PRODUCTION_STEPS`、`formatLocalStageLabel`、`resolveProductionStepIndex` 和 `recommendedWorkshopRouteForStage`。
- `closure.projects.list` 同时出现在 `RPC_ACTIONS` 和闭环处理器的分发分支中。Go 客户端禁止构造 `/projects/<id>/activate` 路由。

Lane 3 在并行期分别对两个脚本执行 `node --check`，再运行 `pnpm test tests/ui-gates.test.ts -t "isolated worktree fixture"`、`git diff --check` 和 `git status --short`。fixture 在系统临时目录构造通过和失败样本。合流后，协调者在同一提交运行 `pnpm check:gates && pnpm test tests/ui-gates.test.ts`，包含对真实仓库根目录的断言。

协调者在合流树运行 `pnpm build && pnpm pack:plugins`，依据 `.work/bundle-report.json` 中六项 `clientBytes` 的最大值与总和锁定 `v13_3_align`，再以新预算复跑打包校验。单插件上限不超过 583,156 B，总上限不超过 2,982,130 B。[预算检查](../../scripts/check-bundle-budget.mjs)

### 3082 实例与证据

需要更新测试实例时，协调者用 `node scripts/deploy-test-profile.mjs --phase 4 --worktree "$PWD" --dry-run` 核对测试 profile 变更，再按同样参数去掉 `--dry-run` 安装到 `~/.dsh-test` 并验证监听在 `127.0.0.1:3082`。脚本会备份清单；回滚参数使用该次运行返回的备份时间戳。部署和 smoke 都要校验 `DSH_HOME`、端口和目标实例，不得改写或重启 `3081`。[测试部署保护](../../scripts/deploy-test-profile.mjs) · [live smoke](../../scripts/smoke-3082.mjs)

集成证据位于 `temp/integration-test-runs/<run-id>/`，按项目六件套保留命令、环境、标准输出、标准错误、汇总和 artifacts。验收时检查 `summary.json` 中的提交目标或对应运行记录、退出状态、隔离模式与 profile 保护结果，并打开截图核对。live smoke 将 `tab-*.png`、`room-*.png` 与 `agent-control-drawer.png` 放在该次 smoke 目录。所有证据排除 token、Cookie、宿主路径和原始提示词。[离线证据写入器](../../scripts/run-integration-e2e.mjs)

v13.3 的 3082 smoke 通过 DSH RPC 读取 `closure.projects.list`，检查脱敏、公开字段和在线 / 降级返回结构。`summary.json` 的 `go_kernel_bridge.projectsList` 只记录目录状态和响应内的条目数。`forbidden_text_checks` 记录工作台和控制抽屉的可见文本是否出现 `camera_video`、`waiting_bible_lock` 或 `waiting_spend_approval`。[3082 smoke](../../scripts/smoke-3082.mjs)
