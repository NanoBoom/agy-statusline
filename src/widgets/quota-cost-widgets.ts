import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type { QuotaBucket } from '../types/StatusJSON';
import type {
  CustomKeybind,
  HideableState,
  Widget,
  WidgetEditorDisplay,
  WidgetItem,
} from '../types/Widget';
import {
  formatCount,
  formatCurrency,
  formatPercent,
  resolveNumberFormat,
} from '../utils/number-format';
import { formatDurationMs, getSessionDurationMs } from '../utils/transcript';
import { isHidden } from './shared/hideable';
import { PREVIEW_DATA } from './shared/preview-data';
import {
  makeEmptyLineProgressBar,
  makeEmptySliderBar,
  makeEmptyUsageProgressBar,
  makeLineProgressBar,
  makeSliderBar,
  makeUsageProgressBar,
} from './shared/progress-bar';
import { PLACEHOLDER_VALUE, formatRawOrLabeledValue } from './shared/raw-or-labeled';

function formatQuotaPlaceholder(display: string, includePercentWhenText: boolean): string {
  if (display === 'progress') return `${makeEmptyUsageProgressBar(16)} ${PLACEHOLDER_VALUE}%`;
  if (display === 'progress-short') return `${makeEmptyUsageProgressBar(8)} ${PLACEHOLDER_VALUE}%`;
  return includePercentWhenText ? `${PLACEHOLDER_VALUE}%` : PLACEHOLDER_VALUE;
}

function formatCountdownSeconds(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

export class QuotaWidget implements Widget {
  getDefaultColor(): string { return 'magenta'; }
  getDescription(): string { return 'Antigravity quota buckets (remaining percentage or credits)'; }
  getDisplayName(): string { return 'Quota'; }
  getCategory(): string { return 'Quota & Cost'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(item: WidgetItem): string {
    return item.metadata?.inverse === 'true' ? 'Quota Used: ' : 'Quota: ';
  }
  getCustomKeybinds(): CustomKeybind[] {
    return [
      { key: 'p', label: '(p)rogress/percent', action: 'cycle-display' },
      { key: 'u', label: '(u)sed/remaining', action: 'toggle-inverse' },
    ];
  }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    const mods: string[] = [];
    if (item.metadata?.display && item.metadata.display !== 'percent') mods.push(item.metadata.display);
    if (item.metadata?.inverse === 'true') mods.push('used');
    if (item.metadata?.bucket) mods.push(item.metadata.bucket);
    return { displayText: this.getDisplayName(), modifierText: mods.length ? `(${mods.join(', ')})` : undefined };
  }
  handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
    if (action === 'cycle-display') {
      const modes = ['percent', 'progress-short', 'progress'];
      const cur = item.metadata?.display ?? 'percent';
      const next = modes[(modes.indexOf(cur) + 1) % modes.length];
      return { ...item, metadata: { ...(item.metadata ?? {}), display: next } };
    }
    if (action === 'toggle-inverse') {
      const next = item.metadata?.inverse === 'true' ? 'false' : 'true';
      return { ...item, metadata: { ...(item.metadata ?? {}), inverse: next } };
    }
    return null;
  }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const quota = context.isPreview ? PREVIEW_DATA.quota : context.data?.quota;
    const display = item.metadata?.display ?? 'percent';
    if (!quota || typeof quota !== 'object') {
      return formatRawOrLabeledValue(
        item,
        this.getLabelPrefix(item),
        formatQuotaPlaceholder(display, false),
      );
    }

    const bucketFilter = item.metadata?.bucket;
    const inverse = item.metadata?.inverse === 'true';
    const pctFmt = resolveNumberFormat('percent', item, settings);
    const countFmt = resolveNumberFormat('count', item, settings);

    const entries = Object.entries(quota).filter(([k]) => !bucketFilter || k === bucketFilter);
    const parts: string[] = [];

    for (const [key, bucket] of entries) {
      if (!bucket) continue;
      if (bucket.disabled) {
        parts.push(`${key} disabled`);
        continue;
      }
      if (typeof bucket.remaining_fraction === 'number' && Number.isFinite(bucket.remaining_fraction)) {
        const remPct = Math.min(100, Math.max(0, bucket.remaining_fraction * 100));
        const pct = inverse ? Math.max(0, 100 - remPct) : remPct;
        const pctText = formatPercent(pct, pctFmt, 1);
        if (display === 'progress') {
          parts.push(`${key} ${makeUsageProgressBar(pct, 16)} ${pctText}`);
        } else if (display === 'progress-short') {
          parts.push(`${key} ${makeUsageProgressBar(pct, 8)} ${pctText}`);
        } else {
          parts.push(`${key} ${pctText}`);
        }
      } else if (typeof bucket.remaining_amount === 'number' && Number.isFinite(bucket.remaining_amount)) {
        parts.push(`${key} ${formatCount(bucket.remaining_amount, countFmt)}`);
      }
    }

    if (parts.length === 0) {
      return formatRawOrLabeledValue(
        item,
        this.getLabelPrefix(item),
        formatQuotaPlaceholder(display, false),
      );
    }
    return formatRawOrLabeledValue(item, this.getLabelPrefix(item), parts.join(' / '));
  }
}

