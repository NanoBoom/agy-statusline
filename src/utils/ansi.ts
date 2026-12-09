import type { ColorLevelString } from '../types/Settings';
import { getGradientLut, getSegmenter, type Rgb } from './gradient';

const EXT_PICTO_RE = /\p{Extended_Pictographic}/u;
const graphemeWidthCache = new Map<string, number>();

const isEastAsianWide = (cp: number): boolean =>
  cp >= 0x1100 && (
    cp <= 0x115f || cp === 0x2329 || cp === 0x232a ||
    (cp >= 0x2e80 && cp <= 0x303e) || (cp >= 0x3040 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe10 && cp <= 0xfe19) || (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f1e6 && cp <= 0x1f1ff) || (cp >= 0x20000 && cp <= 0x3fffd)
  );

const isCombiner = (c: number): boolean =>
  c >= 0x0300 && (
    c <= 0x036f || c === 0x200d || (c >= 0xfe00 && c <= 0xfe0f) ||
    (c >= 0x1ab0 && c <= 0x1aff) || (c >= 0x1dc0 && c <= 0x1dff) || (c >= 0x20d0 && c <= 0x20ff)
  );

const isSimpleWidth1 = (c: number): boolean =>
  (c >= 0x00a0 && c <= 0x02ff && c !== 0x00ad) ||
  (c >= 0x2500 && c <= 0x259f) ||
  (c >= 0xe000 && c <= 0xf8ff) ||
  c === 0x2026 || c === 0x2212 || c === 0x2191 || c === 0x2193 || c === 0x2261 ||
  c === 0x2387 || c === 0x25cf || c === 0x25c6 || c === 0x2713 || c === 0x2717;

const isSimpleCjk = (c: number): boolean => c >= 0x4e00 && c <= 0x9fff;

function graphemeWidth(seg: string): number {
  if (seg.length === 1) {
    const c = seg.charCodeAt(0);
    if (c >= 0x20 && c <= 0x7e) return 1;
    if (c < 0x20 || (c >= 0x7f && c <= 0x9f)) return 0;
  }
  const cached = graphemeWidthCache.get(seg);
  if (cached !== undefined) return cached;
  let w: number;
  if (EXT_PICTO_RE.test(seg)) w = 2;
  else {
    const cp = seg.codePointAt(0)!;
    w = (cp < 0x20 || (cp >= 0x7f && cp <= 0x9f) || (cp >= 0x0300 && cp <= 0x036f) || (cp >= 0x200b && cp <= 0x200f) || cp === 0xfeff)
      ? 0 : isEastAsianWide(cp) ? 2 : 1;
  }
  if (graphemeWidthCache.size < 512) graphemeWidthCache.set(seg, w);
  return w;
}

function skipEscapeAt(text: string, idx: number): number {
  const len = text.length, next = text.charCodeAt(idx + 1);
  if (next === 0x5b) {
    let i = idx + 2;
    while (i < len) { const c = text.charCodeAt(i++); if (c >= 0x40 && c <= 0x7e) return i; }
    return len;
  }
  if (next === 0x5d) {
    let i = idx + 2;
    while (i < len) {
      const c = text.charCodeAt(i++);
      if (c === 0x07) return i;
      if (c === 0x1b && i < len && text.charCodeAt(i) === 0x5c) return i + 1;
    }
    return len;
  }
  return next >= 0x40 && next <= 0x5f ? idx + 2 : idx + 1;
}

export function getVisibleText(text: string): string {
  if (text.indexOf('\x1b') === -1) return text;
  let out = '', start = 0;
  const len = text.length;
  for (let i = 0; i < len; ) {
    if (text.charCodeAt(i) === 0x1b) {
      if (i > start) out += text.slice(start, i);
      i = skipEscapeAt(text, i);
      start = i;
    } else i++;
  }
  return start < len ? out + text.slice(start) : out;
}

// Outlined slow-path helpers keep Intl.Segmenter iterators out of V8 hot loops
function unicodeTailWidth(text: string, from: number): number {
  let w = 0;
  for (const { segment } of getSegmenter().segment(getVisibleText(text.slice(from)))) w += graphemeWidth(segment);
  return w;
}

function truncateUnicodeLen(slice: string, used: number, target: number): { chars: number; used: number; stop: boolean } {
  let chars = 0;
  for (const { segment } of getSegmenter().segment(slice)) {
    const w = graphemeWidth(segment);
    if (used + w > target) return { chars, used, stop: true };
    used += w;
    chars += segment.length;
  }
  return { chars, used, stop: false };
}

