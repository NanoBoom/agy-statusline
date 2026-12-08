import type {
  NumberFormat,
  NumberKind,
  NumberStyle,
} from '../types/NumberFormat';
import type { Settings } from '../types/Settings';
import type { WidgetItem } from '../types/Widget';

export function resolveNumberFormat(
  kind: NumberKind,
  item: WidgetItem,
  settings: Settings,
): NumberFormat {
  const globalFmt = settings.numberFormat?.[kind];
  const itemFmt = item.numberFormat;
  return {
    style: globalFmt?.style ?? itemFmt?.style,
    precision: globalFmt?.precision ?? itemFmt?.precision,
  };
}

export function getNextNumberStyle(current: NumberStyle | undefined): NumberStyle | undefined {
  if (current === undefined) return 'precise';
  if (current === 'precise') return 'compact';
  if (current === 'compact') return 'whole';
  return undefined;
}

export function getNumberFormatModifierText(item: WidgetItem): string | undefined {
  const fmt = item.numberFormat;
  if (!fmt) return undefined;
  const parts: string[] = [];
  if (fmt.style) parts.push(fmt.style);
  if (fmt.precision !== undefined) parts.push(`.${fmt.precision}`);
  return parts.length > 0 ? parts.join(' ') : undefined;
}

export function formatTokens(
  count: number,
  format?: NumberFormat,
  defaultPrecision = 1,
): string {
  if (!Number.isFinite(count)) return '0';
  const style = format?.style ?? 'compact';
  const precision = format?.precision ?? (style === 'whole' ? 0 : defaultPrecision);

  if (style === 'precise') {
    return Math.round(count).toLocaleString('en-US');
  }
  if (style === 'whole') {
    if (Math.abs(count) >= 1_000_000) return `${Math.round(count / 1_000_000)}M`;
    if (Math.abs(count) >= 1_000) return `${Math.round(count / 1_000)}k`;
    return String(Math.round(count));
  }
  // compact
  if (Math.abs(count) >= 1_000_000) {
    return `${Number((count / 1_000_000).toFixed(precision))}M`;
  }
  if (Math.abs(count) >= 1_000) {
    return `${Number((count / 1_000).toFixed(precision))}k`;
  }
  return String(Math.round(count));
}

export function formatPercent(
  value: number,
  format?: NumberFormat,
  defaultPrecision = 1,
): string {
  if (!Number.isFinite(value)) return '0%';
  const clamped = Math.min(100, Math.max(0, value));
  const style = format?.style;
  const precision =
    format?.precision ?? (style === 'whole' ? 0 : defaultPrecision);
  if (style === 'whole') {
    return `${Math.round(clamped)}%`;
  }
  return `${Number(clamped.toFixed(precision))}%`;
}

export function formatCurrency(
  usd: number,
  format?: NumberFormat,
  defaultPrecision = 4,
): string {
  if (!Number.isFinite(usd)) return '$0.00';
  const style = format?.style;
  if (style === 'whole') {
    return `$${Math.round(usd)}`;
  }
  if (style === 'compact') {
    const p = format?.precision ?? 2;
    return `$${usd.toFixed(p)}`;
  }
  const precision = format?.precision ?? defaultPrecision;
  return `$${usd.toFixed(precision)}`;
}

export function formatCount(count: number, format?: NumberFormat): string {
  if (!Number.isFinite(count)) return '0';
  if (format?.style === 'compact') {
    return formatTokens(count, { style: 'compact', precision: format.precision ?? 1 });
  }
  if (format?.style === 'precise') {
    return Math.round(count).toLocaleString('en-US');
  }
  return String(Math.round(count));
}