type QuotaBucketSlot = 'gemini-5h' | 'gemini-weekly' | 'other-5h' | 'other-weekly';

const EXACT_QUOTA_KEYS: Record<QuotaBucketSlot, readonly string[]> = {
  'gemini-5h': ['gemini-5h'],
  'gemini-weekly': ['gemini-weekly'],
  'other-5h': ['3p-5h', 'other-5h'],
  'other-weekly': ['3p-weekly', 'other-weekly'],
};

function isRenderableQuotaBucket(bucket: QuotaBucket | null | undefined): bucket is QuotaBucket {
  if (!bucket || typeof bucket !== 'object') return false;
  if (bucket.disabled === true) return true;
  if (typeof bucket.remaining_fraction === 'number' && Number.isFinite(bucket.remaining_fraction)) return true;
  if (typeof bucket.remaining_amount === 'number' && Number.isFinite(bucket.remaining_amount)) return true;
  return false;
}

function findQuotaBucket(
  quota: Record<string, QuotaBucket | null | undefined>,
  slot: QuotaBucketSlot,
): QuotaBucket | null {
  for (const exactKey of EXACT_QUOTA_KEYS[slot]) {
    if (Object.hasOwn(quota, exactKey)) {
      const candidate = quota[exactKey];
      if (isRenderableQuotaBucket(candidate)) return candidate;
    }
  }

  const isGemini = slot.startsWith('gemini-');
  const windowPattern = slot.endsWith('-5h') ? /(?:^|[-_])5h(?:$|[-_])/i : /(?:^|[-_])weekly(?:$|[-_])/i;

  for (const [key, bucket] of Object.entries(quota)) {
    if (!isRenderableQuotaBucket(bucket)) continue;
    const lower = key.toLowerCase();
    if (isGemini) {
      if (lower.includes('gemini') && windowPattern.test(lower)) return bucket;
    } else if (!lower.includes('gemini') && (lower.includes('-') || lower.includes('_')) && windowPattern.test(lower)) {
      return bucket;
    }
  }

  return null;
}

function formatSingleQuotaBucketValue(
  bucket: QuotaBucket,
  item: WidgetItem,
  settings: Settings,
): string | null {
  if (bucket.disabled) return 'disabled';

  const inverse = item.metadata?.inverse === 'true';
  const display = item.metadata?.display ?? 'percent';

  if (typeof bucket.remaining_fraction === 'number' && Number.isFinite(bucket.remaining_fraction)) {
    const pctFmt = resolveNumberFormat('percent', item, settings);
    const remPct = Math.min(100, Math.max(0, bucket.remaining_fraction * 100));
    const pct = inverse ? Math.max(0, 100 - remPct) : remPct;
    const pctText = formatPercent(pct, pctFmt, 1);
    if (display === 'progress') {
      return `${makeUsageProgressBar(pct, 16)} ${pctText}`;
    }
    if (display === 'progress-short') {
      return `${makeUsageProgressBar(pct, 8)} ${pctText}`;
    }
    return pctText;
  }

  if (typeof bucket.remaining_amount === 'number' && Number.isFinite(bucket.remaining_amount)) {
    const countFmt = resolveNumberFormat('count', item, settings);
    return formatCount(bucket.remaining_amount, countFmt);
  }

  return null;
}

abstract class ScopedQuotaWidget implements Widget {
  protected abstract getSlot(): QuotaBucketSlot;
  protected abstract getRemainingLabelPrefix(): string;
  protected abstract getUsedLabelPrefix(): string;

