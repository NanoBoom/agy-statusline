import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
  CustomKeybind,
  Widget,
  WidgetEditorDisplay,
  WidgetItem,
} from '../types/Widget';
import {
  formatPercent,
  formatTokens,
  resolveNumberFormat,
} from '../utils/number-format';
import { formatDurationMs, getSessionDurationMs } from '../utils/transcript';
import {
  makeEmptyFineProgressBar,
  makeEmptyLineProgressBar,
  makeEmptySliderBar,
  makeEmptyUsageProgressBar,
  makeFineProgressBar,
  makeLineProgressBar,
  makeSliderBar,
  makeUsageProgressBar,
} from './shared/progress-bar';
import { PREVIEW_DATA } from './shared/preview-data';
import { PLACEHOLDER_VALUE, formatRawOrLabeledValue } from './shared/raw-or-labeled';

function sumFinite(...vals: (number | null | undefined)[]): number | null {
  const valid = vals.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  return valid.length > 0 ? valid.reduce((a, b) => a + b, 0) : null;
}

function resolveCurrentUsageObj(context: RenderContext) {
  const cw = context.isPreview ? PREVIEW_DATA.context_window : context.data?.context_window;
  const cu = cw?.current_usage;
  return cu && typeof cu === 'object' ? cu : null;
}

export class ContextPercentageWidget implements Widget {
  getDefaultColor(): string { return 'yellow'; }
  getDescription(): string { return 'Percentage of context window used (or remaining)'; }
  getDisplayName(): string { return 'Context Percentage'; }
  getCategory(): string { return 'Context'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(item: WidgetItem): string {
    return item.metadata?.inverse === 'true' ? 'Ctx Left: ' : 'Ctx: ';
  }
  getCustomKeybinds(): CustomKeybind[] {
    return [{ key: 'u', label: '(u)sed/remaining toggle', action: 'toggle-inverse' }];
  }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    return {
      displayText: this.getDisplayName(),
      modifierText: item.metadata?.inverse === 'true' ? '(remaining)' : undefined,
    };
  }
  handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
    if (action !== 'toggle-inverse') return null;
    const next = item.metadata?.inverse === 'true' ? 'false' : 'true';
    return { ...item, metadata: { ...(item.metadata ?? {}), inverse: next } };
  }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const cw = context.isPreview ? PREVIEW_DATA.context_window : context.data?.context_window;
    const inverse = item.metadata?.inverse === 'true';
    let pct = inverse ? cw?.remaining_percentage : cw?.used_percentage;
    if (typeof pct !== 'number' || !Number.isFinite(pct)) {
      if (inverse && typeof cw?.used_percentage === 'number' && Number.isFinite(cw.used_percentage)) {
        pct = Math.max(0, 100 - cw.used_percentage);
      } else {
        return formatRawOrLabeledValue(item, this.getLabelPrefix(item), `${PLACEHOLDER_VALUE}%`);
      }
    }
    const fmt = resolveNumberFormat('percent', item, settings);
    return formatRawOrLabeledValue(item, this.getLabelPrefix(item), formatPercent(pct, fmt, 1));
  }
}

