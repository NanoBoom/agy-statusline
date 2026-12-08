import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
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
import { makeLineProgressBar, makeSliderBar, makeUsageProgressBar } from './shared/progress-bar';
import { formatRawOrLabeledValue } from './shared/raw-or-labeled';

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
    if (!quota || typeof quota !== 'object') return null;

    const bucketFilter = item.metadata?.bucket;
    const inverse = item.metadata?.inverse === 'true';
    const display = item.metadata?.display ?? 'percent';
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

    if (parts.length === 0) return null;
    return formatRawOrLabeledValue(item, this.getLabelPrefix(item), parts.join(' / '));
  }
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
    if (!quota || typeof quota !== 'object') return null;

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
    return null;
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
    if (typeof usd !== 'number' || !Number.isFinite(usd)) return null;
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
    if (typeof usd !== 'number' || !Number.isFinite(usd)) return null;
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
    if (typeof ms !== 'number' || !Number.isFinite(ms)) return null;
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
    if (typeof usd !== 'number' || !Number.isFinite(usd)) return null;
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 60_000) return null;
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
    if (!quota || typeof quota !== 'object') return null;
    const bucketFilter = item.metadata?.bucket;
    const inverse = item.metadata?.inverse === 'true';
    const mode = item.metadata?.display ?? 'progress-short';
    const pctFmt = resolveNumberFormat('percent', item, settings);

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
    return null;
  }
}