function gradientUnicodeRun(slice: string, col: number, scale: number, lut: string[]): { chunk: string; col: number } {
  let chunk = '';
  for (const { segment } of getSegmenter().segment(slice)) {
    const li = (col * scale + 0.5) | 0;
    chunk += lut[li > 255 ? 255 : li] + segment;
    col += graphemeWidth(segment);
  }
  return { chunk, col };
}

export function getVisibleWidth(text: string): number {
  const len = text.length;
  let w = 0;
  for (let i = 0; i < len; ) {
    const c = text.charCodeAt(i);
    if (c >= 0x20 && c <= 0x7e) { w++; i++; }
    else if (c === 0x1b) {
      if (text.charCodeAt(i + 1) === 0x5b) {
        i += 2;
        while (i < len) { const ch = text.charCodeAt(i++); if (ch >= 0x40 && ch <= 0x7e) break; }
      } else i = skipEscapeAt(text, i);
    } else if (c < 0x20 || (c >= 0x7f && c <= 0x9f)) i++;
    else if (isSimpleWidth1(c) && (i + 1 >= len || !isCombiner(text.charCodeAt(i + 1)))) { w++; i++; }
    else if (isSimpleCjk(c) && (i + 1 >= len || !isCombiner(text.charCodeAt(i + 1)))) { w += 2; i++; }
    else return w + unicodeTailWidth(text, i);
  }
  return w;
}

export const stripSgrCodes = (text: string): string =>
  text.indexOf('\x1b[') === -1 ? text : text.replace(/\x1b\[[0-9;]*m/g, '');

export function wrapOsc8Link(url: string, label: string): string {
  const safeUrl = sanitizeTerminalText(url).replace(/[\x07\x1b]/g, '');
  return `\x1b]8;;${safeUrl}\x07${label}\x1b]8;;\x07`;
}

/** Single-pass sanitize + visible width computation for hot widget rendering. */
export function sanitizeAndWidth(text: string): { text: string; width: number } {
  if (!text) return { text: '', width: 0 };
  const len = text.length;
  let w = 0;
  for (let i = 0; i < len; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0x20 && c <= 0x7e) { w++; continue; }
    if (isSimpleWidth1(c) && (i + 1 >= len || !isCombiner(text.charCodeAt(i + 1)))) { w++; continue; }
    if (isSimpleCjk(c) && (i + 1 >= len || !isCombiner(text.charCodeAt(i + 1)))) { w += 2; continue; }
    const san = sanitizeTerminalText(text);
    return { text: san, width: getVisibleWidth(san) };
  }
  return { text, width: w };
}

export function sanitizeTerminalText(text: string): string {
  if (!text) return '';
  const len = text.length;
  let i = 0, out = '', dirty = false, cleanStart = 0;
  while (i < len) {
    const c = text.charCodeAt(i);
    if (c >= 0x20 && c <= 0x7e) { i++; continue; }
    if (c > 0x9f && c !== 0x2028 && c !== 0x2029) { i++; continue; }
    if (c === 0x1b) {
      const next = text.charCodeAt(i + 1);
      if (next === 0x5b) {
        let j = i + 2;
        while (j < len) { const ch = text.charCodeAt(j++); if (ch >= 0x40 && ch <= 0x7e) break; }
        if (text.charCodeAt(j - 1) === 0x6d) { i = j; continue; }
        if (!dirty) { dirty = true; out = text.slice(0, i); } else if (i > cleanStart) out += text.slice(cleanStart, i);
        i = j; cleanStart = j; continue;
      }
      const end = skipEscapeAt(text, i);
      if (next === 0x5d && text.startsWith('\x1b]8;;', i)) { i = end; continue; }
      if (!dirty) { dirty = true; out = text.slice(0, i); } else if (i > cleanStart) out += text.slice(cleanStart, i);
      i = end; cleanStart = end; continue;
    }
    if (!dirty) { dirty = true; out = text.slice(0, i) + ' '; } else out += text.slice(cleanStart, i) + ' ';
    i++; cleanStart = i;
  }
  return !dirty ? text : cleanStart < len ? out + text.slice(cleanStart) : out;
}

