import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StatusJSONSchema } from './types/StatusJSON';
import {
  buildStatusLineCommand,
  installAgyStatusLine,
  uninstallAgyStatusLine,
} from './utils/agy-settings';
import {
  applyImport,
  getConfigLoadError,
  getConfigPath,
  initConfigPath,
  loadSettings,
  saveSettings,
  validateImportFile,
  exportConfig,
} from './utils/config';
import { buildConfigWarningBadge, renderAllLines } from './utils/renderer';
import { resolveTokenSpeed } from './utils/token-speed';
import { getSessionDurationMs, resolveThinkingEffort } from './utils/transcript';

const VERSION = '1.0.0';

const HELP_TEXT = `agy-statusline — Customizable status line for Antigravity CLI

Usage:
  agy-statusline                            Open interactive TUI (TTY) or render JSON (stdin)
  agy-statusline render                     Read Antigravity status JSON from stdin and print status line
  agy-statusline preview [width]            Render preview layout with realistic Antigravity sample data
  agy-statusline install                    Configure ~/.gemini/antigravity-cli/settings.json
  agy-statusline uninstall                  Remove statusLine hook from Antigravity CLI settings
  agy-statusline import <file> [--apply] [--mode replace|merge]
                                            Import ccstatusline or agy-statusline settings
  agy-statusline export <file>              Export current configuration to a JSON file

Options:
  --config <path>                           Use custom plugin configuration file
  --no-color                                Disable ANSI color output
  -v, --version                             Show version
  -h, --help                                Show this help`;

function extractFlagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  const val = args[idx + 1];
  if (!val || val.startsWith('-')) {
    throw new Error(`${flag} requires a file path argument.`);
  }
  args.splice(idx, 2);
  return val;
}

function consumeFlag(args: string[], ...flags: string[]): boolean {
  let found = false;
  for (const f of flags) {
    let idx = args.indexOf(f);
    while (idx !== -1) {
      args.splice(idx, 1);
      found = true;
      idx = args.indexOf(f);
    }
  }
  return found;
}

async function readStdin(): Promise<string> {
  process.stdin.setEncoding('utf8');
  let input = '';
  for await (const chunk of process.stdin) {
    input += String(chunk);
  }
  return input;
}

function resolveBinEntry(): string {
  const currentFile = fileURLToPath(import.meta.url);
  const pkgRoot = path.resolve(path.dirname(currentFile), '..');
  const binScript = path.join(pkgRoot, 'bin', 'agy-statusline.js');
  return fs.existsSync(binScript) ? binScript : currentFile;
}

