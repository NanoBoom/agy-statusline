import * as os from 'node:os';
import * as path from 'node:path';
import { getColorLevelString, type Settings, type WidgetItem } from '../types/Settings';
import type { RenderContext } from '../types/RenderContext';
import type { QuotaBucket } from '../types/StatusJSON';
import type { HideableState } from '../types/Widget';
import { wrapOsc8Link } from '../utils/ansi';
import { getColorAnsiCode } from '../utils/colors';
import { runCustomCommand } from '../utils/custom-command';
import { formatCount, formatCurrency, formatPercent, formatTokens, resolveNumberFormat } from '../utils/number-format';
import { formatDurationMs, getSessionDurationMs, resolveThinkingEffort } from '../utils/transcript';
import { countSpec, cycleMeta, labeledTextSpec, toggleMeta, type WidgetSpec } from './factory';
import { getHideModifierText, isHidden } from './shared/hideable';
import { PREVIEW_DATA } from './shared/preview-data';
import {
  makeEmptyFineProgressBar, makeEmptyLineProgressBar, makeEmptySliderBar, makeEmptyUsageProgressBar,
  makeFineProgressBar, makeLineProgressBar, makeSliderBar, makeUsageProgressBar,
} from './shared/progress-bar';
import { PLACEHOLDER_VALUE, formatRawOrLabeledValue } from './shared/raw-or-labeled';

const d = (ctx: RenderContext) => (ctx.isPreview ? PREVIEW_DATA : ctx.data);
const cw = (ctx: RenderContext) => d(ctx)?.context_window;
const cu = (ctx: RenderContext) => { const u = cw(ctx)?.current_usage; return u && typeof u === 'object' ? u : null; };
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const sumFin = (...vals: (number | null | undefined)[]): number | null => {
  let sum = 0, any = false;
  for (let i = 0; i < vals.length; i++) { const v = vals[i]; if (fin(v)) { sum += v; any = true; } }
  return any ? sum : null;
};

const STATE_INFO: Record<string, [string, string, string]> = {
  idle: ['READY', '●', 'brightGreen'], working: ['WORKING', '⚙', 'brightCyan'], tool_use: ['TOOL', '🔧', 'brightMagenta'],
  reviewing: ['REVIEWING', '◆', 'brightYellow'], authenticating: ['AUTH', '🔑', 'yellow'],
  initializing: ['INIT', '⏳', 'cyan'], error: ['ERROR', '✖', 'brightRed'], thinking: ['THINKING', '◆', 'brightYellow'],
};
const EFFORT_COLORS: Record<string, string> = { low: 'green', medium: 'yellow', high: 'brightCyan', xhigh: 'magenta', max: 'brightMagenta' };
const IDLE_HIDE: HideableState[] = [{ key: 'idle', label: 'Hide when idle' }];
const UNAVAIL_HIDE: HideableState[] = [{ key: 'unavailable', label: 'Hide when unavailable' }];
const SANDBOX_HIDE: HideableState[] = [{ key: 'disabled', label: 'Hide when sandbox is off' }, { key: 'enabled', label: 'Hide when sandbox is on' }];
const SUBAGENT_HIDE: HideableState[] = [{ key: 'zero', label: 'Hide when 0 running', defaultEnabled: true }];
const ZERO_USD_HIDE: HideableState[] = [{ key: 'zero', label: 'Hide when $0', defaultEnabled: true }];

const BAR_MODES = ['progress-short', 'progress', 'slider', 'slider-only', 'line', 'fine'] as const;
const ctxBarBody = (mode: string, pct: number | null, pctDisp: string): string => {
  if (mode === 'slider-only') return pct === null ? makeEmptySliderBar(10) : makeSliderBar(pct, 10);
  const bar = mode === 'slider' ? (pct === null ? makeEmptySliderBar(10) : makeSliderBar(pct, 10))
    : mode === 'line' ? (pct === null ? makeEmptyLineProgressBar(12) : makeLineProgressBar(pct, 12))
    : mode === 'fine' ? (pct === null ? makeEmptyFineProgressBar(15) : makeFineProgressBar(pct, 15))
    : mode === 'progress' ? (pct === null ? makeEmptyUsageProgressBar(24) : makeUsageProgressBar(pct, 24))
    : (pct === null ? makeEmptyUsageProgressBar(10) : makeUsageProgressBar(pct, 10));
  return `${bar} ${pctDisp}`;
};

const tokenSpec = (type: string, name: string, desc: string, cat: string, color: string, label: string, pick: (ctx: RenderContext) => number | null | undefined): WidgetSpec => ({
  type, name, desc, cat, color, raw: true, numFmt: true, label,
  render: (item, ctx, settings) => {
    const v = pick(ctx);
    return formatRawOrLabeledValue(item, label, fin(v) ? formatTokens(v, resolveNumberFormat('token', item, settings)) : PLACEHOLDER_VALUE);
  },
});

const speedSpec = (type: string, name: string, desc: string, color: string, label: string, key: 'inputTps' | 'outputTps' | 'totalTps', pickTok: (c: NonNullable<typeof PREVIEW_DATA.context_window>) => number | null): WidgetSpec => ({
  type, name, desc, cat: 'Tokens', color, raw: true, numFmt: true, label,
  render(item, ctx, settings) {
    let tps: number | null = null;
    if (ctx.isPreview) {
      const tok = PREVIEW_DATA.context_window ? pickTok(PREVIEW_DATA.context_window) : null;
      const ms = PREVIEW_DATA.cost?.total_duration_ms ?? 1512000;
      if (tok !== null && fin(ms) && ms >= 1000) tps = tok / (ms / 1000);
    } else {
      const live = ctx.tokenSpeed?.[key];
      if (fin(live) && live > 0) tps = live;
      else if (ctx.data?.context_window) {
        const tok = pickTok(ctx.data.context_window);
        const ms = ctx.tokenSpeed !== undefined
          ? (fin(ctx.data.cost?.total_duration_ms) ? ctx.data.cost!.total_duration_ms : null)
          : (ctx.sessionDurationMs ?? getSessionDurationMs(ctx.data));
        if (tok !== null && tok > 0 && fin(ms) && ms >= 1000) tps = tok / (ms / 1000);
      }
    }
    if (tps === null) return formatRawOrLabeledValue(item, label, `${PLACEHOLDER_VALUE} tok/s`);
    const fmt = resolveNumberFormat('speed', item, settings);
    return formatRawOrLabeledValue(item, label, `${Number(tps.toFixed(fmt.precision ?? (fmt.style === 'whole' ? 0 : 1)))} tok/s`);
  },
});