  abstract getDescription(): string;
  abstract getDisplayName(): string;

  getDefaultColor(): string { return 'magenta'; }
  getCategory(): string { return 'Quota & Cost'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(item: WidgetItem): string {
    return item.metadata?.inverse === 'true' ? this.getUsedLabelPrefix() : this.getRemainingLabelPrefix();
  }
  getCustomKeybinds(): CustomKeybind[] {
    return [
      { key: 'p', label: '(p)rogress/percent', action: 'cycle-display' },
      { key: 'u', label: '(u)sed/remaining', action: 'toggle-inverse' },
    ];
  }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    const mods: string[] = [];
    if (item.metadata?.display && item.metadata.display !== 'percent') mods.push(item.metadata.display);
    if (item.metadata?.inverse === 'true') mods.push('used');
    return { displayText: this.getDisplayName(), modifierText: mods.length ? `(${mods.join(', ')})` : undefined };
  }
  handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
    if (action === 'cycle-display') {
      const modes = ['percent', 'progress-short', 'progress'];
      const cur = item.metadata?.display ?? 'percent';
      const next = modes[(modes.indexOf(cur) + 1) % modes.length];
      return { ...item, metadata: { ...(item.metadata ?? {}), display: next } };
    }
    if (action === 'toggle-inverse') {
      const next = item.metadata?.inverse === 'true' ? 'false' : 'true';
      return { ...item, metadata: { ...(item.metadata ?? {}), inverse: next } };
    }
    return null;
  }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const quota = context.isPreview ? PREVIEW_DATA.quota : context.data?.quota;
    const display = item.metadata?.display ?? 'percent';
    const bucket = quota && typeof quota === 'object' ? findQuotaBucket(quota, this.getSlot()) : null;
    const value = bucket ? formatSingleQuotaBucketValue(bucket, item, settings) : null;

    return formatRawOrLabeledValue(
      item,
      this.getLabelPrefix(item),
      value ?? formatQuotaPlaceholder(display, true),
    );
  }
}

export class Gemini5hQuotaWidget extends ScopedQuotaWidget {
  protected getSlot(): QuotaBucketSlot { return 'gemini-5h'; }
  protected getRemainingLabelPrefix(): string { return 'Gemini 5h: '; }
  protected getUsedLabelPrefix(): string { return 'Gemini 5h Used: '; }
  getDescription(): string { return 'Antigravity Gemini 5-hour rolling quota (remaining percentage or credits)'; }
  getDisplayName(): string { return 'Gemini 5h Quota'; }
}

export class GeminiWeeklyQuotaWidget extends ScopedQuotaWidget {
  protected getSlot(): QuotaBucketSlot { return 'gemini-weekly'; }
  protected getRemainingLabelPrefix(): string { return 'Gemini Weekly: '; }
  protected getUsedLabelPrefix(): string { return 'Gemini Weekly Used: '; }
  getDescription(): string { return 'Antigravity Gemini weekly quota (remaining percentage or credits)'; }
  getDisplayName(): string { return 'Gemini Weekly Quota'; }
}

export class Other5hQuotaWidget extends ScopedQuotaWidget {
  protected getSlot(): QuotaBucketSlot { return 'other-5h'; }
  protected getRemainingLabelPrefix(): string { return 'Other 5h: '; }
  protected getUsedLabelPrefix(): string { return 'Other 5h Used: '; }
  getDescription(): string { return 'Antigravity other/3p (Claude/GPT) 5-hour rolling quota (remaining percentage or credits)'; }
  getDisplayName(): string { return 'Other 5h Quota'; }
}

export class OtherWeeklyQuotaWidget extends ScopedQuotaWidget {
  protected getSlot(): QuotaBucketSlot { return 'other-weekly'; }
  protected getRemainingLabelPrefix(): string { return 'Other Weekly: '; }
  protected getUsedLabelPrefix(): string { return 'Other Weekly Used: '; }
  getDescription(): string { return 'Antigravity other/3p (Claude/GPT) weekly quota (remaining percentage or credits)'; }
  getDisplayName(): string { return 'Other Weekly Quota'; }
}

