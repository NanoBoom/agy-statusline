import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../types/Settings';
import {
  getAgyStatusLineConfig,
  installAgyStatusLine,
  isAgyInstalled,
  uninstallAgyStatusLine,
  updateAgyStatusLineOptions,
} from '../utils/agy-settings';
import {
  applyImport,
  exportConfig,
  getConfigLoadError,
  importConfigObject,
  initConfigPath,
  loadSettings,
  saveSettings,
} from '../utils/config';

const dirs: string[] = [];
function tmpDir(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-cfg-test-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  delete process.env.AGY_STATUSLINE_SETTINGS;
  initConfigPath(undefined);
  while (dirs.length > 0) {
    fs.rmSync(dirs.pop()!, { recursive: true, force: true });
  }
});

describe('Config Persistence, Migration, Import/Export & Antigravity Settings', () => {
  it('saves and loads v4 settings atomically and falls back on corrupt JSON', () => {
    const dir = tmpDir();
    const cfgFile = path.join(dir, 'settings.json');
    initConfigPath(cfgFile);

    const custom = { ...DEFAULT_SETTINGS, globalBold: true };
    saveSettings(custom);
    expect(loadSettings().globalBold).toBe(true);
    expect(getConfigLoadError()).toBeNull();

    fs.writeFileSync(cfgFile, '{broken');
    const fallback = loadSettings();
    expect(fallback.version).toBe(4);
    expect(getConfigLoadError()).toBeTruthy();
  });

  it('migrates old agy-statusline v1 config and imports ccstatusline v4 config in replace & merge modes', () => {
    const v1 = importConfigObject({
      version: 1,
      join: ' | ',
      foreground: 'cyan',
      bold: true,
      lines: [[{ type: 'sandbox' }, { type: 'project' }]],
    });
    expect(v1.settings.defaultSeparator).toBe(' | ');
    expect(v1.settings.overrideForegroundColor).toBe('cyan');
    expect(v1.settings.lines[0].map((w) => w.type)).toEqual(['sandbox-status', 'project-dir']);

    const cc = importConfigObject({
      version: 4,
      colorLevel: 3,
      defaultPadding: ' ',
      lines: [
        [
          { id: 'a', type: 'model', color: 'gradient:atlas' },
          { id: 'b', type: 'claude-session-id' },
          { id: 'c', type: 'claude-status' }, // unsupported
        ],
      ],
      powerline: {
        enabled: true,
        theme: 'catppuccin',
        startCaps: ['\uE0B6'],
        endCaps: ['\uE0B4'],
        autoAlign: true,
      },
    });
    expect(cc.warnings.some((w) => w.includes('claude-status'))).toBe(true);
    expect(cc.settings.powerline.theme).toBe('catppuccin');
    expect(cc.settings.powerline.startCaps).toEqual(['\uE0B6']);
    expect(cc.settings.lines[0].map((w) => w.type)).toEqual(['model', 'session-id']);

    const merged = applyImport(DEFAULT_SETTINGS, cc.settings, 'merge', cc.presentKeys);
    expect(merged.lines.length).toBe(2);

    const dir = tmpDir();
    const exported = exportConfig(path.join(dir, 'export.json'), merged);
    expect(fs.existsSync(exported)).toBe(true);
  });

  it('installs, updates options, and uninstalls Antigravity settings.json safely', () => {
    const dir = tmpDir();
    const agyFile = path.join(dir, 'agy-settings.json');
    process.env.AGY_STATUSLINE_SETTINGS = agyFile;

    fs.writeFileSync(
      agyFile,
      JSON.stringify({
        mode: 'plan',
        statusLine: { padding: 2, stack_with_default: true },
      }),
    );

    installAgyStatusLine('agy-statusline render');
    expect(isAgyInstalled()).toBe(true);
    const cfg = getAgyStatusLineConfig();
    expect(cfg?.padding).toBe(2);
    expect(cfg?.stack_with_default).toBe(true);
    expect(cfg?.enabled).toBe(true);

    updateAgyStatusLineOptions({ enabled: false, padding: 1 });
    expect(getAgyStatusLineConfig()?.enabled).toBe(false);
    expect(getAgyStatusLineConfig()?.padding).toBe(1);

    uninstallAgyStatusLine();
    expect(isAgyInstalled()).toBe(false);
    expect(JSON.parse(fs.readFileSync(agyFile, 'utf8')).mode).toBe('plan');

    // Rejects overwriting malformed settings.json
    fs.writeFileSync(agyFile, '{invalid');
    expect(() => installAgyStatusLine('agy-statusline render')).toThrow();
    expect(fs.readFileSync(agyFile, 'utf8')).toBe('{invalid');
  });
});
