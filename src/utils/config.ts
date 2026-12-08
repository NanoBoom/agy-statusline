import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  CURRENT_VERSION,
  DEFAULT_SETTINGS,
  SettingsSchema,
  type Settings,
} from '../types/Settings';
import type { WidgetItem } from '../types/Widget';
import { isKnownWidgetType, resolveWidgetType } from '../widgets/registry';
import { isValidColorSpec } from './colors';
import { generateGuid } from './guid';
import { POWERLINE_THEMES } from './themes';

let customConfigPath: string | null = null;
let lastConfigLoadError: string | null = null;

export function getDefaultConfigPath(): string {
  if (process.env.AGY_STATUSLINE_CONFIG) {
    return path.resolve(process.env.AGY_STATUSLINE_CONFIG);
  }
  const xdg = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(xdg, 'agy-statusline', 'settings.json');
}

export function initConfigPath(filePath?: string): void {
  customConfigPath = filePath ? path.resolve(filePath) : null;
}

export function getConfigPath(): string {
  return customConfigPath ?? getDefaultConfigPath();
}

export function getConfigLoadError(): string | null {
  return lastConfigLoadError;
}

export function cloneSettings(settings: Settings): Settings {
  return JSON.parse(JSON.stringify(settings)) as Settings;
}

export function readJsonFile(filePath: string): unknown {
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  return JSON.parse(raw) as unknown;
}