export class ContextPercentageUsableWidget implements Widget {
  getDefaultColor(): string { return 'yellow'; }
  getDescription(): string { return 'Context usage scaled against 80% auto-compact threshold'; }
  getDisplayName(): string { return 'Context % (Usable)'; }
  getCategory(): string { return 'Context'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(item: WidgetItem): string {
    return item.metadata?.inverse === 'true' ? 'Usable Left: ' : 'Usable: ';
  }
  getCustomKeybinds(): CustomKeybind[] {
    return [{ key: 'u', label: '(u)sed/remaining toggle', action: 'toggle-inverse' }];
  }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    return {
      displayText: this.getDisplayName(),
      modifierText: item.metadata?.inverse === 'true' ? '(remaining)' : undefined,
    };
  }
  handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
    if (action !== 'toggle-inverse') return null;
    const next = item.metadata?.inverse === 'true' ? 'false' : 'true';
    return { ...item, metadata: { ...(item.metadata ?? {}), inverse: next } };
  }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const cw = context.isPreview ? PREVIEW_DATA.context_window : context.data?.context_window;
    const used = cw?.used_percentage;
    if (typeof used !== 'number' || !Number.isFinite(used)) {
      return formatRawOrLabeledValue(item, this.getLabelPrefix(item), `${PLACEHOLDER_VALUE}%`);
    }
    const usableUsed = Math.min(100, (used / 80) * 100);
    const val = item.metadata?.inverse === 'true' ? Math.max(0, 100 - usableUsed) : usableUsed;
    const fmt = resolveNumberFormat('percent', item, settings);
    return formatRawOrLabeledValue(item, this.getLabelPrefix(item), formatPercent(val, fmt, 1));
  }
}

type BarMode = 'progress-short' | 'progress' | 'slider' | 'slider-only' | 'line' | 'fine';
const BAR_MODES: BarMode[] = ['progress-short', 'progress', 'slider', 'slider-only', 'line', 'fine'];

function formatContextBarBody(mode: BarMode, pct: number | null, pctDisplay: string): string {
  if (mode === 'slider-only') {
    return pct === null ? makeEmptySliderBar(10) : makeSliderBar(pct, 10);
  }
  const bar =
    mode === 'slider' ? (pct === null ? makeEmptySliderBar(10) : makeSliderBar(pct, 10)) :
    mode === 'line' ? (pct === null ? makeEmptyLineProgressBar(12) : makeLineProgressBar(pct, 12)) :
    mode === 'fine' ? (pct === null ? makeEmptyFineProgressBar(15) : makeFineProgressBar(pct, 15)) :
    mode === 'progress' ? (pct === null ? makeEmptyUsageProgressBar(24) : makeUsageProgressBar(pct, 24)) :
    (pct === null ? makeEmptyUsageProgressBar(10) : makeUsageProgressBar(pct, 10));
  return `${bar} ${pctDisplay}`;
}

export class ContextBarWidget implements Widget {
  getDefaultColor(): string { return 'yellow'; }
  getDescription(): string { return 'Visual progress bar for context window utilization'; }
  getDisplayName(): string { return 'Context Bar'; }
  getCategory(): string { return 'Context'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(): string { return 'Context: '; }
  getCustomKeybinds(): CustomKeybind[] {
    return [{ key: 'p', label: '(p)rogress bar style', action: 'toggle-progress' }];
  }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    const mode = (item.metadata?.display as BarMode) || 'progress-short';
    return { displayText: this.getDisplayName(), modifierText: `(${mode})` };
  }
  handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
    if (action !== 'toggle-progress') return null;
    const cur = (item.metadata?.display as BarMode) || 'progress-short';
    const next = BAR_MODES[(BAR_MODES.indexOf(cur) + 1) % BAR_MODES.length];
    return { ...item, metadata: { ...(item.metadata ?? {}), display: next } };
  }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const cw = context.isPreview ? PREVIEW_DATA.context_window : context.data?.context_window;
    const pct = cw?.used_percentage;
    const mode = (item.metadata?.display as BarMode) || 'progress-short';

    if (typeof pct !== 'number' || !Number.isFinite(pct)) {
      return formatRawOrLabeledValue(
        item,
        this.getLabelPrefix(),
        formatContextBarBody(mode, null, `${PLACEHOLDER_VALUE}%`),
      );
    }

    const clamped = Math.min(100, Math.max(0, pct));
    const pctFmt = resolveNumberFormat('percent', item, settings);
    const pctDisplay = formatPercent(clamped, pctFmt, 1);
    return formatRawOrLabeledValue(
      item,
      this.getLabelPrefix(),
      formatContextBarBody(mode, clamped, pctDisplay),
    );
  }
}

