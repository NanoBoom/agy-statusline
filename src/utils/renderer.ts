import {
  getColorLevelString,
  type ColorLevel,
  type ColorLevelString,
  type DefaultPaddingSide,
  type Settings,
  type WidgetItem,
} from '../types/Settings';
import type { RenderContext } from '../types/RenderContext';
import { getWidget } from '../widgets/registry';
import { applyLineGradient, getVisibleWidth, sanitizeAndWidth, sanitizeTerminalText, stripSgrCodes, truncateStyledText } from './ansi';
import { applyColors, applyParensDim, bgToFg, getPowerlineTheme, restoreForegroundAfterRuns } from './colors';
import { isGradientSpec, parseGradientSpec } from './gradient';

export interface PreRenderedWidget {
  item: WidgetItem;
  content: string | null;
  defaultColor: string;
  preservesColors?: boolean;
  colorsRuns?: boolean;
  width?: number;
}

const hasOver = (v: string | undefined): boolean => Boolean(v && v !== 'none');
const padSides = (pad: string, side: DefaultPaddingSide | undefined): [string, string] =>
  !pad ? ['', ''] : side === 'left' ? [pad, ''] : side === 'right' ? ['', pad] : [pad, pad];

export const buildConfigWarningBadge = (colorLevel: ColorLevel): string =>
  applyColors('⚠ invalid config', 'red', undefined, true, getColorLevelString(colorLevel));

export function preRenderAllWidgets(lines: WidgetItem[][], settings: Settings, context: RenderContext): PreRenderedWidget[][] {
  const out: PreRenderedWidget[][] = new Array(lines.length);
  for (let r = 0; r < lines.length; r++) {
    const line = lines[r], row: PreRenderedWidget[] = new Array(line.length);
    for (let c = 0; c < line.length; c++) {
      const item = line[c];
      if (item.type === 'separator' || item.type === 'flex-separator') {
        row[c] = { item, content: null, defaultColor: 'brightBlack' };
        continue;
      }
      const w = getWidget(item.type);
      if (!w) { row[c] = { item, content: null, defaultColor: 'white' }; continue; }
      const raw = w.render(item, context, settings);
      if (!raw) { row[c] = { item, content: null, defaultColor: w.getDefaultColor() }; continue; }
      let { text: san, width } = sanitizeAndWidth(raw);
      if (item.maxWidth && item.maxWidth > 0 && width > item.maxWidth) {
        san = truncateStyledText(san, item.maxWidth, { ellipsis: true, knownWidth: width });
        width = getVisibleWidth(san);
      }
      row[c] = {
        item, content: san || null, defaultColor: w.getDefaultColor(), width,
        preservesColors: w.preservesRenderedColors?.(item) ?? false,
        colorsRuns: w.colorsOnlyItsRuns?.(item) ?? false,
      };
    }
    out[r] = row;
  }
  return out;
}

export function calculateMaxWidthsFromPreRendered(preLines: PreRenderedWidget[][], settings: Settings): number[] {
  if (!settings.powerline.enabled || !settings.powerline.autoAlign) return [];
  const [lead, trail] = padSides(settings.defaultPadding ?? ' ', settings.defaultPaddingSide);
  const leadW = lead ? getVisibleWidth(lead) : 0, trailW = trail ? getVisibleWidth(trail) : 0;
  const maxW: number[] = [];
  for (let r = 0; r < preLines.length; r++) {
    const line = preLines[r];
    let col = 0;
    for (let i = 0; i < line.length; i++) {
      const e = line[i];
      if (!e?.content) continue;
      if (e.item.excludeFromAutoAlign) { col++; continue; }
      const prev = i > 0 ? line[i - 1] : undefined;
      const omitL = prev?.item.merge === 'no-padding' && Boolean(prev.content);
      const omitT = e.item.merge === 'no-padding' && Boolean(line[i + 1]?.content);
      const w = (e.width ??= getVisibleWidth(e.content)) + (omitL ? 0 : leadW) + (omitT ? 0 : trailW);
      if (w > (maxW[col] ?? 0)) maxW[col] = w;
      col++;
    }
  }
  return maxW;
}

function mergesNext(items: WidgetItem[], pre: PreRenderedWidget[], idx: number): boolean {
  if (!items[idx].merge) return false;
  for (let j = idx + 1; j < items.length; j++) {
    const t = items[j].type;
    if (t === 'flex-separator') return false;
    if (t === 'separator') continue;
    if (pre[j]?.content) return true;
    if (!items[j].merge) return false;
  }
  return false;
}

