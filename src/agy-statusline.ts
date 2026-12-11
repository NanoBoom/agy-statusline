import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StatusJSONSchema } from './types/StatusJSON';
import { buildStatusLineCommand, installAgyStatusLine, uninstallAgyStatusLine } from './utils/agy-settings';
import {
  applyImport, exportConfig, getConfigLoadError, getConfigPath,
  initConfigPath, loadSettings, saveSettings, validateImportFile,
} from './utils/config';
import { buildConfigWarningBadge, renderAllLines } from './utils/renderer';
import { resolveTokenSpeed } from './utils/token-speed';
import { getSessionDurationMs, resolveThinkingEffort } from './utils/transcript';

const VERSION = '1.0.2';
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
  if (!val || val.startsWith('-')) throw new Error(`${flag} requires a file path argument.`);
  args.splice(idx, 2);
  return val;
}

function consumeFlag(args: string[], ...flags: string[]): boolean {
  let found = false;
  for (const f of flags) {
    for (let idx = args.indexOf(f); idx !== -1; idx = args.indexOf(f)) {
      args.splice(idx, 1);
      found = true;
    }
  }
  return found;
}

async function readStdin(): Promise<string> {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== 'EAGAIN') throw err;
    process.stdin.setEncoding('utf8');
    let input = '';
    for await (const chunk of process.stdin) input += String(chunk);
    return input;
  }
}

function resolveBinEntry(): string {
  const cur = fileURLToPath(import.meta.url);
  const bin = path.join(path.resolve(path.dirname(cur), '..'), 'bin', 'agy-statusline.js');
  return fs.existsSync(bin) ? bin : cur;
}

async function runRender(noColorFlag: boolean): Promise<void> {
  const input = await readStdin();
  if (!input.trim()) throw new Error('No JSON input received on stdin.');
  const parsedJson: unknown = JSON.parse(input);
  if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
    throw new Error('stdin must be a JSON object.');
  }
  const rawData = parsedJson as Record<string, unknown>;
  const validated = StatusJSONSchema.safeParse(rawData);
  const data = validated.success ? validated.data : {};

  const settings = loadSettings();
  const loadErr = getConfigLoadError();
  if (noColorFlag || process.env.NO_COLOR !== undefined) settings.colorLevel = 0;

  let needsClock = false, needsSpeed = false, needsEffort = false;
  for (const line of settings.lines) {
    for (const w of line) {
      const t = w.type;
      if (t === 'input-speed' || t === 'output-speed' || t === 'total-speed') { needsClock = true; needsSpeed = true; }
      else if (t === 'session-clock' || t === 'session-cost-rate') needsClock = true;
      else if (t === 'thinking-effort') needsEffort = true;
    }
  }

  const lines = renderAllLines(
    settings,
    {
      data, rawData,
      terminalWidth: data.terminal_width ?? null,
      isPreview: false,
      minimalist: settings.minimalistMode,
      gitCacheTtlSeconds: settings.gitCacheTtlSeconds,
      customCommandCacheTtlSeconds: settings.customCommandCacheTtlSeconds,
      sessionDurationMs: needsClock ? getSessionDurationMs(data) : null,
      tokenSpeed: needsSpeed ? resolveTokenSpeed(data) : null,
      thinkingEffort: needsEffort ? resolveThinkingEffort(data) : null,
    },
    { warningBadge: loadErr ? buildConfigWarningBadge(settings.colorLevel) : undefined },
  );
  if (lines.length > 0) process.stdout.write(lines.join('\n') + '\n');
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (consumeFlag(args, '--version', '-v')) { console.log(VERSION); return; }
  if (consumeFlag(args, '--help', '-h')) { console.log(HELP_TEXT); return; }

  const cfg = extractFlagValue(args, '--config');
  if (cfg) initConfigPath(cfg);

  const noColor = consumeFlag(args, '--no-color');
  const command = args[0] ?? (process.stdin.isTTY ? 'edit' : 'render');
  const rest = args.slice(1);

  if (command === 'render') return runRender(noColor);

  if (command === 'preview') {
    const w = rest[0] ? Number(rest[0]) : (process.stdout.columns ?? 100);
    if (!Number.isInteger(w) || w < 1) throw new Error('Width must be a positive integer.');
    const settings = loadSettings();
    if (noColor || process.env.NO_COLOR !== undefined) settings.colorLevel = 0;
    console.log(renderAllLines(settings, {
      terminalWidth: w, isPreview: true, minimalist: settings.minimalistMode,
      gitCacheTtlSeconds: settings.gitCacheTtlSeconds, customCommandCacheTtlSeconds: settings.customCommandCacheTtlSeconds,
    }).join('\n'));
    return;
  }

  if (command === 'install') { console.log(`Installed to ${installAgyStatusLine(buildStatusLineCommand(resolveBinEntry()))}`); return; }
  if (command === 'uninstall') { console.log(`Removed statusLine configuration from ${uninstallAgyStatusLine()}`); return; }
  if (command === 'export') {
    if (!rest[0]) throw new Error('Usage: agy-statusline export <file>');
    console.log(`Exported config to ${exportConfig(rest[0], loadSettings())}`);
    return;
  }

  if (command === 'import') {
    const applyFlag = consumeFlag(rest, '--apply');
    const modeArg = extractFlagValue(rest, '--mode') ?? 'replace';
    if (modeArg !== 'replace' && modeArg !== 'merge') throw new Error('--mode must be either "replace" or "merge".');
    const sourceFile = rest[0];
    if (!sourceFile || rest.length > 1) throw new Error('Usage: agy-statusline import <file> [--apply] [--mode replace|merge]');
    const result = validateImportFile(sourceFile);

    if (!applyFlag && process.stdin.isTTY && process.stdout.isTTY) {
      const { runTUI } = await import('./tui/index.js');
      await runTUI({ version: VERSION, binPath: resolveBinEntry(), initialImport: result });
      return;
    }

    const previewSettings = { ...result.settings };
    if (noColor || process.env.NO_COLOR !== undefined) previewSettings.colorLevel = 0;
    const previewLines = renderAllLines(previewSettings, {
      terminalWidth: process.stdout.columns ?? 80, isPreview: true, minimalist: previewSettings.minimalistMode,
    });
    console.log([...result.kept.map((s) => `Kept ${s}`), ...result.warnings.map((w) => `Warning: ${w}`), ...previewLines].join('\n'));
    if (applyFlag) {
      saveSettings(applyImport(loadSettings(), result.settings, modeArg, result.presentKeys));
      console.log(`Saved to ${getConfigPath()}`);
    }
    return;
  }

  if (command === 'edit') {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      throw new Error('Interactive TUI requires a TTY terminal. Use "preview" or "render" instead.');
    }
    const { runTUI } = await import('./tui/index.js');
    await runTUI({ version: VERSION, binPath: resolveBinEntry() });
    return;
  }

  throw new Error(HELP_TEXT);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