export class ContextLengthWidget implements Widget {
  getDefaultColor(): string { return 'blue'; }
  getDescription(): string { return 'Current active context token length'; }
  getDisplayName(): string { return 'Context Length'; }
  getCategory(): string { return 'Context'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(): string { return 'Ctx: '; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const cu = resolveCurrentUsageObj(context);
    const total = cu
      ? sumFinite(cu.input_tokens, cu.cache_creation_input_tokens, cu.cache_read_input_tokens)
      : null;
    if (total === null) {
      return formatRawOrLabeledValue(item, this.getLabelPrefix(), PLACEHOLDER_VALUE);
    }
    const fmt = resolveNumberFormat('token', item, settings);
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatTokens(total, fmt));
  }
}

export class ContextWindowWidget implements Widget {
  getDefaultColor(): string { return 'blue'; }
  getDescription(): string { return 'Total model context window capacity'; }
  getDisplayName(): string { return 'Context Window'; }
  getCategory(): string { return 'Context'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(): string { return 'Window: '; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const cw = context.isPreview ? PREVIEW_DATA.context_window : context.data?.context_window;
    const size = cw?.context_window_size;
    if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) {
      return formatRawOrLabeledValue(item, this.getLabelPrefix(), PLACEHOLDER_VALUE);
    }
    const fmt = resolveNumberFormat('token', item, settings);
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatTokens(size, fmt));
  }
}

export class Exceeds200kWidget implements Widget {
  getDefaultColor(): string { return 'brightRed'; }
  getDescription(): string { return 'Warning badge when conversation context exceeds 200k tokens'; }
  getDisplayName(): string { return 'Exceeds 200k'; }
  getCategory(): string { return 'Context'; }
  supportsRawValue(): boolean { return false; }
  supportsColors(): boolean { return true; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(_item: WidgetItem, context: RenderContext): string | null {
    const exceeds = context.isPreview ? true : context.data?.exceeds_200k_tokens;
    return exceeds ? '>200k' : null;
  }
}

export class TokensInputWidget implements Widget {
  getDefaultColor(): string { return 'blue'; }
  getDescription(): string { return 'Cumulative input tokens across the session'; }
  getDisplayName(): string { return 'Tokens Input'; }
  getCategory(): string { return 'Tokens'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(): string { return 'In: '; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const cw = context.isPreview ? PREVIEW_DATA.context_window : context.data?.context_window;
    const val = cw?.total_input_tokens;
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      return formatRawOrLabeledValue(item, this.getLabelPrefix(), PLACEHOLDER_VALUE);
    }
    const fmt = resolveNumberFormat('token', item, settings);
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatTokens(val, fmt));
  }
}

export class TokensOutputWidget implements Widget {
  getDefaultColor(): string { return 'blue'; }
  getDescription(): string { return 'Cumulative output tokens across the session'; }
  getDisplayName(): string { return 'Tokens Output'; }
  getCategory(): string { return 'Tokens'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(): string { return 'Out: '; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const cw = context.isPreview ? PREVIEW_DATA.context_window : context.data?.context_window;
    const val = cw?.total_output_tokens;
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      return formatRawOrLabeledValue(item, this.getLabelPrefix(), PLACEHOLDER_VALUE);
    }
    const fmt = resolveNumberFormat('token', item, settings);
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatTokens(val, fmt));
  }
}

export class TokensCachedWidget implements Widget {
  getDefaultColor(): string { return 'blue'; }
  getDescription(): string { return 'Current turn cached tokens (read + creation)'; }
  getDisplayName(): string { return 'Tokens Cached'; }
  getCategory(): string { return 'Tokens'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(): string { return 'Cached: '; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const cu = resolveCurrentUsageObj(context);
    const val = cu
      ? sumFinite(cu.cache_read_input_tokens, cu.cache_creation_input_tokens)
      : null;
    if (val === null) {
      return formatRawOrLabeledValue(item, this.getLabelPrefix(), PLACEHOLDER_VALUE);
    }
    const fmt = resolveNumberFormat('token', item, settings);
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatTokens(val, fmt));
  }
}

