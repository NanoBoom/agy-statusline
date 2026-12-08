import { getColorLevelString, type ColorLevel } from '../types/ColorLevel';
import type { RenderContext } from '../types/RenderContext';
import type { DefaultPaddingSide, Settings } from '../types/Settings';
import type { WidgetItem } from '../types/Widget';
import {
  getWidget,
  widgetColorsOnlyItsRuns,
  widgetPreservesColors,
} from '../widgets/registry';
import {
  applyLineGradient,
  getVisibleText,
  getVisibleWidth,
  sanitizeTerminalText,
  stripSgrCodes,
  truncateStyledText,
} from './ansi';
import {
  applyColors,
  applyParensDim,
  bgToFg,
  getPowerlineTheme,
  restoreForegroundAfterRuns,
} from './colors';
import { isGradientSpec, parseGradientSpec } from './gradient';

export interface PreRenderedWidget {
  item: WidgetItem;
  content: string | null;
  defaultColor: string;
}

function hasForegroundOverride(settings: Settings): boolean {
  return Boolean(settings.overrideForegroundColor && settings.overrideForegroundColor !== 'none');
}

function hasBackgroundOverride(settings: Settings): boolean {
  return Boolean(settings.overrideBackgroundColor && settings.overrideBackgroundColor !== 'none');
}

function resolvePaddingSides(
  padding: string,
  side: DefaultPaddingSide | undefined,
): { leading: string; trailing: string } {
  if (!padding) return { leading: '', trailing: '' };
  if (side === 'left') return { leading: padding, trailing: '' };
  if (side === 'right') return { leading: '', trailing: padding };
  return { leading: padding, trailing: padding };
}

export function buildConfigWarningBadge(colorLevel: ColorLevel): string {
  return applyColors('⚠ invalid config', 'red', undefined, true, getColorLevelString(colorLevel));
}

export function preRenderAllWidgets(
  lines: WidgetItem[][],
  settings: Settings,
  context: RenderContext,
): PreRenderedWidget[][] {
  return lines.map((line) =>
    line.map((item) => {
      if (item.type === 'separator' || item.type === 'flex-separator') {
        return { item, content: null, defaultColor: 'brightBlack' };
      }
      const widget = getWidget(item.type);
      if (!widget) {
        return { item, content: null, defaultColor: 'white' };
      }
      const raw = widget.render(item, context, settings);
      if (raw == null || raw === '') {
        return { item, content: null, defaultColor: widget.getDefaultColor() };
      }
      let sanitized = sanitizeTerminalText(raw);
      if (item.maxWidth && item.maxWidth > 0 && getVisibleWidth(sanitized) > item.maxWidth) {
        sanitized = truncateStyledText(sanitized, item.maxWidth, { ellipsis: true });
      }
      return {
        item,
        content: sanitized || null,
        defaultColor: widget.getDefaultColor(),
      };
    }),
  );
}

/**
 * Computes maximum visible width per Powerline segment column across all lines for `autoAlign`.
 */
export function calculateMaxWidthsFromPreRendered(
  preRenderedLines: PreRenderedWidget[][],
  settings: Settings,
): number[] {
  if (!settings.powerline.enabled || !settings.powerline.autoAlign) return [];
  const padding = settings.defaultPadding ?? ' ';
  const { leading, trailing } = resolvePaddingSides(padding, settings.defaultPaddingSide);
  const maxWidths: number[] = [];

  for (const line of preRenderedLines) {
    let col = 0;
    for (let i = 0; i < line.length; i++) {
      const entry = line[i];
      if (!entry?.content) continue;
      if (entry.item.excludeFromAutoAlign) {
        col++;
        continue;
      }
      const prev = i > 0 ? line[i - 1] : undefined;
      const omitLead = prev?.item.merge === 'no-padding' && Boolean(prev.content);
      const omitTrail = entry.item.merge === 'no-padding' && Boolean(line[i + 1]?.content);
      const fullText = `${omitLead ? '' : leading}${entry.content}${omitTrail ? '' : trailing}`;
      const w = getVisibleWidth(fullText);
      maxWidths[col] = Math.max(maxWidths[col] ?? 0, w);
      col++;
    }
  }
  return maxWidths;
}