function styleContent(
  text: string, pre: PreRenderedWidget, fgIn: string | undefined, bgIn: string | undefined, settings: Settings, lvl: ColorLevelString,
): string {
  const item = pre.item, fgOver = hasOver(settings.overrideForegroundColor);
  if (fgOver && (pre.preservesColors || pre.colorsRuns)) text = stripSgrCodes(text);
  const fg = fgOver
    ? (isGradientSpec(settings.overrideForegroundColor) ? undefined : settings.overrideForegroundColor)
    : (pre.preservesColors ? undefined : (fgIn ?? item.color ?? pre.defaultColor));
  const bg = hasOver(settings.overrideBackgroundColor) ? settings.overrideBackgroundColor : (bgIn ?? item.backgroundColor);
  if (pre.colorsRuns && !fgOver && fg) text = restoreForegroundAfterRuns(text, fg, lvl);
  if (item.dim === 'parens') text = applyParensDim(text, lvl);
  return applyColors(text, fg, bg, Boolean(settings.globalBold || item.bold), lvl, item.dim === true);
}

function finishLine(groups: string[], groupWidths: number[], tw: number | null, join: string, settings: Settings, lvl: ColorLevelString): string {
  let line: string, totalW = -1;
  if (groups.length > 1 && tw && tw > 0) {
    let used = 0;
    for (let i = 0; i < groups.length; i++) used += groupWidths[i];
    const fc = groups.length - 1, rem = Math.max(0, tw - used), per = Math.floor(rem / fc), extra = rem % fc;
    line = groups[0];
    for (let i = 1; i < groups.length; i++) line += ' '.repeat(per + (i - 1 < extra ? 1 : 0)) + groups[i];
    totalW = used + rem;
  } else {
    line = groups.length === 1 ? groups[0] : groups.join(join);
    if (groups.length === 1) totalW = groupWidths[0];
  }
  let finalW = totalW;
  if (tw && tw > 0) {
    const w = totalW >= 0 ? totalW : getVisibleWidth(line);
    if (w > tw) { line = truncateStyledText(line, tw, { ellipsis: true, knownWidth: w }); finalW = -1; }
    else finalW = w;
  }
  const stops = parseGradientSpec(settings.overrideForegroundColor);
  return stops ? applyLineGradient(line, stops, lvl, finalW >= 0 ? finalW : undefined) : line;
}

function renderPowerlineLine(items: WidgetItem[], settings: Settings, ctx: RenderContext, pre: PreRenderedWidget[], maxW: number[]): string {
  const lvl = getColorLevelString(settings.colorLevel), pl = settings.powerline;
  const themeColors = pl.theme && pl.theme !== 'custom' ? getPowerlineTheme(pl.theme)?.[lvl === 'ansi16' ? 1 : lvl === 'ansi256' ? 2 : 3] : undefined;
  const seps = pl.separators.length ? pl.separators : ['\uE0B0'];
  const invBgs = pl.separatorInvertBackground ?? [], sCaps = pl.startCaps ?? [], eCaps = pl.endCaps ?? [];
  const [sideL, sideT] = padSides(settings.defaultPadding ?? ' ', settings.defaultPaddingSide);
  const leadW = sideL ? getVisibleWidth(sideL) : 0, trailW = sideT ? getVisibleWidth(sideT) : 0;

  interface Seg { styled: string; bg?: string; merges: boolean; noPad: boolean; w: number }
  const groups: Seg[][] = [[]];
  let cIdx = pl.continueThemeAcrossLines ? (ctx.globalPowerlineThemeIndex ?? 0) : 0, flatIdx = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.type === 'flex-separator') { groups.push([]); continue; }
    if (item.type === 'separator') continue;
    const p = pre[i];
    if (!p?.content) continue;
    const merges = mergesNext(items, pre, i), curG = groups[groups.length - 1], prev = curG[curG.length - 1];
    const omitL = Boolean(prev?.noPad && prev.merges), omitT = item.merge === 'no-padding' && merges;
    let padded = `${omitL ? '' : sideL}${p.content}${omitT ? '' : sideT}`;
    let segW = (p.width ??= getVisibleWidth(p.content)) + (omitL ? 0 : leadW) + (omitT ? 0 : trailW);
    if (pl.autoAlign && !item.excludeFromAutoAlign) {
      const target = maxW[flatIdx] ?? 0;
      if (target > segW) { padded += ' '.repeat(target - segW); segW = target; }
    }
    flatIdx++;
    const fg = item.color && pl.theme === 'custom' ? item.color : (themeColors?.fg[cIdx % themeColors.fg.length] ?? item.color ?? (themeColors ? 'brightWhite' : p.defaultColor));
    const bg = hasOver(settings.overrideBackgroundColor) ? settings.overrideBackgroundColor :
      (item.backgroundColor && pl.theme === 'custom' ? item.backgroundColor : (themeColors?.bg[cIdx % themeColors.bg.length] ?? item.backgroundColor));
    curG.push({ styled: styleContent(padded, p, fg, bg, settings, lvl), bg, merges, noPad: item.merge === 'no-padding', w: segW });
    if (!merges) cIdx++;
  }

  let sepIdx = ctx.globalSeparatorIndex ?? 0, capIdx = ctx.globalPowerlineStartCapIndex ?? (ctx.lineIndex ?? 0);
  const rendered: string[] = [], widths: number[] = [];
  for (let g = 0; g < groups.length; g++) {
    const segs = groups[g];
    if (segs.length === 0) continue;
    let out = '', gw = 0;
    const sc = sCaps.length ? sCaps[capIdx % sCaps.length] : '';
    if (sc && segs[0].bg) { out += applyColors(sc, bgToFg(segs[0].bg), undefined, false, lvl); gw += getVisibleWidth(sc); }
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (i > 0 && !segs[i - 1].merges) {
        const prevBg = segs[i - 1].bg, ch = seps[sepIdx % seps.length] ?? '\uE0B0', inv = invBgs[sepIdx % invBgs.length] ?? false;
        out += applyColors(ch, inv ? bgToFg(s.bg) : bgToFg(prevBg), inv ? prevBg : s.bg, false, lvl);
        gw += getVisibleWidth(ch); sepIdx++;
      }
      out += s.styled; gw += s.w;
    }
    const lastBg = segs[segs.length - 1].bg;
    const ec = eCaps.length ? eCaps[capIdx % eCaps.length] : (seps[sepIdx % seps.length] ?? '\uE0B0');
    if (ec && lastBg) { out += applyColors(ec, bgToFg(lastBg), undefined, false, lvl); gw += getVisibleWidth(ec); }
    capIdx++; rendered.push(out); widths.push(gw);
  }
  return rendered.length === 0 ? '' : finishLine(rendered, widths, ctx.terminalWidth ?? ctx.data?.terminal_width ?? null, ' ', settings, lvl);
}

