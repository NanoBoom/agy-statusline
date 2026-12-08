import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../types/Settings';
import type { RenderContext } from '../types/RenderContext';
import { clearCustomCommandCache } from '../utils/custom-command';
import { importConfigObject } from '../utils/config';
import { clearGitCache, getGitData } from '../utils/git';
import { parseJjDiffStat } from '../utils/jj';
import {
  getWidget,
  getWidgetCatalog,
  isKnownWidgetType,
  WIDGET_MANIFEST,
  LAYOUT_WIDGET_MANIFEST,
} from '../widgets/registry';

const tempDirs: string[] = [];
function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-widget-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  clearGitCache();
  clearCustomCommandCache();
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function renderOne(type: string, context: RenderContext, itemOverrides: Record<string, unknown> = {}) {
  const widget = getWidget(type);
  expect(widget).toBeTruthy();
  return widget!.render({ id: 'test', type, ...itemOverrides }, context, DEFAULT_SETTINGS);
}

describe('Antigravity, Context, Quota, Workspace & Custom Widgets', () => {
  it('renders agent-state, model, thinking-effort, cycle-mode, sandbox, subagents, tasks, artifacts, pending-input, tool-confirmation', () => {
    const ctx: RenderContext = {
      data: {
        agent_state: 'tool_use',
        model: { id: 'g4', display_name: 'Gemini 4 Neon', effort: 'high' },
        cycle_mode: 'plan',
        agent: { name: 'reviewer' },
        sandbox: { enabled: true },
        vim: { mode: 'INSERT' },
        task_count: 3,
        artifact_count: 2,
        pending_input_count: 1,
        tool_confirmation_pending: true,
        subagents: [
          { name: 'a', status: 'running' },
          { name: 'b', status: 'completed' },
        ],
        conversation_id: 'abcdef1234567890',
        conversation_title: 'Test Title',
        email: 'dev@example.com',
        plan_tier: 'Pro',
        version: '1.5.25',
        product: 'antigravity',
      },
    };

    expect(renderOne('agent-state', ctx, { rawValue: true })).toBe('tool_use');
    expect(renderOne('agent-state', ctx, { metadata: { style: 'icon', stateColors: 'false' } })).toBe('🔧 TOOL');
    expect(renderOne('model', ctx)).toBe('Gemini 4 Neon');
    expect(renderOne('model', ctx, { metadata: { useId: 'true' } })).toBe('g4');
    expect(renderOne('thinking-effort', ctx, { metadata: { effortColors: 'false' } })).toBe('Effort: high');
    expect(renderOne('cycle-mode', ctx)).toBe('Mode: plan');
    expect(renderOne('agent', ctx)).toBe('Agent: reviewer');
    expect(renderOne('sandbox-status', ctx)).toBe('Sandbox: ON');
    expect(renderOne('vim-mode', ctx)).toBe('Vim: INSERT');
    expect(renderOne('task-count', ctx)).toBe('Tasks: 3');
    expect(renderOne('artifacts', ctx)).toBe('Artifacts: 2');
    expect(renderOne('pending-input', ctx)).toBe('Queued: 1');
    expect(renderOne('tool-confirmation', ctx)).toBe('⚠ Confirm');
    expect(renderOne('subagents', ctx)).toBe('Subagents: 1');
    expect(renderOne('subagents', ctx, { metadata: { display: 'running-total' } })).toBe('Subagents: 1/2');
    expect(renderOne('subagents', ctx, { metadata: { display: 'names' } })).toBe('Subagents: a');
    expect(renderOne('session-id', ctx)).toBe('ID: abcdef12');
    expect(renderOne('session-name', ctx)).toBe('Test Title');
    expect(renderOne('account-email', ctx)).toBe('dev@example.com');
    expect(renderOne('plan-tier', ctx)).toBe('Plan: Pro');
    expect(renderOne('version', ctx)).toBe('v1.5.25');
    expect(renderOne('product', ctx)).toBe('antigravity');
  });

  it('renders context, token, cache, quota, cost, and session clock widgets', () => {
    const dir = makeTmpDir();
    const transcript = path.join(dir, 'transcript.jsonl');
    const startedAt = new Date(Date.now() - 125_000).toISOString();
    fs.writeFileSync(transcript, `${JSON.stringify({ timestamp: startedAt })}\n`);

    const ctx: RenderContext = {
      data: {
        transcript_path: transcript,
        exceeds_200k_tokens: true,
        context_window: {
          used_percentage: 40,
          remaining_percentage: 60,
          context_window_size: 1000000,
          total_input_tokens: 120000,
          total_output_tokens: 5000,
          current_usage: {
            input_tokens: 60000,
            cache_creation_input_tokens: 10000,
            cache_read_input_tokens: 30000,
          },
        },
        quota: {
          weekly: { remaining_fraction: 0.75, reset_in_seconds: 9000 },
          credits: { remaining_amount: 12 },
          old: { disabled: true },
        },
        cost: {
          total_usd: 1.25,
          subagent_usd: 0.25,
          estimated: true,
          total_duration_ms: 3_600_000,
        },
      },
    };

    expect(renderOne('context-percentage', ctx)).toBe('Ctx: 40%');
    expect(renderOne('context-percentage', ctx, { metadata: { inverse: 'true' } })).toBe('Ctx Left: 60%');
    expect(renderOne('context-percentage-usable', ctx)).toBe('Usable: 50%');
    expect(renderOne('context-bar', ctx, { metadata: { display: 'progress-short' } })).toContain('████░░░░░░ 40%');
    expect(renderOne('context-bar', ctx, { metadata: { display: 'slider-only' } })).toMatch(/[━●─]+/);
    expect(renderOne('context-length', ctx)).toBe('Ctx: 100k');
    expect(renderOne('context-window', ctx)).toBe('Window: 1M');
    expect(renderOne('exceeds-200k', ctx)).toBe('>200k');
    expect(renderOne('tokens-input', ctx)).toBe('In: 120k');
    expect(renderOne('tokens-output', ctx)).toBe('Out: 5k');
    expect(renderOne('tokens-cached', ctx)).toBe('Cached: 40k');
    expect(renderOne('tokens-total', ctx)).toBe('Total: 125k');
    expect(renderOne('cache-read', ctx)).toBe('Cache Read: 30k');
    expect(renderOne('cache-write', ctx)).toBe('Cache Write: 10k');
    expect(renderOne('cache-hit-rate', ctx)).toBe('Cache Hit: 30%');
    expect(renderOne('quota', ctx)).toBe('Quota: weekly 75% / credits 12 / old disabled');
    expect(renderOne('quota-reset-timer', ctx)).toBe('Reset: 2h 30m');
    expect(renderOne('session-cost', ctx)).toBe('Cost: ~$1.2500');
    expect(renderOne('subagent-cost', ctx)).toBe('Subagent Cost: $0.2500');
    expect(renderOne('session-clock', ctx)).toBe('⏱ 1h 0m');
    expect(renderOne('session-cost-rate', ctx)).toBe('$1.25/hr');
  });

  it('renders workspace, custom-text, custom-symbol, link, and custom-command widgets', () => {
    const ctx: RenderContext = {
      data: {
        workspace: {
          current_dir: '/Users/dev/projects/my-app',
          project_dir: '/Users/dev/projects/my-app',
        },
        terminal_width: 96,
      },
      rawData: { hello: 'world' },
    };

    expect(renderOne('current-working-dir', ctx, { metadata: { fishStyle: 'true' } })).toBe('/U/d/p/my-app');
    expect(renderOne('current-working-dir', ctx, { metadata: { segments: '2' } })).toBe('…/projects/my-app');
    expect(renderOne('project-dir', ctx)).toBe('my-app');
    expect(renderOne('terminal-width', ctx)).toBe('Width: 96');
    expect(renderOne('free-memory', ctx)).toMatch(/^Mem: \d+\.\dGB$/);
    expect(renderOne('free-memory', ctx, { metadata: { unit: 'percent' } })).toMatch(/^Mem: \d+%$/);
    expect(renderOne('free-memory', ctx, { rawValue: true })).toMatch(/^\d+\.\dGB$/);
    expect(renderOne('free-memory', ctx, { metadata: { label: 'RAM ' } })).toMatch(/^RAM \d+\.\dGB$/);
    expect(renderOne('custom-text', ctx, { customText: 'AGY' })).toBe('AGY');
    expect(renderOne('custom-symbol', ctx, { customSymbol: '★' })).toBe('★');
    expect(renderOne('link', ctx, { metadata: { url: 'https://antigravity.google', text: 'Docs' } })).toBe(
      '\x1b]8;;https://antigravity.google\x07Docs\x1b]8;;\x07',
    );
    expect(
      renderOne('custom-command', ctx, {
        commandPath: `${process.execPath} -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8'));process.stdout.write(d.hello)"`,
      }),
    ).toBe('world');
    expect(
      renderOne('custom-command', ctx, {
        commandPath: `${process.execPath} -e "process.exit(2)"`,
      }),
    ).toBe('[Exit: 2]');
  });

  it('inspects real git repositories (unborn, staged, unstaged, untracked, rename, detached HEAD, non-git vcs)', () => {
    const dir = makeTmpDir();
    const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
    git('init', '-b', 'feat-ui');

    const ctx: RenderContext = { data: { workspace: { current_dir: dir } }, gitCacheTtlSeconds: 5 };
    expect(renderOne('git-branch', ctx)).toBe('feat-ui');

    fs.writeFileSync(path.join(dir, 'a.txt'), 'line1\n');
    git('add', 'a.txt');
    clearGitCache();
    expect(renderOne('git-changes', ctx)).toBe('+1 −0');

    git('-c', 'user.name=t', '-c', 'user.email=t@e.invalid', 'commit', '-m', 'init');
    git('mv', 'a.txt', 'b.txt');
    fs.appendFileSync(path.join(dir, 'b.txt'), 'line2\n');
    fs.writeFileSync(path.join(dir, 'c.txt'), 'new\n');
    clearGitCache();

    const g = getGitData(ctx);
    expect([g.staged, g.unstaged, g.untracked]).toEqual([1, 1, 1]);
    expect(renderOne('git-status', ctx)).toBe('+1 ~1 ?1');
    expect(renderOne('git-clean-status', ctx)).toBe('Dirty');

    git('checkout', '--detach');
    clearGitCache();
    expect(renderOne('git-branch', ctx)).toMatch(/^[0-9a-f]+$/);

    expect(
      renderOne('git-branch', {
        data: { vcs: { type: 'hg' }, workspace: { current_dir: dir } },
      }),
    ).toBeNull();
  });

  it('parses jj diff stat and renders jj widgets', () => {
    expect(parseJjDiffStat('file.ts | 3 ++-\n1 file changed, 2 insertions(+), 1 deletion(-)\n')).toEqual({
      insertions: 2,
      deletions: 1,
    });
    const ctx: RenderContext = {
      jjData: {
        isJjRepo: true,
        bookmarks: 'main*',
        workspace: 'default',
        rootDir: 'repo',
        insertions: 7,
        deletions: 2,
        description: 'wip',
        revision: 'kpvq',
      },
    };
    expect(renderOne('jj-bookmarks', ctx)).toBe('main*');
    expect(renderOne('jj-changes', ctx)).toBe('+7 −2');
    expect(renderOne('jj-revision', ctx)).toBe('kpvq');
  });

  it('exposes every registered widget plus separator and flex-separator in catalog regardless of settings, and renders all 13 new widgets', () => {
    const powerlineWithDefaultSep = {
      ...DEFAULT_SETTINGS,
      defaultSeparator: '|',
      powerline: { ...DEFAULT_SETTINGS.powerline, enabled: true },
    };
    const catalog = getWidgetCatalog(powerlineWithDefaultSep);
    const catalogTypes = new Set(catalog.map((c) => c.type));
    expect(catalogTypes.has('separator')).toBe(true);
    expect(catalogTypes.has('flex-separator')).toBe(true);
    for (const entry of [...LAYOUT_WIDGET_MANIFEST, ...WIDGET_MANIFEST]) {
      expect(catalogTypes.has(entry.type)).toBe(true);
    }

    const ctx: RenderContext = {
      data: {
        transcript_path: '/tmp/sessions/transcript.jsonl',
        vcs: { type: 'git' },
        subagents: [{ name: 'research', role: 'Explorer', status: 'running' }],
        context_window: {
          context_window_size: 100000,
          total_input_tokens: 1000,
          total_output_tokens: 500,
          current_usage: { input_tokens: 20000, cache_read_input_tokens: 5000 },
        },
        quota: { weekly: { remaining_fraction: 0.5 } },
      },
      sessionDurationMs: 100_000,
      gitData: {
        isGitRepo: true,
        worktreeMode: 'linked',
        worktreeOriginalBranch: 'main',
        prNumber: 42,
        prState: 'OPEN',
        ciStatus: 'pass',
      },
    };

    expect(renderOne('subagent-list', ctx)).toBe('Active: research (Explorer)');
    expect(renderOne('vcs-type', ctx)).toBe('VCS: git');
    expect(renderOne('transcript-path', ctx)).toBe('transcript.jsonl');
    expect(renderOne('context-remaining', ctx)).toBe('Remaining: 75k');
    expect(renderOne('input-speed', ctx)).toBe('In: 10 tok/s');
    expect(renderOne('output-speed', ctx)).toBe('Out: 5 tok/s');
    expect(renderOne('total-speed', ctx)).toBe('Speed: 15 tok/s');
    expect(renderOne('quota-bar', ctx)).toContain('Quota: weekly');
    expect(renderOne('current-time', { isPreview: true })).toBe('14:30');
    expect(renderOne('git-worktree-mode', ctx)).toBe('linked');
    expect(renderOne('git-worktree-original-branch', ctx)).toBe('base:main');
    expect(renderOne('git-review', ctx)).toBe('PR #42');
    expect(renderOne('git-ci-status', ctx)).toBe('CI ✓');

    // Aliases
    expect(getWidget('git-pr')).toBe(getWidget('git-review'));
    expect(getWidget('worktree-mode')).toBe(getWidget('git-worktree-mode'));
    expect(getWidget('worktree-original-branch')).toBe(getWidget('git-worktree-original-branch'));
  });

  it('renders split quota widgets (gemini-5h, gemini-weekly, other-5h, other-weekly) and keeps legacy quota compatible', () => {
    const ctx: RenderContext = {
      data: {
        quota: {
          'gemini-5h': { remaining_fraction: 0.48 },
          'gemini-weekly': { remaining_fraction: 0.46 },
          '3p-5h': { remaining_fraction: 1 },
          '3p-weekly': { remaining_fraction: 0.925 },
        },
      },
    };

    expect(renderOne('gemini-5h-quota', ctx)).toBe('Gemini 5h: 48%');
    expect(renderOne('gemini-weekly-quota', ctx)).toBe('Gemini Weekly: 46%');
    expect(renderOne('other-5h-quota', ctx)).toBe('Other 5h: 100%');
    expect(renderOne('other-weekly-quota', ctx)).toBe('Other Weekly: 92.5%');

    // rawValue, custom label, inverse, progress modes
    expect(renderOne('gemini-5h-quota', ctx, { rawValue: true })).toBe('48%');
    expect(renderOne('gemini-5h-quota', ctx, { metadata: { label: 'G5h ' } })).toBe('G5h 48%');
    expect(renderOne('gemini-5h-quota', ctx, { metadata: { inverse: 'true' } })).toBe('Gemini 5h Used: 52%');
    expect(renderOne('gemini-5h-quota', ctx, { metadata: { display: 'progress-short' } })).toMatch(/^Gemini 5h: [█░]{8} 48%$/);
    expect(renderOne('gemini-5h-quota', ctx, { metadata: { display: 'progress' } })).toMatch(/^Gemini 5h: [█░]{16} 48%$/);

    // disabled, remaining_amount, and missing bucket
    const edgeCtx: RenderContext = {
      data: {
        quota: {
          'gemini-5h': { disabled: true },
          'gemini-weekly': { remaining_amount: 1200 },
        },
      },
    };
    expect(renderOne('gemini-5h-quota', edgeCtx)).toBe('Gemini 5h: disabled');
    expect(renderOne('gemini-weekly-quota', edgeCtx)).toBe('Gemini Weekly: 1200');
    expect(renderOne('other-5h-quota', edgeCtx)).toBe('Other 5h: --%');
    expect(renderOne('other-weekly-quota', edgeCtx)).toBe('Other Weekly: --%');

    // Fallback matching & bare 'weekly' exclusion
    const fallbackCtx: RenderContext = {
      data: {
        quota: {
          'other-5h': { remaining_fraction: 0.75 },
          'gpt-weekly': { remaining_fraction: 0.6 },
        },
      },
    };
    expect(renderOne('other-5h-quota', fallbackCtx)).toBe('Other 5h: 75%');
    expect(renderOne('other-weekly-quota', fallbackCtx)).toBe('Other Weekly: 60%');

    const bareWeeklyCtx: RenderContext = {
      data: {
        quota: {
          weekly: { remaining_fraction: 0.5 },
        },
      },
    };
    expect(renderOne('other-weekly-quota', bareWeeklyCtx)).toBe('Other Weekly: --%');

    // Preview mode renders all 4 split widgets
    expect(renderOne('gemini-5h-quota', { isPreview: true })).toBe('Gemini 5h: 72%');
    expect(renderOne('gemini-weekly-quota', { isPreview: true })).toBe('Gemini Weekly: 86%');
    expect(renderOne('other-5h-quota', { isPreview: true })).toBe('Other 5h: 100%');
    expect(renderOne('other-weekly-quota', { isPreview: true })).toBe('Other Weekly: 94%');

    // Catalog excludes legacy 'quota' while keeping backward compatibility
    const catalogTypes = new Set(getWidgetCatalog(DEFAULT_SETTINGS).map((c) => c.type));
    expect(catalogTypes.has('gemini-5h-quota')).toBe(true);
    expect(catalogTypes.has('gemini-weekly-quota')).toBe(true);
    expect(catalogTypes.has('other-5h-quota')).toBe(true);
    expect(catalogTypes.has('other-weekly-quota')).toBe(true);
    expect(catalogTypes.has('quota')).toBe(false);

    expect(getWidget('quota')).toBeTruthy();
    expect(isKnownWidgetType('quota')).toBe(true);
    const imported = importConfigObject({
      version: 4,
      lines: [[{ id: 'legacy-q', type: 'quota' }]],
    });
    expect(imported.warnings).toEqual([]);
    expect(imported.settings.lines[0]?.[0]?.type).toBe('quota');

    // Aliases
    expect(getWidget('quota-gemini-5h')).toBe(getWidget('gemini-5h-quota'));
    expect(getWidget('quota-gemini-weekly')).toBe(getWidget('gemini-weekly-quota'));
    expect(getWidget('quota-other-5h')).toBe(getWidget('other-5h-quota'));
    expect(getWidget('quota-other-weekly')).toBe(getWidget('other-weekly-quota'));
    expect(getWidget('3p-5h-quota')).toBe(getWidget('other-5h-quota'));
    expect(getWidget('3p-weekly-quota')).toBe(getWidget('other-weekly-quota'));

    // Editor actions & display
    const g5hWidget = getWidget('gemini-5h-quota')!;
    const cycled1 = g5hWidget.handleEditorAction?.('cycle-display', { id: 'q1', type: 'gemini-5h-quota' });
    expect(cycled1?.metadata?.display).toBe('progress-short');
    const cycled2 = g5hWidget.handleEditorAction?.('cycle-display', cycled1!);
    expect(cycled2?.metadata?.display).toBe('progress');
    const inverted = g5hWidget.handleEditorAction?.('toggle-inverse', cycled2!);
    expect(inverted?.metadata?.inverse).toBe('true');
    expect(g5hWidget.getEditorDisplay(inverted!)).toEqual({
      displayText: 'Gemini 5h Quota',
      modifierText: '(progress, used)',
    });
  });

  it('renders placeholders for numeric and calculated widgets when values are unavailable while preserving hide states', () => {
    const emptyCtx: RenderContext = { data: {}, sessionDurationMs: null, tokenSpeed: null };

    // Context & Tokens
    expect(renderOne('context-percentage', emptyCtx)).toBe('Ctx: --%');
    expect(renderOne('context-percentage', emptyCtx, { metadata: { inverse: 'true' } })).toBe('Ctx Left: --%');
    expect(renderOne('context-percentage', emptyCtx, { rawValue: true })).toBe('--%');
    expect(renderOne('context-percentage', emptyCtx, { metadata: { label: 'Context ' } })).toBe('Context --%');
    expect(renderOne('context-percentage-usable', emptyCtx)).toBe('Usable: --%');
    expect(renderOne('context-percentage-usable', emptyCtx, { metadata: { inverse: 'true' } })).toBe('Usable Left: --%');

    expect(renderOne('context-bar', emptyCtx)).toBe('Context: ░░░░░░░░░░ --%');
    expect(renderOne('context-bar', emptyCtx, { metadata: { display: 'progress' } })).toBe(`Context: ${'░'.repeat(24)} --%`);
    expect(renderOne('context-bar', emptyCtx, { metadata: { display: 'slider' } })).toBe(`Context: ${'─'.repeat(10)} --%`);
    expect(renderOne('context-bar', emptyCtx, { metadata: { display: 'slider-only' } })).toBe(`Context: ${'─'.repeat(10)}`);
    expect(renderOne('context-bar', emptyCtx, { metadata: { display: 'line' } })).toBe(`Context: ${'─'.repeat(12)} --%`);
    expect(renderOne('context-bar', emptyCtx, { metadata: { display: 'fine' } })).toBe(`Context: ${'·'.repeat(15)} --%`);
    expect(renderOne('context-bar', emptyCtx, { rawValue: true })).toBe('░░░░░░░░░░ --%');

    expect(renderOne('context-length', emptyCtx)).toBe('Ctx: --');
    expect(renderOne('context-window', emptyCtx)).toBe('Window: --');
    expect(renderOne('context-remaining', emptyCtx)).toBe('Remaining: --');
    expect(renderOne('tokens-input', emptyCtx)).toBe('In: --');
    expect(renderOne('tokens-output', emptyCtx)).toBe('Out: --');
    expect(renderOne('tokens-cached', emptyCtx)).toBe('Cached: --');
    expect(renderOne('tokens-total', emptyCtx)).toBe('Total: --');
    expect(renderOne('cache-read', emptyCtx)).toBe('Cache Read: --');
    expect(renderOne('cache-write', emptyCtx)).toBe('Cache Write: --');
    expect(renderOne('cache-hit-rate', emptyCtx)).toBe('Cache Hit: --%');
    expect(renderOne('input-speed', emptyCtx)).toBe('In: -- tok/s');
    expect(renderOne('output-speed', emptyCtx)).toBe('Out: -- tok/s');
    expect(renderOne('total-speed', emptyCtx)).toBe('Speed: -- tok/s');

    // Quota, Cost & Clock
    expect(renderOne('quota', emptyCtx)).toBe('Quota: --');
    expect(renderOne('quota', emptyCtx, { metadata: { display: 'progress-short' } })).toBe('Quota: ░░░░░░░░ --%');
    expect(renderOne('quota', emptyCtx, { metadata: { display: 'progress' } })).toBe(`Quota: ${'░'.repeat(16)} --%`);
    expect(renderOne('gemini-5h-quota', emptyCtx)).toBe('Gemini 5h: --%');
    expect(renderOne('gemini-weekly-quota', emptyCtx)).toBe('Gemini Weekly: --%');
    expect(renderOne('other-5h-quota', emptyCtx)).toBe('Other 5h: --%');
    expect(renderOne('other-weekly-quota', emptyCtx)).toBe('Other Weekly: --%');
    expect(renderOne('gemini-5h-quota', emptyCtx, { metadata: { inverse: 'true', display: 'progress-short' } })).toBe('Gemini 5h Used: ░░░░░░░░ --%');
    expect(renderOne('gemini-5h-quota', emptyCtx, { rawValue: true })).toBe('--%');

    expect(renderOne('quota-bar', emptyCtx)).toBe('Quota: ░░░░░░░░ --%');
    expect(renderOne('quota-bar', emptyCtx, { metadata: { display: 'progress' } })).toBe(`Quota: ${'░'.repeat(16)} --%`);
    expect(renderOne('quota-bar', emptyCtx, { metadata: { display: 'slider' } })).toBe(`Quota: ${'─'.repeat(10)} --%`);
    expect(renderOne('quota-bar', emptyCtx, { metadata: { display: 'line' } })).toBe(`Quota: ${'─'.repeat(10)} --%`);
    expect(renderOne('quota-reset-timer', emptyCtx)).toBe('Reset: --');
    expect(renderOne('session-cost', emptyCtx)).toBe('Cost: $--');
    expect(renderOne('subagent-cost', emptyCtx)).toBe('Subagent Cost: $--');
    expect(renderOne('session-clock', emptyCtx)).toBe('⏱ --');
    expect(renderOne('session-cost-rate', emptyCtx)).toBe('$--/hr');
    expect(
      renderOne('session-cost-rate', {
        data: { cost: { total_usd: 0.5, total_duration_ms: 10_000 } },
        sessionDurationMs: 10_000,
      }),
    ).toBe('$--/hr');

    // Agent & Workspace numeric widgets
    expect(renderOne('pending-input', emptyCtx)).toBe('Queued: --');
    expect(renderOne('task-count', emptyCtx)).toBe('Tasks: --');
    expect(renderOne('artifacts', emptyCtx)).toBe('Artifacts: --');
    expect(renderOne('subagents', emptyCtx)).toBe('Subagents: --');
    expect(renderOne('subagents', emptyCtx, { metadata: { display: 'running-total' } })).toBe('Subagents: --/--');
    expect(renderOne('terminal-width', emptyCtx)).toBe('Width: --');

    // Git numeric widgets inside git repo with missing counts
    const gitMissingCountsCtx: RenderContext = { gitData: { isGitRepo: true } };
    expect(renderOne('git-changes', gitMissingCountsCtx)).toBe('+-- −--');
    expect(renderOne('git-insertions', gitMissingCountsCtx)).toBe('+--');
    expect(renderOne('git-deletions', gitMissingCountsCtx)).toBe('−--');
    expect(renderOne('git-staged-files', gitMissingCountsCtx)).toBe('Staged: --');
    expect(renderOne('git-unstaged-files', gitMissingCountsCtx)).toBe('Modified: --');
    expect(renderOne('git-untracked-files', gitMissingCountsCtx)).toBe('Untracked: --');
    expect(renderOne('git-conflicts', gitMissingCountsCtx)).toBe('Conflicts: --');
    expect(renderOne('git-ahead-behind', gitMissingCountsCtx)).toBe('--');

    // Outside git repo: default no-git hides, disabling no-git shows placeholder
    expect(renderOne('git-insertions', emptyCtx)).toBeNull();
    expect(renderOne('git-insertions', emptyCtx, { metadata: { hide: '' } })).toBe('+--');
    expect(renderOne('git-ahead-behind', emptyCtx)).toBeNull();
    expect(renderOne('git-ahead-behind', emptyCtx, { metadata: { hide: '' } })).toBe('--');

    // JJ numeric widgets inside jj repo with missing counts
    const jjMissingCountsCtx: RenderContext = { jjData: { isJjRepo: true } };
    expect(renderOne('jj-changes', jjMissingCountsCtx)).toBe('+-- −--');
    expect(renderOne('jj-insertions', jjMissingCountsCtx)).toBe('+--');
    expect(renderOne('jj-deletions', jjMissingCountsCtx)).toBe('−--');

    // Concrete 0 values still respect hide: zero
    const zeroCtx: RenderContext = {
      data: {
        cost: { subagent_usd: 0 },
        pending_input_count: 0,
        task_count: 0,
        artifact_count: 0,
        subagents: [],
      },
      gitData: {
        isGitRepo: true,
        insertions: 0,
        deletions: 0,
        staged: 0,
        ahead: 0,
        behind: 0,
      },
    };
    expect(renderOne('subagent-cost', zeroCtx)).toBeNull();
    expect(renderOne('pending-input', zeroCtx)).toBeNull();
    expect(renderOne('task-count', zeroCtx)).toBeNull();
    expect(renderOne('artifacts', zeroCtx)).toBeNull();
    expect(renderOne('subagents', zeroCtx)).toBeNull();
    expect(renderOne('git-changes', zeroCtx)).toBeNull();
    expect(renderOne('git-insertions', zeroCtx)).toBeNull();
    expect(renderOne('git-staged-files', zeroCtx)).toBeNull();
    expect(renderOne('git-ahead-behind', zeroCtx)).toBeNull();

    // Non-numeric / metadata / badge widgets remain hidden when absent or false
    expect(renderOne('model', emptyCtx)).toBeNull();
    expect(renderOne('agent-state', emptyCtx)).toBeNull();
    expect(renderOne('exceeds-200k', emptyCtx)).toBeNull();
    expect(renderOne('tool-confirmation', emptyCtx)).toBeNull();
  });

  it('handles thinking-effort fallback chain, xhigh color, placeholders, and unavailable hide state', () => {
    const dir = makeTmpDir();
    const transcript = path.join(dir, 'transcript.jsonl');
    fs.writeFileSync(
      transcript,
      `${JSON.stringify({ step_index: 0, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-high' })}\n`,
    );

    const widget = getWidget('thinking-effort')!;
    expect(widget.getEditorDisplay({ id: 'e1', type: 'thinking-effort' })).toEqual({
      displayText: 'Thinking Effort',
      modifierText: undefined,
    });
    expect(
      widget.getEditorDisplay({
        id: 'e2',
        type: 'thinking-effort',
        rawValue: true,
        metadata: { hide: 'unavailable' },
      }),
    ).toEqual({
      displayText: 'Thinking Effort',
      modifierText: '(raw, hide: unavailable)',
    });

    // xhigh color formatting
    const xhighRendered = renderOne('thinking-effort', {
      data: { model: { id: 'gemini-4-neon-xhigh', display_name: 'Gemini 4 Neon (XHigh)', effort: 'xhigh' } },
    });
    expect(xhighRendered).toBe('Effort: \x1b[38;5;96mxhigh\x1b[39m');

    // Model display_name / id / string fallback
    expect(
      renderOne(
        'thinking-effort',
        { data: { model: { display_name: 'Gemini 4 Neon (Medium)' } } },
        { metadata: { effortColors: 'false' } },
      ),
    ).toBe('Effort: medium');
    expect(
      renderOne(
        'thinking-effort',
        { data: { model: { id: 'gemini-4-neon-low' } } },
        { metadata: { effortColors: 'false' } },
      ),
    ).toBe('Effort: low');
    expect(
      renderOne(
        'thinking-effort',
        { data: { model: 'Claude Opus 5.5 (Max)' } },
        { metadata: { effortColors: 'false' } },
      ),
    ).toBe('Effort: max');

    // Orchestrator (Neon) falls back to transcript.jsonl
    expect(
      renderOne(
        'thinking-effort',
        {
          data: {
            transcript_path: transcript,
            model: { id: 'Orchestrator (Neon)', display_name: 'Orchestrator (Neon)' },
          },
        },
        { metadata: { effortColors: 'false' } },
      ),
    ).toBe('Effort: high');

    // Precomputed context.thinkingEffort = null renders placeholder without re-reading transcript
    const unavailableCtx: RenderContext = {
      data: {
        transcript_path: transcript,
        model: { id: 'Orchestrator (Neon)', display_name: 'Orchestrator (Neon)' },
      },
      thinkingEffort: null,
    };
    expect(renderOne('thinking-effort', unavailableCtx)).toBe('Effort: --');
    expect(renderOne('thinking-effort', unavailableCtx, { rawValue: true })).toBe('--');
    expect(renderOne('thinking-effort', unavailableCtx, { metadata: { label: 'Think: ' } })).toBe('Think: --');
    expect(renderOne('thinking-effort', unavailableCtx, { metadata: { hide: 'unavailable' } })).toBeNull();
  });
});
