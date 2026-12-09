import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { readJsonFile, writeAtomicJson } from './config';

export interface AgyStatusLineConfig {
  type?: string;
  command?: string;
  enabled?: boolean;
  padding?: number;
  stack_with_default?: boolean;
  [key: string]: unknown;
}

export const getAgySettingsPath = (): string =>
  process.env.AGY_STATUSLINE_SETTINGS
    ? path.resolve(process.env.AGY_STATUSLINE_SETTINGS)
    : path.join(os.homedir(), '.gemini', 'antigravity-cli', 'settings.json');

export function readAgySettings(): Record<string, unknown> {
  const file = getAgySettingsPath();
  if (!fs.existsSync(file)) return {};
  const parsed = readJsonFile(file);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Antigravity settings.json must be a JSON object.');
  }
  return parsed as Record<string, unknown>;
}

export function getAgyStatusLineConfig(): AgyStatusLineConfig | null {
  try {
    const sl = readAgySettings().statusLine;
    return sl && typeof sl === 'object' && !Array.isArray(sl) ? (sl as AgyStatusLineConfig) : null;
  } catch {
    return null;
  }
}

export const isAgyInstalled = (): boolean =>
  Boolean(getAgyStatusLineConfig()?.command?.includes('agy-statusline'));

export function buildStatusLineCommand(binPath?: string): string {
  if (!binPath) return 'agy-statusline render';
  const quote = process.platform === 'win32' ? (s: string) => `"${s}"` : (s: string) => `'${s.replaceAll("'", "'\\''")}'`;
  return `${quote(process.execPath)} ${quote(binPath)} render`;
}

function patchStatusLine(patch: Record<string, unknown>): string {
  const file = getAgySettingsPath();
  const doc = readAgySettings();
  const existing =
    doc.statusLine && typeof doc.statusLine === 'object' && !Array.isArray(doc.statusLine)
      ? (doc.statusLine as Record<string, unknown>)
      : {};
  const next: Record<string, unknown> = { ...existing };
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) next[k] = v;
  doc.statusLine = next;
  writeAtomicJson(file, doc);
  return file;
}

export const installAgyStatusLine = (
  command: string,
  options: { padding?: number; stack_with_default?: boolean; enabled?: boolean } = {},
): string => patchStatusLine({ type: 'command', command, enabled: options.enabled ?? true, ...options });

export const updateAgyStatusLineOptions = (options: {
  enabled?: boolean;
  padding?: number;
  stack_with_default?: boolean;
}): string => patchStatusLine(options);

export function uninstallAgyStatusLine(): string {
  const file = getAgySettingsPath();
  const doc = readAgySettings();
  if ('statusLine' in doc) {
    delete doc.statusLine;
    writeAtomicJson(file, doc);
  }
  return file;
}
