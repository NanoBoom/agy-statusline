import * as path from 'node:path';
import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
  CustomKeybind,
  HideableState,
  Widget,
  WidgetEditorDisplay,
  WidgetItem,
} from '../types/Widget';
import { getColorAnsiCode } from '../utils/colors';
import { getColorLevelString } from '../types/ColorLevel';
import { formatCount, resolveNumberFormat } from '../utils/number-format';
import { resolveThinkingEffort } from '../utils/transcript';
import { getHideModifierText, isHidden, toggleHideState } from './shared/hideable';
import { PREVIEW_DATA } from './shared/preview-data';
import { PLACEHOLDER_VALUE, formatRawOrLabeledValue } from './shared/raw-or-labeled';

const STATE_LABELS: Record<string, { label: string; icon: string; color: string }> = {
  idle: { label: 'READY', icon: '●', color: 'brightGreen' },
  working: { label: 'WORKING', icon: '⚙', color: 'brightCyan' },
  tool_use: { label: 'TOOL', icon: '🔧', color: 'brightMagenta' },
  reviewing: { label: 'REVIEWING', icon: '◆', color: 'brightYellow' },
  authenticating: { label: 'AUTH', icon: '🔑', color: 'yellow' },
  initializing: { label: 'INIT', icon: '⏳', color: 'cyan' },
  error: { label: 'ERROR', icon: '✖', color: 'brightRed' },
  thinking: { label: 'THINKING', icon: '◆', color: 'brightYellow' },
};

export class AgentStateWidget implements Widget {
  getDefaultColor(): string { return 'green'; }
  getDescription(): string { return 'Current Antigravity agent lifecycle state (idle, working, tool_use, etc.)'; }
  getDisplayName(): string { return 'Agent State'; }
  getCategory(): string { return 'Antigravity'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  colorsOnlyItsRuns(item: WidgetItem): boolean {
    return item.metadata?.stateColors !== 'false';
  }
  getHideableStates(): HideableState[] {
    return [{ key: 'idle', label: 'Hide when idle' }];
  }
  getCustomKeybinds(): CustomKeybind[] {
    return [
      { key: 's', label: '(s)tyle', action: 'cycle-style' },
      { key: 'o', label: '(o)verride state colors', action: 'toggle-state-colors' },
    ];
  }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    const style = item.metadata?.style ?? 'text';
    const mods = [style !== 'text' ? style : '', getHideModifierText(item, this.getHideableStates())].filter(Boolean);
    return {
      displayText: this.getDisplayName(),
      modifierText: mods.length ? `(${mods.join(', ')})` : undefined,
    };
  }
  handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
    if (action === 'cycle-style') {
      const order = ['text', 'icon', 'lower', 'icon-lower'];
      const raw = item.metadata?.style ?? 'text';
      const cur = raw === 'en' ? 'text' : raw === 'icon-en' ? 'icon' : raw;
      const idx = order.indexOf(cur);
      const next = order[(idx >= 0 ? idx + 1 : 0) % order.length];
      return { ...item, metadata: { ...(item.metadata ?? {}), style: next } };
    }
    if (action === 'toggle-state-colors') {
      const cur = item.metadata?.stateColors !== 'false';
      return { ...item, metadata: { ...(item.metadata ?? {}), stateColors: cur ? 'false' : 'true' } };
    }
    return null;
  }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const state = context.isPreview
      ? (PREVIEW_DATA.agent_state ?? 'idle')
      : context.data?.agent_state;
    if (!state) return null;
    if (!context.isPreview && state === 'idle' && isHidden(item, 'idle', this.getHideableStates())) {
      return null;
    }
    if (item.rawValue) return state;

    const info = STATE_LABELS[state] ?? { label: state.toUpperCase(), icon: '⏳', color: 'white' };
    const rawStyle = item.metadata?.style ?? 'text';
    const style = rawStyle === 'en' ? 'text' : rawStyle === 'icon-en' ? 'icon' : rawStyle;
    const label =
      style === 'icon' ? `${info.icon} ${info.label}` :
      style === 'lower' ? info.label.toLowerCase() :
      style === 'icon-lower' ? `${info.icon} ${info.label.toLowerCase()}` :
      info.label;

    if (item.metadata?.stateColors !== 'false') {
      const code = getColorAnsiCode(info.color, getColorLevelString(settings.colorLevel));
      if (code) return `${code}${label}\x1b[39m`;
    }
    return label;
  }
}

