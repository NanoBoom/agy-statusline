export type ColorLevel = 0 | 1 | 2 | 3;
export type ColorLevelString = 'none' | 'ansi16' | 'ansi256' | 'truecolor';
export const NUMBER_KINDS = ['token', 'percent', 'currency', 'count', 'speed'] as const;
export type NumberKind = (typeof NUMBER_KINDS)[number];
export type NumberStyle = 'precise' | 'compact' | 'whole';
export type DefaultPaddingSide = 'both' | 'left' | 'right';
export const CURRENT_VERSION = 4;

const LEVEL_STRS: readonly ColorLevelString[] = ['none', 'ansi16', 'ansi256', 'truecolor'];
export const getColorLevelString = (level: ColorLevel): ColorLevelString => LEVEL_STRS[level] ?? 'ansi256';

export interface NumberFormat { style?: NumberStyle; precision?: number }
export interface GlobalNumberFormat { token?: NumberFormat; percent?: NumberFormat; currency?: NumberFormat; count?: NumberFormat; speed?: NumberFormat }
export interface PowerlineConfig {
  enabled: boolean; separators: string[]; separatorInvertBackground: boolean[];
  startCaps: string[]; endCaps: string[]; theme?: string; autoAlign: boolean; continueThemeAcrossLines: boolean;
}
export interface WidgetItem {
  id: string; type: string; color?: string; backgroundColor?: string; bold?: boolean;
  dim?: boolean | 'parens'; numberFormat?: NumberFormat; character?: string; rawValue?: boolean;
  customText?: string; customSymbol?: string; commandPath?: string; maxWidth?: number;
  preserveColors?: boolean; timeout?: number; merge?: boolean | 'no-padding';
  excludeFromAutoAlign?: boolean; metadata?: Record<string, string>;
}
export interface Settings {
  version: number; lines: WidgetItem[][]; colorLevel: ColorLevel;
  defaultSeparator?: string; defaultPadding?: string; defaultPaddingSide: DefaultPaddingSide;
  inheritSeparatorColors: boolean; overrideBackgroundColor?: string; overrideForegroundColor?: string;
  globalBold: boolean; numberFormat?: GlobalNumberFormat; gitCacheTtlSeconds: number;
  customCommandCacheTtlSeconds: number; minimalistMode: boolean; powerline: PowerlineConfig;
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const isPosInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0;
const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
const isBoolArr = (v: unknown): v is boolean[] => Array.isArray(v) && v.every((x) => typeof x === 'boolean');

export function parseNumberFormat(v: unknown): NumberFormat | null {
  if (!isObj(v)) return null;
  const s = v.style, p = v.precision;
  if (s !== undefined && s !== 'precise' && s !== 'compact' && s !== 'whole') return null;
  if (p !== undefined && (typeof p !== 'number' || !Number.isInteger(p) || p < 0 || p > 6)) return null;
  const out: NumberFormat = {};
  if (s !== undefined) out.style = s;
  if (p !== undefined) out.precision = p;
  return out;
}

export function parseGlobalNumberFormat(v: unknown): GlobalNumberFormat | null {
  if (!isObj(v)) return null;
  const out: GlobalNumberFormat = {};
  for (let i = 0; i < NUMBER_KINDS.length; i++) {
    const k = NUMBER_KINDS[i];
    if (v[k] !== undefined) {
      const nf = parseNumberFormat(v[k]);
      if (!nf) return null;
      out[k] = nf;
    }
  }
  return out;
}

function parseWidgetItem(v: unknown): WidgetItem | null {
  if (!isObj(v) || typeof v.id !== 'string' || typeof v.type !== 'string') return null;
  const item: WidgetItem = { id: v.id, type: v.type };
  if (v.color !== undefined) { if (typeof v.color !== 'string') return null; item.color = v.color; }
  if (v.backgroundColor !== undefined) { if (typeof v.backgroundColor !== 'string') return null; item.backgroundColor = v.backgroundColor; }
  if (v.bold !== undefined) { if (typeof v.bold !== 'boolean') return null; item.bold = v.bold; }
  if (v.dim !== undefined) { if (typeof v.dim !== 'boolean' && v.dim !== 'parens') return null; item.dim = v.dim; }
  if (v.numberFormat !== undefined) { const nf = parseNumberFormat(v.numberFormat); if (!nf) return null; item.numberFormat = nf; }
  if (v.character !== undefined) { if (typeof v.character !== 'string') return null; item.character = v.character; }
  if (v.rawValue !== undefined) { if (typeof v.rawValue !== 'boolean') return null; item.rawValue = v.rawValue; }
  if (v.customText !== undefined) { if (typeof v.customText !== 'string') return null; item.customText = v.customText; }
  if (v.customSymbol !== undefined) { if (typeof v.customSymbol !== 'string') return null; item.customSymbol = v.customSymbol; }
  if (v.commandPath !== undefined) { if (typeof v.commandPath !== 'string') return null; item.commandPath = v.commandPath; }
  if (v.maxWidth !== undefined) { if (!isPosInt(v.maxWidth)) return null; item.maxWidth = v.maxWidth; }
  if (v.preserveColors !== undefined) { if (typeof v.preserveColors !== 'boolean') return null; item.preserveColors = v.preserveColors; }
  if (v.timeout !== undefined) { if (!isPosInt(v.timeout)) return null; item.timeout = v.timeout; }
  if (v.merge !== undefined) { if (typeof v.merge !== 'boolean' && v.merge !== 'no-padding') return null; item.merge = v.merge; }
  if (v.excludeFromAutoAlign !== undefined) { if (typeof v.excludeFromAutoAlign !== 'boolean') return null; item.excludeFromAutoAlign = v.excludeFromAutoAlign; }
  if (v.metadata !== undefined) {
    if (!isObj(v.metadata)) return null;
    const meta: Record<string, string> = {};
    for (const k in v.metadata) {
      const mv = v.metadata[k];
      if (typeof mv !== 'string') return null;
      meta[k] = mv;
    }
    item.metadata = meta;
  }
  return item;
}

const defaultLines = (): WidgetItem[][] => [
  [
    { id: '1', type: 'agent-state' }, { id: '2', type: 'separator' }, { id: '3', type: 'model', color: 'cyan' },
    { id: '4', type: 'separator' }, { id: '5', type: 'context-percentage', color: 'yellow' },
    { id: '6', type: 'separator' }, { id: '7', type: 'git-branch', color: 'magenta' },
    { id: '8', type: 'separator' }, { id: '9', type: 'git-changes', color: 'yellow' },
  ],
  [],
  [],
];

export function parseSettings(raw: unknown): Settings | null {
  if (!isObj(raw)) return null;
  const version = raw.version === undefined ? CURRENT_VERSION : raw.version;
  if (typeof version !== 'number' || !Number.isFinite(version)) return null;

  let lines: WidgetItem[][];
  if (raw.lines === undefined) {
    lines = defaultLines();
  } else {
    if (!Array.isArray(raw.lines) || raw.lines.length < 1) return null;
    lines = new Array(raw.lines.length);
    for (let i = 0; i < raw.lines.length; i++) {
      const row = raw.lines[i];
      if (!Array.isArray(row)) return null;
      const items: WidgetItem[] = new Array(row.length);
      for (let j = 0; j < row.length; j++) {
        const it = parseWidgetItem(row[j]);
        if (!it) return null;
        items[j] = it;
      }
      lines[i] = items;
    }
  }

  const colorLevel = raw.colorLevel === undefined ? 2 : raw.colorLevel;
  if (colorLevel !== 0 && colorLevel !== 1 && colorLevel !== 2 && colorLevel !== 3) return null;
  const side = raw.defaultPaddingSide === undefined ? 'both' : raw.defaultPaddingSide;
  if (side !== 'both' && side !== 'left' && side !== 'right') return null;
  const gitTtl = raw.gitCacheTtlSeconds === undefined ? 5 : raw.gitCacheTtlSeconds;
  if (typeof gitTtl !== 'number' || gitTtl < 0 || gitTtl > 60) return null;
  const cmdTtl = raw.customCommandCacheTtlSeconds === undefined ? 0 : raw.customCommandCacheTtlSeconds;
  if (typeof cmdTtl !== 'number' || cmdTtl < 0 || cmdTtl > 60) return null;

  const inhSep = raw.inheritSeparatorColors ?? false;
  const gBold = raw.globalBold ?? false;
  const mini = raw.minimalistMode ?? false;
  if (typeof inhSep !== 'boolean' || typeof gBold !== 'boolean' || typeof mini !== 'boolean') return null;

  let powerline: PowerlineConfig;
  if (raw.powerline === undefined) {
    powerline = { enabled: false, separators: ['\uE0B0'], separatorInvertBackground: [false], startCaps: [], endCaps: [], theme: undefined, autoAlign: false, continueThemeAcrossLines: false };
  } else {
    if (!isObj(raw.powerline)) return null;
    const p = raw.powerline;
    const en = p.enabled ?? false, aa = p.autoAlign ?? false, ct = p.continueThemeAcrossLines ?? false;
    if (typeof en !== 'boolean' || typeof aa !== 'boolean' || typeof ct !== 'boolean') return null;
    if (p.theme !== undefined && typeof p.theme !== 'string') return null;
    const seps = p.separators === undefined ? ['\uE0B0'] : isStrArr(p.separators) ? p.separators.slice() : null;
    const inv = p.separatorInvertBackground === undefined ? [false] : isBoolArr(p.separatorInvertBackground) ? p.separatorInvertBackground.slice() : null;
    const sc = p.startCaps === undefined ? [] : isStrArr(p.startCaps) ? p.startCaps.slice() : null;
    const ec = p.endCaps === undefined ? [] : isStrArr(p.endCaps) ? p.endCaps.slice() : null;
    if (!seps || !inv || !sc || !ec) return null;
    powerline = { enabled: en, separators: seps, separatorInvertBackground: inv, startCaps: sc, endCaps: ec, theme: p.theme, autoAlign: aa, continueThemeAcrossLines: ct };
  }

  const out: Settings = {
    version, lines, colorLevel, defaultPaddingSide: side,
    inheritSeparatorColors: inhSep, globalBold: gBold, gitCacheTtlSeconds: gitTtl,
    customCommandCacheTtlSeconds: cmdTtl, minimalistMode: mini, powerline,
  };
  if (raw.defaultSeparator !== undefined) { if (typeof raw.defaultSeparator !== 'string') return null; out.defaultSeparator = raw.defaultSeparator; }
  if (raw.defaultPadding !== undefined) { if (typeof raw.defaultPadding !== 'string') return null; out.defaultPadding = raw.defaultPadding; }
  if (raw.overrideBackgroundColor !== undefined) { if (typeof raw.overrideBackgroundColor !== 'string') return null; out.overrideBackgroundColor = raw.overrideBackgroundColor; }
  if (raw.overrideForegroundColor !== undefined) { if (typeof raw.overrideForegroundColor !== 'string') return null; out.overrideForegroundColor = raw.overrideForegroundColor; }
  if (raw.numberFormat !== undefined) { const nf = parseGlobalNumberFormat(raw.numberFormat); if (!nf) return null; out.numberFormat = nf; }
  return out;
}

export const SettingsSchema = {
  parse(raw: unknown): Settings {
    const parsed = parseSettings(raw);
    if (!parsed) throw new Error('Invalid settings configuration.');
    return parsed;
  },
  safeParse(raw: unknown): { success: true; data: Settings } | { success: false; error: Error } {
    const data = parseSettings(raw);
    return data ? { success: true, data } : { success: false, error: new Error('Invalid settings configuration.') };
  },
};

export const DEFAULT_SETTINGS: Settings = {
  version: CURRENT_VERSION,
  lines: defaultLines(),
  colorLevel: 2,
  defaultPaddingSide: 'both',
  inheritSeparatorColors: false,
  globalBold: false,
  gitCacheTtlSeconds: 5,
  customCommandCacheTtlSeconds: 0,
  minimalistMode: false,
  powerline: {
    enabled: false, separators: ['\uE0B0'], separatorInvertBackground: [false],
    startCaps: [], endCaps: [], theme: undefined, autoAlign: false, continueThemeAcrossLines: false,
  },
};