type QuotaSlot = 'gemini-5h' | 'gemini-weekly' | 'other-5h' | 'other-weekly';
const QUOTA_EXACT: Record<QuotaSlot, readonly string[]> = {
  'gemini-5h': ['gemini-5h'], 'gemini-weekly': ['gemini-weekly'], 'other-5h': ['3p-5h', 'other-5h'], 'other-weekly': ['3p-weekly', 'other-weekly'],
};
const isRenderableBucket = (b: QuotaBucket | null | undefined): b is QuotaBucket =>
  Boolean(b && typeof b === 'object' && (b.disabled === true || fin(b.remaining_fraction) || fin(b.remaining_amount)));

function findQuotaBucket(quota: Record<string, QuotaBucket | null | undefined>, slot: QuotaSlot): QuotaBucket | null {
  for (const k of QUOTA_EXACT[slot]) if (Object.hasOwn(quota, k) && isRenderableBucket(quota[k])) return quota[k]!;
  const isGem = slot.startsWith('gemini-'), winRe = slot.endsWith('-5h') ? /(?:^|[-_])5h(?:$|[-_])/i : /(?:^|[-_])weekly(?:$|[-_])/i;
  for (const [k, b] of Object.entries(quota)) {
    if (!isRenderableBucket(b)) continue;
    const low = k.toLowerCase();
    if (isGem ? (low.includes('gemini') && winRe.test(low)) : (!low.includes('gemini') && (low.includes('-') || low.includes('_')) && winRe.test(low))) return b;
  }
  return null;
}

const quotaPlaceholder = (display: string, pct: boolean) =>
  display === 'progress' ? `${makeEmptyUsageProgressBar(16)} ${PLACEHOLDER_VALUE}%`
  : display === 'progress-short' ? `${makeEmptyUsageProgressBar(8)} ${PLACEHOLDER_VALUE}%`
  : pct ? `${PLACEHOLDER_VALUE}%` : PLACEHOLDER_VALUE;

function formatBucketVal(b: QuotaBucket, item: WidgetItem, settings: Settings): string | null {
  if (b.disabled) return 'disabled';
  const display = item.metadata?.display ?? 'percent';
  if (fin(b.remaining_fraction)) {
    const rem = Math.min(100, Math.max(0, b.remaining_fraction * 100));
    const pct = item.metadata?.inverse === 'true' ? Math.max(0, 100 - rem) : rem;
    const txt = formatPercent(pct, resolveNumberFormat('percent', item, settings), 1);
    return display === 'progress' ? `${makeUsageProgressBar(pct, 16)} ${txt}` : display === 'progress-short' ? `${makeUsageProgressBar(pct, 8)} ${txt}` : txt;
  }
  return fin(b.remaining_amount) ? formatCount(b.remaining_amount, resolveNumberFormat('count', item, settings)) : null;
}

const QUOTA_KEYS = [{ key: 'p', label: '(p)rogress/percent', action: 'cycle-display' }, { key: 'u', label: '(u)sed/remaining', action: 'toggle-inverse' }];
const quotaAction = (a: string, i: WidgetItem) => a === 'cycle-display' ? cycleMeta(i, 'display', ['percent', 'progress-short', 'progress']) : a === 'toggle-inverse' ? toggleMeta(i, 'inverse') : null;

const scopedQuotaSpec = (type: string, name: string, desc: string, slot: QuotaSlot, remLabel: string, usedLabel: string): WidgetSpec => {
  const lbl = (i: WidgetItem) => (i.metadata?.inverse === 'true' ? usedLabel : remLabel);
  return {
    type, name, desc, cat: 'Quota & Cost', color: 'magenta', raw: true, numFmt: true, label: lbl, keys: QUOTA_KEYS, action: quotaAction,
    mod: (i) => { const m = [i.metadata?.display && i.metadata.display !== 'percent' ? i.metadata.display : '', i.metadata?.inverse === 'true' ? 'used' : ''].filter(Boolean); return m.length ? `(${m.join(', ')})` : undefined; },
    render(item, ctx, settings) {
      const q = d(ctx)?.quota, b = q && typeof q === 'object' ? findQuotaBucket(q, slot) : null;
      return formatRawOrLabeledValue(item, lbl(item), (b ? formatBucketVal(b, item, settings) : null) ?? quotaPlaceholder(item.metadata?.display ?? 'percent', true));
    },
  };
};

const fmtCountdown = (secs: number): string => {
  const s = Math.max(0, Math.floor(secs)), days = Math.floor(s / 86400), hrs = Math.floor((s % 86400) / 3600), mins = Math.floor((s % 3600) / 60);
  return days > 0 ? `${days}d ${hrs}h` : hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
};
const toFishStyle = (dir: string) => dir.replace(/(^|[\\/])([^\\/]+)(?=[\\/])/g, (_, sep: string, part: string) => { const ch = [...part]; return sep + (ch[0] === '.' && ch.length > 1 ? '.' + ch[1] : (ch[0] ?? '')); });
const collapseHome = (dir: string) => { const h = os.homedir(); return h && (dir === h || dir.startsWith(h + path.sep) || dir.startsWith(h + '/')) ? '~' + dir.slice(h.length) : dir; };

