import type { NumberFormat, NumberKind, NumberStyle, Settings, WidgetItem } from '../types/Settings';

const POW10 = [1, 10, 100, 1000, 10000, 100000, 1000000];
const EMPTY_FMT: NumberFormat = {};

function roundTrim(value: number, precision: number): string {
  if (precision <= 0) return String(Math.round(value));
  const f = POW10[precision] ?? 10 ** precision;
  return String(Math.round(value * f) / f);
}

function formatCommas(n: number): string {
  const s = String(Math.round(n));
  if (s.length <= 3 || (s.length === 4 && s[0] === '-')) return s;
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function resolveNumberFormat(kind: NumberKind, item: WidgetItem, settings: Settings): NumberFormat {
  const g = settings.numberFormat?.[kind];
  const l = item.numberFormat;
  if (!g && !l) return EMPTY_FMT;
  if (!g) return l!;
  if (!l) return g;
  return { style: g.style ?? l.style, precision: g.precision ?? l.precision };
}

export function getNextNumberStyle(current: NumberStyle | undefined): NumberStyle | undefined {
  return current === undefined ? 'precise' : current === 'precise' ? 'compact' : current === 'compact' ? 'whole' : undefined;
}

export function getNumberFormatModifierText(item: WidgetItem): string | undefined {
  const fmt = item.numberFormat;
  if (!fmt) return undefined;
  const s = fmt.style ?? '';
  const p = fmt.precision !== undefined ? `.${fmt.precision}` : '';
  return s && p ? `${s} ${p}` : s || p || undefined;
}

export function formatTokens(count: number, format?: NumberFormat, defaultPrecision = 1): string {
  if (!Number.isFinite(count)) return '0';
  const style = format?.style ?? 'compact';
  if (style === 'precise') return formatCommas(count);
  const abs = Math.abs(count);
  if (style === 'whole') {
    if (abs >= 1_000_000) return `${Math.round(count / 1_000_000)}M`;
    if (abs >= 1_000) return `${Math.round(count / 1_000)}k`;
    return String(Math.round(count));
  }
  const precision = format?.precision ?? defaultPrecision;
  if (abs >= 1_000_000) return `${roundTrim(count / 1_000_000, precision)}M`;
  if (abs >= 1_000) return `${roundTrim(count / 1_000, precision)}k`;
  return String(Math.round(count));
}

export function formatPercent(value: number, format?: NumberFormat, defaultPrecision = 1): string {
  if (!Number.isFinite(value)) return '0%';
  const clamped = value < 0 ? 0 : value > 100 ? 100 : value;
  const style = format?.style;
  if (style === 'whole') return `${Math.round(clamped)}%`;
  return `${roundTrim(clamped, format?.precision ?? defaultPrecision)}%`;
}

export function formatCurrency(usd: number, format?: NumberFormat, defaultPrecision = 4): string {
  if (!Number.isFinite(usd)) return '$0.00';
  const style = format?.style;
  if (style === 'whole') return `$${Math.round(usd)}`;
  const p = format?.precision ?? (style === 'compact' ? 2 : defaultPrecision);
  return `$${usd.toFixed(p)}`;
}

export function formatCount(count: number, format?: NumberFormat): string {
  if (!Number.isFinite(count)) return '0';
  if (format?.style === 'compact') return formatTokens(count, { style: 'compact', precision: format.precision ?? 1 });
  if (format?.style === 'precise') return formatCommas(count);
  return String(Math.round(count));
}