export class QuotaResetTimerWidget implements Widget {
  getDefaultColor(): string { return 'magenta'; }
  getDescription(): string { return 'Time remaining until quota bucket resets'; }
  getDisplayName(): string { return 'Quota Reset Timer'; }
  getCategory(): string { return 'Quota & Cost'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return 'Reset: '; }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    return {
      displayText: this.getDisplayName(),
      modifierText: item.metadata?.bucket ? `(${item.metadata.bucket})` : undefined,
    };
  }
  render(item: WidgetItem, context: RenderContext): string | null {
    const quota = context.isPreview ? PREVIEW_DATA.quota : context.data?.quota;
    if (!quota || typeof quota !== 'object') {
      return formatRawOrLabeledValue(item, this.getLabelPrefix(), PLACEHOLDER_VALUE);
    }

    const bucketFilter = item.metadata?.bucket;
    const entries = Object.entries(quota).filter(([k]) => !bucketFilter || k === bucketFilter);

    for (const [, bucket] of entries) {
      if (!bucket) continue;
      if (typeof bucket.reset_in_seconds === 'number' && Number.isFinite(bucket.reset_in_seconds)) {
        return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatCountdownSeconds(bucket.reset_in_seconds));
      }
      if (typeof bucket.reset_time === 'string') {
        const ms = Date.parse(bucket.reset_time);
        if (Number.isFinite(ms)) {
          const secs = Math.max(0, Math.floor((ms - Date.now()) / 1000));
          return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatCountdownSeconds(secs));
        }
      }
    }
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), PLACEHOLDER_VALUE);
  }
}

export class SessionCostWidget implements Widget {
  getDefaultColor(): string { return 'yellow'; }
  getDescription(): string { return 'Estimated session spend in USD (including subagents)'; }
  getDisplayName(): string { return 'Session Cost'; }
  getCategory(): string { return 'Quota & Cost'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(): string { return 'Cost: '; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const cost = context.isPreview ? PREVIEW_DATA.cost : context.data?.cost;
    const usd = cost?.total_usd ?? cost?.total_cost_usd;
    if (typeof usd !== 'number' || !Number.isFinite(usd)) {
      return formatRawOrLabeledValue(item, this.getLabelPrefix(), `$${PLACEHOLDER_VALUE}`);
    }
    const fmt = resolveNumberFormat('currency', item, settings);
    const formatted = formatCurrency(usd, fmt, 4);
    const prefix = cost?.estimated ? '~' : '';
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), `${prefix}${formatted}`);
  }
}

export class SubagentCostWidget implements Widget {
  getDefaultColor(): string { return 'yellow'; }
  getDescription(): string { return 'Estimated subagent spend in USD'; }
  getDisplayName(): string { return 'Subagent Cost'; }
  getCategory(): string { return 'Quota & Cost'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(): string { return 'Subagent Cost: '; }
  getHideableStates(): HideableState[] {
    return [{ key: 'zero', label: 'Hide when $0', defaultEnabled: true }];
  }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const cost = context.isPreview ? PREVIEW_DATA.cost : context.data?.cost;
    const usd = cost?.subagent_usd;
    if (typeof usd !== 'number' || !Number.isFinite(usd)) {
      return formatRawOrLabeledValue(item, this.getLabelPrefix(), `$${PLACEHOLDER_VALUE}`);
    }
    if (!context.isPreview && usd === 0 && isHidden(item, 'zero', this.getHideableStates())) return null;
    const fmt = resolveNumberFormat('currency', item, settings);
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatCurrency(usd, fmt, 4));
  }
}

export class SessionClockWidget implements Widget {
  getDefaultColor(): string { return 'yellow'; }
  getDescription(): string { return 'Elapsed time since session started'; }
  getDisplayName(): string { return 'Session Clock'; }
  getCategory(): string { return 'Session'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return '⏱ '; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext): string | null {
    const ms = context.isPreview
      ? (PREVIEW_DATA.cost?.total_duration_ms ?? 1512000)
      : (context.sessionDurationMs ?? getSessionDurationMs(context.data));
    if (typeof ms !== 'number' || !Number.isFinite(ms)) {
      return formatRawOrLabeledValue(item, this.getLabelPrefix(), PLACEHOLDER_VALUE);
    }
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatDurationMs(ms));
  }
}