function styleWidgetContent(
  rawText: string,
  item: WidgetItem,
  defaultColor: string,
  fgOverride: string | undefined,
  bgOverride: string | undefined,
  settings: Settings,
  colorLevel: 'none' | 'ansi16' | 'ansi256' | 'truecolor',
): string {
  let text = rawText;
  const fgOverridden = hasForegroundOverride(settings);
  const preservesAllFg = widgetPreservesColors(item) && !fgOverridden;
  const colorsRuns = widgetColorsOnlyItsRuns(item) && !fgOverridden;

  if (fgOverridden && (widgetPreservesColors(item) || widgetColorsOnlyItsRuns(item))) {
    text = stripSgrCodes(text);
  }

  let fgColor: string | undefined;
  if (fgOverridden) {
    fgColor = isGradientSpec(settings.overrideForegroundColor)
      ? undefined // applied post-truncation on full line
      : settings.overrideForegroundColor;
  } else if (!preservesAllFg) {
    fgColor = fgOverride ?? item.color ?? defaultColor;
  }

  const bgColor = hasBackgroundOverride(settings)
    ? settings.overrideBackgroundColor
    : (bgOverride ?? item.backgroundColor);

  const bold = Boolean(settings.globalBold || item.bold);
  const fullDim = item.dim === true;

  if (colorsRuns && fgColor) {
    text = restoreForegroundAfterRuns(text, fgColor, colorLevel);
  }

  if (item.dim === 'parens') {
    text = applyParensDim(text, colorLevel);
  }

  return applyColors(text, fgColor, bgColor, bold, colorLevel, fullDim);
}

interface RenderedSegment {
  item: WidgetItem;
  styled: string;
  fgColor?: string;
  bgColor?: string;
  bold: boolean;
  dim: boolean;
  mergesWithNext: boolean;
  mergeNoPadding: boolean;
}