export class ModelWidget implements Widget {
  getDefaultColor(): string { return 'cyan'; }
  getDescription(): string { return 'Active AI model display name or ID'; }
  getDisplayName(): string { return 'Model'; }
  getCategory(): string { return 'Antigravity'; }
  supportsRawValue(): boolean { return false; }
  supportsColors(): boolean { return true; }
  getCustomKeybinds(): CustomKeybind[] {
    return [{ key: 't', label: '(t)oggle ID vs display name', action: 'toggle-id' }];
  }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    return {
      displayText: this.getDisplayName(),
      modifierText: item.metadata?.useId === 'true' ? '(id)' : undefined,
    };
  }
  handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
    if (action !== 'toggle-id') return null;
    const next = item.metadata?.useId === 'true' ? 'false' : 'true';
    return { ...item, metadata: { ...(item.metadata ?? {}), useId: next } };
  }
  render(item: WidgetItem, context: RenderContext): string | null {
    const model = context.isPreview ? PREVIEW_DATA.model : context.data?.model;
    if (!model) return null;
    if (typeof model === 'string') return model || null;
    if (item.metadata?.useId === 'true') return model.id || model.display_name || null;
    return model.display_name || model.id || null;
  }
}

const EFFORT_COLORS: Record<string, string> = {
  low: 'green',
  medium: 'yellow',
  high: 'brightCyan',
  xhigh: 'magenta',
  max: 'brightMagenta',
};

export class ThinkingEffortWidget implements Widget {
  getDefaultColor(): string { return 'cyan'; }
  getDescription(): string { return 'Model reasoning effort level (low, medium, high, xhigh, max)'; }
  getDisplayName(): string { return 'Thinking Effort'; }
  getCategory(): string { return 'Antigravity'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return 'Effort: '; }
  colorsOnlyItsRuns(item: WidgetItem): boolean {
    return item.metadata?.effortColors !== 'false';
  }
  getHideableStates(): HideableState[] {
    return [{ key: 'unavailable', label: 'Hide when unavailable' }];
  }
  getCustomKeybinds(): CustomKeybind[] {
    return [{ key: 'e', label: '(e)ffort colors', action: 'toggle-colors' }];
  }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    const mods = [
      item.rawValue ? 'raw' : '',
      getHideModifierText(item, this.getHideableStates()) ?? '',
    ].filter(Boolean);
    return {
      displayText: this.getDisplayName(),
      modifierText: mods.length ? `(${mods.join(', ')})` : undefined,
    };
  }
  handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
    if (action !== 'toggle-colors') return null;
    const cur = item.metadata?.effortColors !== 'false';
    return { ...item, metadata: { ...(item.metadata ?? {}), effortColors: cur ? 'false' : 'true' } };
  }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const effort = context.isPreview
      ? (typeof PREVIEW_DATA.model === 'object' && PREVIEW_DATA.model ? PREVIEW_DATA.model.effort : null)
      : (context.thinkingEffort !== undefined
          ? context.thinkingEffort
          : resolveThinkingEffort(context.data));

    if (!effort) {
      if (!context.isPreview && isHidden(item, 'unavailable', this.getHideableStates())) {
        return null;
      }
      return formatRawOrLabeledValue(item, this.getLabelPrefix(), PLACEHOLDER_VALUE);
    }

    let display = effort;
    if (item.metadata?.effortColors !== 'false') {
      const code = getColorAnsiCode(EFFORT_COLORS[effort.toLowerCase()], getColorLevelString(settings.colorLevel));
      if (code) display = `${code}${effort}\x1b[39m`;
    }
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), display);
  }
}

export class CycleModeWidget implements Widget {
  getDefaultColor(): string { return 'cyan'; }
  getDescription(): string { return 'Agent execution mode (plan, accept-edits, auto)'; }
  getDisplayName(): string { return 'Cycle Mode'; }
  getCategory(): string { return 'Antigravity'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return 'Mode: '; }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    return { displayText: this.getDisplayName(), modifierText: item.rawValue ? '(raw)' : undefined };
  }
  render(item: WidgetItem, context: RenderContext): string | null {
    const mode = context.isPreview ? PREVIEW_DATA.cycle_mode : context.data?.cycle_mode;
    if (!mode) return null;
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), mode);
  }
}

export class AgentWidget implements Widget {
  getDefaultColor(): string { return 'green'; }
  getDescription(): string { return 'Active subagent or custom agent name'; }
  getDisplayName(): string { return 'Agent Name'; }
  getCategory(): string { return 'Antigravity'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return 'Agent: '; }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    return { displayText: this.getDisplayName() };
  }
  render(item: WidgetItem, context: RenderContext): string | null {
    const name = context.isPreview ? PREVIEW_DATA.agent?.name : context.data?.agent?.name;
    if (!name) return null;
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), name);
  }
}