export class TokensTotalWidget implements Widget {
  getDefaultColor(): string { return 'blue'; }
  getDescription(): string { return 'Cumulative total tokens (input + output)'; }
  getDisplayName(): string { return 'Tokens Total'; }
  getCategory(): string { return 'Tokens'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(): string { return 'Total: '; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const cw = context.isPreview ? PREVIEW_DATA.context_window : context.data?.context_window;
    const val = sumFinite(cw?.total_input_tokens, cw?.total_output_tokens);
    if (val === null) {
      return formatRawOrLabeledValue(item, this.getLabelPrefix(), PLACEHOLDER_VALUE);
    }
    const fmt = resolveNumberFormat('token', item, settings);
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatTokens(val, fmt));
  }
}

export class CacheReadWidget implements Widget {
  getDefaultColor(): string { return 'cyan'; }
  getDescription(): string { return 'Current turn prompt cache read tokens'; }
  getDisplayName(): string { return 'Cache Read'; }
  getCategory(): string { return 'Tokens'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(): string { return 'Cache Read: '; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const cu = resolveCurrentUsageObj(context);
    const val = cu?.cache_read_input_tokens;
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      return formatRawOrLabeledValue(item, this.getLabelPrefix(), PLACEHOLDER_VALUE);
    }
    const fmt = resolveNumberFormat('token', item, settings);
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatTokens(val, fmt));
  }
}

export class CacheWriteWidget implements Widget {
  getDefaultColor(): string { return 'cyan'; }
  getDescription(): string { return 'Current turn prompt cache creation tokens'; }
  getDisplayName(): string { return 'Cache Write'; }
  getCategory(): string { return 'Tokens'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(): string { return 'Cache Write: '; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const cu = resolveCurrentUsageObj(context);
    const val = cu?.cache_creation_input_tokens;
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      return formatRawOrLabeledValue(item, this.getLabelPrefix(), PLACEHOLDER_VALUE);
    }
    const fmt = resolveNumberFormat('token', item, settings);
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatTokens(val, fmt));
  }
}

export class CacheHitRateWidget implements Widget {
  getDefaultColor(): string { return 'green'; }
  getDescription(): string { return 'Current prompt cache hit percentage'; }
  getDisplayName(): string { return 'Cache Hit Rate'; }
  getCategory(): string { return 'Tokens'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(): string { return 'Cache Hit: '; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const cu = resolveCurrentUsageObj(context);
    if (!cu) {
      return formatRawOrLabeledValue(item, this.getLabelPrefix(), `${PLACEHOLDER_VALUE}%`);
    }
    const read = cu.cache_read_input_tokens ?? 0;
    const denom = (cu.input_tokens ?? 0) + (cu.cache_creation_input_tokens ?? 0) + read;
    if (denom <= 0) {
      return formatRawOrLabeledValue(item, this.getLabelPrefix(), `${PLACEHOLDER_VALUE}%`);
    }
    const fmt = resolveNumberFormat('percent', item, settings);
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatPercent((read / denom) * 100, fmt, 1));
  }
}

export class ContextRemainingWidget implements Widget {
  getDefaultColor(): string { return 'blue'; }
  getDescription(): string { return 'Remaining tokens available in the context window'; }
  getDisplayName(): string { return 'Context Remaining'; }
  getCategory(): string { return 'Context'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(): string { return 'Remaining: '; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const cw = context.isPreview ? PREVIEW_DATA.context_window : context.data?.context_window;
    const size = cw?.context_window_size;
    if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) {
      return formatRawOrLabeledValue(item, this.getLabelPrefix(), PLACEHOLDER_VALUE);
    }
    const cu = resolveCurrentUsageObj(context);
    const used = cu
      ? sumFinite(cu.input_tokens, cu.cache_creation_input_tokens, cu.cache_read_input_tokens)
      : (typeof cw?.used_percentage === 'number' && Number.isFinite(cw.used_percentage)
          ? Math.round((cw.used_percentage / 100) * size)
          : null);
    if (used === null) {
      return formatRawOrLabeledValue(item, this.getLabelPrefix(), PLACEHOLDER_VALUE);
    }
    const rem = Math.max(0, size - used);
    const fmt = resolveNumberFormat('token', item, settings);
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatTokens(rem, fmt));
  }
}

