import type { ColorLevelString } from '../types/Settings';

export interface Rgb { r: number; g: number; b: number }

const PREFIX = 'gradient:';
const HEX_RE = /^[0-9A-Fa-f]{6}$/;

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
export const GRADIENT_PRESET_NAMES = Object.keys(GRADIENT_PRESETS);

const LIN_MAX = 4095;
let srgbToLin: Float64Array | null = null;
let linToSrgb: Uint8Array | null = null;

function ensureLuts(): [Float64Array, Uint8Array] {
  if (!srgbToLin) {
    srgbToLin = new Float64Array(256);
    for (let i = 0; i < 256; i++) {
      const n = i / 255;
      srgbToLin[i] = n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
    }
    linToSrgb = new Uint8Array(LIN_MAX + 1);
    for (let i = 0; i <= LIN_MAX; i++) {
      const c = i / LIN_MAX;
      linToSrgb[i] = Math.round(Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * (c ** (1 / 2.4)) - 0.055)) * 255);
    }
  }
  return [srgbToLin, linToSrgb!];
}

export const isGradientSpec = (value: string | undefined): boolean => value !== undefined && value.startsWith(PREFIX);

export function rgbToAnsi256(r: number, g: number, b: number): number {
  if (r === g && g === b) return r < 8 ? 16 : r > 248 ? 231 : Math.round(((r - 8) / 247) * 24) + 232;
  return 16 + 36 * Math.round((r / 255) * 5) + 6 * Math.round((g / 255) * 5) + Math.round((b / 255) * 5);
}

const parsedCache = new Map<string, Rgb[] | null>();
const lutCache = new WeakMap<Rgb[], { tc?: string[]; a256?: string[] }>();

/** Precomputes a 256-step ANSI escape table in Oklab space for O(1) per-character gradient rendering. */
export function getGradientLut(stops: Rgb[], is256: boolean): string[] {
  let entry = lutCache.get(stops);
  if (!entry) { entry = {}; lutCache.set(stops, entry); }
  const existing = is256 ? entry.a256 : entry.tc;
  if (existing) return existing;

  const [toLin, toSrgb] = ensureLuts();
  const count = stops.length;
  const lab = new Float64Array(count * 3);
  for (let i = 0; i < count; i++) {
    const lr = toLin[stops[i].r & 255], lg = toLin[stops[i].g & 255], lb = toLin[stops[i].b & 255];
    const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
    const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
    const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
    const o = i * 3;
    lab[o] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    lab[o + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    lab[o + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  }

  const lb = (c: number) => (c <= 0 ? 0 : c >= 1 ? 255 : toSrgb[(c * LIN_MAX + 0.5) | 0]);
  const lut: string[] = new Array(256);
  for (let i = 0; i < 256; i++) {
    const scaled = (i / 255) * (count - 1);
    const idx = scaled >= count - 1 ? count - 2 : scaled | 0;
    const lt = scaled - idx, o = idx * 3;
    const L = lab[o] + (lab[o + 3] - lab[o]) * lt;
    const a = lab[o + 1] + (lab[o + 4] - lab[o + 1]) * lt;
    const b = lab[o + 2] + (lab[o + 5] - lab[o + 2]) * lt;
    const l = L + 0.3963377774 * a + 0.2158037573 * b;
    const m = L - 0.1055613458 * a - 0.0638541728 * b;
    const s = L - 0.0894841775 * a - 1.291485548 * b;
    const l3 = l * l * l, m3 = m * m * m, s3 = s * s * s;
    const r = lb(4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3);
    const g = lb(-1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3);
    const bv = lb(-0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3);
    lut[i] = is256 ? `\x1b[38;5;${rgbToAnsi256(r, g, bv)}m` : `\x1b[38;2;${r};${g};${bv}m`;
  }
  if (is256) entry.a256 = lut; else entry.tc = lut;
  return lut;
}

export function parseGradientSpec(value: string | undefined): Rgb[] | null {
  if (!value || !value.startsWith(PREFIX)) return null;
  const cached = parsedCache.get(value);
  if (cached !== undefined) return cached;
  const body = value.slice(PREFIX.length).trim();
  if (!body) return null;
  const raw = GRADIENT_PRESETS[body.toLowerCase()] ?? body.split(body.includes(',') ? ',' : '-');
  const stops: Rgb[] = [];
  for (let i = 0; i < raw.length; i++) {
    const s = raw[i].trim();
    const hex = s.startsWith('hex:') ? s.slice(4) : s.startsWith('#') ? s.slice(1) : s;
    if (HEX_RE.test(hex)) {
      const n = Number.parseInt(hex, 16);
      stops.push({ r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 });
    }
  }
  const result = stops.length >= 2 ? stops : null;
  if (parsedCache.size < 128) parsedCache.set(value, result);
  return result;
}

let lazySegmenter: Intl.Segmenter | null = null;
export const getSegmenter = (): Intl.Segmenter => (lazySegmenter ??= new Intl.Segmenter());

function applyGradientUnicode(text: string, lut: string[]): string {
  const clusters: string[] = [];
  for (const seg of getSegmenter().segment(text)) clusters.push(seg.segment);
  if (clusters.length <= 1) return lut[0] + text + '\x1b[39m';
  const scale = 255 / (clusters.length - 1);
  let out = '';
  for (let i = 0; i < clusters.length; i++) out += lut[(i * scale + 0.5) | 0] + clusters[i];
  return out + '\x1b[39m';
}

export function applyGradientToText(text: string, stops: Rgb[], colorLevel: ColorLevelString): string {
  if (!text || stops.length < 2 || colorLevel === 'none' || colorLevel === 'ansi16') return text;
  const len = text.length, lut = getGradientLut(stops, colorLevel === 'ansi256');
  for (let i = 0; i < len; i++) if (text.charCodeAt(i) >= 0x80) return applyGradientUnicode(text, lut);
  if (len === 1) return lut[0] + text + '\x1b[39m';
  const scale = 255 / (len - 1);
  let out = '';
  for (let i = 0; i < len; i++) out += lut[(i * scale + 0.5) | 0] + text[i];
  return out + '\x1b[39m';
}