export class SandboxStatusWidget implements Widget {
  getDefaultColor(): string { return 'green'; }
  getDescription(): string { return 'Shows whether the Antigravity terminal sandbox is active'; }
  getDisplayName(): string { return 'Sandbox Status'; }
  getCategory(): string { return 'Antigravity'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getHideableStates(): HideableState[] {
    return [
      { key: 'disabled', label: 'Hide when sandbox is off' },
      { key: 'enabled', label: 'Hide when sandbox is on' },
    ];
  }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    return {
      displayText: this.getDisplayName(),
      modifierText: getHideModifierText(item, this.getHideableStates()) ? `(${getHideModifierText(item, this.getHideableStates())})` : undefined,
    };
  }
  render(item: WidgetItem, context: RenderContext): string | null {
    const enabled = context.isPreview ? PREVIEW_DATA.sandbox?.enabled : context.data?.sandbox?.enabled;
    if (typeof enabled !== 'boolean') return null;
    if (!context.isPreview) {
      if (!enabled && isHidden(item, 'disabled', this.getHideableStates())) return null;
      if (enabled && isHidden(item, 'enabled', this.getHideableStates())) return null;
    }
    if (item.rawValue) return enabled ? 'on' : 'off';
    return enabled ? 'Sandbox: ON' : 'Sandbox: OFF';
  }
}

export class VimModeWidget implements Widget {
  getDefaultColor(): string { return 'green'; }
  getDescription(): string { return 'Current Vim editing mode (NORMAL, INSERT, VISUAL)'; }
  getDisplayName(): string { return 'Vim Mode'; }
  getCategory(): string { return 'Session'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return 'Vim: '; }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    return { displayText: this.getDisplayName() };
  }
  render(item: WidgetItem, context: RenderContext): string | null {
    const mode = context.isPreview ? PREVIEW_DATA.vim?.mode : context.data?.vim?.mode;
    if (!mode) return null;
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), mode);
  }
}

export class ToolConfirmationWidget implements Widget {
  getDefaultColor(): string { return 'brightYellow'; }
  getDescription(): string { return 'Alert badge when a tool confirmation dialog is pending'; }
  getDisplayName(): string { return 'Tool Confirmation'; }
  getCategory(): string { return 'Antigravity'; }
  supportsRawValue(): boolean { return false; }
  supportsColors(): boolean { return true; }
  getEditorDisplay(): WidgetEditorDisplay {
    return { displayText: this.getDisplayName() };
  }
  render(_item: WidgetItem, context: RenderContext): string | null {
    const pending = context.isPreview ? true : context.data?.tool_confirmation_pending;
    return pending ? '⚠ Confirm' : null;
  }
}

export class PendingInputWidget implements Widget {
  getDefaultColor(): string { return 'yellow'; }
  getDescription(): string { return 'Number of queued user messages'; }
  getDisplayName(): string { return 'Pending Inputs'; }
  getCategory(): string { return 'Antigravity'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(): string { return 'Queued: '; }
  getHideableStates(): HideableState[] {
    return [{ key: 'zero', label: 'Hide when 0', defaultEnabled: true }];
  }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    return { displayText: this.getDisplayName() };
  }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const count = context.isPreview ? PREVIEW_DATA.pending_input_count : context.data?.pending_input_count;
    if (typeof count !== 'number' || !Number.isFinite(count)) {
      return formatRawOrLabeledValue(item, this.getLabelPrefix(), PLACEHOLDER_VALUE);
    }
    if (!context.isPreview && count === 0 && isHidden(item, 'zero', this.getHideableStates())) return null;
    const fmt = resolveNumberFormat('count', item, settings);
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatCount(count, fmt));
  }
}

export class TaskCountWidget implements Widget {
  getDefaultColor(): string { return 'brightBlue'; }
  getDescription(): string { return 'Number of running background tasks'; }
  getDisplayName(): string { return 'Background Tasks'; }
  getCategory(): string { return 'Antigravity'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(): string { return 'Tasks: '; }
  getHideableStates(): HideableState[] {
    return [{ key: 'zero', label: 'Hide when 0', defaultEnabled: true }];
  }
  getEditorDisplay(): WidgetEditorDisplay {
    return { displayText: this.getDisplayName() };
  }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const count = context.isPreview ? PREVIEW_DATA.task_count : context.data?.task_count;
    if (typeof count !== 'number' || !Number.isFinite(count)) {
      return formatRawOrLabeledValue(item, this.getLabelPrefix(), PLACEHOLDER_VALUE);
    }
    if (!context.isPreview && count === 0 && isHidden(item, 'zero', this.getHideableStates())) return null;
    const fmt = resolveNumberFormat('count', item, settings);
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatCount(count, fmt));
  }
}

