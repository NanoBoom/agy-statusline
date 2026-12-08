import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const binPath = path.join(rootDir, 'bin', 'agy-statusline.js');

const dirs: string[] = [];
function tmpDir(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-e2e-test-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  while (dirs.length > 0) {
    fs.rmSync(dirs.pop()!, { recursive: true, force: true });
  }
});

function runCli(dir: string, args: string[], input?: string): string {
  return execFileSync(process.execPath, [binPath, ...args], {
    env: {
      ...process.env,
      NO_COLOR: '1',
      AGY_STATUSLINE_CONFIG: path.join(dir, 'plugin.json'),
      AGY_STATUSLINE_SETTINGS: path.join(dir, 'agy-settings.json'),
      AGY_STATUSLINE_CACHE_DIR: path.join(dir, 'cache'),
    },
    input: input ?? '',
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

describe('CLI End-to-End (built dist/agy-statusline.js)', () => {
  it('renders official Antigravity JSON from stdin and falls back on invalid config', () => {
    const dir = tmpDir();
    const out = runCli(
      dir,
      [],
      JSON.stringify({
        agent_state: 'idle',
        model: { display_name: 'Gemini 4 Neon (High)', effort: 'high' },
        context_window: { used_percentage: 14.24 },
        terminal_width: 100,
      }),
    );
    expect(out.trim()).toBe('READY | Gemini 4 Neon (High) | Ctx: 14.2%');

    // Corrupt config falls back safely without non-zero exit
    fs.writeFileSync(path.join(dir, 'plugin.json'), '{bad');
    const fallbackOut = runCli(dir, ['render'], JSON.stringify({ agent_state: 'working' }));
    expect(fallbackOut).toContain('⚠ invalid config');
    expect(fallbackOut).toContain('WORKING');
  });

  it('supports preview, install, uninstall, import --apply, export, --version, and --help', () => {
    const dir = tmpDir();
    expect(runCli(dir, ['--version']).trim()).toBe('1.0.0');
    expect(runCli(dir, ['--help'])).toContain('agy-statusline');

    const prev = runCli(dir, ['preview', '90']);
    expect(prev).toContain('Gemini 4 Neon (High)');

    runCli(dir, ['install']);
    const agyDoc = JSON.parse(fs.readFileSync(path.join(dir, 'agy-settings.json'), 'utf8'));
    expect(agyDoc.statusLine.enabled).toBe(true);
    expect(agyDoc.statusLine.command).toContain('render');

    const ccFile = path.join(dir, 'cc.json');
    fs.writeFileSync(
      ccFile,
      JSON.stringify({
        version: 4,
        lines: [[{ id: '1', type: 'model' }, { id: '2', type: 'thinking-effort' }]],
        powerline: { enabled: true, theme: 'nord' },
      }),
    );
    const importPreview = runCli(dir, ['import', ccFile]);
    expect(importPreview).toContain('Kept Line 1, item 1 (model)');
    expect(fs.existsSync(path.join(dir, 'plugin.json'))).toBe(false);

    runCli(dir, ['import', ccFile, '--apply']);
    expect(fs.existsSync(path.join(dir, 'plugin.json'))).toBe(true);

    const exportFile = path.join(dir, 'backup.json');
    runCli(dir, ['export', exportFile]);
    expect(fs.existsSync(exportFile)).toBe(true);

    runCli(dir, ['uninstall']);
    const afterUninstall = JSON.parse(fs.readFileSync(path.join(dir, 'agy-settings.json'), 'utf8'));
    expect(afterUninstall.statusLine).toBeUndefined();
  });

  it('renders output-speed and total-speed via transcript fallback and live delta tracking', async () => {
    const dir = tmpDir();
    const pluginCfg = path.join(dir, 'plugin.json');
    fs.writeFileSync(
      pluginCfg,
      JSON.stringify({
        version: 4,
        lines: [
          [
            { id: '1', type: 'output-speed' },
            { id: '2', type: 'separator' },
            { id: '3', type: 'total-speed' },
          ],
        ],
      }),
    );

    const transcript = path.join(dir, 'transcript.jsonl');
    const longFirstLine = JSON.stringify({
      step_index: 0,
      type: 'USER_INPUT',
      created_at: '2026-12-08T05:00:00Z',
      content: 'a'.repeat(10_000),
    });
    fs.writeFileSync(
      transcript,
      [
        longFirstLine,
        JSON.stringify({
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-08T05:00:01Z',
          input_tokens: 1000,
          cache_read_tokens: 1000,
          output_tokens: 500,
        }),
        JSON.stringify({
          step_index: 2,
          type: 'GENERIC',
          created_at: '2026-12-08T05:00:06Z',
        }),
      ].join('\n') + '\n',
    );

    // 1. Cold-start transcript fallback with >8KB first line: 500/5 = 100 tok/s out, 2500/5 = 500 tok/s total
    const coldOut = runCli(
      dir,
      ['render'],
      JSON.stringify({
        conversation_id: 'e2e-speed',
        agent_state: 'idle',
        transcript_path: transcript,
        context_window: { total_input_tokens: 2000, total_output_tokens: 500 },
      }),
    ).trim();
    expect(coldOut).toBe('Out: 100 tok/s | Speed: 500 tok/s');

    // 2. Live turn measurement: working -> wait >= 250ms -> idle with +600 output tokens
    runCli(
      dir,
      ['render'],
      JSON.stringify({
        conversation_id: 'e2e-speed',
        agent_state: 'working',
        transcript_path: transcript,
        context_window: { total_input_tokens: 2000, total_output_tokens: 500 },
      }),
    );
    await new Promise((r) => setTimeout(r, 280));
    const liveOut = runCli(
      dir,
      ['render'],
      JSON.stringify({
        conversation_id: 'e2e-speed',
        agent_state: 'idle',
        transcript_path: transcript,
        context_window: { total_input_tokens: 2300, total_output_tokens: 1100 },
      }),
    ).trim();
    expect(liveOut).toMatch(/^Out: \d+(\.\d+)? tok\/s \| Speed: \d+(\.\d+)? tok\/s$/);
    expect(liveOut).not.toBe('Out: 100 tok/s | Speed: 500 tok/s');

    // 3. Subsequent idle call with no token growth stays locked to the exact same rendered output
    const lockedOut = runCli(
      dir,
      ['render'],
      JSON.stringify({
        conversation_id: 'e2e-speed',
        agent_state: 'idle',
        transcript_path: transcript,
        context_window: { total_input_tokens: 2300, total_output_tokens: 1100 },
      }),
    ).trim();
    expect(lockedOut).toBe(liveOut);
  });

  it('renders placeholders for uncalculated widgets on a cold empty payload', () => {
    const dir = tmpDir();
    fs.writeFileSync(
      path.join(dir, 'plugin.json'),
      JSON.stringify({
        version: 4,
        lines: [
          [
            { id: '1', type: 'session-clock' },
            { id: '2', type: 'separator' },
            { id: '3', type: 'context-bar', metadata: { display: 'progress-short' } },
            { id: '4', type: 'separator' },
            { id: '5', type: 'cache-hit-rate' },
            { id: '6', type: 'separator' },
            { id: '7', type: 'output-speed' },
            { id: '8', type: 'separator' },
            { id: '9', type: 'gemini-5h-quota' },
            { id: '10', type: 'separator' },
            { id: '11', type: 'gemini-weekly-quota' },
          ],
        ],
      }),
    );

    const out = runCli(dir, ['render'], '{}').trim();
    expect(out).toBe(
      '⏱ -- | Context: ░░░░░░░░░░ --% | Cache Hit: --% | Out: -- tok/s | Gemini 5h: --% | Gemini Weekly: --%',
    );
  });

  it('keeps React and Ink out of the entry dist/agy-statusline.js render chunk', () => {
    const entryBundle = fs.readFileSync(path.join(rootDir, 'dist', 'agy-statusline.js'), 'utf8');
    expect(entryBundle).not.toMatch(/from\s+["']ink["']/);
    expect(entryBundle).not.toMatch(/from\s+["']react["']/);
  });
});
