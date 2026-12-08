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

  it('keeps React and Ink out of the entry dist/agy-statusline.js render chunk', () => {
    const entryBundle = fs.readFileSync(path.join(rootDir, 'dist', 'agy-statusline.js'), 'utf8');
    expect(entryBundle).not.toMatch(/from\s+["']ink["']/);
    expect(entryBundle).not.toMatch(/from\s+["']react["']/);
  });
});
