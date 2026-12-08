import { stripVTControlCharacters } from 'node:util';
import stringWidth from 'string-width';

const segmenter = new Intl.Segmenter();

// Matches SGR (\x1b[...m), OSC 8 hyperlinks (\x1b]8;;...\x07 or \x1b]8;;...\x1b\\), or other CSI/OSC
const ANSI_TOKEN_RE = /(\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\]8;;[^\x07\x1b]*(?:\x07|\x1b\\))/g;

export function getVisibleText(text: string): string {
  return stripVTControlCharacters(text);
}

export function getVisibleWidth(text: string): number {
  return stringWidth(getVisibleText(text));
}

export function stripSgrCodes(text: string): string {
  return text.replace(/\x1b\[[0-9;]*m/g, '');
}

export function wrapOsc8Link(url: string, label: string): string {
  const safeUrl = sanitizeTerminalText(url).replace(/[\x07\x1b]/g, '');
  return `\x1b]8;;${safeUrl}\x07${label}\x1b]8;;\x07`;
}

/**
 * Strips dangerous control characters and non-SGR / non-OSC8 escape sequences
 * so untrusted fields (branch names, titles, custom commands) cannot spoof or corrupt the terminal.
 */
export function sanitizeTerminalText(text: string): string {
  if (!text) return '';
  let out = '';
  let lastIndex = 0;

  for (const match of text.matchAll(ANSI_TOKEN_RE)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      out += cleanPlainRun(text.slice(lastIndex, idx));
    }
    const seq = match[0];
    // Allow SGR sequences (...m) and OSC 8 hyperlink sequences
    if ((seq.startsWith('\x1b[') && seq.endsWith('m')) || seq.startsWith('\x1b]8;;')) {
      out += seq;
    }
    lastIndex = idx + seq.length;
  }

  if (lastIndex < text.length) {
    out += cleanPlainRun(text.slice(lastIndex));
  }
  return out;
}

function cleanPlainRun(run: string): string {
  // Strip any stray ESC/CSI/OSC remnants first, then replace control chars with space
  return stripVTControlCharacters(run).replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g, ' ');
}

function parseEscapeAt(text: string, index: number): { sequence: string; nextIndex: number } | null {
  if (text[index] !== '\x1b') return null;

  if (text[index + 1] === '[') {
    let i = index + 2;
    while (i < text.length) {
      const code = text.charCodeAt(i);
      if (code >= 0x40 && code <= 0x7e) {
        return { sequence: text.slice(index, i + 1), nextIndex: i + 1 };
      }
      i++;
    }
    return { sequence: text.slice(index), nextIndex: text.length };
  }

  if (text[index + 1] === ']') {
    let i = index + 2;
    while (i < text.length) {
      if (text[i] === '\x07') {
        return { sequence: text.slice(index, i + 1), nextIndex: i + 1 };
      }
      if (text[i] === '\x1b' && text[i + 1] === '\\') {
        return { sequence: text.slice(index, i + 2), nextIndex: i + 2 };
      }
      i++;
    }
    return { sequence: text.slice(index), nextIndex: text.length };
  }

  return null;
}

/**
 * Truncates styled terminal text to `maxWidth` display columns without splitting
 * grapheme clusters (CJK, ZWJ emoji) and while properly closing open OSC-8 links and SGR styles.
 */
export function truncateStyledText(
  text: string,
  maxWidth: number,
  options: { ellipsis?: boolean | string } = {},
): string {
  if (maxWidth <= 0) return '';
  if (getVisibleWidth(text) <= maxWidth) return text;

  const ellipsisStr =
    options.ellipsis === false ? '' : typeof options.ellipsis === 'string' ? options.ellipsis : '…';
  const ellipsisWidth = ellipsisStr ? stringWidth(ellipsisStr) : 0;

  if (ellipsisWidth >= maxWidth) {
    return '.'.repeat(maxWidth);
  }

  const targetWidth = maxWidth - ellipsisWidth;
  const visible = getVisibleText(text);
  const clusters = [...segmenter.segment(visible)].map((s) => s.segment);

  let usedWidth = 0;
  let visibleCharsToKeep = 0;
  for (const cluster of clusters) {
    const w = stringWidth(cluster);
    if (usedWidth + w > targetWidth) break;
    usedWidth += w;
    visibleCharsToKeep += cluster.length;
  }

  let output = '';
  let keptVisible = 0;
  let idx = 0;
  let inOsc8 = false;
  let osc8Terminator = '\x07';
  let hasActiveSgr = false;

  while (idx < text.length) {
    const esc = parseEscapeAt(text, idx);
    if (esc) {
      output += esc.sequence;
      if (esc.sequence.startsWith('\x1b]8;;')) {
        if (esc.sequence === '\x1b]8;;\x07' || esc.sequence === '\x1b]8;;\x1b\\') {
          inOsc8 = false;
        } else {
          inOsc8 = true;
          osc8Terminator = esc.sequence.endsWith('\x1b\\') ? '\x1b\\' : '\x07';
        }
      } else if (esc.sequence === '\x1b[0m' || esc.sequence === '\x1b[m') {
        hasActiveSgr = false;
      } else if (esc.sequence.startsWith('\x1b[') && esc.sequence.endsWith('m')) {
        hasActiveSgr = true;
      }
      idx = esc.nextIndex;
      continue;
    }

    if (keptVisible >= visibleCharsToKeep) break;

    const cp = text.codePointAt(idx);
    if (cp === undefined) break;
    const ch = String.fromCodePoint(cp);
    output += ch;
    keptVisible += ch.length;
    idx += ch.length;
  }

  if (inOsc8) {
    output += `\x1b]8;;${osc8Terminator}`;
  }
  if (hasActiveSgr) {
    output += '\x1b[0m';
  }

  return output + ellipsisStr;
}

export function applyLineGradient(
  line: string,
  stops: { r: number; g: number; b: number }[],
  colorLevel: 'none' | 'ansi16' | 'ansi256' | 'truecolor',
): string {
  const totalWidth = getVisibleWidth(line);
  if (stops.length < 2 || colorLevel === 'none' || colorLevel === 'ansi16' || totalWidth <= 1) {
    return line;
  }

  const denominator = totalWidth - 1;
  let output = '';
  let column = 0;
  let idx = 0;

  while (idx < line.length) {
    const esc = parseEscapeAt(line, idx);
    if (esc) {
      output += esc.sequence;
      idx = esc.nextIndex;
      continue;
    }

    // Consume until next escape sequence and segment grapheme clusters cleanly
    let plainEnd = idx + 1;
    while (plainEnd < line.length && line[plainEnd] !== '\x1b') {
      plainEnd++;
    }
    const plainChunk = line.slice(idx, plainEnd);
    for (const { segment } of segmenter.segment(plainChunk)) {
      const t = Math.min(1, column / denominator);
      const code = gradientCodeFromStops(stops, t, colorLevel);
      output += code + segment;
      column += stringWidth(segment);
    }
    idx = plainEnd;
  }

  return `${output}\x1b[39m`;
}

import { gradientCodeAt as gradientCodeFromStops } from './gradient';