async function runRender(noColorFlag: boolean): Promise<void> {
  const input = await readStdin();
  if (!input.trim()) {
    throw new Error('No JSON input received on stdin.');
  }
  const parsedJson: unknown = JSON.parse(input);
  if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
    throw new Error('stdin must be a JSON object.');
  }
  const rawData = parsedJson as Record<string, unknown>;
  const validated = StatusJSONSchema.safeParse(rawData);
  const data = validated.success ? validated.data : {};

  const settings = loadSettings();
  const loadErr = getConfigLoadError();
  if (noColorFlag || process.env.NO_COLOR !== undefined) {
    settings.colorLevel = 0;
  }

  const needsClock = settings.lines.some((line) =>
    line.some((w) =>
      ['session-clock', 'session-cost-rate', 'input-speed', 'output-speed', 'total-speed'].includes(w.type),
    ),
  );
  const needsSpeed = settings.lines.some((line) =>
    line.some((w) => ['input-speed', 'output-speed', 'total-speed'].includes(w.type)),
  );
  const needsEffort = settings.lines.some((line) =>
    line.some((w) => w.type === 'thinking-effort'),
  );
  const sessionDurationMs = needsClock ? getSessionDurationMs(data) : null;
  const tokenSpeed = needsSpeed ? resolveTokenSpeed(data) : null;
  const thinkingEffort = needsEffort ? resolveThinkingEffort(data) : null;

  const lines = renderAllLines(
    settings,
    {
      data,
      rawData,
      terminalWidth: data.terminal_width ?? null,
      isPreview: false,
      minimalist: settings.minimalistMode,
      gitCacheTtlSeconds: settings.gitCacheTtlSeconds,
      customCommandCacheTtlSeconds: settings.customCommandCacheTtlSeconds,
      sessionDurationMs,
      tokenSpeed,
      thinkingEffort,
    },
    {
      warningBadge: loadErr ? buildConfigWarningBadge(settings.colorLevel) : undefined,
    },
  );

  if (lines.length > 0) {
    console.log(lines.join('\n'));
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  if (consumeFlag(args, '--version', '-v')) {
    console.log(VERSION);
    return;
  }
  if (consumeFlag(args, '--help', '-h')) {
    console.log(HELP_TEXT);
    return;
  }

  const configOverride = extractFlagValue(args, '--config');
  if (configOverride) {
    initConfigPath(configOverride);
  }

  const noColorFlag = consumeFlag(args, '--no-color');
  const command = args[0] ?? (process.stdin.isTTY ? 'edit' : 'render');
  const rest = args.slice(1);

  if (command === 'render') {
    await runRender(noColorFlag);
    return;
  }

  if (command === 'preview') {
    const rawWidth = rest[0] ? Number(rest[0]) : (process.stdout.columns ?? 100);
    if (!Number.isInteger(rawWidth) || rawWidth < 1) {
      throw new Error('Width must be a positive integer.');
    }
    const settings = loadSettings();
    if (noColorFlag || process.env.NO_COLOR !== undefined) {
      settings.colorLevel = 0;
    }
    const lines = renderAllLines(settings, {
      terminalWidth: rawWidth,
      isPreview: true,
      minimalist: settings.minimalistMode,
      gitCacheTtlSeconds: settings.gitCacheTtlSeconds,
      customCommandCacheTtlSeconds: settings.customCommandCacheTtlSeconds,
    });
    console.log(lines.join('\n'));
    return;
  }

  if (command === 'install') {
    const target = installAgyStatusLine(buildStatusLineCommand(resolveBinEntry()));
    console.log(`Installed to ${target}`);
    return;
  }

  if (command === 'uninstall') {
    const target = uninstallAgyStatusLine();
    console.log(`Removed statusLine configuration from ${target}`);
    return;
  }

  if (command === 'export') {
    const dest = rest[0];
    if (!dest) throw new Error('Usage: agy-statusline export <file>');
    const saved = exportConfig(dest, loadSettings());
    console.log(`Exported config to ${saved}`);
    return;
  }

  if (command === 'import') {
    const applyFlag = consumeFlag(rest, '--apply');
    const modeArg = extractFlagValue(rest, '--mode') ?? 'replace';
    if (modeArg !== 'replace' && modeArg !== 'merge') {
      throw new Error('--mode must be either "replace" or "merge".');
    }
    const sourceFile = rest[0];
    if (!sourceFile || rest.length > 1) {
      throw new Error('Usage: agy-statusline import <file> [--apply] [--mode replace|merge]');
    }
    const result = validateImportFile(sourceFile);

    if (!applyFlag && process.stdin.isTTY && process.stdout.isTTY) {
      const { runTUI } = await import('./tui/index.js');
      await runTUI({
        version: VERSION,
        binPath: resolveBinEntry(),
        initialImport: result,
      });
      return;
    }

    const previewSettings = { ...result.settings };
    if (noColorFlag || process.env.NO_COLOR !== undefined) {
      previewSettings.colorLevel = 0;
    }
    const previewLines = renderAllLines(previewSettings, {
      terminalWidth: process.stdout.columns ?? 80,
      isPreview: true,
      minimalist: previewSettings.minimalistMode,
    });
    console.log(
      [
        ...result.kept.map((s) => `Kept ${s}`),
        ...result.warnings.map((w) => `Warning: ${w}`),
        ...previewLines,
      ].join('\n'),
    );
    if (applyFlag) {
      const current = loadSettings();
      const next = applyImport(current, result.settings, modeArg, result.presentKeys);
      saveSettings(next);
      console.log(`Saved to ${getConfigPath()}`);
    }
    return;
  }

  if (command === 'edit') {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      throw new Error('Interactive TUI requires a TTY terminal. Use "preview" or "render" instead.');
    }
    const { runTUI } = await import('./tui/index.js');
    await runTUI({
      version: VERSION,
      binPath: resolveBinEntry(),
    });
    return;
  }

  throw new Error(HELP_TEXT);
}

main().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(msg);
  process.exitCode = 1;
});
