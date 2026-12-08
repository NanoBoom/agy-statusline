export interface Rgb {
  r: number;
  g: number;
  b: number;
}

interface Oklab {
  L: number;
  a: number;
  b: number;
}

const GRADIENT_PREFIX = 'gradient:';
const HEX_PATTERN = /^[0-9A-Fa-f]{6}$/;

export const GRADIENT_PRESETS: Record<string, string[]> = {
  atlas: ['#feac5e', '#c779d0', '#4bc0c8'],
  cristal: ['#bdfff3', '#4ac29a'],
  teen: ['#77a1d3', '#79cbca', '#e684ae'],
  mind: ['#473b7b', '#3584a7', '#30d2be'],
  morning: ['#ff5f6d', '#ffc371'],
  vice: ['#5ee7df', '#b490ca'],
  passion: ['#f43b47', '#453a94'],
  fruit: ['#ff4e50', '#f9d423'],
  instagram: ['#833ab4', '#fd1d1d', '#fcb045'],
  retro: ['#3f51b1', '#5a55ae', '#7b5fac', '#8f6aae', '#a86aa4', '#cc6b8e', '#f18271', '#f3a469', '#f7c978'],
  summer: ['#fdbb2d', '#22c1c3'],
  rainbow: ['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#ff0000'],
  pastel: ['#aee9d8', '#cdeeb0', '#f6f0a8', '#f7c8a8', '#f3aecb', '#c3b6f0', '#aee9d8'],
};

export const GRADIENT_PRESET_NAMES: string[] = Object.keys(GRADIENT_PRESETS);

export function isGradientSpec(value: string | undefined): boolean {
  return value?.startsWith(GRADIENT_PREFIX) ?? false;
}

function hexToRgb(hex: string): Rgb | null {
  if (!HEX_PATTERN.test(hex)) return null;
  return {
    r: Number.parseInt(hex.slice(0, 2), 16),
    g: Number.parseInt(hex.slice(2, 4), 16),
    b: Number.parseInt(hex.slice(4, 6), 16),
  };
}

function resolveStopToRgb(stop: string): Rgb | null {
  if (stop.startsWith('hex:')) return hexToRgb(stop.slice(4));
  if (stop.startsWith('#')) return hexToRgb(stop.slice(1));
  return hexToRgb(stop);
}

export function parseGradientSpec(value: string | undefined): Rgb[] | null {
  if (!value?.startsWith(GRADIENT_PREFIX)) return null;
  const body = value.slice(GRADIENT_PREFIX.length).trim();
  if (!body) return null;

  const preset = GRADIENT_PRESETS[body.toLowerCase()];
  const rawStops = preset ?? body.split(body.includes(',') ? ',' : '-');

  const stops = rawStops
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map(resolveStopToRgb)
    .filter((rgb): rgb is Rgb => rgb !== null);

  return stops.length >= 2 ? stops : null;
}

function srgbToLinear(channel: number): number {
  const n = channel / 255;
  return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(channel: number): number {
  const v = channel <= 0.0031308 ? 12.92 * channel : 1.055 * (channel ** (1 / 2.4)) - 0.055;
  return Math.round(Math.min(1, Math.max(0, v)) * 255);
}

function rgbToOklab(rgb: Rgb): Oklab {
  const lr = srgbToLinear(rgb.r);
  const lg = srgbToLinear(rgb.g);
  const lb = srgbToLinear(rgb.b);

  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);

  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

function oklabToRgb(lab: Oklab): Rgb {
  const l = (lab.L + 0.3963377774 * lab.a + 0.2158037573 * lab.b) ** 3;
  const m = (lab.L - 0.1055613458 * lab.a - 0.0638541728 * lab.b) ** 3;
  const s = (lab.L - 0.0894841775 * lab.a - 1.291485548 * lab.b) ** 3;

  return {
    r: linearToSrgb(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  };
}

export function interpolateOklab(stops: Rgb[], t: number): Rgb {
  if (stops.length === 0) return { r: 255, g: 255, b: 255 };
  if (stops.length === 1) return stops[0];
  const clamped = Math.min(1, Math.max(0, t));
  const scaled = clamped * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const localT = scaled - idx;
  const a = rgbToOklab(stops[idx]);
  const b = rgbToOklab(stops[idx + 1]);
  return oklabToRgb({
    L: a.L + (b.L - a.L) * localT,
    a: a.a + (b.a - a.a) * localT,
    b: a.b + (b.b - a.b) * localT,
  });
}

export function rgbToAnsi256(rgb: Rgb): number {
  if (rgb.r === rgb.g && rgb.g === rgb.b) {
    if (rgb.r < 8) return 16;
    if (rgb.r > 248) return 231;
    return Math.round(((rgb.r - 8) / 247) * 24) + 232;
  }
  const r6 = Math.round((rgb.r / 255) * 5);
  const g6 = Math.round((rgb.g / 255) * 5);
  const b6 = Math.round((rgb.b / 255) * 5);
  return 16 + 36 * r6 + 6 * g6 + b6;
}

export function gradientCodeAt(
  stops: Rgb[],
  t: number,
  colorLevel: 'none' | 'ansi16' | 'ansi256' | 'truecolor',
): string {
  if (colorLevel === 'none' || colorLevel === 'ansi16' || stops.length === 0) return '';
  const rgb = interpolateOklab(stops, t);
  if (colorLevel === 'ansi256') {
    return `\x1b[38;5;${rgbToAnsi256(rgb)}m`;
  }
  return `\x1b[38;2;${rgb.r};${rgb.g};${rgb.b}m`;
}

const segmenter = new Intl.Segmenter();

export function applyGradientToText(
  text: string,
  stops: Rgb[],
  colorLevel: 'none' | 'ansi16' | 'ansi256' | 'truecolor',
): string {
  if (!text || stops.length < 2 || colorLevel === 'none' || colorLevel === 'ansi16') {
    return text;
  }
  const clusters = [...segmenter.segment(text)].map((s) => s.segment);
  if (clusters.length <= 1) {
    const code = gradientCodeAt(stops, 0, colorLevel);
    return code ? `${code}${text}\x1b[39m` : text;
  }
  let out = '';
  for (let i = 0; i < clusters.length; i++) {
    out += gradientCodeAt(stops, i / (clusters.length - 1), colorLevel) + clusters[i];
  }
  return `${out}\x1b[39m`;
}
