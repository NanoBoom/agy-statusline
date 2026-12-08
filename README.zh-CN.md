# agy-statusline

[English](./README.md) | 简体中文

专为 **Antigravity CLI (`agy`)** 打造的可高度定制的状态栏格式化工具与交互式 React/Ink TUI 编辑器，灵感源自 [ccstatusline](https://github.com/sirmalloc/ccstatusline)，并严格遵循 [Antigravity CLI Status Line 规范](https://antigravity.google/docs/cli/statusline/)。

## 核心特性

- **完整支持 Antigravity CLI 协议**：支持全部 27 个官方输入字段（包括 `agent_state`、带 `effort` 的 `model`、`context_window`、`exceeds_200k_tokens`、`quota`、包含 `subagent_usd` 与 `estimated` 的 `cost`、`task_count`、`subagents`、`artifact_count`、`cycle_mode`、`sandbox`、`plan_tier`、`email`、`pending_input_count`、`tool_confirmation_pending`、`vim`、支持 Git 与 Jujutsu 的 `vcs` 等）。
- **极速渲染路径**：通过 `stdin` 管道渲染时完全不会加载 React 或 Ink，确保冷启动耗时极低，轻松满足 Antigravity CLI 的 300ms 节流与 5s 超时限制。当插件配置损坏时会自动安全回退至默认配置并显示警告徽标，避免触发 Antigravity CLI 的 30 次失败熔断。
- **交互式 React + Ink TUI**：支持实时预览、多行布局编辑、带分类筛选与模糊搜索的组件选择器、前景色 / 背景色 / ANSI-256 / Hex / OKLab 渐变色、粗体与 `dim: 'parens'`、组件合并（`merge` / `'no-padding'`）、条件隐藏（`hide`）、自定义标签前缀、全局覆盖项以及 Powerline 配置。
- **完整的 Powerline 引擎**：内置 14 套主题（`nord`、`nord-aurora`、`monokai`、`solarized`、`minimal`、`dracula`、`catppuccin`、`gruvbox`、`onedark`、`tokyonight`、`ocean`、`forest`、`dusk`、`custom`），支持多分隔符、反转分隔符背景、`startCaps` / `endCaps`、跨行主题延续（`continueThemeAcrossLines`）、自动列对齐（`autoAlign`）及弹性占位分隔符（`flex-separator`）。
- **`ccstatusline` 迁移与导入**：支持导入 `ccstatusline` v1–v4 版本的 `settings.json` 配置（覆盖 Replace 或合并 Merge 模式），并提供自动组件别名映射与兼容性提示。

---

## 环境要求

- **Node.js >= 20**
- **Antigravity CLI (`agy`)**
- **可选**：若启用 Powerline 模式，建议在终端中配置 **Nerd Font** / **Powerline 字体** 以正常显示箭头与端帽符号。

---

## 安装指南

### 方式一：直接从 GitHub 安装（推荐）

`package.json` 已配置 `prepare` 构建脚本，使用 `npm` 安装时会自动打包生成 `dist/` 目录：

```sh
npm install -g github:NanoBoom/agy-statusline
```

也可以使用完整的 HTTPS Git 地址安装：

```sh
npm install -g git+https://github.com/NanoBoom/agy-statusline.git
```

后续如需更新，重新执行上述命令即可；如需全局卸载：

```sh
npm uninstall -g agy-statusline
```

### 方式二：克隆源码本地构建安装

```sh
git clone https://github.com/NanoBoom/agy-statusline.git
cd agy-statusline
npm install
npm run build
npm install -g .
```

### 验证安装

```sh
agy-statusline --version
agy-statusline preview
```

---

## 快速开始 — 接入 Antigravity CLI

### 方法 A：命令行一键安装（推荐）

```sh
agy-statusline install
agy
```

`agy-statusline install` 会将状态栏命令写入 `~/.gemini/antigravity-cli/settings.json`（自动解析当前 Node 与脚本路径），同时保留文件中所有其他配置以及已有的 `statusLine.padding` 和 `statusLine.stack_with_default` 字段。

### 方法 B：通过交互式 TUI 安装

运行 `agy-statusline` 并选择 **Install to Antigravity CLI**：

```sh
agy-statusline
```

在安装菜单中你可以：
- 使用全局命令安装（`agy-statusline render`）— 适合通过 `npm install -g` 全局安装的环境
- 使用当前 Node + 脚本绝对路径安装 — 适合 `agy` 运行环境未将全局 npm `bin` 目录加入 `PATH` 的情况
- 切换 `statusLine.enabled` 与 `statusLine.stack_with_default`
- 从 Antigravity CLI 卸载 `statusLine` 配置

### 方法 C：在 `agy` 内使用斜杠命令或手动编辑 `settings.json`

在 `agy` 中使用斜杠命令配置：
- `/statusline agy-statusline render` — 启用自定义状态栏
- `/statusline disable` / `/statusline enable` — 暂停或恢复
- `/statusline delete` — 恢复为内置状态栏

或手动编辑 `~/.gemini/antigravity-cli/settings.json`：

```json
{
  "statusLine": {
    "type": "command",
    "command": "agy-statusline render",
    "enabled": true,
    "padding": 0,
    "stack_with_default": false
  }
}
```

如需移除 Antigravity CLI 的状态栏配置：

```sh
agy-statusline uninstall
```

---

## 配置教程

### 1. 交互式 TUI 配置器（`agy-statusline`）

在交互式终端（TTY）中运行 `agy-statusline` 即可打开带实时预览的配置界面。

**主菜单功能概览**：
- **Edit Lines**：在多行中增删、调整顺序并定制各类 Antigravity 组件
- **Edit Colors**：为每个组件配置前景色、背景色、ANSI-256、Hex、渐变色、粗体与暗淡（dim）样式
- **Powerline Setup**：开关 Powerline 模式、选择 14 套内置主题、配置分隔符与起止端帽（`startCaps`/`endCaps`）、自动列对齐与跨行主题延续
- **Terminal & Antigravity Options**：设置终端色彩等级（`0`–`3`）、Git 与自定义命令缓存 TTL，以及 `statusLine.enabled` / `statusLine.padding` / `statusLine.stack_with_default`
- **Global Overrides**：设置默认分隔符、默认内边距及方向、继承分隔符颜色、全局粗体、极简模式（`minimalistMode`）、全局颜色覆盖与全局数字格式
- **Install / Manage Antigravity CLI**：管理 `~/.gemini/antigravity-cli/settings.json` 中的集成配置
- **Export Config / Import Config**：导出配置备份，或从 `ccstatusline` / 其他 `agy-statusline` 配置导入
- **Save & Exit**：将配置写入磁盘并退出

#### 快捷键 — 行编辑器（Edit Lines）

| 按键 | 功能 |
| --- | --- |
| `↑` / `↓` | 上下选择当前行中的组件 |
| `a` / `i` | 在选中项后添加（add）/ 前方插入（insert）组件（打开分类模糊选择器：`Tab`/`Shift+Tab` 或 `←`/`→` 切换分类，直接输入关键字过滤，`PgUp`/`PgDn` 翻页，`Enter` 确认） |
| `d` / `c` | 删除选中组件 / 清空当前行所有组件 |
| `m` 或 `[` / `]` | 进入移动模式或直接上/下移动组件位置 |
| `r` | 切换 `rawValue`（隐藏标签前缀，仅显示原始值） |
| `M` | 循环切换合并模式（`off` → `merge` → `merge:no-padding`） |
| `w` | 设置组件最大显示宽度 `maxWidth`（列数） |
| `l` | 编辑自定义标签前缀（Label） |
| `h` | 编辑条件隐藏状态（Hide States） |
| `n` | 循环切换数字显示格式（`precise` / `compact` / `whole`） |
| `x` | 切换是否排除在 Powerline `autoAlign` 之外 |
| `e` | 编辑分隔符字符（仅适用于 `separator` 组件） |
| `ESC` | 返回上一级菜单 |

#### 快捷键 — 颜色编辑器（Edit Colors）

| 按键 | 功能 |
| --- | --- |
| `↑` / `↓` | 选择当前行中的组件 |
| `←` / `→` | 循环切换前景色（或背景色） |
| `f` | 在编辑“前景色（Foreground）”与“背景色（Background）”之间切换 |
| `b` | 切换粗体（**bold**） |
| `d` | 循环切换暗淡模式（`off` → `dim` → `dim:parens`） |
| `a` | 输入 ANSI-256 颜色编号（`0`–`255`，需 `colorLevel >= 2`） |
| `#` | 输入 6 位十六进制 Hex 颜色（`RRGGBB`，需 `colorLevel >= 2`） |
| `g` | 选择前景色渐变预设（需 `colorLevel >= 2`） |
| `r` / `c` | 重置当前组件样式 / 清除当前行所有组件样式 |
| `s` | 显示或隐藏 `separator` 分隔符组件 |

#### 快捷键 — Powerline 设置（Powerline Setup）

- `t`：开启/关闭 Powerline 模式
- `a`：开启/关闭自动列对齐（**Auto Align Columns**）
- `c`：开启/关闭跨行主题延续（**Continue Theme Across Lines**）
- 子菜单：**Select Powerline Theme**（14 套内置主题）与 **Configure Separators & Caps**（分隔符与端帽配置）

---

### 2. 手动编辑 JSON 配置文件

**配置文件路径查找优先级**：
1. 命令行参数 `--config <path>`
2. 环境变量 `AGY_STATUSLINE_CONFIG`
3. 默认路径 `${XDG_CONFIG_HOME:-~/.config}/agy-statusline/settings.json`

v4 版本 `settings.json` 完整配置示例：

```json
{
  "version": 4,
  "lines": [
    [
      { "id": "1", "type": "agent-state" },
      { "id": "2", "type": "model", "color": "gradient:vice", "bold": true },
      { "id": "3", "type": "context-bar", "color": "cyan" },
      { "id": "4", "type": "context-percentage", "color": "yellow", "merge": "no-padding" },
      { "id": "5", "type": "git-branch", "color": "magenta" },
      { "id": "6", "type": "git-changes", "color": "yellow" }
    ],
    [
      { "id": "7", "type": "gemini-5h-quota", "color": "brightCyan" },
      { "id": "8", "type": "session-cost", "color": "green" },
      { "id": "9", "type": "session-clock", "dim": "parens" },
      { "id": "10", "type": "flex-separator" },
      { "id": "11", "type": "current-working-dir", "maxWidth": 32, "color": "ansi256:111" }
    ]
  ],
  "colorLevel": 3,
  "defaultSeparator": "│",
  "defaultPadding": " ",
  "defaultPaddingSide": "both",
  "inheritSeparatorColors": false,
  "globalBold": false,
  "minimalistMode": false,
  "gitCacheTtlSeconds": 5,
  "customCommandCacheTtlSeconds": 0,
  "numberFormat": {
    "token": { "style": "compact", "precision": 1 },
    "currency": { "style": "precise", "precision": 2 }
  },
  "powerline": {
    "enabled": false,
    "separators": ["\uE0B0"],
    "separatorInvertBackground": [false],
    "startCaps": [],
    "endCaps": [],
    "theme": "nord-aurora",
    "autoAlign": false,
    "continueThemeAcrossLines": false
  }
}
```

#### 核心配置项说明

- **`colorLevel`**（色彩等级）：
  - `0` — 无颜色（禁用 ANSI 转义色）
  - `1` — ANSI 16 色
  - `2` — ANSI 256 色（默认值）
  - `3` — TrueColor（24 位真彩色 RGB）
- **颜色语法**：
  - 命名 ANSI 颜色（如 `cyan`、`brightYellow`、`bgBlue` 等）
  - ANSI-256：`ansi256:<0-255>`（如 `ansi256:111`）
  - 24 位十六进制：`hex:<RRGGBB>`（如 `hex:88C0D0`）
  - OKLab 渐变色（前景色）：`gradient:<预设名>`（支持 `atlas`、`cristal`、`teen`、`mind`、`morning`、`vice`、`passion`、`fruit`、`instagram`、`retro`、`summer`、`rainbow`、`pastel`），或自定义色标如 `gradient:#ff5f6d,#ffc371`
- **全局覆盖项**：
  - `defaultSeparator`、`defaultPadding`、`defaultPaddingSide`（`both` | `left` | `right`）
  - `inheritSeparatorColors`、`globalBold`、`minimalistMode`
  - `overrideForegroundColor`、`overrideBackgroundColor`
  - `numberFormat`：按数据类型（`token`、`percent`、`currency`、`count`、`speed`）统一设置格式风格（`precise`、`compact`、`whole`）及小数精度 `precision`（`0`–`6`）
- **缓存设置**：
  - `gitCacheTtlSeconds`：Git 状态缓存时间，`0`–`60` 秒（默认 `5`）
  - `customCommandCacheTtlSeconds`：自定义命令缓存时间，`0`–`60` 秒（默认 `0`）

---

### 3. 从 `ccstatusline` 导入与配置备份

在 TUI 中交互式预览导入结果：

```sh
agy-statusline import ~/.config/ccstatusline/settings.json
```

直接通过命令行应用导入（`replace` 替换现有配置；`merge` 将非空行追加到现有行后并合并配置字段）：

```sh
agy-statusline import ~/.config/ccstatusline/settings.json --apply --mode replace
agy-statusline import ./custom-preset.json --apply --mode merge
```

将当前配置导出为备份文件：

```sh
agy-statusline export ./agy-statusline-backup.json
```

---

## 命令行用法

```sh
agy-statusline                            # 打开交互式 TUI（TTY 环境）或渲染 JSON（stdin 管道）
agy-statusline render                     # 从 stdin 读取 Antigravity JSON 并输出状态栏
agy-statusline preview [width]            # 使用内置模拟数据预览当前状态栏布局
agy-statusline install                    # 将状态栏命令写入 ~/.gemini/antigravity-cli/settings.json
agy-statusline uninstall                  # 从 Antigravity 设置中移除 statusLine 配置
agy-statusline import <file> [--apply] [--mode replace|merge]
agy-statusline export <file>              # 导出当前配置到 JSON 文件
```

常用参数：
- `--config <path>` — 指定插件配置文件路径（默认 `${XDG_CONFIG_HOME:-~/.config}/agy-statusline/settings.json`，或由 `AGY_STATUSLINE_CONFIG` 指定）
- `--no-color`（或设置 `NO_COLOR=1`）— 禁用 ANSI 颜色输出
- `-v, --version` / `-h, --help`

---

## 可用组件一览（共 96 个）

| 分类 | 组件类型（Widget Types） |
| --- | --- |
| **Antigravity (14)** | `agent-state`, `model`, `thinking-effort`, `cycle-mode`, `agent`, `sandbox-status`, `task-count`, `subagents`, `subagent-list`, `artifacts`, `pending-input`, `tool-confirmation`, `plan-tier`, `vcs-type` |
| **Context & Tokens (17)** | `context-percentage`, `context-percentage-usable`, `context-bar` (`progress-short` / `progress` / `slider` / `slider-only` / `line` / `fine`), `context-length`, `context-remaining`, `context-window`, `exceeds-200k`, `tokens-input`, `tokens-output`, `tokens-cached`, `tokens-total`, `cache-read`, `cache-write`, `cache-hit-rate`, `input-speed`, `output-speed`, `total-speed` |
| **Quota & Cost (11)** | `gemini-5h-quota`, `gemini-weekly-quota`, `other-5h-quota`, `other-weekly-quota`, `quota-bar`, `quota-reset-timer`, `session-cost`, `subagent-cost`, `session-cost-rate`, `session-clock`, `current-time` |
| **Session & Workspace (11)** | `session-name`, `session-id`, `transcript-path`, `account-email`, `vim-mode`, `version`, `product`, `current-working-dir`, `project-dir`, `terminal-width`, `free-memory` |
| **Git (29)** | `git-branch`, `git-changes`, `git-insertions`, `git-deletions`, `git-status`, `git-clean-status`, `git-staged-files`, `git-unstaged-files`, `git-untracked-files`, `git-staged`, `git-unstaged`, `git-untracked`, `git-ahead-behind`, `git-conflicts`, `git-sha`, `git-root-dir`, `git-worktree`, `git-worktree-branch`, `git-worktree-mode`, `git-worktree-original-branch`, `git-review`, `git-ci-status`, `git-origin-owner`, `git-origin-repo`, `git-origin-owner-repo`, `git-upstream-owner`, `git-upstream-repo`, `git-upstream-owner-repo`, `git-is-fork` |
| **Jujutsu / jj (8)** | `jj-bookmarks`, `jj-workspace`, `jj-root-dir`, `jj-changes`, `jj-insertions`, `jj-deletions`, `jj-description`, `jj-revision` |
| **Custom & Layout (6)** | `separator`, `flex-separator`, `custom-text`, `custom-symbol`, `custom-command`, `link` (OSC-8) |

---

## 环境变量

- `AGY_STATUSLINE_CONFIG` — 插件配置文件路径（优先级低于 `--config`）
- `AGY_STATUSLINE_SETTINGS` — Antigravity CLI `settings.json` 路径（默认为 `~/.gemini/antigravity-cli/settings.json`）
- `XDG_CONFIG_HOME` — 未设置 `AGY_STATUSLINE_CONFIG` 时的配置根目录（默认为 `~/.config`）
- `NO_COLOR` — 定义该环境变量时禁用 ANSI 颜色输出

---

## 常见问题排查

- **Powerline 箭头乱码或显示方框**：请安装 [Nerd Font](https://www.nerdfonts.com/) 并在终端配置中将字体切换为已安装的 Nerd Font。
- **没有颜色或渐变色不生效**：运行 `agy-statusline` 进入 **Terminal & Antigravity Options**，将 **Color Level** 设为 `2`（ANSI 256）或 `3`（TrueColor），并确认 Shell 中未设置 `NO_COLOR`。
- **提示 `agy-statusline: command not found`**：请确认 `$(npm prefix -g)/bin` 已加入 `PATH`，或运行 `agy-statusline` → **Install to Antigravity CLI** 并选择 **Install using current Node + script path**（或直接执行 `agy-statusline install`）。
- **状态栏出现配置警告徽标**：说明当前 `settings.json` 解析失败，程序已回退至默认配置。请检查 `~/.config/agy-statusline/settings.json` 的 JSON 语法，或通过 TUI 重新保存配置。

---

## 本地开发与测试

```sh
npm run typecheck   # 运行 TypeScript 类型检查
npm run build       # 使用 esbuild 打包并按需代码分割 TUI 模块
npm run dev         # 构建并启动交互式 TUI
npm test            # 运行 Vitest 测试套件
```

协议字段详情请参考 [Antigravity CLI Status Line 官方文档](https://antigravity.google/docs/cli/statusline/)，开源致谢与许可声明请见 [THIRD-PARTY-NOTICES](./THIRD-PARTY-NOTICES)。