function renderTokenSpeed(
  item: WidgetItem,
  context: RenderContext,
  settings: Settings,
  label: string,
  metricKey: 'inputTps' | 'outputTps' | 'totalTps',
  selectTokens: (cw: NonNullable<typeof PREVIEW_DATA.context_window>) => number | null,
): string | null {
  let tps: number | null = null;

  if (context.isPreview) {
    const cw = PREVIEW_DATA.context_window;
    if (cw) {
      const tokens = selectTokens(cw);
      const ms = PREVIEW_DATA.cost?.total_duration_ms ?? 1512000;
      if (tokens !== null && Number.isFinite(ms) && ms >= 1000) {
        tps = tokens / (ms / 1000);
      }
    }
  } else {
    const liveTps = context.tokenSpeed?.[metricKey];
    if (typeof liveTps === 'number' && Number.isFinite(liveTps) && liveTps > 0) {
      tps = liveTps;
    } else {
      const cw = context.data?.context_window;
      if (cw) {
        const tokens = selectTokens(cw);
        const ms =
          context.tokenSpeed !== undefined
            ? (typeof context.data?.cost?.total_duration_ms === 'number' &&
              Number.isFinite(context.data.cost.total_duration_ms)
                ? context.data.cost.total_duration_ms
                : null)
            : (context.sessionDurationMs ?? getSessionDurationMs(context.data));
        if (tokens !== null && tokens > 0 && typeof ms === 'number' && Number.isFinite(ms) && ms >= 1000) {
          tps = tokens / (ms / 1000);
        }
      }
    }
  }

  if (tps === null) {
    return formatRawOrLabeledValue(item, label, `${PLACEHOLDER_VALUE} tok/s`);
  }

  const fmt = resolveNumberFormat('speed', item, settings);
  const prec = fmt.precision ?? (fmt.style === 'whole' ? 0 : 1);
  const formatted = `${Number(tps.toFixed(prec))} tok/s`;
  return formatRawOrLabeledValue(item, label, formatted);
}

export class InputSpeedWidget implements Widget {
  getDefaultColor(): string { return 'cyan'; }
  getDescription(): string { return 'Recent input token throughput (tok/s)'; }
  getDisplayName(): string { return 'Input Speed'; }
  getCategory(): string { return 'Tokens'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(): string { return 'In: '; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    return renderTokenSpeed(
      item,
      context,
      settings,
      this.getLabelPrefix(),
      'inputTps',
      (cw) => cw.total_input_tokens ?? null,
    );
  }
}

export class OutputSpeedWidget implements Widget {
  getDefaultColor(): string { return 'green'; }
  getDescription(): string { return 'Recent output token throughput (tok/s)'; }
  getDisplayName(): string { return 'Output Speed'; }
  getCategory(): string { return 'Tokens'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(): string { return 'Out: '; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    return renderTokenSpeed(
      item,
      context,
      settings,
      this.getLabelPrefix(),
      'outputTps',
      (cw) => cw.total_output_tokens ?? null,
    );
  }
}

export class TotalSpeedWidget implements Widget {
  getDefaultColor(): string { return 'blue'; }
  getDescription(): string { return 'Combined input + output token throughput (tok/s)'; }
  getDisplayName(): string { return 'Total Speed'; }
  getCategory(): string { return 'Tokens'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(): string { return 'Speed: '; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    return renderTokenSpeed(
      item,
      context,
      settings,
      this.getLabelPrefix(),
      'totalTps',
      (cw) => sumFinite(cw.total_input_tokens, cw.total_output_tokens),
    );
  }
}

void formatDurationMs;