export class SubagentsWidget implements Widget {
  getDefaultColor(): string { return 'brightBlue'; }
  getDescription(): string { return 'Running or total subagents spawned in this session'; }
  getDisplayName(): string { return 'Subagents'; }
  getCategory(): string { return 'Antigravity'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return 'Subagents: '; }
  getHideableStates(): HideableState[] {
    return [{ key: 'zero', label: 'Hide when 0 running', defaultEnabled: true }];
  }
  getCustomKeybinds(): CustomKeybind[] {
    return [{ key: 'd', label: '(d)isplay mode', action: 'cycle-mode' }];
  }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    const mode = item.metadata?.display ?? 'running';
    return { displayText: this.getDisplayName(), modifierText: mode !== 'running' ? `(${mode})` : undefined };
  }
  handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
    if (action !== 'cycle-mode') return null;
    const modes = ['running', 'running-total', 'names'];
    const cur = item.metadata?.display ?? 'running';
    const next = modes[(modes.indexOf(cur) + 1) % modes.length];
    return { ...item, metadata: { ...(item.metadata ?? {}), display: next } };
  }
  render(item: WidgetItem, context: RenderContext): string | null {
    const list = context.isPreview ? PREVIEW_DATA.subagents : context.data?.subagents;
    const mode = item.metadata?.display ?? 'running';
    if (!Array.isArray(list)) {
      const placeholder = mode === 'running-total' ? `${PLACEHOLDER_VALUE}/${PLACEHOLDER_VALUE}` : PLACEHOLDER_VALUE;
      return formatRawOrLabeledValue(item, this.getLabelPrefix(), placeholder);
    }
    const running = list.filter((s) => s?.status === 'running');
    if (!context.isPreview && running.length === 0 && isHidden(item, 'zero', this.getHideableStates())) {
      return null;
    }
    let value: string;
    if (mode === 'running-total') {
      value = `${running.length}/${list.length}`;
    } else if (mode === 'names') {
      value = running.map((s) => s.name || s.role || 'subagent').join(', ') || '0';
    } else {
      value = String(running.length);
    }
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), value);
  }
}

export class ArtifactsWidget implements Widget {
  getDefaultColor(): string { return 'brightBlue'; }
  getDescription(): string { return 'Number of artifacts produced in the conversation'; }
  getDisplayName(): string { return 'Artifacts'; }
  getCategory(): string { return 'Antigravity'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(): string { return 'Artifacts: '; }
  getHideableStates(): HideableState[] {
    return [{ key: 'zero', label: 'Hide when 0', defaultEnabled: true }];
  }
  getEditorDisplay(): WidgetEditorDisplay {
    return { displayText: this.getDisplayName() };
  }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const count = context.isPreview ? PREVIEW_DATA.artifact_count : context.data?.artifact_count;
    if (typeof count !== 'number' || !Number.isFinite(count)) {
      return formatRawOrLabeledValue(item, this.getLabelPrefix(), PLACEHOLDER_VALUE);
    }
    if (!context.isPreview && count === 0 && isHidden(item, 'zero', this.getHideableStates())) return null;
    const fmt = resolveNumberFormat('count', item, settings);
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatCount(count, fmt));
  }
}

export class SessionNameWidget implements Widget {
  getDefaultColor(): string { return 'cyan'; }
  getDescription(): string { return 'Active conversation title'; }
  getDisplayName(): string { return 'Session Name'; }
  getCategory(): string { return 'Session'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return ''; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext): string | null {
    const title = context.isPreview ? PREVIEW_DATA.conversation_title : context.data?.conversation_title;
    if (!title) return null;
    return formatRawOrLabeledValue(item, '', title);
  }
}

export class SessionIdWidget implements Widget {
  getDefaultColor(): string { return 'brightBlack'; }
  getDescription(): string { return 'Active conversation or session ID'; }
  getDisplayName(): string { return 'Session ID'; }
  getCategory(): string { return 'Session'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return 'ID: '; }
  getCustomKeybinds(): CustomKeybind[] {
    return [{ key: 's', label: '(s)hort/full ID', action: 'toggle-short' }];
  }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    return { displayText: this.getDisplayName(), modifierText: item.metadata?.short === 'false' ? '(full)' : '(short)' };
  }
  handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
    if (action !== 'toggle-short') return null;
    const cur = item.metadata?.short !== 'false';
    return { ...item, metadata: { ...(item.metadata ?? {}), short: cur ? 'false' : 'true' } };
  }
  render(item: WidgetItem, context: RenderContext): string | null {
    const id = context.isPreview
      ? PREVIEW_DATA.conversation_id
      : context.data?.conversation_id || context.data?.session_id;
    if (!id) return null;
    const short = item.metadata?.short !== 'false';
    const val = short ? id.slice(0, 8) : id;
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), val);
  }
}