export function writeAtomicJson(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  let target = filePath;
  try {
    const lstat = fs.lstatSync(filePath);
    if (lstat.isSymbolicLink()) {
      try {
        target = fs.realpathSync(filePath);
      } catch {
        target = path.resolve(path.dirname(filePath), fs.readlinkSync(filePath));
      }
    }
  } catch {
    // file does not exist yet
  }

  let mode = 0o600;
  try {
    mode = fs.statSync(target).mode & 0o777;
  } catch {
    // use default 0600
  }

  const tmp = `${target}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode });
    fs.renameSync(tmp, target);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

export interface ImportResult {
  settings: Settings;
  kept: string[];
  warnings: string[];
  presentKeys: (keyof Settings)[];
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

function sanitizeColor(
  value: unknown,
  label: string,
  warnings: string[],
): string | undefined {
  if (value === undefined || value === null || value === 'none') return undefined;
  if (typeof value === 'string' && isValidColorSpec(value)) return value;
  warnings.push(`${label} color "${String(value)}" is invalid; using default`);
  return undefined;
}

/**
 * Imports and normalizes either an old agy-statusline v1 config or a ccstatusline v1-v4 config.
 */
export function importConfigObject(raw: unknown): ImportResult {
  if (!isPlainObject(raw) || !Array.isArray(raw.lines) || raw.lines.length === 0) {
    throw new Error('Configuration must contain a non-empty lines array.');
  }

  const warnings: string[] = [];
  const kept: string[] = [];
  const presentKeys = new Set<keyof Settings>(['lines']);
  const base = cloneSettings(DEFAULT_SETTINGS);

  // Detect old agy-statusline v1 schema (uses `join`, `separator`, `foreground`, `background`, `bold`)
  const isAgyV1 =
    raw.version === 1 &&
    ('join' in raw || 'separator' in raw || 'foreground' in raw || 'background' in raw);

  if (isAgyV1) {
    if (typeof raw.join === 'string' && raw.join.length > 0) {
      base.defaultSeparator = raw.join;
      presentKeys.add('defaultSeparator');
    }
    if (typeof raw.foreground === 'string') {
      base.overrideForegroundColor = sanitizeColor(raw.foreground, 'Global foreground', warnings);
      if (base.overrideForegroundColor) presentKeys.add('overrideForegroundColor');
    }
    if (typeof raw.background === 'string') {
      base.overrideBackgroundColor = sanitizeColor(raw.background, 'Global background', warnings);
      if (base.overrideBackgroundColor) presentKeys.add('overrideBackgroundColor');
    }
    if (typeof raw.bold === 'boolean') {
      base.globalBold = raw.bold;
      presentKeys.add('globalBold');
    }
    if (typeof raw.inheritSeparatorColors === 'boolean') {
      base.inheritSeparatorColors = raw.inheritSeparatorColors;
      presentKeys.add('inheritSeparatorColors');
    }
  } else {
    if ('defaultSeparator' in raw && typeof raw.defaultSeparator === 'string') {
      base.defaultSeparator = raw.defaultSeparator;
      presentKeys.add('defaultSeparator');
    }
    if ('defaultPadding' in raw && typeof raw.defaultPadding === 'string') {
      base.defaultPadding = raw.defaultPadding;
      presentKeys.add('defaultPadding');
    }
    if (
      raw.defaultPaddingSide === 'both' ||
      raw.defaultPaddingSide === 'left' ||
      raw.defaultPaddingSide === 'right'
    ) {
      base.defaultPaddingSide = raw.defaultPaddingSide;
      presentKeys.add('defaultPaddingSide');
    }
    if (typeof raw.inheritSeparatorColors === 'boolean') {
      base.inheritSeparatorColors = raw.inheritSeparatorColors;
      presentKeys.add('inheritSeparatorColors');
    }
    if (typeof raw.globalBold === 'boolean') {
      base.globalBold = raw.globalBold;
      presentKeys.add('globalBold');
    }
    if (typeof raw.minimalistMode === 'boolean') {
      base.minimalistMode = raw.minimalistMode;
      presentKeys.add('minimalistMode');
    }
    if ('overrideForegroundColor' in raw) {
      base.overrideForegroundColor = sanitizeColor(raw.overrideForegroundColor, 'Global foreground', warnings);
      if (base.overrideForegroundColor) presentKeys.add('overrideForegroundColor');
    }
    if ('overrideBackgroundColor' in raw) {
      base.overrideBackgroundColor = sanitizeColor(raw.overrideBackgroundColor, 'Global background', warnings);
      if (base.overrideBackgroundColor) presentKeys.add('overrideBackgroundColor');
    }
    if (isPlainObject(raw.numberFormat)) {
      const parsed = SettingsSchema.shape.numberFormat.safeParse(raw.numberFormat);
      if (parsed.success && parsed.data) {
        base.numberFormat = parsed.data;
        presentKeys.add('numberFormat');
      }
    }
  }

  if (raw.colorLevel === 0 || raw.colorLevel === 1 || raw.colorLevel === 2 || raw.colorLevel === 3) {
    base.colorLevel = raw.colorLevel;
    presentKeys.add('colorLevel');
  }
  if (typeof raw.gitCacheTtlSeconds === 'number' && raw.gitCacheTtlSeconds >= 0 && raw.gitCacheTtlSeconds <= 60) {
    base.gitCacheTtlSeconds = raw.gitCacheTtlSeconds;
    presentKeys.add('gitCacheTtlSeconds');
  }
  if (
    typeof raw.customCommandCacheTtlSeconds === 'number' &&
    raw.customCommandCacheTtlSeconds >= 0 &&
    raw.customCommandCacheTtlSeconds <= 60
  ) {
    base.customCommandCacheTtlSeconds = raw.customCommandCacheTtlSeconds;
    presentKeys.add('customCommandCacheTtlSeconds');
  }

  if (isPlainObject(raw.powerline)) {
    const p = raw.powerline;
    presentKeys.add('powerline');
    base.powerline.enabled = p.enabled === true;
    if (Array.isArray(p.separators) && p.separators.length > 0) {
      base.powerline.separators = p.separators.map((s) => String(s));
    }
    if (Array.isArray(p.separatorInvertBackground)) {
      base.powerline.separatorInvertBackground = p.separatorInvertBackground.map(Boolean);
    }
    if (Array.isArray(p.startCaps)) {
      base.powerline.startCaps = p.startCaps.map((s) => String(s));
    }
    if (Array.isArray(p.endCaps)) {
      base.powerline.endCaps = p.endCaps.map((s) => String(s));
    }
    if (typeof p.autoAlign === 'boolean') base.powerline.autoAlign = p.autoAlign;
    if (typeof p.continueThemeAcrossLines === 'boolean') {
      base.powerline.continueThemeAcrossLines = p.continueThemeAcrossLines;
    }
    if (typeof p.theme === 'string') {
      if (Object.hasOwn(POWERLINE_THEMES, p.theme)) {
        base.powerline.theme = p.theme;
      } else {
        warnings.push(`Powerline theme "${p.theme}" not found; falling back to nord-aurora`);
        base.powerline.theme = 'nord-aurora';
      }
    } else if (base.powerline.enabled) {
      base.powerline.theme = 'nord-aurora';
    }
  }

  base.lines = raw.lines.map((line, row) => {
    if (!Array.isArray(line)) {
      throw new Error(`Line ${row + 1} must be an array.`);
    }
    const items: WidgetItem[] = [];
    line.forEach((rawItem, col) => {
      if (!isPlainObject(rawItem) || typeof rawItem.type !== 'string') {
        throw new Error(`Line ${row + 1}, item ${col + 1} is missing a type field.`);
      }
      const where = `Line ${row + 1}, item ${col + 1} (${rawItem.type})`;
      const resolvedType = resolveWidgetType(rawItem.type);
      if (!isKnownWidgetType(resolvedType)) {
        warnings.push(`${where} has no matching Antigravity widget; skipped`);
        return;
      }
      kept.push(where);

      const item: WidgetItem = {
        id: typeof rawItem.id === 'string' && rawItem.id ? rawItem.id : generateGuid(),
        type: resolvedType,
      };
      if (typeof rawItem.character === 'string') item.character = rawItem.character;
      if (typeof rawItem.customText === 'string') item.customText = rawItem.customText;
      if (typeof rawItem.customSymbol === 'string') item.customSymbol = rawItem.customSymbol;
      if (typeof rawItem.commandPath === 'string') item.commandPath = rawItem.commandPath;
      if (typeof rawItem.bold === 'boolean') item.bold = rawItem.bold;
      if (typeof rawItem.rawValue === 'boolean') item.rawValue = rawItem.rawValue;
      if (typeof rawItem.preserveColors === 'boolean') item.preserveColors = rawItem.preserveColors;
      if (typeof rawItem.excludeFromAutoAlign === 'boolean') {
        item.excludeFromAutoAlign = rawItem.excludeFromAutoAlign;
      }
      if (rawItem.dim === true || rawItem.dim === false || rawItem.dim === 'parens') {
        item.dim = rawItem.dim;
      }
      if (rawItem.merge === true || rawItem.merge === false || rawItem.merge === 'no-padding') {
        item.merge = rawItem.merge;
      }
      if (typeof rawItem.maxWidth === 'number' && Number.isInteger(rawItem.maxWidth) && rawItem.maxWidth > 0) {
        item.maxWidth = rawItem.maxWidth;
      }
      if (typeof rawItem.timeout === 'number' && Number.isInteger(rawItem.timeout) && rawItem.timeout > 0) {
        item.timeout = rawItem.timeout;
      }
      if (typeof rawItem.color === 'string') {
        item.color = sanitizeColor(rawItem.color, where, warnings);
      }
      if (typeof rawItem.backgroundColor === 'string') {
        item.backgroundColor = sanitizeColor(rawItem.backgroundColor, where, warnings);
      }
      if (isPlainObject(rawItem.numberFormat)) {
        const nf = SettingsSchema.shape.numberFormat.unwrap().shape.token.unwrap().safeParse(rawItem.numberFormat);
        if (nf.success) item.numberFormat = nf.data;
      }
      if (isPlainObject(rawItem.metadata)) {
        const meta: Record<string, string> = {};
        for (const [k, v] of Object.entries(rawItem.metadata)) {
          if (typeof v === 'string') meta[k] = v;
        }
        if (Object.keys(meta).length > 0) item.metadata = meta;
      }
      items.push(item);
    });
    return items;
  });

  base.version = CURRENT_VERSION;
  return {
    settings: SettingsSchema.parse(base),
    kept,
    warnings: [...new Set(warnings)],
    presentKeys: [...presentKeys],
  };
}

export function loadSettings(): Settings {
  const file = getConfigPath();
  lastConfigLoadError = null;
  if (!fs.existsSync(file)) {
    return cloneSettings(DEFAULT_SETTINGS);
  }
  try {
    const raw = readJsonFile(file);
    if (isPlainObject(raw) && raw.version === CURRENT_VERSION) {
      const parsed = SettingsSchema.safeParse(raw);
      if (parsed.success) {
        // Resolve legacy aliases transparently
        parsed.data.lines = parsed.data.lines.map((line) =>
          line.map((item) => ({ ...item, type: resolveWidgetType(item.type) })),
        );
        return parsed.data;
      }
    }
    const migrated = importConfigObject(raw);
    return migrated.settings;
  } catch (err) {
    lastConfigLoadError = err instanceof Error ? err.message : String(err);
    return cloneSettings(DEFAULT_SETTINGS);
  }
}

export function saveSettings(settings: Settings): void {
  const validated = SettingsSchema.parse({ ...settings, version: CURRENT_VERSION });
  writeAtomicJson(getConfigPath(), validated);
  lastConfigLoadError = null;
}

export function validateImportFile(filePath: string): ImportResult {
  const resolved = path.resolve(filePath.replace(/^~(?=[/\\])/, os.homedir()));
  const raw = readJsonFile(resolved);
  return importConfigObject(raw);
}

export function applyImport(
  current: Settings,
  imported: Settings,
  mode: 'replace' | 'merge',
  presentKeys: readonly (keyof Settings)[],
): Settings {
  if (mode === 'replace') {
    return cloneSettings(imported);
  }
  const merged = cloneSettings(current);
  for (const key of presentKeys) {
    if (key === 'lines') {
      merged.lines = [...merged.lines.filter((l) => l.length > 0), ...imported.lines.filter((l) => l.length > 0)];
      if (merged.lines.length === 0) merged.lines = [[]];
    } else {
      (merged as Record<string, unknown>)[key] = cloneSettings(imported)[key];
    }
  }
  return SettingsSchema.parse(merged);
}

export function exportConfig(filePath: string, settings: Settings): string {
  const resolved = path.resolve(filePath.replace(/^~(?=[/\\])/, os.homedir()));
  const validated = SettingsSchema.parse({ ...settings, version: CURRENT_VERSION });
  writeAtomicJson(resolved, validated);
  return resolved;
}
