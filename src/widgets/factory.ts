import type { RenderContext } from '../types/RenderContext';
import type { Settings, WidgetItem } from '../types/Settings';
import type { CustomKeybind, HideableState, Widget, WidgetEditorDisplay } from '../types/Widget';
import { formatCount, resolveNumberFormat } from '../utils/number-format';
import { isHidden } from './shared/hideable';
import { PLACEHOLDER_VALUE, formatRawOrLabeledValue } from './shared/raw-or-labeled';

export interface WidgetSpec {
  type: string; name: string; desc: string; cat: string; color: string;
  raw?: boolean; numFmt?: boolean; label?: string | ((item: WidgetItem) => string);
  hide?: HideableState[]; keys?: CustomKeybind[]; mod?: (item: WidgetItem) => string | undefined;
  action?: (action: string, item: WidgetItem) => WidgetItem | null;
  supportsColors?: (item: WidgetItem) => boolean; preservesColors?: (item: WidgetItem) => boolean;
  colorsRuns?: (item: WidgetItem) => boolean;
  render: (item: WidgetItem, ctx: RenderContext, settings: Settings) => string | null;
}

export const toggleMeta = (item: WidgetItem, key: string, defaultTrue = false): WidgetItem => ({
  ...item,
  metadata: { ...(item.metadata ?? {}), [key]: (defaultTrue ? item.metadata?.[key] !== 'false' : item.metadata?.[key] === 'true') ? 'false' : 'true' },
});

export function cycleMeta(item: WidgetItem, key: string, order: readonly string[], def = order[0]): WidgetItem {
  const idx = order.indexOf(item.metadata?.[key] ?? def);
  const next = order[(idx >= 0 ? idx + 1 : 0) % order.length];
  const meta = { ...(item.metadata ?? {}) };
  if (next) meta[key] = next; else delete meta[key];
  return { ...item, metadata: meta };
}

export function createWidget(spec: WidgetSpec): Widget {
  const w: Widget = {
    getDefaultColor: () => spec.color,
    getDescription: () => spec.desc,
    getDisplayName: () => spec.name,
    getCategory: () => spec.cat,
    supportsRawValue: () => Boolean(spec.raw),
    supportsColors: spec.supportsColors ?? (() => true),
    getEditorDisplay: (item): WidgetEditorDisplay => {
      const m = spec.mod?.(item);
      return m ? { displayText: spec.name, modifierText: m } : { displayText: spec.name };
    },
    render: spec.render,
  };
  if (spec.numFmt) w.supportsNumberFormat = () => true;
  if (spec.label !== undefined) { const lbl = spec.label; w.getLabelPrefix = typeof lbl === 'function' ? lbl : () => lbl; }
  if (spec.hide) w.getHideableStates = () => spec.hide!;
  if (spec.keys) w.getCustomKeybinds = () => spec.keys!;
  if (spec.action) w.handleEditorAction = spec.action;
  if (spec.preservesColors) w.preservesRenderedColors = spec.preservesColors;
  if (spec.colorsRuns) w.colorsOnlyItsRuns = spec.colorsRuns;
  return w;
}

const ZERO_HIDE: HideableState[] = [{ key: 'zero', label: 'Hide when 0', defaultEnabled: true }];

export const countSpec = (
  type: string, name: string, desc: string, color: string, label: string, pick: (ctx: RenderContext) => number | null | undefined,
): WidgetSpec => ({
  type, name, desc, cat: 'Antigravity', color, raw: true, numFmt: true, label, hide: ZERO_HIDE,
  render(item, ctx, settings) {
    const count = pick(ctx);
    if (typeof count !== 'number' || !Number.isFinite(count)) return formatRawOrLabeledValue(item, label, PLACEHOLDER_VALUE);
    if (!ctx.isPreview && count === 0 && isHidden(item, 'zero', ZERO_HIDE)) return null;
    return formatRawOrLabeledValue(item, label, formatCount(count, resolveNumberFormat('count', item, settings)));
  },
});

export const labeledTextSpec = (
  type: string, name: string, desc: string, cat: string, color: string, label: string,
  pick: (ctx: RenderContext) => string | null | undefined, mod?: (item: WidgetItem) => string | undefined,
): WidgetSpec => ({
  type, name, desc, cat, color, raw: true, label, mod,
  render: (item, ctx) => { const v = pick(ctx); return v ? formatRawOrLabeledValue(item, label, v) : null; },
});
