import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  CURRENT_VERSION, DEFAULT_SETTINGS, SettingsSchema,
  parseGlobalNumberFormat, parseNumberFormat, type Settings, type WidgetItem,
} from '../types/Settings';
import { isKnownWidgetType, resolveWidgetType } from '../widgets/registry';
import { isValidColorSpec } from './colors';
import { POWERLINE_THEMES } from './themes';

let customConfigPath: string | null = null;
let lastConfigLoadError: string | null = null;

export const shortHash = (key: string): string => createHash('sha256').update(key).digest('hex').slice(0, 16);
export const expandTilde = (p: string): string =>
  p === '~' ? os.homedir() : p.startsWith('~/') || p.startsWith('~\\') ? path.join(os.homedir(), p.slice(2)) : p;
export const getDefaultConfigPath = (): string =>
  process.env.AGY_STATUSLINE_CONFIG
    ? path.resolve(process.env.AGY_STATUSLINE_CONFIG)
    : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'agy-statusline', 'settings.json');
export const initConfigPath = (filePath?: string): void => { customConfigPath = filePath ? path.resolve(filePath) : null; };
export const getConfigPath = (): string => customConfigPath ?? getDefaultConfigPath();
export const getConfigLoadError = (): string | null => lastConfigLoadError;
export const cloneSettings = (settings: Settings): Settings => structuredClone(settings);

export function readJsonFile(filePath: string): unknown {
  const raw = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw) as unknown;
}

