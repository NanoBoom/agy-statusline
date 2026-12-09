import type { ColorLevelString } from '../types/Settings';
import { applyGradientToText, isGradientSpec, parseGradientSpec, rgbToAnsi256 } from './gradient';
import { POWERLINE_THEMES, type PowerlineTheme } from './themes';

export interface ColorEntry {
  name: string; displayName: string; isBackground: boolean;
  ansi16Code: number; ansi256Code: number; hex: string;
}

const BASE: readonly [string, string, number, number, string][] = [
  ['black', 'Black', 30, 16, '#000000'], ['red', 'Red', 31, 160, '#cc0000'],
  ['green', 'Green', 32, 70, '#4e9a06'], ['yellow', 'Yellow', 33, 178, '#c4a000'],
  ['blue', 'Blue', 34, 26, '#3465a4'], ['magenta', 'Magenta', 35, 96, '#75507b'],
  ['cyan', 'Cyan', 36, 30, '#06989a'], ['white', 'White', 37, 188, '#d3d7cf'],
  ['brightBlack', 'Bright Black', 90, 59, '#555753'], ['brightRed', 'Bright Red', 91, 203, '#ef2929'],
  ['brightGreen', 'Bright Green', 92, 155, '#8ae234'], ['brightYellow', 'Bright Yellow', 93, 227, '#fce94f'],
  ['brightBlue', 'Bright Blue', 94, 111, '#729fcf'], ['brightMagenta', 'Bright Magenta', 95, 140, '#ad7fa8'],
  ['brightCyan', 'Bright Cyan', 96, 80, '#34e2e2'], ['brightWhite', 'Bright White', 97, 231, '#eeeeec'],
];

export const COLOR_MAP: ColorEntry[] = [
  ...BASE.map(([name, displayName, ansi16Code, ansi256Code, hex]) => ({ name, displayName, isBackground: false, ansi16Code, ansi256Code, hex })),
  ...BASE.map(([name, displayName, ansi16Code, ansi256Code, hex]) => ({ name: 'bg' + name[0].toUpperCase() + name.slice(1), displayName, isBackground: true, ansi16Code: ansi16Code + 10, ansi256Code, hex })),
];

const colorByName = new Map(COLOR_MAP.map((c) => [c.name, c]));

// 6 direct Maps (ansi16/ansi256/truecolor x fg/bg) eliminate key string concatenation on every lookup
const FG16 = new Map<string, string>(), BG16 = new Map<string, string>();
const FG256 = new Map<string, string>(), BG256 = new Map<string, string>();
const FGTC = new Map<string, string>(), BGTC = new Map<string, string>();
for (const c of COLOR_MAP) {
  const n = Number.parseInt(c.hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const fg16 = c.isBackground ? c.ansi16Code - 10 : c.ansi16Code;
  FG16.set(c.name, `\x1b[${fg16}m`); BG16.set(c.name, `\x1b[${fg16 + 10}m`);
  FG256.set(c.name, `\x1b[38;5;${c.ansi256Code}m`); BG256.set(c.name, `\x1b[48;5;${c.ansi256Code}m`);
  FGTC.set(c.name, `\x1b[38;2;${r};${g};${b}m`); BGTC.set(c.name, `\x1b[48;2;${r};${g};${b}m`);
}

const HEX_RE = /^(?:hex:|#)([0-9a-fA-F]{6})$/;
const ANSI256_RE = /^ansi256:(\d{1,3})$/;

export function isValidColorSpec(color: string | undefined): boolean {
  if (!color || color === 'none') return false;
  if (colorByName.has(color)) return true;
  const m = ANSI256_RE.exec(color);
  return (m !== null && Number(m[1]) <= 255) || HEX_RE.test(color) || parseGradientSpec(color) !== null;
}

export function getColorAnsiCode(color: string | undefined, level: ColorLevelString, isBackground = false): string {
  if (!color || color === 'none' || level === 'none') return '';
  const table = level === 'truecolor' ? (isBackground ? BGTC : FGTC) : level === 'ansi256' ? (isBackground ? BG256 : FG256) : (isBackground ? BG16 : FG16);
  const cached = table.get(color);
  if (cached !== undefined) return cached;

  let code = '';
  const m256 = ANSI256_RE.exec(color);
  if (m256) {
    const n = Number(m256[1]);
    if (n <= 255) code = `\x1b[${isBackground ? 48 : 38};5;${n}m`;
  } else {
    const mHex = HEX_RE.exec(color);
    if (mHex) {
      const n = Number.parseInt(mHex[1], 16);
      const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
      code = level === 'ansi256' ? `\x1b[${isBackground ? 48 : 38};5;${rgbToAnsi256(r, g, b)}m` :
        level === 'ansi16' ? `\x1b[${isBackground ? (r + g + b > 384 ? 107 : 40) : (r + g + b > 384 ? 97 : 30)}m` :
        `\x1b[${isBackground ? 48 : 38};2;${r};${g};${b}m`;
    }
  }
  if (table.size < 256) table.set(color, code);
  return code;
}

export const bgToFg = (bg: string | undefined): string | undefined =>
  bg && bg.startsWith('bg') && bg.length > 2 ? bg[2].toLowerCase() + bg.slice(3) : bg;

export function getColorDisplayName(color: string | undefined): string {
  if (!color || color === 'none') return 'default';
  return colorByName.get(color)?.displayName ?? (color.startsWith('hex:') ? '#' + color.slice(4).toUpperCase() : color);
}

export function applyColors(
  text: string, fgColor: string | undefined, bgColor: string | undefined, bold: boolean, level: ColorLevelString, dim = false,
): string {
  if (!text || level === 'none') return text;
  const bg = bgColor ? getColorAnsiCode(bgColor, level, true) : '';
  const mod = (bold ? '\x1b[1m' : '') + (dim ? '\x1b[2m' : '');
  if (isGradientSpec(fgColor)) {
    const stops = parseGradientSpec(fgColor);
    if (stops) {
      const grad = applyGradientToText(text, stops, level);
      return bg || mod ? bg + mod + grad + '\x1b[0m' : grad;
    }
  }
  const fg = fgColor ? getColorAnsiCode(fgColor, level, false) : '';
  return fg || bg || mod ? fg + bg + mod + text + '\x1b[0m' : text;
}

export const applyParensDim = (text: string, level: ColorLevelString): string =>
  !text || level === 'none' || text.indexOf('(') === -1 ? text : text.replace(/\([^)]*\)/g, '\x1b[2m$&\x1b[22m');

export function restoreForegroundAfterRuns(text: string, fgColor: string | undefined, level: ColorLevelString): string {
  if (!text || level === 'none' || text.indexOf('\x1b[39m') === -1) return text;
  const fg = isGradientSpec(fgColor) ? '' : getColorAnsiCode(fgColor, level, false);
  return fg ? text.replaceAll('\x1b[39m', `\x1b[39m${fg}`) : text;
}

export const getPowerlineTheme = (name: string): PowerlineTheme | undefined => POWERLINE_THEMES[name];
export const getPowerlineThemeNames = (): string[] => Object.keys(POWERLINE_THEMES);