function renderPowerlineLine(
  lineItems: WidgetItem[],
  settings: Settings,
  context: RenderContext,
  preRenderedWidgets: PreRenderedWidget[],
  preCalculatedMaxWidths: number[],
): string {
  const colorLevel = getColorLevelString(settings.colorLevel);
  const pl = settings.powerline;
  const theme = getPowerlineTheme(pl.theme ?? 'custom');
  const levelKey = colorLevel === 'ansi16' ? 1 : colorLevel === 'ansi256' ? 2 : 3;
  const themeColors = pl.theme && pl.theme !== 'custom' ? theme?.[levelKey] : undefined;

  const separators = pl.separators.length > 0 ? pl.separators : ['\uE0B0'];
  const invertBgs = pl.separatorInvertBackground ?? [];
  const startCaps = pl.startCaps ?? [];
  const endCaps = pl.endCaps ?? [];

  const padding = settings.defaultPadding ?? ' ';
  const { leading: sideLeading, trailing: sideTrailing } = resolvePaddingSides(
    padding,
    settings.defaultPaddingSide,
  );

  // Split line into groups separated by flex-separator so Powerline segments close and reopen cleanly around flex gaps
  const groups: { segments: RenderedSegment[] }[] = [{ segments: [] }];
  let colorIndex = pl.continueThemeAcrossLines ? (context.globalPowerlineThemeIndex ?? 0) : 0;

  for (let i = 0; i < lineItems.length; i++) {
    const item = lineItems[i];
    if (item.type === 'flex-separator') {
      groups.push({ segments: [] });
      continue;
    }
    if (item.type === 'separator') continue;

    const pre = preRenderedWidgets[i];
    if (!pre?.content) continue;

    // Check merge with next rendered non-separator widget in the same group
    let mergesWithNext = false;
    if (item.merge) {
      for (let j = i + 1; j < lineItems.length; j++) {
        if (lineItems[j].type === 'flex-separator') break;
        if (lineItems[j].type === 'separator') continue;
        if (preRenderedWidgets[j]?.content) {
          mergesWithNext = true;
          break;
        }
        if (!lineItems[j].merge) break;
      }
    }

    const currentGroup = groups[groups.length - 1];
    const prevSeg = currentGroup.segments[currentGroup.segments.length - 1];
    const omitLeading = Boolean(prevSeg?.mergeNoPadding && prevSeg.mergesWithNext);
    const omitTrailing = item.merge === 'no-padding' && mergesWithNext;

    let paddedContent = `${omitLeading ? '' : sideLeading}${pre.content}${omitTrailing ? '' : sideTrailing}`;

    if (pl.autoAlign && !item.excludeFromAutoAlign) {
      const flatIndex = groups.reduce((acc, g) => acc + g.segments.length, 0);
      const targetWidth = preCalculatedMaxWidths[flatIndex] ?? 0;
      const curWidth = getVisibleWidth(paddedContent);
      if (targetWidth > curWidth) {
        paddedContent += ' '.repeat(targetWidth - curWidth);
      }
    }

    const fgFromTheme = themeColors?.fg[colorIndex % themeColors.fg.length];
    const bgFromTheme = themeColors?.bg[colorIndex % themeColors.bg.length];
    const resolvedFg =
      item.color && pl.theme === 'custom'
        ? item.color
        : fgFromTheme ?? item.color ?? (themeColors ? 'brightWhite' : pre.defaultColor);
    const resolvedBg = hasBackgroundOverride(settings)
      ? settings.overrideBackgroundColor
      : (item.backgroundColor && pl.theme === 'custom'
          ? item.backgroundColor
          : bgFromTheme ?? item.backgroundColor);

    const styled = styleWidgetContent(
      paddedContent,
      item,
      pre.defaultColor,
      resolvedFg,
      resolvedBg,
      settings,
      colorLevel,
    );

    currentGroup.segments.push({
      item,
      styled,
      fgColor: resolvedFg,
      bgColor: resolvedBg,
      bold: Boolean(settings.globalBold || item.bold),
      dim: item.dim === true,
      mergesWithNext,
      mergeNoPadding: item.merge === 'no-padding',
    });

    if (!mergesWithNext) {
      colorIndex++;
    }
  }

  const nonEmptyGroups = groups.filter((g) => g.segments.length > 0);
  if (nonEmptyGroups.length === 0) return '';

  let sepIdx = context.globalSeparatorIndex ?? 0;
  let capIdx = context.globalPowerlineStartCapIndex ?? (context.lineIndex ?? 0);

  const renderedGroups = nonEmptyGroups.map((group) => {
    const out: string[] = [];
    const firstBg = group.segments[0]?.bgColor;
    const startCap = startCaps.length > 0 ? startCaps[capIdx % startCaps.length] : '';
    if (startCap && firstBg) {
      out.push(applyColors(startCap, bgToFg(firstBg), undefined, false, colorLevel));
    }

    for (let i = 0; i < group.segments.length; i++) {
      const seg = group.segments[i];
      if (i > 0) {
        const prev = group.segments[i - 1];
        if (!prev.mergesWithNext) {
          const sepChar = separators[sepIdx % separators.length] ?? '\uE0B0';
          const invert = invertBgs[sepIdx % invertBgs.length] ?? false;
          const sepFg = invert ? bgToFg(seg.bgColor) : bgToFg(prev.bgColor);
          const sepBg = invert ? prev.bgColor : seg.bgColor;
          out.push(applyColors(sepChar, sepFg, sepBg, false, colorLevel));
          sepIdx++;
        }
      }
      out.push(seg.styled);
    }

    const lastBg = group.segments[group.segments.length - 1]?.bgColor;
    const endCap =
      endCaps.length > 0
        ? endCaps[capIdx % endCaps.length]
        : separators[sepIdx % separators.length] ?? '\uE0B0';
    if (endCap && lastBg) {
      out.push(applyColors(endCap, bgToFg(lastBg), undefined, false, colorLevel));
    }
    capIdx++;
    return out.join('');
  });

  const terminalWidth = context.terminalWidth ?? context.data?.terminal_width ?? null;
  let statusLine: string;

  if (renderedGroups.length > 1 && terminalWidth && terminalWidth > 0) {
    const usedWidth = renderedGroups.reduce((sum, g) => sum + getVisibleWidth(g), 0);
    const flexCount = renderedGroups.length - 1;
    const remaining = Math.max(0, terminalWidth - usedWidth);
    const perGap = Math.floor(remaining / flexCount);
    const extra = remaining % flexCount;
    statusLine = renderedGroups
      .map((g, idx) => (idx < flexCount ? g + ' '.repeat(perGap + (idx < extra ? 1 : 0)) : g))
      .join('');
  } else {
    statusLine = renderedGroups.join(' ');
  }

  if (terminalWidth && terminalWidth > 0 && getVisibleWidth(statusLine) > terminalWidth) {
    statusLine = truncateStyledText(statusLine, terminalWidth, { ellipsis: true });
  }

  const gradStops = parseGradientSpec(settings.overrideForegroundColor);
  if (gradStops) {
    statusLine = applyLineGradient(statusLine, gradStops, colorLevel);
  }
  return statusLine;
}

