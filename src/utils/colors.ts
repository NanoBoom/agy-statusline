import {
  applyGradientToText,
  isGradientSpec,
  parseGradientSpec,
  rgbToAnsi256,
  type Rgb,
} from './gradient';
import { POWERLINE_THEMES, type PowerlineTheme } from './themes';

export interface ColorEntry {
  name: string;
  displayName: string;
  isBackground: boolean;
  ansi16Code: number;
  ansi256Code: number;
  hex: string;
}

export const COLOR_MAP: ColorEntry[] = [
  // Regular foreground colors
  { name: 'black', displayName: 'Black', isBackground: false, ansi16Code: 30, ansi256Code: 16, hex: '#000000' },
  { name: 'red', displayName: 'Red', isBackground: false, ansi16Code: 31, ansi256Code: 160, hex: '#cc0000' },
  { name: 'green', displayName: 'Green', isBackground: false, ansi16Code: 32, ansi256Code: 70, hex: '#4e9a06' },
  { name: 'yellow', displayName: 'Yellow', isBackground: false, ansi16Code: 33, ansi256Code: 178, hex: '#c4a000' },
  { name: 'blue', displayName: 'Blue', isBackground: false, ansi16Code: 34, ansi256Code: 26, hex: '#3465a4' },
  { name: 'magenta', displayName: 'Magenta', isBackground: false, ansi16Code: 35, ansi256Code: 96, hex: '#75507b' },
  { name: 'cyan', displayName: 'Cyan', isBackground: false, ansi16Code: 36, ansi256Code: 30, hex: '#06989a' },
  { name: 'white', displayName: 'White', isBackground: false, ansi16Code: 37, ansi256Code: 188, hex: '#d3d7cf' },

  // Bright foreground colors
  { name: 'brightBlack', displayName: 'Bright Black', isBackground: false, ansi16Code: 90, ansi256Code: 59, hex: '#555753' },
  { name: 'brightRed', displayName: 'Bright Red', isBackground: false, ansi16Code: 91, ansi256Code: 203, hex: '#ef2929' },
  { name: 'brightGreen', displayName: 'Bright Green', isBackground: false, ansi16Code: 92, ansi256Code: 155, hex: '#8ae234' },
  { name: 'brightYellow', displayName: 'Bright Yellow', isBackground: false, ansi16Code: 93, ansi256Code: 227, hex: '#fce94f' },
  { name: 'brightBlue', displayName: 'Bright Blue', isBackground: false, ansi16Code: 94, ansi256Code: 111, hex: '#729fcf' },
  { name: 'brightMagenta', displayName: 'Bright Magenta', isBackground: false, ansi16Code: 95, ansi256Code: 140, hex: '#ad7fa8' },
  { name: 'brightCyan', displayName: 'Bright Cyan', isBackground: false, ansi16Code: 96, ansi256Code: 80, hex: '#34e2e2' },
  { name: 'brightWhite', displayName: 'Bright White', isBackground: false, ansi16Code: 97, ansi256Code: 231, hex: '#eeeeec' },

  // Regular background colors
  { name: 'bgBlack', displayName: 'Black', isBackground: true, ansi16Code: 40, ansi256Code: 16, hex: '#000000' },
  { name: 'bgRed', displayName: 'Red', isBackground: true, ansi16Code: 41, ansi256Code: 160, hex: '#cc0000' },
  { name: 'bgGreen', displayName: 'Green', isBackground: true, ansi16Code: 42, ansi256Code: 70, hex: '#4e9a06' },
  { name: 'bgYellow', displayName: 'Yellow', isBackground: true, ansi16Code: 43, ansi256Code: 178, hex: '#c4a000' },
  { name: 'bgBlue', displayName: 'Blue', isBackground: true, ansi16Code: 44, ansi256Code: 26, hex: '#3465a4' },
  { name: 'bgMagenta', displayName: 'Magenta', isBackground: true, ansi16Code: 45, ansi256Code: 96, hex: '#75507b' },
  { name: 'bgCyan', displayName: 'Cyan', isBackground: true, ansi16Code: 46, ansi256Code: 30, hex: '#06989a' },
  { name: 'bgWhite', displayName: 'White', isBackground: true, ansi16Code: 47, ansi256Code: 188, hex: '#d3d7cf' },

  // Bright background colors
  { name: 'bgBrightBlack', displayName: 'Bright Black', isBackground: true, ansi16Code: 100, ansi256Code: 59, hex: '#555753' },
  { name: 'bgBrightRed', displayName: 'Bright Red', isBackground: true, ansi16Code: 101, ansi256Code: 203, hex: '#ef2929' },
  { name: 'bgBrightGreen', displayName: 'Bright Green', isBackground: true, ansi16Code: 102, ansi256Code: 155, hex: '#8ae234' },
  { name: 'bgBrightYellow', displayName: 'Bright Yellow', isBackground: true, ansi16Code: 103, ansi256Code: 227, hex: '#fce94f' },
  { name: 'bgBrightBlue', displayName: 'Bright Blue', isBackground: true, ansi16Code: 104, ansi256Code: 111, hex: '#729fcf' },
  { name: 'bgBrightMagenta', displayName: 'Bright Magenta', isBackground: true, ansi16Code: 105, ansi256Code: 140, hex: '#ad7fa8' },
  { name: 'bgBrightCyan', displayName: 'Bright Cyan', isBackground: true, ansi16Code: 106, ansi256Code: 80, hex: '#34e2e2' },
  { name: 'bgBrightWhite', displayName: 'Bright White', isBackground: true, ansi16Code: 107, ansi256Code: 231, hex: '#eeeeec' },
];