function renderNormalLine(items: WidgetItem[], settings: Settings, ctx: RenderContext, pre: PreRenderedWidget[]): string {
  const lvl = getColorLevelString(settings.colorLevel);
  const [sideL, sideT] = padSides(settings.defaultPadding ?? '', settings.defaultPaddingSide);
  const leadW = sideL ? getVisibleWidth(sideL) : 0, trailW = sideT ? getVisibleWidth(sideT) : 0;
  const defSep = settings.defaultSeparator;
  const bgOver = hasOver(settings.overrideBackgroundColor) ? settings.overrideBackgroundColor : undefined;
  const fgOver = hasOver(settings.overrideForegroundColor)
    ? (isGradientSpec(settings.overrideForegroundColor) ? undefined : settings.overrideForegroundColor) : null;

  const defSepText = defSep
    ? (!defSep.startsWith(' ') && !defSep.endsWith(' ') ? ` ${sanitizeTerminalText(defSep)} ` : sanitizeTerminalText(defSep))
    : ' | ';
  const defSepW = getVisibleWidth(defSepText);
  const defSepStyled = !settings.inheritSeparatorColors
    ? applyColors(defSepText, fgOver !== null ? fgOver : 'brightBlack', bgOver, false, lvl, false)
    : null;

  const groups: string[] = [''], widths: number[] = [0];
  let hasWidget = false, groupHasWidget = false;
  let pendingSep: WidgetItem | undefined | null = null;
  let prevFg: string | undefined, prevBg: string | undefined, prevBold = false, prevDim = false, prevMerges = false, prevNoPad = false;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.type === 'flex-separator') {
      pendingSep = null; groupHasWidget = false; prevMerges = false; prevNoPad = false;
      groups.push(''); widths.push(0);
      continue;
    }
    if (item.type === 'separator') {
      if (!defSep && groupHasWidget && !prevMerges && pendingSep === null) pendingSep = item;
      continue;
    }
    const p = pre[i];
    if (!p?.content) continue;

    const gi = groups.length - 1;
    if (groupHasWidget && !prevMerges && (pendingSep !== null || defSep)) {
      const sepItem = pendingSep ?? undefined;
      if (defSepStyled !== null && !sepItem?.character && !sepItem?.color && !sepItem?.backgroundColor && !sepItem?.bold && sepItem?.dim !== true) {
        groups[gi] += defSepStyled; widths[gi] += defSepW;
      } else {
        const ch = sepItem?.character;
        const sepText = ch !== undefined
          ? (!ch.startsWith(' ') && !ch.endsWith(' ') ? ` ${sanitizeTerminalText(ch)} ` : sanitizeTerminalText(ch))
          : defSepText;
        const inh = settings.inheritSeparatorColors;
        const sfg = fgOver !== null ? fgOver : (sepItem?.color ?? (inh ? prevFg : undefined) ?? 'brightBlack');
        const sbg = bgOver ?? sepItem?.backgroundColor ?? (inh ? prevBg : undefined);
        groups[gi] += applyColors(sepText, sfg, sbg, Boolean(sepItem?.bold ?? (inh && prevBold)), lvl, sepItem?.dim === true || Boolean(inh && prevDim));
        widths[gi] += ch !== undefined ? getVisibleWidth(sepText) : defSepW;
      }
    }
    pendingSep = null;
    hasWidget = true;

    const merges = mergesNext(items, pre, i);
    const noPad = item.merge === 'no-padding';
    const omitL = groupHasWidget && prevNoPad && prevMerges;
    const omitT = noPad && merges;
    const fg = item.color ?? p.defaultColor;
    const styled = styleContent(p.content, p, fg, item.backgroundColor, settings, lvl);
    const padBg = bgOver ?? item.backgroundColor;
    const ls = omitL || !sideL ? '' : (padBg ? applyColors(sideL, undefined, padBg, false, lvl) : sideL);
    const ts = omitT || !sideT ? '' : (padBg ? applyColors(sideT, undefined, padBg, false, lvl) : sideT);
    groups[gi] += ls + styled + ts;
    widths[gi] += (p.width ??= getVisibleWidth(p.content)) + (omitL ? 0 : leadW) + (omitT ? 0 : trailW);

    groupHasWidget = true;
    prevFg = fg; prevBg = item.backgroundColor;
    prevBold = Boolean(settings.globalBold || item.bold); prevDim = item.dim === true;
    prevMerges = merges; prevNoPad = noPad;
  }

  return hasWidget ? finishLine(groups, widths, ctx.terminalWidth ?? ctx.data?.terminal_width ?? null, ' | ', settings, lvl) : '';
}