export class SessionCostRateWidget implements Widget {
  getDefaultColor(): string { return 'yellow'; }
  getDescription(): string { return 'Estimated session burn rate ($/hr)'; }
  getDisplayName(): string { return 'Session Cost Rate'; }
  getCategory(): string { return 'Quota & Cost'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(): string { return ''; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const cost = context.isPreview ? PREVIEW_DATA.cost : context.data?.cost;
    const usd = cost?.total_usd ?? cost?.total_cost_usd;
    const ms = context.isPreview
      ? (PREVIEW_DATA.cost?.total_duration_ms ?? 1512000)
      : (context.sessionDurationMs ?? getSessionDurationMs(context.data));
    if (typeof usd !== 'number' || !Number.isFinite(usd) || typeof ms !== 'number' || !Number.isFinite(ms) || ms < 60_000) {
      return formatRawOrLabeledValue(item, '', `$${PLACEHOLDER_VALUE}/hr`);
    }
    const perHour = usd / (ms / 3_600_000);
    const fmt = resolveNumberFormat('currency', item, settings);
    return formatRawOrLabeledValue(item, '', `${formatCurrency(perHour, fmt, 2)}/hr`);
  }
}

export class QuotaBarWidget implements Widget {
  getDefaultColor(): string { return 'magenta'; }
  getDescription(): string { return 'Visual progress bar for Antigravity quota remaining/used'; }
  getDisplayName(): string { return 'Quota Bar'; }
  getCategory(): string { return 'Quota & Cost'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(item: WidgetItem): string {
    return item.metadata?.inverse === 'true' ? 'Quota Used: ' : 'Quota: ';
  }
  getCustomKeybinds(): CustomKeybind[] {
    return [
      { key: 'p', label: '(p)rogress bar style', action: 'toggle-progress' },
      { key: 'u', label: '(u)sed/remaining', action: 'toggle-inverse' },
    ];
  }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    const mode = item.metadata?.display ?? 'progress-short';
    const inv = item.metadata?.inverse === 'true' ? ', used' : '';
    return { displayText: this.getDisplayName(), modifierText: `(${mode}${inv})` };
  }
  handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
    if (action === 'toggle-progress') {
      const modes = ['progress-short', 'progress', 'slider', 'line'];
      const cur = item.metadata?.display ?? 'progress-short';
      const next = modes[(modes.indexOf(cur) + 1) % modes.length];
      return { ...item, metadata: { ...(item.metadata ?? {}), display: next } };
    }
    if (action === 'toggle-inverse') {
      const next = item.metadata?.inverse === 'true' ? 'false' : 'true';
      return { ...item, metadata: { ...(item.metadata ?? {}), inverse: next } };
    }
    return null;
  }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const quota = context.isPreview ? PREVIEW_DATA.quota : context.data?.quota;
    const bucketFilter = item.metadata?.bucket;
    const inverse = item.metadata?.inverse === 'true';
    const mode = item.metadata?.display ?? 'progress-short';
    const pctFmt = resolveNumberFormat('percent', item, settings);

    if (quota && typeof quota === 'object') {
      for (const [key, bucket] of Object.entries(quota)) {
        if (bucketFilter && key !== bucketFilter) continue;
        if (!bucket || typeof bucket.remaining_fraction !== 'number' || !Number.isFinite(bucket.remaining_fraction)) {
          continue;
        }
        const remPct = Math.min(100, Math.max(0, bucket.remaining_fraction * 100));
        const pct = inverse ? Math.max(0, 100 - remPct) : remPct;
        const pctText = formatPercent(pct, pctFmt, 1);
        const bar =
          mode === 'progress' ? makeUsageProgressBar(pct, 16) :
          mode === 'slider' ? makeSliderBar(pct, 10) :
          mode === 'line' ? makeLineProgressBar(pct, 10) :
          makeUsageProgressBar(pct, 8);
        return formatRawOrLabeledValue(item, this.getLabelPrefix(item), `${key} ${bar} ${pctText}`);
      }
    }

    const emptyBar =
      mode === 'progress' ? makeEmptyUsageProgressBar(16) :
      mode === 'slider' ? makeEmptySliderBar(10) :
      mode === 'line' ? makeEmptyLineProgressBar(10) :
      makeEmptyUsageProgressBar(8);
    return formatRawOrLabeledValue(item, this.getLabelPrefix(item), `${emptyBar} ${PLACEHOLDER_VALUE}%`);
  }
}
