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

export function getAgySettingsPath(): string {
  if (process.env.AGY_STATUSLINE_SETTINGS) {
    return path.resolve(process.env.AGY_STATUSLINE_SETTINGS);
  }
  return path.join(os.homedir(), '.gemini', 'antigravity-cli', 'settings.json');
}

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
    const doc = readAgySettings();
    const sl = doc.statusLine;
    if (!sl || typeof sl !== 'object' || Array.isArray(sl)) return null;
    return sl as AgyStatusLineConfig;
  } catch {
    return null;
  }
}

export function isAgyInstalled(): boolean {
  const sl = getAgyStatusLineConfig();
  return Boolean(sl?.command && sl.command.includes('agy-statusline'));
}

export function buildStatusLineCommand(binPath?: string): string {
  if (!binPath) {
    return 'agy-statusline render';
  }
  const quote =
    process.platform === 'win32'
      ? (s: string) => `"${s}"`
      : (s: string) => `'${s.replaceAll("'", "'\\''")}'`;
  return `${[process.execPath, binPath].map(quote).join(' ')} render`;
}

export function installAgyStatusLine(
  command: string,
  options: { padding?: number; stack_with_default?: boolean; enabled?: boolean } = {},
): string {
  const file = getAgySettingsPath();
  const doc = readAgySettings();
  const existing =
    doc.statusLine && typeof doc.statusLine === 'object' && !Array.isArray(doc.statusLine)
      ? (doc.statusLine as Record<string, unknown>)
      : {};

  doc.statusLine = {
    ...existing,
    type: 'command',
    command,
    enabled: options.enabled ?? true,
    ...(options.padding !== undefined ? { padding: options.padding } : {}),
    ...(options.stack_with_default !== undefined
      ? { stack_with_default: options.stack_with_default }
      : {}),
  };

  writeAtomicJson(file, doc);
  return file;
}

export function updateAgyStatusLineOptions(options: {
  enabled?: boolean;
  padding?: number;
  stack_with_default?: boolean;
}): string {
  const file = getAgySettingsPath();
  const doc = readAgySettings();
  const existing =
    doc.statusLine && typeof doc.statusLine === 'object' && !Array.isArray(doc.statusLine)
      ? (doc.statusLine as Record<string, unknown>)
      : {};

  doc.statusLine = {
    ...existing,
    ...(options.enabled !== undefined ? { enabled: options.enabled } : {}),
    ...(options.padding !== undefined ? { padding: options.padding } : {}),
    ...(options.stack_with_default !== undefined
      ? { stack_with_default: options.stack_with_default }
      : {}),
  };

  writeAtomicJson(file, doc);
  return file;
}

export function uninstallAgyStatusLine(): string {
  const file = getAgySettingsPath();
  const doc = readAgySettings();
  if ('statusLine' in doc) {
    delete doc.statusLine;
    writeAtomicJson(file, doc);
  }
  return file;
}