export function truncateStyledText(
  text: string,
  maxWidth: number,
  options: { ellipsis?: boolean | string; knownWidth?: number } = {},
): string {
  if (maxWidth <= 0) return '';
  const curW = options.knownWidth ?? getVisibleWidth(text);
  if (curW <= maxWidth) return text;
  const ell = options.ellipsis === false ? '' : typeof options.ellipsis === 'string' ? options.ellipsis : '…';
  const ellW = ell === '…' ? 1 : ell ? getVisibleWidth(ell) : 0;
  if (ellW >= maxWidth) return '.'.repeat(maxWidth);

  const target = maxWidth - ellW, len = text.length;
  let used = 0, idx = 0, inOsc8 = false, osc8End = '\x07', activeSgr = false;

  while (idx < len) {
    const c = text.charCodeAt(idx);
    if (c === 0x1b) {
      const next = text.charCodeAt(idx + 1);
      if (next === 0x5b) {
        let j = idx + 2;
        while (j < len) { const ch = text.charCodeAt(j++); if (ch >= 0x40 && ch <= 0x7e) break; }
        if (text.charCodeAt(j - 1) === 0x6d) {
          const sl = j - idx;
          activeSgr = !((sl === 3 && text.charCodeAt(idx + 2) === 0x6d) || (sl === 4 && text.charCodeAt(idx + 2) === 0x30));
        }
        idx = j; continue;
      }
      const end = skipEscapeAt(text, idx);
      if (next === 0x5d && text.startsWith('\x1b]8;;', idx)) {
        const sl = end - idx;
        if ((sl === 6 && text.charCodeAt(end - 1) === 0x07) || (sl === 7 && text.charCodeAt(end - 1) === 0x5c)) {
          inOsc8 = false;
        } else {
          inOsc8 = true;
          osc8End = text.charCodeAt(end - 1) === 0x5c ? '\x1b\\' : '\x07';
        }
      }
      idx = end; continue;
    }
    if (used >= target) break;

    if ((c >= 0x20 && c <= 0x7e) || (isSimpleWidth1(c) && (idx + 1 >= len || !isCombiner(text.charCodeAt(idx + 1))))) {
      used++; idx++;
      while (idx < len && used < target) {
        const ch = text.charCodeAt(idx);
        if ((ch >= 0x20 && ch <= 0x7e) || (isSimpleWidth1(ch) && (idx + 1 >= len || !isCombiner(text.charCodeAt(idx + 1))))) {
          used++; idx++;
        } else break;
      }
      continue;
    }
    if (isSimpleCjk(c) && (idx + 1 >= len || !isCombiner(text.charCodeAt(idx + 1)))) {
      if (used + 2 > target) break;
      idx++; used += 2; continue;
    }

    let runEnd = idx + 1;
    while (runEnd < len) {
      const ch = text.charCodeAt(runEnd);
      if (ch === 0x1b || (ch >= 0x20 && ch <= 0x7e) || isSimpleWidth1(ch) || isSimpleCjk(ch)) break;
      runEnd++;
    }
    const r = truncateUnicodeLen(text.slice(idx, runEnd), used, target);
    idx += r.chars; used = r.used;
    if (r.stop) break;
  }
  const suffix = (inOsc8 ? `\x1b]8;;${osc8End}` : '') + (activeSgr ? '\x1b[0m' : '') + ell;
  return text.slice(0, idx) + suffix;
}

export function applyLineGradient(line: string, stops: Rgb[], colorLevel: ColorLevelString, knownWidth?: number): string {
  const totalWidth = knownWidth ?? getVisibleWidth(line);
  if (stops.length < 2 || colorLevel === 'none' || colorLevel === 'ansi16' || totalWidth <= 1) return line;
  const scale = 255 / (totalWidth - 1), lut = getGradientLut(stops, colorLevel === 'ansi256'), len = line.length;
  let out = '', col = 0, idx = 0;

  while (idx < len) {
    const c = line.charCodeAt(idx);
    if (c === 0x1b) { const next = skipEscapeAt(line, idx); out += line.slice(idx, next); idx = next; continue; }
    if ((c >= 0x20 && c <= 0x7e) || (isSimpleWidth1(c) && (idx + 1 >= len || !isCombiner(line.charCodeAt(idx + 1))))) {
      out += lut[(col * scale + 0.5) | 0] + line[idx++]; col++; continue;
    }
    if (isSimpleCjk(c) && (idx + 1 >= len || !isCombiner(line.charCodeAt(idx + 1)))) {
      out += lut[(col * scale + 0.5) | 0] + line[idx++]; col += 2; continue;
    }
    let runEnd = idx + 1;
    while (runEnd < len) {
      const ch = line.charCodeAt(runEnd);
      if (ch === 0x1b || (ch >= 0x20 && ch <= 0x7e) || isSimpleWidth1(ch) || isSimpleCjk(ch)) break;
      runEnd++;
    }
    const r = gradientUnicodeRun(line.slice(idx, runEnd), col, scale, lut);
    out += r.chunk; col = r.col;
    idx = runEnd;
  }
  return out + '\x1b[39m';
}