function renderNormalLine(
  lineItems: WidgetItem[],
  settings: Settings,
  context: RenderContext,
  preRenderedWidgets: PreRenderedWidget[],
): string {
  const colorLevel = getColorLevelString(settings.colorLevel);
  const padding = settings.defaultPadding ?? '';
  const { leading: sideLeading, trailing: sideTrailing } = resolvePaddingSides(
    padding,
    settings.defaultPaddingSide,
  );

  type Element =
    | { kind: 'widget'; item: WidgetItem; styled: string; fg?: string; bg?: string; bold: boolean; dim: boolean; mergesWithNext: boolean; mergeNoPadding: boolean }
    | { kind: 'separator'; item?: WidgetItem }
    | { kind: 'flex' };

  const rawElements: Element[] = [];

  for (let i = 0; i < lineItems.length; i++) {
    const item = lineItems[i];
    if (item.type === 'flex-separator') {
      rawElements.push({ kind: 'flex' });
      continue;
    }
    if (item.type === 'separator') {
      if (!settings.defaultSeparator) {
        rawElements.push({ kind: 'separator', item });
      }
      continue;
    }
    const pre = preRenderedWidgets[i];
    if (!pre?.content) continue;

    let mergesWithNext = false;
    if (item.merge) {
      for (let j = i + 1; j < lineItems.length; j++) {
        if (lineItems[j].type === 'flex-separator') break;
        if (lineItems[j].type === 'separator') continue;
        if (preRenderedWidgets[j]?.content) {
          mergesWithNext = true;
          break;
        }
        if (!lineItems[j].merge) break;
      }
    }

    const fg = item.color ?? pre.defaultColor;
    const bg = item.backgroundColor;
    const styled = styleWidgetContent(pre.content, item, pre.defaultColor, fg, bg, settings, colorLevel);

    rawElements.push({
      kind: 'widget',
      item,
      styled,
      fg,
      bg,
      bold: Boolean(settings.globalBold || item.bold),
      dim: item.dim === true,
      mergesWithNext,
      mergeNoPadding: item.merge === 'no-padding',
    });
  }

  // Collapse leading, trailing, and consecutive separators, and inject defaultSeparator if configured
  const normalized: Element[] = [];
  for (const el of rawElements) {
    if (el.kind === 'separator') {
      const prev = normalized[normalized.length - 1];
      if (!prev || prev.kind !== 'widget' || prev.mergesWithNext) continue;
      normalized.push(el);
    } else if (el.kind === 'flex') {
      if (normalized[normalized.length - 1]?.kind === 'separator') {
        normalized.pop();
      }
      normalized.push(el);
    } else {
      const prev = normalized[normalized.length - 1];
      if (prev?.kind === 'widget' && !prev.mergesWithNext && settings.defaultSeparator) {
        normalized.push({ kind: 'separator' });
      }
      normalized.push(el);
    }
  }
  while (normalized.length > 0 && normalized[normalized.length - 1].kind === 'separator') {
    normalized.pop();
  }

  if (!normalized.some((e) => e.kind === 'widget')) return '';

  const parts: (string | null)[] = [];
  for (let i = 0; i < normalized.length; i++) {
    const el = normalized[i];
    if (el.kind === 'flex') {
      parts.push(null);
      continue;
    }
    if (el.kind === 'separator') {
      const prevWidget = i > 0 ? normalized[i - 1] : undefined;
      const inherit = settings.inheritSeparatorColors && prevWidget?.kind === 'widget' ? prevWidget : undefined;
      const sepChar = sanitizeTerminalText(
        el.item?.character ?? settings.defaultSeparator ?? ' | ',
      );
      const sepText =
        el.item?.character !== undefined && !el.item.character.startsWith(' ') && !el.item.character.endsWith(' ')
          ? ` ${sepChar} `
          : settings.defaultSeparator && !settings.defaultSeparator.startsWith(' ') && !settings.defaultSeparator.endsWith(' ')
            ? ` ${sepChar} `
            : sepChar;

      const fg = hasForegroundOverride(settings)
        ? (isGradientSpec(settings.overrideForegroundColor) ? undefined : settings.overrideForegroundColor)
        : (el.item?.color ?? inherit?.fg ?? 'brightBlack');
      const bg = hasBackgroundOverride(settings)
        ? settings.overrideBackgroundColor
        : (el.item?.backgroundColor ?? inherit?.bg);
      const bold = Boolean(el.item?.bold ?? inherit?.bold);
      const dim = el.item?.dim === true || Boolean(inherit?.dim);
      parts.push(applyColors(sepText, fg, bg, bold, colorLevel, dim));
      continue;
    }

    const prev = i > 0 ? normalized[i - 1] : undefined;
    const omitLeading = prev?.kind === 'widget' && prev.mergeNoPadding && prev.mergesWithNext;
    const omitTrailing = el.mergeNoPadding && el.mergesWithNext;
    const lead = omitLeading ? '' : sideLeading;
    const trail = omitTrailing ? '' : sideTrailing;
    const padBg = hasBackgroundOverride(settings) ? settings.overrideBackgroundColor : el.bg;
    const leadStr = lead ? applyColors(lead, undefined, padBg, false, colorLevel) : '';
    const trailStr = trail ? applyColors(trail, undefined, padBg, false, colorLevel) : '';
    parts.push(`${leadStr}${el.styled}${trailStr}`);
  }

  const terminalWidth = context.terminalWidth ?? context.data?.terminal_width ?? null;
  const hasFlex = parts.includes(null);
  let statusLine: string;

  if (hasFlex && terminalWidth && terminalWidth > 0) {
    const groups: string[][] = [[]];
    for (const p of parts) {
      if (p === null) groups.push([]);
      else groups[groups.length - 1].push(p);
    }
    const contentWidths = groups.map((g) => getVisibleWidth(g.join('')));
    const totalUsed = contentWidths.reduce((a, b) => a + b, 0);
    const flexCount = groups.length - 1;
    const remaining = Math.max(0, terminalWidth - totalUsed);
    const perFlex = Math.floor(remaining / flexCount);
    const extra = remaining % flexCount;
    statusLine = groups
      .map((g, idx) => g.join('') + (idx < flexCount ? ' '.repeat(perFlex + (idx < extra ? 1 : 0)) : ''))
      .join('');
  } else if (hasFlex) {
    statusLine = parts.map((p) => p ?? ' | ').join('');
  } else {
    statusLine = parts.join('');
  }

  if (terminalWidth && terminalWidth > 0 && getVisibleWidth(statusLine) > terminalWidth) {
    statusLine = truncateStyledText(statusLine, terminalWidth, { ellipsis: true });
  }

  const gradStops = parseGradientSpec(settings.overrideForegroundColor);
  if (gradStops) {
    statusLine = applyLineGradient(statusLine, gradStops, colorLevel);
  }
  return statusLine;
}