export function writeAtomicJson(filePath: string, data: unknown, pretty = true): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  let target = filePath, mode = 0o600;
  try {
    if (fs.lstatSync(filePath).isSymbolicLink()) {
      try { target = fs.realpathSync(filePath); } catch { target = path.resolve(path.dirname(filePath), fs.readlinkSync(filePath)); }
    }
    mode = fs.statSync(target).mode & 0o777;
  } catch { /* new file */ }
  const tmp = `${target}.${process.pid}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tmp, pretty ? JSON.stringify(data, null, 2) + '\n' : JSON.stringify(data), { flag: 'wx', mode });
    fs.renameSync(tmp, target);
  } finally { try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ } }
}

export interface ImportResult { settings: Settings; kept: string[]; warnings: string[]; presentKeys: (keyof Settings)[] }
const isPlain = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

function sanitizeColor(value: unknown, label: string, warnings: string[]): string | undefined {
  if (value === undefined || value === null || value === 'none') return undefined;
  if (typeof value === 'string' && isValidColorSpec(value)) return value;
  warnings.push(`${label} color "${String(value)}" is invalid; using default`);
  return undefined;
}

export function importConfigObject(raw: unknown): ImportResult {
  if (!isPlain(raw) || !Array.isArray(raw.lines) || raw.lines.length === 0) {
    throw new Error('Configuration must contain a non-empty lines array.');
  }
  const warnings: string[] = [], kept: string[] = [], keys = new Set<keyof Settings>(['lines']);
  const base = cloneSettings(DEFAULT_SETTINGS);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => { base[k] = v; keys.add(k); };
  const setColor = (k: 'overrideForegroundColor' | 'overrideBackgroundColor', v: unknown, lbl: string) => {
    const c = sanitizeColor(v, lbl, warnings); if (c) set(k, c);
  };

  if (raw.version === 1 && ('join' in raw || 'separator' in raw || 'foreground' in raw || 'background' in raw)) {
    if (typeof raw.join === 'string' && raw.join) set('defaultSeparator', raw.join);
    if (typeof raw.foreground === 'string') setColor('overrideForegroundColor', raw.foreground, 'Global foreground');
    if (typeof raw.background === 'string') setColor('overrideBackgroundColor', raw.background, 'Global background');
    if (typeof raw.bold === 'boolean') set('globalBold', raw.bold);
    if (typeof raw.inheritSeparatorColors === 'boolean') set('inheritSeparatorColors', raw.inheritSeparatorColors);
  } else {
    if (typeof raw.defaultSeparator === 'string') set('defaultSeparator', raw.defaultSeparator);
    if (typeof raw.defaultPadding === 'string') set('defaultPadding', raw.defaultPadding);
    if (raw.defaultPaddingSide === 'both' || raw.defaultPaddingSide === 'left' || raw.defaultPaddingSide === 'right') set('defaultPaddingSide', raw.defaultPaddingSide);
    if (typeof raw.inheritSeparatorColors === 'boolean') set('inheritSeparatorColors', raw.inheritSeparatorColors);
    if (typeof raw.globalBold === 'boolean') set('globalBold', raw.globalBold);
    if (typeof raw.minimalistMode === 'boolean') set('minimalistMode', raw.minimalistMode);
    if ('overrideForegroundColor' in raw) setColor('overrideForegroundColor', raw.overrideForegroundColor, 'Global foreground');
    if ('overrideBackgroundColor' in raw) setColor('overrideBackgroundColor', raw.overrideBackgroundColor, 'Global background');
    if (isPlain(raw.numberFormat)) { const nf = parseGlobalNumberFormat(raw.numberFormat); if (nf) set('numberFormat', nf); }
  }

  if (raw.colorLevel === 0 || raw.colorLevel === 1 || raw.colorLevel === 2 || raw.colorLevel === 3) set('colorLevel', raw.colorLevel);
  if (typeof raw.gitCacheTtlSeconds === 'number' && raw.gitCacheTtlSeconds >= 0 && raw.gitCacheTtlSeconds <= 60) set('gitCacheTtlSeconds', raw.gitCacheTtlSeconds);
  if (typeof raw.customCommandCacheTtlSeconds === 'number' && raw.customCommandCacheTtlSeconds >= 0 && raw.customCommandCacheTtlSeconds <= 60) set('customCommandCacheTtlSeconds', raw.customCommandCacheTtlSeconds);

  if (isPlain(raw.powerline)) {
    const p = raw.powerline;
    keys.add('powerline');
    base.powerline.enabled = p.enabled === true;
    if (Array.isArray(p.separators) && p.separators.length) base.powerline.separators = p.separators.map(String);
    if (Array.isArray(p.separatorInvertBackground)) base.powerline.separatorInvertBackground = p.separatorInvertBackground.map(Boolean);
    if (Array.isArray(p.startCaps)) base.powerline.startCaps = p.startCaps.map(String);
    if (Array.isArray(p.endCaps)) base.powerline.endCaps = p.endCaps.map(String);
    if (typeof p.autoAlign === 'boolean') base.powerline.autoAlign = p.autoAlign;
    if (typeof p.continueThemeAcrossLines === 'boolean') base.powerline.continueThemeAcrossLines = p.continueThemeAcrossLines;
    if (typeof p.theme === 'string') {
      if (Object.hasOwn(POWERLINE_THEMES, p.theme)) base.powerline.theme = p.theme;
      else { warnings.push(`Powerline theme "${p.theme}" not found; falling back to nord-aurora`); base.powerline.theme = 'nord-aurora'; }
    } else if (base.powerline.enabled) base.powerline.theme = 'nord-aurora';
  }

  base.lines = raw.lines.map((line, row) => {
    if (!Array.isArray(line)) throw new Error(`Line ${row + 1} must be an array.`);
    const items: WidgetItem[] = [];
    line.forEach((ri, col) => {
      if (!isPlain(ri) || typeof ri.type !== 'string') throw new Error(`Line ${row + 1}, item ${col + 1} is missing a type field.`);
      const where = `Line ${row + 1}, item ${col + 1} (${ri.type})`, resolved = resolveWidgetType(ri.type);
      if (!isKnownWidgetType(resolved)) { warnings.push(`${where} has no matching Antigravity widget; skipped`); return; }
      kept.push(where);
      const item: WidgetItem = { id: typeof ri.id === 'string' && ri.id ? ri.id : randomUUID(), type: resolved };
      if (typeof ri.character === 'string') item.character = ri.character;
      if (typeof ri.customText === 'string') item.customText = ri.customText;
      if (typeof ri.customSymbol === 'string') item.customSymbol = ri.customSymbol;
      if (typeof ri.commandPath === 'string') item.commandPath = ri.commandPath;
      if (typeof ri.bold === 'boolean') item.bold = ri.bold;
      if (typeof ri.rawValue === 'boolean') item.rawValue = ri.rawValue;
      if (typeof ri.preserveColors === 'boolean') item.preserveColors = ri.preserveColors;
      if (typeof ri.excludeFromAutoAlign === 'boolean') item.excludeFromAutoAlign = ri.excludeFromAutoAlign;
      if (typeof ri.dim === 'boolean' || ri.dim === 'parens') item.dim = ri.dim;
      if (typeof ri.merge === 'boolean' || ri.merge === 'no-padding') item.merge = ri.merge;
      if (typeof ri.maxWidth === 'number' && Number.isInteger(ri.maxWidth) && ri.maxWidth > 0) item.maxWidth = ri.maxWidth;
      if (typeof ri.timeout === 'number' && Number.isInteger(ri.timeout) && ri.timeout > 0) item.timeout = ri.timeout;
      if (typeof ri.color === 'string') item.color = sanitizeColor(ri.color, where, warnings);
      if (typeof ri.backgroundColor === 'string') item.backgroundColor = sanitizeColor(ri.backgroundColor, where, warnings);
      if (isPlain(ri.numberFormat)) { const nf = parseNumberFormat(ri.numberFormat); if (nf) item.numberFormat = nf; }
      if (isPlain(ri.metadata)) {
        const meta: Record<string, string> = {};
        for (const [k, v] of Object.entries(ri.metadata)) if (typeof v === 'string') meta[k] = v;
        if (Object.keys(meta).length) item.metadata = meta;
      }
      items.push(item);
    });
    return items;
  });

  base.version = CURRENT_VERSION;
  return { settings: SettingsSchema.parse(base), kept, warnings: [...new Set(warnings)], presentKeys: [...keys] };
}

export function loadSettings(): Settings {
  const file = getConfigPath();
  lastConfigLoadError = null;
  if (!fs.existsSync(file)) return cloneSettings(DEFAULT_SETTINGS);
  try {
    const raw = readJsonFile(file);
    if (isPlain(raw) && raw.version === CURRENT_VERSION) {
      const parsed = SettingsSchema.safeParse(raw);
      if (parsed.success) {
        for (const line of parsed.data.lines) for (const item of line) item.type = resolveWidgetType(item.type);
        return parsed.data;
      }
    }
    return importConfigObject(raw).settings;
  } catch (err) {
    lastConfigLoadError = err instanceof Error ? err.message : String(err);
    return cloneSettings(DEFAULT_SETTINGS);
  }
}

export function saveSettings(settings: Settings): void {
  writeAtomicJson(getConfigPath(), SettingsSchema.parse({ ...settings, version: CURRENT_VERSION }));
  lastConfigLoadError = null;
}

export const validateImportFile = (filePath: string): ImportResult =>
  importConfigObject(readJsonFile(path.resolve(expandTilde(filePath))));

export function applyImport(current: Settings, imported: Settings, mode: 'replace' | 'merge', presentKeys: readonly (keyof Settings)[]): Settings {
  if (mode === 'replace') return cloneSettings(imported);
  const merged = cloneSettings(current), src = cloneSettings(imported);
  for (const key of presentKeys) {
    if (key === 'lines') {
      merged.lines = [...merged.lines.filter((l) => l.length > 0), ...src.lines.filter((l) => l.length > 0)];
      if (merged.lines.length === 0) merged.lines = [[]];
    } else (merged as unknown as Record<string, unknown>)[key] = src[key];
  }
  return SettingsSchema.parse(merged);
}

export function exportConfig(filePath: string, settings: Settings): string {
  const resolved = path.resolve(expandTilde(filePath));
  writeAtomicJson(resolved, SettingsSchema.parse({ ...settings, version: CURRENT_VERSION }));
  return resolved;
}