export class AccountEmailWidget implements Widget {
  getDefaultColor(): string { return 'brightBlack'; }
  getDescription(): string { return 'Signed-in Antigravity account email'; }
  getDisplayName(): string { return 'Account Email'; }
  getCategory(): string { return 'Session'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return ''; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext): string | null {
    const email = context.isPreview ? PREVIEW_DATA.email : context.data?.email;
    if (!email) return null;
    return formatRawOrLabeledValue(item, '', email);
  }
}

export class PlanTierWidget implements Widget {
  getDefaultColor(): string { return 'magenta'; }
  getDescription(): string { return 'Subscription plan tier of the authenticated user'; }
  getDisplayName(): string { return 'Plan Tier'; }
  getCategory(): string { return 'Antigravity'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return 'Plan: '; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext): string | null {
    const tier = context.isPreview ? PREVIEW_DATA.plan_tier : context.data?.plan_tier;
    if (!tier) return null;
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), tier);
  }
}

export class VersionWidget implements Widget {
  getDefaultColor(): string { return 'brightBlack'; }
  getDescription(): string { return 'Antigravity CLI version string'; }
  getDisplayName(): string { return 'CLI Version'; }
  getCategory(): string { return 'Session'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return 'v'; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext): string | null {
    const version = context.isPreview ? PREVIEW_DATA.version : context.data?.version;
    if (!version) return null;
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), version);
  }
}

export class ProductWidget implements Widget {
  getDefaultColor(): string { return 'brightBlack'; }
  getDescription(): string { return 'Application product name (antigravity)'; }
  getDisplayName(): string { return 'Product'; }
  getCategory(): string { return 'Session'; }
  supportsRawValue(): boolean { return false; }
  supportsColors(): boolean { return true; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(_item: WidgetItem, context: RenderContext): string | null {
    return (context.isPreview ? PREVIEW_DATA.product : context.data?.product) ?? null;
  }
}

export class SubagentListWidget implements Widget {
  getDefaultColor(): string { return 'brightBlue'; }
  getDescription(): string { return 'Names and roles of currently running subagents'; }
  getDisplayName(): string { return 'Subagent List'; }
  getCategory(): string { return 'Antigravity'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return 'Active: '; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext): string | null {
    const list = context.isPreview ? PREVIEW_DATA.subagents : context.data?.subagents;
    if (!Array.isArray(list)) return null;
    const running = list.filter((s) => s?.status === 'running');
    if (running.length === 0) return null;
    const names = running
      .map((s) => (s.role ? `${s.name || 'agent'} (${s.role})` : s.name || 'agent'))
      .join(', ');
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), names);
  }
}

export class VcsTypeWidget implements Widget {
  getDefaultColor(): string { return 'magenta'; }
  getDescription(): string { return 'Native version control system type reported by Antigravity (git, jj, hg)'; }
  getDisplayName(): string { return 'VCS Type'; }
  getCategory(): string { return 'Antigravity'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return 'VCS: '; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext): string | null {
    const type = context.isPreview ? PREVIEW_DATA.vcs?.type : context.data?.vcs?.type;
    if (!type) return null;
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), type);
  }
}

export class TranscriptPathWidget implements Widget {
  getDefaultColor(): string { return 'brightBlack'; }
  getDescription(): string { return 'Conversation transcript file name or full path'; }
  getDisplayName(): string { return 'Transcript Path'; }
  getCategory(): string { return 'Session'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return 'Transcript: '; }
  getCustomKeybinds(): CustomKeybind[] {
    return [{ key: 'f', label: '(f)ull path toggle', action: 'toggle-full' }];
  }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    return {
      displayText: this.getDisplayName(),
      modifierText: item.metadata?.fullPath === 'true' ? '(full)' : undefined,
    };
  }
  handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
    if (action !== 'toggle-full') return null;
    const next = item.metadata?.fullPath === 'true' ? 'false' : 'true';
    return { ...item, metadata: { ...(item.metadata ?? {}), fullPath: next } };
  }
  render(item: WidgetItem, context: RenderContext): string | null {
    const p = context.isPreview ? PREVIEW_DATA.transcript_path : context.data?.transcript_path;
    if (!p) return null;
    const val = item.metadata?.fullPath === 'true' ? p : path.basename(p);
    return item.rawValue ? val : formatRawOrLabeledValue(item, '', val);
  }
}

export { toggleHideState };