export const renderStatusLine = (
  items: WidgetItem[], settings: Settings, ctx: RenderContext, pre: PreRenderedWidget[], maxW: number[] = [],
): string => (settings.powerline.enabled ? renderPowerlineLine(items, settings, ctx, pre, maxW) : renderNormalLine(items, settings, ctx, pre));

function hasVisibleNonSpace(line: string): boolean {
  const len = line.length;
  for (let i = 0; i < len; ) {
    const c = line.charCodeAt(i);
    if (c === 0x1b) {
      const n = line.charCodeAt(i + 1);
      if (n === 0x5b) { i += 2; while (i < len) { const ch = line.charCodeAt(i++); if (ch >= 0x40 && ch <= 0x7e) break; } }
      else if (n === 0x5d) { i += 2; while (i < len) { const ch = line.charCodeAt(i++); if (ch === 0x07) break; if (ch === 0x1b && i < len && line.charCodeAt(i) === 0x5c) { i++; break; } } }
      else i += 2;
    } else if (c > 0x20 && (c < 0x7f || c > 0x9f)) return true;
    else i++;
  }
  return false;
}

export function renderAllLines(settings: Settings, context: RenderContext, options: { warningBadge?: string } = {}): string[] {
  const preLines = preRenderAllWidgets(settings.lines, settings, context);
  const maxW = calculateMaxWidthsFromPreRendered(preLines, settings);
  let sepIdx = 0, themeIdx = 0, capIdx = 0, badgeDone = false;
  const prefix = settings.colorLevel > 0 ? '\x1b[0m' : '';
  const out: string[] = [];

  for (let i = 0; i < settings.lines.length; i++) {
    const items = settings.lines[i];
    if (!items || items.length === 0) continue;
    const pre = preLines[i] ?? [];
    const lineCtx = settings.powerline.enabled
      ? { ...context, lineIndex: i, globalSeparatorIndex: sepIdx, globalPowerlineThemeIndex: themeIdx, globalPowerlineStartCapIndex: capIdx }
      : context;
    let line = renderStatusLine(items, settings, lineCtx, pre, maxW);
    if (!hasVisibleNonSpace(line)) continue;
    if (options.warningBadge && !badgeDone) { line = `${sanitizeTerminalText(options.warningBadge)} | ${line}`; badgeDone = true; }
    out.push(prefix + line);

    if (settings.powerline.enabled) {
      let count = 0;
      for (let j = 0; j < pre.length; j++) if (pre[j].content) count++;
      if (count > 1) sepIdx += count - 1;
      capIdx++;
      if (settings.powerline.continueThemeAcrossLines) themeIdx += count;
    }
  }
  if (options.warningBadge && !badgeDone) out.push(options.warningBadge);
  return out;
}
