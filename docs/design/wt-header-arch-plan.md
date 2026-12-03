# Worktree 设计规划：`wt/header-arch`（顶部模块化架构与「模块台」）

- **分支**：`wt/header-arch`（基于 `develop@38f945a`）
- **定位**：负责全局剧场顶栏编排、三段分组导航、`ModuleManagerPage`、快捷键路由与多工作区顶栏配置持久化。

---

## 1. 文件归属与合并隔离边界

### 允许修改（本分支主责）
- `packages/dsh-muweave-core/src/client/theater/registry.ts`
- `packages/dsh-muweave-core/src/client/theater/module-manager.ts`
- `packages/dsh-muweave-core/src/client/theater/ModuleManagerPage.tsx`
- `packages/dsh-muweave-core/src/client/theater/TheaterPage.tsx`
- `packages/dsh-muweave-core/src/client/command-palette.tsx`
- `packages/dsh-muweave-core/src/client/i18n.ts`
- `packages/dsh-muweave-core/src/workspace-tabs-store.ts`
- `packages/dsh-muweave-core/src/client/styles.ts`（仅限 `.mw-room-*` / `.mw-mod-*` 选择器与对应 Token）
- `tests/theater.test.tsx` 及新增模块化顶栏专项测试

### 禁止跨界改动（防止与其它 4 个 Worktree 冲突）
- 不得修改 `packages/dsh-muweave-canvas/src/**`
- 不得修改 `packages/dsh-muweave-stage3d/src/**`
- 不得修改 `packages/dsh-muweave-audio/src/**`
- 不得修改 `packages/dsh-muweave-assets/src/**`

---

## 2. 下一阶段能力精雕路线

1. **拖拽排序与键盘无障碍重排**：在「工作台模块定制」页为卡片增加拖拽句柄，同时保持「前移 / 后移」按钮与方向键无障碍操作等价。
2. **自定义分组与自定义预设保存**：允许创作者把任意常用房间另存为命名预设（如「夜班剪辑流」），持久化至 `workspace-tabs.v1.json`。
3. **响应式顶栏溢出折叠（`更多 ▾`）**：当屏幕宽度不足以平铺全部已固定页签时，除窄屏 `RoomSwitcher` 外，在 `RoomNav` 尾端智能折叠溢出项，保留右侧 `[生成] [同步]` 在单行内对齐。
4. **动态 `Alt+1..9` 徽章与模块健康遥测**：在顶栏页签与模块台卡片实时呈现各模块的待修复/未就绪计数徽章（复用 `publishTheaterRoomBadges`）。
5. **多工作区独立顶栏布局**：切换工作区（`workspaceId`）时自动切换各自的顶栏配置并触发 `workspace.tabs.get`。

---

## 3. 验证与本地联调命令

```bash
pnpm typecheck
pnpm test
pnpm build && pnpm pack:plugins
```

部署至隔离测试 DSH（`DSH_HOME="$HOME/.dsh-test"`，端口 `3082`）：

```bash
DSH_HOME="$HOME/.dsh-test" "$HOME/.dsh-test/npm-global/bin/dsh" plugin --profile web add ./.work/yeisme-dsh-muweave-*.tgz
launchctl kickstart -k "gui/$(id -u)/com.yeisme.dsh-web-test"
```