export const LEGACY_QUOTA_SPEC: WidgetSpec = {
  type: 'quota', name: 'Quota', desc: 'Antigravity quota buckets (remaining percentage or credits)', cat: 'Quota & Cost', color: 'magenta', raw: true, numFmt: true,
  label: (i) => (i.metadata?.inverse === 'true' ? 'Quota Used: ' : 'Quota: '), keys: QUOTA_KEYS, action: quotaAction,
  mod: (i) => { const m = [i.metadata?.display && i.metadata.display !== 'percent' ? i.metadata.display : '', i.metadata?.inverse === 'true' ? 'used' : '', i.metadata?.bucket ?? ''].filter(Boolean); return m.length ? `(${m.join(', ')})` : undefined; },
  render(item, ctx, settings) {
    const q = d(ctx)?.quota, display = item.metadata?.display ?? 'percent', lbl = item.metadata?.inverse === 'true' ? 'Quota Used: ' : 'Quota: ';
    if (!q || typeof q !== 'object') return formatRawOrLabeledValue(item, lbl, quotaPlaceholder(display, false));
    const filter = item.metadata?.bucket, parts: string[] = [];
    for (const [k, b] of Object.entries(q)) { if ((filter && k !== filter) || !b) continue; const v = formatBucketVal(b, item, settings); if (v) parts.push(`${k} ${v}`); }
    return formatRawOrLabeledValue(item, lbl, parts.length ? parts.join(' / ') : quotaPlaceholder(display, false));
  },
};

