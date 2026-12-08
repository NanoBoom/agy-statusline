# agy-statusline

A customizable status line formatter and interactive React/Ink TUI editor for **Antigravity CLI (`agy`)**, modeled after [ccstatusline](https://github.com/sirmalloc/ccstatusline) and built for the [Antigravity CLI Status Line specification](https://antigravity.google/docs/cli/statusline/).

## Features

- **Full Antigravity CLI Protocol Support**: Supports all 27 official payload fields (`agent_state`, `model` with `effort`, `context_window`, `exceeds_200k_tokens`, `quota`, `cost` including `subagent_usd` and `estimated`, `task_count`, `subagents`, `artifact_count`, `cycle_mode`, `sandbox`, `plan_tier`, `email`, `pending_input_count`, `tool_confirmation_pending`, `vim`, `vcs` for Git & Jujutsu, and more).
- **Fast Render Path**: Piped `stdin` rendering never loads React or Ink, keeping cold start minimal under Antigravity CLI's 300ms throttle and 5s timeout. Corrupt plugin configs fall back cleanly to defaults with a warning badge so Antigravity CLI never trips its 30-failure cutoff.
- **Interactive React + Ink TUI**: Live preview, multi-line layout editor, categorized & fuzzy-searchable widget picker, foreground/background/ANSI-256/Hex/OKLab gradients, bold and `dim: 'parens'`, widget merging (`merge` / `'no-padding'`), conditional hiding (`hide`), custom label prefixes, global overrides, and Powerline setup.
- **Full Powerline Engine**: 14 built-in themes (`nord`, `nord-aurora`, `monokai`, `solarized`, `minimal`, `dracula`, `catppuccin`, `gruvbox`, `onedark`, `tokyonight`, `ocean`, `forest`, `dusk`, `custom`), multi-separators, inverted separator backgrounds, `startCaps` / `endCaps`, cross-line theme continuation, `autoAlign`, and `flex-separator`.
- **`ccstatusline` Migration & Import**: Import `ccstatusline` v1–v4 `settings.json` configurations (Replace or Merge modes) with automatic widget alias mapping and compatibility warnings.

---

## Installation & Setup

Requires **Node.js >= 20**. From the repository root:

```sh
npm install
npm run build
npm install -g .
```

Launch the interactive TUI editor:

```sh
agy-statusline
```

Install into `~/.gemini/antigravity-cli/settings.json`:

```sh
agy-statusline install
agy
```

Or configure inside `agy` using slash commands:
- `/statusline agy-statusline render` — enable custom status line
- `/statusline disable` / `/statusline enable` — pause or resume
- `/statusline delete` — revert to the built-in status line

`agy-statusline install` preserves all unrelated settings as well as existing `statusLine.padding` and `statusLine.stack_with_default` values.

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

## Available Widgets

| Category | Widget Types |
| --- | --- |
| **Antigravity** | `agent-state`, `model`, `thinking-effort`, `cycle-mode`, `agent`, `sandbox-status`, `task-count`, `subagents`, `subagent-list`, `artifacts`, `pending-input`, `tool-confirmation`, `plan-tier`, `vcs-type` |
| **Context & Tokens** | `context-percentage`, `context-percentage-usable`, `context-bar` (`progress-short` / `progress` / `slider` / `slider-only` / `line` / `fine`), `context-length`, `context-remaining`, `context-window`, `exceeds-200k`, `tokens-input`, `tokens-output`, `tokens-cached`, `tokens-total`, `cache-read`, `cache-write`, `cache-hit-rate`, `input-speed`, `output-speed`, `total-speed` |
| **Quota & Cost** | `gemini-5h-quota`, `gemini-weekly-quota`, `other-5h-quota`, `other-weekly-quota`, `quota-bar`, `quota-reset-timer`, `session-cost`, `subagent-cost`, `session-cost-rate`, `session-clock`, `current-time` |
| **Session & Workspace** | `session-name`, `session-id`, `transcript-path`, `account-email`, `vim-mode`, `version`, `product`, `current-working-dir`, `project-dir`, `terminal-width`, `free-memory` |
| **Git** | `git-branch`, `git-changes`, `git-insertions`, `git-deletions`, `git-status`, `git-clean-status`, `git-staged-files`, `git-unstaged-files`, `git-untracked-files`, `git-staged`, `git-unstaged`, `git-untracked`, `git-ahead-behind`, `git-conflicts`, `git-sha`, `git-root-dir`, `git-worktree`, `git-worktree-branch`, `git-worktree-mode`, `git-worktree-original-branch`, `git-review`, `git-ci-status`, `git-origin-owner`, `git-origin-repo`, `git-origin-owner-repo`, `git-upstream-owner`, `git-upstream-repo`, `git-upstream-owner-repo`, `git-is-fork` |
| **Jujutsu (jj)** | `jj-bookmarks`, `jj-workspace`, `jj-root-dir`, `jj-changes`, `jj-insertions`, `jj-deletions`, `jj-description`, `jj-revision` |
| **Custom & Layout** | `separator`, `flex-separator`, `custom-text`, `custom-symbol`, `custom-command`, `link` (OSC-8) |

---

## Environment Variables

- `AGY_STATUSLINE_CONFIG` — plugin config path (overridden by `--config`)
- `AGY_STATUSLINE_SETTINGS` — Antigravity CLI `settings.json` path (defaults to `~/.gemini/antigravity-cli/settings.json`)
- `NO_COLOR` — disables ANSI color output when defined

---

## Development & Tests

```sh
npm run typecheck   # Run TypeScript type checking
npm run build       # Bundle with esbuild and code-split lazy TUI chunk
npm test            # Run Vitest test suite
```

See [Antigravity CLI Status Line docs](https://antigravity.google/docs/cli/statusline/) for protocol details and [THIRD-PARTY-NOTICES](./THIRD-PARTY-NOTICES) for attribution.
