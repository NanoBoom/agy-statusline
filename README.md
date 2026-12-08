# agy-statusline

English | [简体中文](./README.zh-CN.md)

A customizable status line formatter and interactive React/Ink TUI editor for **Antigravity CLI (`agy`)**, inspired by [ccstatusline](https://github.com/sirmalloc/ccstatusline) and built for the [Antigravity CLI Status Line specification](https://antigravity.google/docs/cli/statusline/).

## Features

- **Full Antigravity CLI Protocol Support**: Supports all 27 official payload fields (`agent_state`, `model` with `effort`, `context_window`, `exceeds_200k_tokens`, `quota`, `cost` including `subagent_usd` and `estimated`, `task_count`, `subagents`, `artifact_count`, `cycle_mode`, `sandbox`, `plan_tier`, `email`, `pending_input_count`, `tool_confirmation_pending`, `vim`, `vcs` for Git & Jujutsu, and more).
- **Fast Render Path**: Piped `stdin` rendering never loads React or Ink, keeping cold start minimal under Antigravity CLI's 300ms throttle and 5s timeout. Corrupt plugin configs fall back cleanly to defaults with a warning badge so Antigravity CLI never trips its 30-failure cutoff.
- **Interactive React + Ink TUI**: Live preview, multi-line layout editor, categorized & fuzzy-searchable widget picker, foreground/background/ANSI-256/Hex/OKLab gradients, bold and `dim: 'parens'`, widget merging (`merge` / `'no-padding'`), conditional hiding (`hide`), custom label prefixes, global overrides, and Powerline setup.
- **Full Powerline Engine**: 14 built-in themes (`nord`, `nord-aurora`, `monokai`, `solarized`, `minimal`, `dracula`, `catppuccin`, `gruvbox`, `onedark`, `tokyonight`, `ocean`, `forest`, `dusk`, `custom`), multi-separators, inverted separator backgrounds, `startCaps` / `endCaps`, `autoAlign`, `continueThemeAcrossLines`, and `flex-separator`.
- **`ccstatusline` Migration & Import**: Import `ccstatusline` v1–v4 `settings.json` configurations (Replace or Merge modes) with automatic widget alias mapping and compatibility warnings.

---

## Prerequisites

- **Node.js >= 20**
- **Antigravity CLI (`agy`)**
- **Optional**: A **Nerd Font** / **Powerline Font** configured in your terminal if you enable Powerline mode (for Powerline arrow separators and end caps).

---

## Installation

### Option 1: Install directly from GitHub (Recommended)

`package.json` includes a `prepare` build script, so `npm` automatically bundles `dist/` during installation:

```sh
npm install -g github:NanoBoom/agy-statusline
```

Or using the full HTTPS Git URL:

```sh
npm install -g git+https://github.com/NanoBoom/agy-statusline.git
```

To upgrade later, re-run the same command. To uninstall the global package:

```sh
npm uninstall -g agy-statusline
```

### Option 2: Clone and install from source

```sh
git clone https://github.com/NanoBoom/agy-statusline.git
cd agy-statusline
npm install
npm run build
npm install -g .
```

### Verify installation

```sh
agy-statusline --version
agy-statusline preview
```

---

## Quick Start — Connect to Antigravity CLI

### Method A: CLI one-liner (Recommended)

```sh
agy-statusline install
agy
```

`agy-statusline install` updates `~/.gemini/antigravity-cli/settings.json` (using the resolved Node executable and script path) while preserving all unrelated settings as well as any existing `statusLine.padding` and `statusLine.stack_with_default` values.

### Method B: Interactive TUI

Launch the TUI and select **Install to Antigravity CLI**:

```sh
agy-statusline
```

From the install menu you can:
- Install using the global command (`agy-statusline render`) — recommended when installed globally via `npm install -g`
- Install using the current Node + script path — useful when `agy` runs without your global npm `bin` directory on `PATH`
- Toggle `statusLine.enabled` and `statusLine.stack_with_default`
- Uninstall the `statusLine` hook from Antigravity CLI

### Method C: Inside `agy` or manual `settings.json`

Configure inside `agy` using slash commands:
- `/statusline agy-statusline render` — enable custom status line
- `/statusline disable` / `/statusline enable` — pause or resume
- `/statusline delete` — revert to the built-in status line

Or edit `~/.gemini/antigravity-cli/settings.json` manually:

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

To remove the Antigravity CLI hook at any time:

```sh
agy-statusline uninstall
```

---

## Configuration Guide

### 1. Interactive TUI Configurator (`agy-statusline`)

Run `agy-statusline` in a TTY terminal to open the interactive editor with live preview.

**Main Menu sections**:
- **Edit Lines**: Add, remove, reorder, and customize widgets across multiple lines
- **Edit Colors**: Configure foreground, background, ANSI-256, Hex, gradients, bold, and dim per widget
- **Powerline Setup**: Enable Powerline mode, select from 14 built-in themes, configure separators, `startCaps`/`endCaps`, `autoAlign`, and `continueThemeAcrossLines`
- **Terminal & Antigravity Options**: Set color level (`0`–`3`), Git / custom-command cache TTLs, and `statusLine.enabled` / `statusLine.padding` / `statusLine.stack_with_default`
- **Global Overrides**: Set default separator, default padding & padding side, `inheritSeparatorColors`, `globalBold`, `minimalistMode`, global color overrides, and global number formats
- **Install / Manage Antigravity CLI**: Configure `~/.gemini/antigravity-cli/settings.json`
- **Export Config / Import Config**: Back up settings or import from `ccstatusline` / another `agy-statusline` config
- **Save & Exit**: Persist settings to disk

#### Keybindings — Edit Lines

| Key | Action |
| --- | --- |
| `↑` / `↓` | Select widget on the active line |
| `a` / `i` | Add widget after / insert before selection (opens categorized fuzzy picker: `Tab`/`Shift+Tab` or `←`/`→` switches category, type to filter, `PgUp`/`PgDn` scrolls, `Enter` confirms) |
| `d` / `c` | Delete selected widget / clear all widgets on line |
| `m` or `[` / `]` | Enter move mode or reorder widget up/down |
| `r` | Toggle `rawValue` (hide label prefix) |
| `M` | Cycle merge mode (`off` → `merge` → `merge:no-padding`) |
| `w` | Set `maxWidth` in columns |
| `l` | Edit custom label prefix |
| `h` | Edit conditional hide states |
| `n` | Cycle widget number format (`precise` / `compact` / `whole`) |
| `x` | Toggle `excludeFromAutoAlign` (when Powerline `autoAlign` is enabled) |
| `e` | Edit separator character (for `separator` widgets) |
| `ESC` | Return to previous screen |

#### Keybindings — Edit Colors

| Key | Action |
| --- | --- |
| `↑` / `↓` | Select widget on the active line |
| `←` / `→` | Cycle foreground (or background) color |
| `f` | Toggle between editing Foreground and Background |
| `b` | Toggle **bold** |
| `d` | Cycle dim mode (`off` → `dim` → `dim:parens`) |
| `a` | Enter ANSI-256 color code (`0`–`255`, requires `colorLevel >= 2`) |
| `#` | Enter 6-digit Hex color (`RRGGBB`, requires `colorLevel >= 2`) |
| `g` | Pick a foreground gradient preset (requires `colorLevel >= 2`) |
| `r` / `c` | Reset selected widget style / clear all widget styles on line |
| `s` | Show or hide `separator` widgets in the color editor |

#### Keybindings — Powerline Setup

- `t`: Toggle Powerline mode ON/OFF
- `a`: Toggle **Auto Align Columns**
- `c`: Toggle **Continue Theme Across Lines**
- Submenus: **Select Powerline Theme** (14 built-in themes) and **Configure Separators & Caps**

---

### 2. Manual JSON Configuration

**Config file resolution order**:
1. `--config <path>` CLI flag
2. `AGY_STATUSLINE_CONFIG` environment variable
3. `${XDG_CONFIG_HOME:-~/.config}/agy-statusline/settings.json`

Example v4 `settings.json`:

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

#### Key Settings Reference

- **`colorLevel`**:
  - `0` — None (no ANSI colors)
  - `1` — ANSI 16-color
  - `2` — ANSI 256-color (default)
  - `3` — TrueColor (24-bit RGB)
- **Color specs**:
  - Named ANSI colors (e.g., `cyan`, `brightYellow`, `bgBlue`)
  - ANSI-256: `ansi256:<0-255>` (e.g., `ansi256:111`)
  - 24-bit Hex: `hex:<RRGGBB>` (e.g., `hex:88C0D0`)
  - OKLab Gradients (foreground): `gradient:<preset>` (`atlas`, `cristal`, `teen`, `mind`, `morning`, `vice`, `passion`, `fruit`, `instagram`, `retro`, `summer`, `rainbow`, `pastel`) or custom stops such as `gradient:#ff5f6d,#ffc371`
- **Global overrides**:
  - `defaultSeparator`, `defaultPadding`, `defaultPaddingSide` (`both` | `left` | `right`)
  - `inheritSeparatorColors`, `globalBold`, `minimalistMode`
  - `overrideForegroundColor`, `overrideBackgroundColor`
  - `numberFormat`: per-kind formatting for `token`, `percent`, `currency`, `count`, and `speed` with styles `precise`, `compact`, or `whole` (and optional `precision` `0`–`6`)
- **Caching**:
  - `gitCacheTtlSeconds`: `0`–`60` seconds (default `5`)
  - `customCommandCacheTtlSeconds`: `0`–`60` seconds (default `0`)

---

### 3. Importing from `ccstatusline` & Backup/Export

Preview an import interactively in the TUI:

```sh
agy-statusline import ~/.config/ccstatusline/settings.json
```

Apply an import directly from the CLI (`replace` overwrites current settings; `merge` appends non-empty lines and merges present keys):

```sh
agy-statusline import ~/.config/ccstatusline/settings.json --apply --mode replace
agy-statusline import ./custom-preset.json --apply --mode merge
```

Export your current configuration to a portable JSON file:

```sh
agy-statusline export ./agy-statusline-backup.json
```

---

## CLI Usage

```sh
agy-statusline                            # Open interactive TUI (TTY) or render JSON (piped stdin)
agy-statusline render                     # Read Antigravity JSON from stdin and print status line
agy-statusline preview [width]            # Preview current layout with sample Antigravity data
agy-statusline install                    # Configure ~/.gemini/antigravity-cli/settings.json
agy-statusline uninstall                  # Remove statusLine entry from Antigravity settings
agy-statusline import <file> [--apply] [--mode replace|merge]
agy-statusline export <file>              # Export current configuration to JSON
```

Options:
- `--config <path>` — override plugin config path (defaults to `${XDG_CONFIG_HOME:-~/.config}/agy-statusline/settings.json`, or `AGY_STATUSLINE_CONFIG`)
- `--no-color` (or `NO_COLOR=1`) — disable ANSI colors
- `-v, --version` / `-h, --help`

---

## Available Widgets (96 Total)

| Category | Widget Types |
| --- | --- |
| **Antigravity (14)** | `agent-state`, `model`, `thinking-effort`, `cycle-mode`, `agent`, `sandbox-status`, `task-count`, `subagents`, `subagent-list`, `artifacts`, `pending-input`, `tool-confirmation`, `plan-tier`, `vcs-type` |
| **Context & Tokens (17)** | `context-percentage`, `context-percentage-usable`, `context-bar` (`progress-short` / `progress` / `slider` / `slider-only` / `line` / `fine`), `context-length`, `context-remaining`, `context-window`, `exceeds-200k`, `tokens-input`, `tokens-output`, `tokens-cached`, `tokens-total`, `cache-read`, `cache-write`, `cache-hit-rate`, `input-speed`, `output-speed`, `total-speed` |
| **Quota & Cost (11)** | `gemini-5h-quota`, `gemini-weekly-quota`, `other-5h-quota`, `other-weekly-quota`, `quota-bar`, `quota-reset-timer`, `session-cost`, `subagent-cost`, `session-cost-rate`, `session-clock`, `current-time` |
| **Session & Workspace (11)** | `session-name`, `session-id`, `transcript-path`, `account-email`, `vim-mode`, `version`, `product`, `current-working-dir`, `project-dir`, `terminal-width`, `free-memory` |
| **Git (29)** | `git-branch`, `git-changes`, `git-insertions`, `git-deletions`, `git-status`, `git-clean-status`, `git-staged-files`, `git-unstaged-files`, `git-untracked-files`, `git-staged`, `git-unstaged`, `git-untracked`, `git-ahead-behind`, `git-conflicts`, `git-sha`, `git-root-dir`, `git-worktree`, `git-worktree-branch`, `git-worktree-mode`, `git-worktree-original-branch`, `git-review`, `git-ci-status`, `git-origin-owner`, `git-origin-repo`, `git-origin-owner-repo`, `git-upstream-owner`, `git-upstream-repo`, `git-upstream-owner-repo`, `git-is-fork` |
| **Jujutsu / jj (8)** | `jj-bookmarks`, `jj-workspace`, `jj-root-dir`, `jj-changes`, `jj-insertions`, `jj-deletions`, `jj-description`, `jj-revision` |
| **Custom & Layout (6)** | `separator`, `flex-separator`, `custom-text`, `custom-symbol`, `custom-command`, `link` (OSC-8) |

---

## Environment Variables

- `AGY_STATUSLINE_CONFIG` — plugin config path (overridden by `--config`)
- `AGY_STATUSLINE_SETTINGS` — Antigravity CLI `settings.json` path (defaults to `~/.gemini/antigravity-cli/settings.json`)
- `XDG_CONFIG_HOME` — base config directory when `AGY_STATUSLINE_CONFIG` is unset (defaults to `~/.config`)
- `NO_COLOR` — disables ANSI color output when defined

---

## Troubleshooting

- **Missing Powerline triangles / garbled glyphs**: Install a [Nerd Font](https://www.nerdfonts.com/) and select it in your terminal emulator profile.
- **No colors or gradients not rendering**: Open **Terminal & Antigravity Options** in `agy-statusline` and set **Color Level** to `2` (ANSI 256) or `3` (TrueColor), and verify `NO_COLOR` is not set in your shell.
- **`agy-statusline: command not found`**: Ensure `$(npm prefix -g)/bin` is in your `PATH`, or open `agy-statusline` → **Install to Antigravity CLI** and choose **Install using current Node + script path** (or run `agy-statusline install`).
- **Config warning badge shown in status line**: Your `settings.json` could not be parsed cleanly and fell back to defaults. Inspect `~/.config/agy-statusline/settings.json` or open `agy-statusline` and re-save your layout.

---

## Development & Tests

```sh
npm run typecheck   # Run TypeScript type checking
npm run build       # Bundle with esbuild and code-split lazy TUI chunk
npm run dev         # Build and launch the interactive TUI
npm test            # Run Vitest test suite
```

See [Antigravity CLI Status Line docs](https://antigravity.google/docs/cli/statusline/) for protocol details and [THIRD-PARTY-NOTICES](./THIRD-PARTY-NOTICES) for attribution.