export const CORE_WIDGET_SPECS: WidgetSpec[] = [
  // Antigravity & Agent
  {
    type: 'agent-state', name: 'Agent State', desc: 'Current Antigravity agent lifecycle state (idle, working, tool_use, etc.)',
    cat: 'Antigravity', color: 'green', raw: true, hide: IDLE_HIDE, colorsRuns: (i) => i.metadata?.stateColors !== 'false',
    keys: [{ key: 's', label: '(s)tyle', action: 'cycle-style' }, { key: 'o', label: '(o)verride state colors', action: 'toggle-state-colors' }],
    mod: (i) => { const m = [(i.metadata?.style ?? 'text') !== 'text' ? i.metadata!.style : '', getHideModifierText(i, IDLE_HIDE) ?? ''].filter(Boolean); return m.length ? `(${m.join(', ')})` : undefined; },
    action: (a, i) => a === 'cycle-style'
      ? cycleMeta({ ...i, metadata: { ...(i.metadata ?? {}), style: i.metadata?.style === 'en' ? 'text' : i.metadata?.style === 'icon-en' ? 'icon' : (i.metadata?.style ?? 'text') } }, 'style', ['text', 'icon', 'lower', 'icon-lower'])
      : a === 'toggle-state-colors' ? toggleMeta(i, 'stateColors', true) : null,
    render(item, ctx, settings) {
      const state = ctx.isPreview ? (PREVIEW_DATA.agent_state ?? 'idle') : ctx.data?.agent_state;
      if (!state || (!ctx.isPreview && state === 'idle' && isHidden(item, 'idle', IDLE_HIDE))) return null;
      if (item.rawValue) return state;
      const [txt, icon, col] = STATE_INFO[state] ?? [state.toUpperCase(), '⏳', 'white'];
      const rs = item.metadata?.style ?? 'text', st = rs === 'en' ? 'text' : rs === 'icon-en' ? 'icon' : rs;
      const label = st === 'icon' ? `${icon} ${txt}` : st === 'lower' ? txt.toLowerCase() : st === 'icon-lower' ? `${icon} ${txt.toLowerCase()}` : txt;
      if (item.metadata?.stateColors !== 'false') { const code = getColorAnsiCode(col, getColorLevelString(settings.colorLevel)); if (code) return `${code}${label}\x1b[39m`; }
      return label;
    },
  },
  {
    type: 'model', name: 'Model', desc: 'Active AI model display name or ID', cat: 'Antigravity', color: 'cyan',
    keys: [{ key: 't', label: '(t)oggle ID vs display name', action: 'toggle-id' }],
    mod: (i) => (i.metadata?.useId === 'true' ? '(id)' : undefined), action: (a, i) => (a === 'toggle-id' ? toggleMeta(i, 'useId') : null),
    render: (i, ctx) => { const m = d(ctx)?.model; return !m ? null : typeof m === 'string' ? (m || null) : i.metadata?.useId === 'true' ? (m.id || m.display_name || null) : (m.display_name || m.id || null); },
  },
  {
    type: 'thinking-effort', name: 'Thinking Effort', desc: 'Model reasoning effort level (low, medium, high, xhigh, max)',
    cat: 'Antigravity', color: 'cyan', raw: true, label: 'Effort: ', hide: UNAVAIL_HIDE, colorsRuns: (i) => i.metadata?.effortColors !== 'false',
    keys: [{ key: 'e', label: '(e)ffort colors', action: 'toggle-colors' }],
    mod: (i) => { const m = [i.rawValue ? 'raw' : '', getHideModifierText(i, UNAVAIL_HIDE) ?? ''].filter(Boolean); return m.length ? `(${m.join(', ')})` : undefined; },
    action: (a, i) => (a === 'toggle-colors' ? toggleMeta(i, 'effortColors', true) : null),
    render(item, ctx, settings) {
      const effort = ctx.isPreview ? (typeof PREVIEW_DATA.model === 'object' && PREVIEW_DATA.model ? PREVIEW_DATA.model.effort : null)
        : (ctx.thinkingEffort !== undefined ? ctx.thinkingEffort : resolveThinkingEffort(ctx.data));
      if (!effort) return !ctx.isPreview && isHidden(item, 'unavailable', UNAVAIL_HIDE) ? null : formatRawOrLabeledValue(item, 'Effort: ', PLACEHOLDER_VALUE);
      const code = item.metadata?.effortColors !== 'false' ? getColorAnsiCode(EFFORT_COLORS[effort.toLowerCase()], getColorLevelString(settings.colorLevel)) : '';
      return formatRawOrLabeledValue(item, 'Effort: ', code ? `${code}${effort}\x1b[39m` : effort);
    },
  },
  labeledTextSpec('cycle-mode', 'Cycle Mode', 'Agent execution mode (plan, accept-edits, auto)', 'Antigravity', 'cyan', 'Mode: ', (ctx) => d(ctx)?.cycle_mode, (i) => (i.rawValue ? '(raw)' : undefined)),
  labeledTextSpec('agent', 'Agent Name', 'Active subagent or custom agent name', 'Antigravity', 'green', 'Agent: ', (ctx) => d(ctx)?.agent?.name),
  {
    type: 'sandbox-status', name: 'Sandbox Status', desc: 'Shows whether the Antigravity terminal sandbox is active',
    cat: 'Antigravity', color: 'green', raw: true, hide: SANDBOX_HIDE,
    mod: (i) => { const h = getHideModifierText(i, SANDBOX_HIDE); return h ? `(${h})` : undefined; },
    render(item, ctx) {
      const en = d(ctx)?.sandbox?.enabled;
      if (typeof en !== 'boolean' || (!ctx.isPreview && isHidden(item, en ? 'enabled' : 'disabled', SANDBOX_HIDE))) return null;
      return item.rawValue ? (en ? 'on' : 'off') : (en ? 'Sandbox: ON' : 'Sandbox: OFF');
    },
  },
  countSpec('task-count', 'Background Tasks', 'Number of running background tasks', 'brightBlue', 'Tasks: ', (ctx) => d(ctx)?.task_count),
  {
    type: 'subagents', name: 'Subagents', desc: 'Running or total subagents spawned in this session',
    cat: 'Antigravity', color: 'brightBlue', raw: true, label: 'Subagents: ', hide: SUBAGENT_HIDE,
    keys: [{ key: 'd', label: '(d)isplay mode', action: 'cycle-mode' }],
    mod: (i) => ((i.metadata?.display ?? 'running') !== 'running' ? `(${i.metadata!.display})` : undefined),
    action: (a, i) => (a === 'cycle-mode' ? cycleMeta(i, 'display', ['running', 'running-total', 'names']) : null),
    render(item, ctx) {
      const list = d(ctx)?.subagents, mode = item.metadata?.display ?? 'running';
      if (!Array.isArray(list)) return formatRawOrLabeledValue(item, 'Subagents: ', mode === 'running-total' ? `${PLACEHOLDER_VALUE}/${PLACEHOLDER_VALUE}` : PLACEHOLDER_VALUE);
      const running = list.filter((s) => s?.status === 'running');
      if (!ctx.isPreview && running.length === 0 && isHidden(item, 'zero', SUBAGENT_HIDE)) return null;
      return formatRawOrLabeledValue(item, 'Subagents: ', mode === 'running-total' ? `${running.length}/${list.length}` : mode === 'names' ? (running.map((s) => s.name || s.role || 'subagent').join(', ') || '0') : String(running.length));
    },
  },
  {
    type: 'subagent-list', name: 'Subagent List', desc: 'Names and roles of currently running subagents', cat: 'Antigravity', color: 'brightBlue', raw: true, label: 'Active: ',
    render(item, ctx) {
      const list = d(ctx)?.subagents;
      if (!Array.isArray(list)) return null;
      const run = list.filter((s) => s?.status === 'running');
      return run.length ? formatRawOrLabeledValue(item, 'Active: ', run.map((s) => (s.role ? `${s.name || 'agent'} (${s.role})` : s.name || 'agent')).join(', ')) : null;
    },
  },
  countSpec('artifacts', 'Artifacts', 'Number of artifacts produced in the conversation', 'brightBlue', 'Artifacts: ', (ctx) => d(ctx)?.artifact_count),
  countSpec('pending-input', 'Pending Inputs', 'Number of queued user messages', 'yellow', 'Queued: ', (ctx) => d(ctx)?.pending_input_count),
  { type: 'tool-confirmation', name: 'Tool Confirmation', desc: 'Alert badge when a tool confirmation dialog is pending', cat: 'Antigravity', color: 'brightYellow', render: (_i, ctx) => ((ctx.isPreview ? true : ctx.data?.tool_confirmation_pending) ? '⚠ Confirm' : null) },
  labeledTextSpec('plan-tier', 'Plan Tier', 'Subscription plan tier of the authenticated user', 'Antigravity', 'magenta', 'Plan: ', (ctx) => d(ctx)?.plan_tier),
  labeledTextSpec('vcs-type', 'VCS Type', 'Native version control system type reported by Antigravity (git, jj, hg)', 'Antigravity', 'magenta', 'VCS: ', (ctx) => d(ctx)?.vcs?.type),

  // Context & Tokens
  {
    type: 'context-percentage', name: 'Context Percentage', desc: 'Percentage of context window used (or remaining)',
    cat: 'Context', color: 'yellow', raw: true, numFmt: true,
    label: (i) => (i.metadata?.inverse === 'true' ? 'Ctx Left: ' : 'Ctx: '),
    keys: [{ key: 'u', label: '(u)sed/remaining toggle', action: 'toggle-inverse' }],
    mod: (i) => (i.metadata?.inverse === 'true' ? '(remaining)' : undefined), action: (a, i) => (a === 'toggle-inverse' ? toggleMeta(i, 'inverse') : null),
    render(item, ctx, settings) {
      const c = cw(ctx), inv = item.metadata?.inverse === 'true', lbl = inv ? 'Ctx Left: ' : 'Ctx: ';
      let pct = inv ? c?.remaining_percentage : c?.used_percentage;
      if (!fin(pct)) pct = inv && fin(c?.used_percentage) ? Math.max(0, 100 - c!.used_percentage!) : undefined;
      return formatRawOrLabeledValue(item, lbl, fin(pct) ? formatPercent(pct, resolveNumberFormat('percent', item, settings), 1) : `${PLACEHOLDER_VALUE}%`);
    },
  },
  {
    type: 'context-percentage-usable', name: 'Context % (Usable)', desc: 'Context usage scaled against 80% auto-compact threshold',
    cat: 'Context', color: 'yellow', raw: true, numFmt: true,
    label: (i) => (i.metadata?.inverse === 'true' ? 'Usable Left: ' : 'Usable: '),
    keys: [{ key: 'u', label: '(u)sed/remaining toggle', action: 'toggle-inverse' }],
    mod: (i) => (i.metadata?.inverse === 'true' ? '(remaining)' : undefined), action: (a, i) => (a === 'toggle-inverse' ? toggleMeta(i, 'inverse') : null),
    render(item, ctx, settings) {
      const used = cw(ctx)?.used_percentage, inv = item.metadata?.inverse === 'true', lbl = inv ? 'Usable Left: ' : 'Usable: ';
      if (!fin(used)) return formatRawOrLabeledValue(item, lbl, `${PLACEHOLDER_VALUE}%`);
      const scaled = Math.min(100, (used / 80) * 100);
      return formatRawOrLabeledValue(item, lbl, formatPercent(inv ? Math.max(0, 100 - scaled) : scaled, resolveNumberFormat('percent', item, settings), 1));
    },
  },
  {
    type: 'context-bar', name: 'Context Bar', desc: 'Visual progress bar for context window utilization',
    cat: 'Context', color: 'yellow', raw: true, numFmt: true, label: 'Context: ',
    keys: [{ key: 'p', label: '(p)rogress bar style', action: 'toggle-progress' }],
    mod: (i) => `(${i.metadata?.display || 'progress-short'})`, action: (a, i) => (a === 'toggle-progress' ? cycleMeta(i, 'display', BAR_MODES) : null),
    render(item, ctx, settings) {
      const pct = cw(ctx)?.used_percentage, mode = item.metadata?.display || 'progress-short';
      if (!fin(pct)) return formatRawOrLabeledValue(item, 'Context: ', ctxBarBody(mode, null, `${PLACEHOLDER_VALUE}%`));
      const cl = Math.min(100, Math.max(0, pct));
      return formatRawOrLabeledValue(item, 'Context: ', ctxBarBody(mode, cl, formatPercent(cl, resolveNumberFormat('percent', item, settings), 1)));
    },
  },
  tokenSpec('context-length', 'Context Length', 'Current active context token length', 'Context', 'blue', 'Ctx: ', (ctx) => { const u = cu(ctx); return u ? sumFin(u.input_tokens, u.cache_creation_input_tokens, u.cache_read_input_tokens) : null; }),
  tokenSpec('context-remaining', 'Context Remaining', 'Remaining tokens available in the context window', 'Context', 'blue', 'Remaining: ', (ctx) => {
    const c = cw(ctx), size = c?.context_window_size;
    if (!fin(size) || size <= 0) return null;
    const u = cu(ctx), used = u ? sumFin(u.input_tokens, u.cache_creation_input_tokens, u.cache_read_input_tokens) : (fin(c?.used_percentage) ? Math.round((c!.used_percentage! / 100) * size) : null);
    return used === null ? null : Math.max(0, size - used);
  }),
  tokenSpec('context-window', 'Context Window', 'Total model context window capacity', 'Context', 'blue', 'Window: ', (ctx) => { const s = cw(ctx)?.context_window_size; return fin(s) && s > 0 ? s : null; }),
  { type: 'exceeds-200k', name: 'Exceeds 200k', desc: 'Warning badge when conversation context exceeds 200k tokens', cat: 'Context', color: 'brightRed', render: (_i, ctx) => ((ctx.isPreview ? true : ctx.data?.exceeds_200k_tokens) ? '>200k' : null) },
  tokenSpec('tokens-input', 'Tokens Input', 'Cumulative input tokens across the session', 'Tokens', 'blue', 'In: ', (ctx) => cw(ctx)?.total_input_tokens),
  tokenSpec('tokens-output', 'Tokens Output', 'Cumulative output tokens across the session', 'Tokens', 'blue', 'Out: ', (ctx) => cw(ctx)?.total_output_tokens),
  tokenSpec('tokens-cached', 'Tokens Cached', 'Current turn cached tokens (read + creation)', 'Tokens', 'blue', 'Cached: ', (ctx) => { const u = cu(ctx); return u ? sumFin(u.cache_read_input_tokens, u.cache_creation_input_tokens) : null; }),
  tokenSpec('tokens-total', 'Tokens Total', 'Cumulative total tokens (input + output)', 'Tokens', 'blue', 'Total: ', (ctx) => sumFin(cw(ctx)?.total_input_tokens, cw(ctx)?.total_output_tokens)),
  tokenSpec('cache-read', 'Cache Read', 'Current turn prompt cache read tokens', 'Tokens', 'cyan', 'Cache Read: ', (ctx) => cu(ctx)?.cache_read_input_tokens),
  tokenSpec('cache-write', 'Cache Write', 'Current turn prompt cache creation tokens', 'Tokens', 'cyan', 'Cache Write: ', (ctx) => cu(ctx)?.cache_creation_input_tokens),
  {
    type: 'cache-hit-rate', name: 'Cache Hit Rate', desc: 'Current prompt cache hit percentage', cat: 'Tokens', color: 'green', raw: true, numFmt: true, label: 'Cache Hit: ',
    render(item, ctx, settings) {
      const u = cu(ctx), read = u?.cache_read_input_tokens ?? 0, denom = u ? (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + read : 0;
      return formatRawOrLabeledValue(item, 'Cache Hit: ', denom > 0 ? formatPercent((read / denom) * 100, resolveNumberFormat('percent', item, settings), 1) : `${PLACEHOLDER_VALUE}%`);
    },
  },
  speedSpec('input-speed', 'Input Speed', 'Recent input token throughput (tok/s)', 'cyan', 'In: ', 'inputTps', (c) => c.total_input_tokens ?? null),
  speedSpec('output-speed', 'Output Speed', 'Recent output token throughput (tok/s)', 'green', 'Out: ', 'outputTps', (c) => c.total_output_tokens ?? null),
  speedSpec('total-speed', 'Total Speed', 'Combined input + output token throughput (tok/s)', 'blue', 'Speed: ', 'totalTps', (c) => sumFin(c.total_input_tokens, c.total_output_tokens)),

  // Quota & Cost
  scopedQuotaSpec('gemini-5h-quota', 'Gemini 5h Quota', 'Antigravity Gemini 5-hour rolling quota (remaining percentage or credits)', 'gemini-5h', 'Gemini 5h: ', 'Gemini 5h Used: '),
  scopedQuotaSpec('gemini-weekly-quota', 'Gemini Weekly Quota', 'Antigravity Gemini weekly quota (remaining percentage or credits)', 'gemini-weekly', 'Gemini Weekly: ', 'Gemini Weekly Used: '),
  scopedQuotaSpec('other-5h-quota', 'Other 5h Quota', 'Antigravity other/3p (Claude/GPT) 5-hour rolling quota (remaining percentage or credits)', 'other-5h', 'Other 5h: ', 'Other 5h Used: '),
  scopedQuotaSpec('other-weekly-quota', 'Other Weekly Quota', 'Antigravity other/3p (Claude/GPT) weekly quota (remaining percentage or credits)', 'other-weekly', 'Other Weekly: ', 'Other Weekly Used: '),
  {
    type: 'quota-bar', name: 'Quota Bar', desc: 'Visual progress bar for Antigravity quota remaining/used',
    cat: 'Quota & Cost', color: 'magenta', raw: true, numFmt: true,
    label: (i) => (i.metadata?.inverse === 'true' ? 'Quota Used: ' : 'Quota: '),
    keys: [{ key: 'p', label: '(p)rogress bar style', action: 'toggle-progress' }, { key: 'u', label: '(u)sed/remaining', action: 'toggle-inverse' }],
    mod: (i) => `(${i.metadata?.display ?? 'progress-short'}${i.metadata?.inverse === 'true' ? ', used' : ''})`,
    action: (a, i) => (a === 'toggle-progress' ? cycleMeta(i, 'display', ['progress-short', 'progress', 'slider', 'line']) : a === 'toggle-inverse' ? toggleMeta(i, 'inverse') : null),
    render(item, ctx, settings) {
      const q = d(ctx)?.quota, filter = item.metadata?.bucket, inv = item.metadata?.inverse === 'true';
      const lbl = inv ? 'Quota Used: ' : 'Quota: ', mode = item.metadata?.display ?? 'progress-short';
      if (q && typeof q === 'object') {
        for (const [k, b] of Object.entries(q)) {
          if ((filter && k !== filter) || !b || !fin(b.remaining_fraction)) continue;
          const rem = Math.min(100, Math.max(0, b.remaining_fraction * 100)), pct = inv ? Math.max(0, 100 - rem) : rem;
          const bar = mode === 'progress' ? makeUsageProgressBar(pct, 16) : mode === 'slider' ? makeSliderBar(pct, 10) : mode === 'line' ? makeLineProgressBar(pct, 10) : makeUsageProgressBar(pct, 8);
          return formatRawOrLabeledValue(item, lbl, `${k} ${bar} ${formatPercent(pct, resolveNumberFormat('percent', item, settings), 1)}`);
        }
      }
      const empty = mode === 'progress' ? makeEmptyUsageProgressBar(16) : mode === 'slider' ? makeEmptySliderBar(10) : mode === 'line' ? makeEmptyLineProgressBar(10) : makeEmptyUsageProgressBar(8);
      return formatRawOrLabeledValue(item, lbl, `${empty} ${PLACEHOLDER_VALUE}%`);
    },
  },
  {
    type: 'quota-reset-timer', name: 'Quota Reset Timer', desc: 'Time remaining until quota bucket resets',
    cat: 'Quota & Cost', color: 'magenta', raw: true, label: 'Reset: ', mod: (i) => (i.metadata?.bucket ? `(${i.metadata.bucket})` : undefined),
    render(item, ctx) {
      const q = d(ctx)?.quota;
      if (q && typeof q === 'object') {
        for (const [k, b] of Object.entries(q)) {
          if ((item.metadata?.bucket && k !== item.metadata.bucket) || !b) continue;
          if (fin(b.reset_in_seconds)) return formatRawOrLabeledValue(item, 'Reset: ', fmtCountdown(b.reset_in_seconds));
          if (typeof b.reset_time === 'string') { const ms = Date.parse(b.reset_time); if (Number.isFinite(ms)) return formatRawOrLabeledValue(item, 'Reset: ', fmtCountdown(Math.max(0, Math.floor((ms - Date.now()) / 1000)))); }
        }
      }
      return formatRawOrLabeledValue(item, 'Reset: ', PLACEHOLDER_VALUE);
    },
  },
  {
    type: 'session-cost', name: 'Session Cost', desc: 'Estimated session spend in USD (including subagents)',
    cat: 'Quota & Cost', color: 'yellow', raw: true, numFmt: true, label: 'Cost: ',
    render(item, ctx, settings) {
      const c = d(ctx)?.cost, usd = c?.total_usd ?? c?.total_cost_usd;
      return formatRawOrLabeledValue(item, 'Cost: ', fin(usd) ? `${c?.estimated ? '~' : ''}${formatCurrency(usd, resolveNumberFormat('currency', item, settings), 4)}` : `$${PLACEHOLDER_VALUE}`);
    },
  },
  {
    type: 'subagent-cost', name: 'Subagent Cost', desc: 'Estimated subagent spend in USD',
    cat: 'Quota & Cost', color: 'yellow', raw: true, numFmt: true, label: 'Subagent Cost: ', hide: ZERO_USD_HIDE,
    render(item, ctx, settings) {
      const usd = d(ctx)?.cost?.subagent_usd;
      if (!fin(usd)) return formatRawOrLabeledValue(item, 'Subagent Cost: ', `$${PLACEHOLDER_VALUE}`);
      if (!ctx.isPreview && usd === 0 && isHidden(item, 'zero', ZERO_USD_HIDE)) return null;
      return formatRawOrLabeledValue(item, 'Subagent Cost: ', formatCurrency(usd, resolveNumberFormat('currency', item, settings), 4));
    },
  },
  {
    type: 'session-cost-rate', name: 'Session Cost Rate', desc: 'Estimated session burn rate ($/hr)', cat: 'Quota & Cost', color: 'yellow', raw: true, numFmt: true, label: '',
    render(item, ctx, settings) {
      const c = d(ctx)?.cost, usd = c?.total_usd ?? c?.total_cost_usd;
      const ms = ctx.isPreview ? (PREVIEW_DATA.cost?.total_duration_ms ?? 1512000) : (ctx.sessionDurationMs ?? getSessionDurationMs(ctx.data));
      return formatRawOrLabeledValue(item, '', fin(usd) && fin(ms) && ms >= 60_000 ? `${formatCurrency(usd / (ms / 3_600_000), resolveNumberFormat('currency', item, settings), 2)}/hr` : `$${PLACEHOLDER_VALUE}/hr`);
    },
  },
  {
    type: 'session-clock', name: 'Session Clock', desc: 'Active agent and subagent running duration in this session', cat: 'Session', color: 'yellow', raw: true, label: '⏱ ',
    render(item, ctx) {
      const ms = ctx.isPreview ? (PREVIEW_DATA.cost?.total_duration_ms ?? 1512000) : (ctx.sessionDurationMs ?? getSessionDurationMs(ctx.data));
      return formatRawOrLabeledValue(item, '⏱ ', fin(ms) ? formatDurationMs(ms) : PLACEHOLDER_VALUE);
    },
  },
  {
    type: 'current-time', name: 'Current Time', desc: 'Current local wall-clock time (HH:MM or HH:MM:SS)', cat: 'Session', color: 'brightBlack', raw: true, label: '🕒 ',
    keys: [{ key: 's', label: '(s)econds toggle', action: 'toggle-seconds' }], mod: (i) => (i.metadata?.seconds === 'true' ? '(HH:MM:SS)' : undefined), action: (a, i) => (a === 'toggle-seconds' ? toggleMeta(i, 'seconds') : null),
    render(item, ctx) {
      const now = ctx.isPreview ? new Date('2026-12-08T14:30:45') : new Date(), p = (n: number) => (n < 10 ? '0' + n : String(n));
      const t = item.metadata?.seconds === 'true' ? `${p(now.getHours())}:${p(now.getMinutes())}:${p(now.getSeconds())}` : `${p(now.getHours())}:${p(now.getMinutes())}`;
      return item.rawValue ? t : formatRawOrLabeledValue(item, '', t);
    },
  },

  // Session & Workspace
  labeledTextSpec('session-name', 'Session Name', 'Active conversation title', 'Session', 'cyan', '', (ctx) => d(ctx)?.conversation_title),
  {
    type: 'session-id', name: 'Session ID', desc: 'Active conversation or session ID', cat: 'Session', color: 'brightBlack', raw: true, label: 'ID: ',
    keys: [{ key: 's', label: '(s)hort/full ID', action: 'toggle-short' }], mod: (i) => (i.metadata?.short === 'false' ? '(full)' : '(short)'), action: (a, i) => (a === 'toggle-short' ? toggleMeta(i, 'short', true) : null),
    render: (i, ctx) => { const id = ctx.isPreview ? PREVIEW_DATA.conversation_id : (ctx.data?.conversation_id || ctx.data?.session_id); return id ? formatRawOrLabeledValue(i, 'ID: ', i.metadata?.short !== 'false' ? id.slice(0, 8) : id) : null; },
  },
  {
    type: 'transcript-path', name: 'Transcript Path', desc: 'Conversation transcript file name or full path', cat: 'Session', color: 'brightBlack', raw: true, label: 'Transcript: ',
    keys: [{ key: 'f', label: '(f)ull path toggle', action: 'toggle-full' }], mod: (i) => (i.metadata?.fullPath === 'true' ? '(full)' : undefined), action: (a, i) => (a === 'toggle-full' ? toggleMeta(i, 'fullPath') : null),
    render: (i, ctx) => { const p = d(ctx)?.transcript_path; if (!p) return null; const v = i.metadata?.fullPath === 'true' ? p : path.basename(p); return i.rawValue ? v : formatRawOrLabeledValue(i, '', v); },
  },
  labeledTextSpec('account-email', 'Account Email', 'Signed-in Antigravity account email', 'Session', 'brightBlack', '', (ctx) => d(ctx)?.email),
  labeledTextSpec('vim-mode', 'Vim Mode', 'Current Vim editing mode (NORMAL, INSERT, VISUAL)', 'Session', 'green', 'Vim: ', (ctx) => d(ctx)?.vim?.mode),
  labeledTextSpec('version', 'CLI Version', 'Antigravity CLI version string', 'Session', 'brightBlack', 'v', (ctx) => d(ctx)?.version),
  { type: 'product', name: 'Product', desc: 'Application product name (antigravity)', cat: 'Session', color: 'brightBlack', render: (_i, ctx) => d(ctx)?.product ?? null },
  {
    type: 'current-working-dir', name: 'Working Directory', desc: 'Current working directory with Fish-style, home-tilde, or segment truncation',
    cat: 'Workspace', color: 'blue', raw: true, label: '📁 ',
    keys: [{ key: 'f', label: '(f)ish style', action: 'toggle-fish' }, { key: 'h', label: '(h)ome ~ collapse', action: 'toggle-home' }, { key: 's', label: '(s)egments cycle', action: 'cycle-segments' }],
    mod: (i) => { const m = [i.metadata?.fishStyle === 'true' ? 'fish' : '', i.metadata?.homeTilde === 'true' ? '~' : '', i.metadata?.segments ? `${i.metadata.segments} segs` : ''].filter(Boolean); return m.length ? `(${m.join(', ')})` : undefined; },
    action: (a, i) => a === 'toggle-fish' ? toggleMeta(i, 'fishStyle') : a === 'toggle-home' ? toggleMeta(i, 'homeTilde') : a === 'cycle-segments' ? cycleMeta(i, 'segments', ['', '1', '2', '3'], '') : null,
    render(item, ctx) {
      const dir = ctx.isPreview ? PREVIEW_DATA.workspace?.current_dir : (ctx.data?.workspace?.current_dir || ctx.data?.cwd);
      if (typeof dir !== 'string' || !dir) return null;
      let disp = item.metadata?.homeTilde === 'true' ? collapseHome(dir) : dir;
      if (item.metadata?.fishStyle === 'true') disp = toFishStyle(disp);
      else if (item.metadata?.segments) { const n = Number.parseInt(item.metadata.segments, 10); const parts = disp.split(/[\\/]/).filter(Boolean); if (n > 0 && parts.length > n) disp = '…/' + parts.slice(-n).join('/'); }
      return item.rawValue ? disp : formatRawOrLabeledValue(item, '', disp);
    },
  },
  {
    type: 'project-dir', name: 'Project Directory', desc: 'Project root directory name or full path', cat: 'Workspace', color: 'blue', raw: true, label: 'Project: ',
    keys: [{ key: 'f', label: '(f)ull path toggle', action: 'toggle-full' }], mod: (i) => (i.metadata?.fullPath === 'true' ? '(full)' : undefined), action: (a, i) => (a === 'toggle-full' ? toggleMeta(i, 'fullPath') : null),
    render: (i, ctx) => { const dir = d(ctx)?.workspace?.project_dir; if (typeof dir !== 'string' || !dir) return null; const v = i.metadata?.fullPath === 'true' ? dir : (path.win32.basename(dir) || dir); return i.rawValue ? v : formatRawOrLabeledValue(i, '', v); },
  },
  {
    type: 'terminal-width', name: 'Terminal Width', desc: 'Detected terminal width in columns', cat: 'Workspace', color: 'brightBlack', raw: true, label: 'Width: ',
    render: (i, ctx) => { const w = ctx.terminalWidth ?? ctx.data?.terminal_width; return formatRawOrLabeledValue(i, 'Width: ', fin(w) && w > 0 ? String(w) : PLACEHOLDER_VALUE); },
  },
  {
    type: 'free-memory', name: 'Free Memory', desc: 'Available system RAM (GB or percentage)', cat: 'Workspace', color: 'green', raw: true, label: 'Mem: ',
    keys: [{ key: 'u', label: '(u)nit GB/%', action: 'toggle-unit' }], mod: (i) => (i.metadata?.unit === 'percent' ? '(%)' : '(GB)'),
    action: (a, i) => (a === 'toggle-unit' ? { ...i, metadata: { ...(i.metadata ?? {}), unit: i.metadata?.unit === 'percent' ? 'gb' : 'percent' } } : null),
    render(item) {
      const f = os.freemem(), t = os.totalmem();
      return formatRawOrLabeledValue(item, 'Mem: ', item.metadata?.unit === 'percent' ? (fin(f) && fin(t) && t > 0 ? `${Math.round((f / t) * 100)}%` : `${PLACEHOLDER_VALUE}%`) : (fin(f) ? `${(f / 1024 ** 3).toFixed(1)}GB` : `${PLACEHOLDER_VALUE}GB`));
    },
  },

  // Custom
  { type: 'custom-text', name: 'Custom Text', desc: 'Static custom text snippet', cat: 'Custom', color: 'white', keys: [{ key: 'e', label: '(e)dit text', action: 'edit-text' }], mod: (i) => (i.customText ? `"${i.customText}"` : '(empty)'), render: (i) => i.customText || null },
  { type: 'custom-symbol', name: 'Custom Symbol', desc: 'Static icon, emoji, or Nerd Font symbol', cat: 'Custom', color: 'white', keys: [{ key: 'e', label: '(e)dit symbol', action: 'edit-symbol' }], mod: (i) => (i.customSymbol ? `"${i.customSymbol}"` : '(empty)'), render: (i) => i.customSymbol || null },
  {
    type: 'custom-command', name: 'Custom Command', desc: 'Executes a shell command with Antigravity JSON on stdin', cat: 'Custom', color: 'white',
    supportsColors: (i) => !i.preserveColors, preservesColors: (i) => Boolean(i.preserveColors),
    keys: [{ key: 'e', label: '(e)dit command', action: 'edit-command' }, { key: 't', label: '(t)imeout', action: 'edit-timeout' }, { key: 'p', label: '(p)reserve ANSI colors', action: 'toggle-preserve-colors' }],
    mod: (i) => { const m = [i.commandPath ?? '', i.timeout && i.timeout !== 1000 ? `${i.timeout}ms` : '', i.preserveColors ? 'preserveColors' : ''].filter(Boolean); return m.length ? `(${m.join(', ')})` : '(no command)'; },
    action: (a, i) => (a === 'toggle-preserve-colors' ? { ...i, preserveColors: !i.preserveColors } : null),
    render: (i, ctx) => { if (!i.commandPath) return null; if (ctx.isPreview) return `[cmd: ${i.commandPath}]`; const r = runCustomCommand(i.commandPath, i.timeout ?? 1000, ctx); return r.status === 'failed' ? (r.marker ?? '[Error]') : (r.output || null); },
  },
  {
    type: 'link', name: 'Link', desc: 'Clickable terminal hyperlink (OSC 8)', cat: 'Custom', color: 'cyan',
    keys: [{ key: 'e', label: '(e)dit URL', action: 'edit-url' }, { key: 't', label: 'edit (t)ext', action: 'edit-link-text' }],
    mod: (i) => `(${i.metadata?.text || i.metadata?.url || '(empty)'})`,
    render: (i) => (i.metadata?.url ? wrapOsc8Link(i.metadata.url, i.metadata.text || i.metadata.url) : null),
  },
];