const colorByName = new Map(COLOR_MAP.map((c) => [c.name, c]));

function parseHexRgb(hex: string): Rgb | null {
  const cleanHex = /^(?:hex:|#)([0-9a-fA-F]{6})$/.exec(hex)?.[1];
  if (!cleanHex) return null;
  return {
    r: Number.parseInt(cleanHex.slice(0, 2), 16),
    g: Number.parseInt(cleanHex.slice(2, 4), 16),
    b: Number.parseInt(cleanHex.slice(4, 6), 16),
  };
}

export function isValidColorSpec(color: string | undefined): boolean {
  if (!color || color === 'none') return false;
  if (colorByName.has(color)) return true;
  if (/^ansi256:\d{1,3}$/.test(color) && Number(color.slice(8)) <= 255) return true;
  if (/^(?:hex:|#)[0-9a-fA-F]{6}$/.test(color)) return true;
  if (parseGradientSpec(color) !== null) return true;
  return false;
}

export function getColorAnsiCode(
  color: string | undefined,
  colorLevel: 'none' | 'ansi16' | 'ansi256' | 'truecolor',
  isBackground = false,
): string {
  if (!color || color === 'none' || colorLevel === 'none') return '';

  const mapped = colorByName.get(color);
  if (mapped) {
    if (colorLevel === 'ansi16') {
      const base = mapped.ansi16Code;
      const adjusted = isBackground && !mapped.isBackground ? base + 10 : !isBackground && mapped.isBackground ? base - 10 : base;
      return `\x1b[${adjusted}m`;
    }
    if (colorLevel === 'ansi256') {
      return `\x1b[${isBackground ? 48 : 38};5;${mapped.ansi256Code}m`;
    }
    const rgb = parseHexRgb(mapped.hex);
    if (!rgb) return '';
    return `\x1b[${isBackground ? 48 : 38};2;${rgb.r};${rgb.g};${rgb.b}m`;
  }

  if (/^ansi256:\d{1,3}$/.test(color)) {
    const code = Number(color.slice(8));
    if (code >= 0 && code <= 255) {
      return `\x1b[${isBackground ? 48 : 38};5;${code}m`;
    }
  }

  const rgb = parseHexRgb(color);
  if (rgb) {
    if (colorLevel === 'ansi256') {
      return `\x1b[${isBackground ? 48 : 38};5;${rgbToAnsi256(rgb)}m`;
    }
    if (colorLevel === 'ansi16') {
      // Fallback to nearest basic ansi16 for truecolor hex when terminal is ansi16
      const bright = (rgb.r + rgb.g + rgb.b) / 3 > 128;
      return `\x1b[${isBackground ? (bright ? 107 : 40) : (bright ? 97 : 30)}m`;
    }
    return `\x1b[${isBackground ? 48 : 38};2;${rgb.r};${rgb.g};${rgb.b}m`;
  }

  return '';
}

export function bgToFg(bgColor: string | undefined): string | undefined {
  if (!bgColor) return undefined;
  if (bgColor.startsWith('bg') && bgColor.length > 2) {
    return bgColor[2].toLowerCase() + bgColor.slice(3);
  }
  return bgColor;
}

export function fgToBg(fgColor: string | undefined): string | undefined {
  if (!fgColor) return undefined;
  if (fgColor.startsWith('bg')) return fgColor;
  if (colorByName.has(fgColor)) {
    return 'bg' + fgColor[0].toUpperCase() + fgColor.slice(1);
  }
  return fgColor;
}

export function getColorDisplayName(color: string | undefined): string {
  if (!color || color === 'none') return 'default';
  const entry = colorByName.get(color);
  if (entry) return entry.displayName;
  if (color.startsWith('gradient:')) return color;
  if (color.startsWith('hex:')) return '#' + color.slice(4).toUpperCase();
  return color;
}

export function applyColors(
  text: string,
  fgColor: string | undefined,
  bgColor: string | undefined,
  bold: boolean,
  colorLevel: 'none' | 'ansi16' | 'ansi256' | 'truecolor',
  dim = false,
): string {
  if (!text) return text;
  if (colorLevel === 'none') return text;

  const bgCode = getColorAnsiCode(bgColor, colorLevel, true);
  const boldCode = bold ? '\x1b[1m' : '';
  const dimCode = dim ? '\x1b[2m' : '';

  if (isGradientSpec(fgColor)) {
    const stops = parseGradientSpec(fgColor);
    if (stops) {
      const gradientText = applyGradientToText(text, stops, colorLevel);
      if (bgCode || boldCode || dimCode) {
        return `${bgCode}${boldCode}${dimCode}${gradientText}\x1b[0m`;
      }
      return gradientText;
    }
  }

  const fgCode = getColorAnsiCode(fgColor, colorLevel, false);
  const prefix = `${fgCode}${bgCode}${boldCode}${dimCode}`;
  if (!prefix) return text;
  return `${prefix}${text}\x1b[0m`;
}

// Dims only parenthesized suffixes such as `(high)` or `(24%)` while preserving surrounding style
export function applyParensDim(
  text: string,
  colorLevel: 'none' | 'ansi16' | 'ansi256' | 'truecolor',
): string {
  if (!text || colorLevel === 'none') return text;
  return text.replace(/\([^)]*\)/g, (match) => `\x1b[2m${match}\x1b[22m`);
}

// Re-injects the active foreground code after `\x1b[39m` resets inside widgets that color only some runs
export function restoreForegroundAfterRuns(
  text: string,
  fgColor: string | undefined,
  colorLevel: 'none' | 'ansi16' | 'ansi256' | 'truecolor',
): string {
  if (!text || colorLevel === 'none') return text;
  const fgCode = isGradientSpec(fgColor) ? '' : getColorAnsiCode(fgColor, colorLevel, false);
  if (!fgCode) return text;
  return text.replaceAll('\x1b[39m', `\x1b[39m${fgCode}`);
}

export function getPowerlineTheme(themeName: string): PowerlineTheme | undefined {
  return POWERLINE_THEMES[themeName];
}

export function getPowerlineThemeNames(): string[] {
  return Object.keys(POWERLINE_THEMES);
}

export function getBackgroundColorsForPowerline(
  themeName: string | undefined,
  colorLevel: 0 | 1 | 2 | 3,
): { fg: string[]; bg: string[] } | undefined {
  if (!themeName || themeName === 'custom') return undefined;
  const theme = POWERLINE_THEMES[themeName];
  if (!theme) return undefined;
  const key = colorLevel === 1 ? 1 : colorLevel === 2 ? 2 : 3;
  return theme[key];
}