export function renderStatusLine(
  lineItems: WidgetItem[],
  settings: Settings,
  context: RenderContext,
  preRenderedWidgets: PreRenderedWidget[],
  preCalculatedMaxWidths: number[] = [],
): string {
  if (settings.powerline.enabled) {
    return renderPowerlineLine(
      lineItems,
      settings,
      context,
      preRenderedWidgets,
      preCalculatedMaxWidths,
    );
  }
  return renderNormalLine(lineItems, settings, context, preRenderedWidgets);
}

export function renderAllLines(
  settings: Settings,
  context: RenderContext,
  options: { warningBadge?: string } = {},
): string[] {
  const preRenderedLines = preRenderAllWidgets(settings.lines, settings, context);
  const preCalculatedMaxWidths = calculateMaxWidthsFromPreRendered(preRenderedLines, settings);

  let globalSeparatorIndex = 0;
  let globalPowerlineThemeIndex = 0;
  let globalPowerlineStartCapIndex = 0;
  let badgePrepended = false;
  const outputLines: string[] = [];

  for (let i = 0; i < settings.lines.length; i++) {
    const lineItems = settings.lines[i];
    if (!lineItems || lineItems.length === 0) continue;
    const pre = preRenderedLines[i] ?? [];
    const lineContext: RenderContext = {
      ...context,
      lineIndex: i,
      globalSeparatorIndex,
      globalPowerlineThemeIndex,
      globalPowerlineStartCapIndex,
    };

    let line = renderStatusLine(lineItems, settings, lineContext, pre, preCalculatedMaxWidths);
    if (getVisibleText(line).trim().length === 0) continue;

    if (options.warningBadge && !badgePrepended) {
      line = `${options.warningBadge} | ${line}`;
      badgePrepended = true;
    }

    const prefix = settings.colorLevel > 0 ? '\x1b[0m' : '';
    outputLines.push(prefix + sanitizeTerminalText(line));

    const renderedCount = pre.filter((p) => Boolean(p.content)).length;
    if (renderedCount > 1) {
      globalSeparatorIndex += renderedCount - 1;
    }
    if (settings.powerline.enabled) {
      globalPowerlineStartCapIndex += 1;
      if (settings.powerline.continueThemeAcrossLines) {
        globalPowerlineThemeIndex += renderedCount;
      }
    }
  }

  if (options.warningBadge && !badgePrepended) {
    outputLines.push(options.warningBadge);
  }

  return outputLines;
}
