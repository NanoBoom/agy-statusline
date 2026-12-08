import * as os from 'node:os';
import * as path from 'node:path';
import type { RenderContext } from '../types/RenderContext';
import type {
  CustomKeybind,
  Widget,
  WidgetEditorDisplay,
  WidgetItem,
} from '../types/Widget';
import { PREVIEW_DATA } from './shared/preview-data';
import { PLACEHOLDER_VALUE, formatRawOrLabeledValue } from './shared/raw-or-labeled';

function toFishStyle(dir: string): string {
  return dir.replace(/(^|[\\/])([^\\/]+)(?=[\\/])/g, (_, sep: string, part: string) => {
    const chars = [...part];
    const head = chars[0] === '.' && chars.length > 1 ? '.' + chars[1] : (chars[0] ?? '');
    return sep + head;
  });
}

function collapseHome(dir: string): string {
  const home = os.homedir();
  if (!home) return dir;
  if (dir === home) return '~';
  if (dir.startsWith(home + path.sep) || dir.startsWith(home + '/')) {
    return '~' + dir.slice(home.length);
  }
  return dir;
}

function tailSegments(dir: string, segments: number): string {
  const parts = dir.split(/[\\/]/).filter(Boolean);
  if (parts.length <= segments) return dir;
  return '…/' + parts.slice(-segments).join('/');
}

export class CurrentWorkingDirWidget implements Widget {
  getDefaultColor(): string { return 'blue'; }
  getDescription(): string { return 'Current working directory with Fish-style, home-tilde, or segment truncation'; }
  getDisplayName(): string { return 'Working Directory'; }
  getCategory(): string { return 'Workspace'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return '📁 '; }
  getCustomKeybinds(): CustomKeybind[] {
    return [
      { key: 'f', label: '(f)ish style', action: 'toggle-fish' },
      { key: 'h', label: '(h)ome ~ collapse', action: 'toggle-home' },
      { key: 's', label: '(s)egments cycle', action: 'cycle-segments' },
    ];
  }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    const mods: string[] = [];
    if (item.metadata?.fishStyle === 'true') mods.push('fish');
    if (item.metadata?.homeTilde === 'true') mods.push('~');
    if (item.metadata?.segments) mods.push(`${item.metadata.segments} segs`);
    return { displayText: this.getDisplayName(), modifierText: mods.length ? `(${mods.join(', ')})` : undefined };
  }
  handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
    if (action === 'toggle-fish') {
      const next = item.metadata?.fishStyle === 'true' ? 'false' : 'true';
      return { ...item, metadata: { ...(item.metadata ?? {}), fishStyle: next } };
    }
    if (action === 'toggle-home') {
      const next = item.metadata?.homeTilde === 'true' ? 'false' : 'true';
      return { ...item, metadata: { ...(item.metadata ?? {}), homeTilde: next } };
    }
    if (action === 'cycle-segments') {
      const order = ['', '1', '2', '3'];
      const cur = item.metadata?.segments ?? '';
      const next = order[(order.indexOf(cur) + 1) % order.length];
      const meta = { ...(item.metadata ?? {}) };
      if (next) meta.segments = next;
      else delete meta.segments;
      return { ...item, metadata: meta };
    }
    return null;
  }
  render(item: WidgetItem, context: RenderContext): string | null {
    const dir = context.isPreview
      ? PREVIEW_DATA.workspace?.current_dir
      : (context.data?.workspace?.current_dir || context.data?.cwd);
    if (typeof dir !== 'string' || !dir) return null;

    let display = item.metadata?.homeTilde === 'true' ? collapseHome(dir) : dir;
    if (item.metadata?.fishStyle === 'true') {
      display = toFishStyle(display);
    } else if (item.metadata?.segments) {
      const n = Number.parseInt(item.metadata.segments, 10);
      if (Number.isInteger(n) && n > 0) display = tailSegments(display, n);
    }
    return item.rawValue ? display : formatRawOrLabeledValue(item, '', display);
  }
}

export class ProjectDirWidget implements Widget {
  getDefaultColor(): string { return 'blue'; }
  getDescription(): string { return 'Project root directory name or full path'; }
  getDisplayName(): string { return 'Project Directory'; }
  getCategory(): string { return 'Workspace'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return 'Project: '; }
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
    const dir = context.isPreview
      ? PREVIEW_DATA.workspace?.project_dir
      : context.data?.workspace?.project_dir;
    if (typeof dir !== 'string' || !dir) return null;
    const val = item.metadata?.fullPath === 'true' ? dir : (path.win32.basename(dir) || dir);
    return item.rawValue ? val : formatRawOrLabeledValue(item, '', val);
  }
}

export class TerminalWidthWidget implements Widget {
  getDefaultColor(): string { return 'brightBlack'; }
  getDescription(): string { return 'Detected terminal width in columns'; }
  getDisplayName(): string { return 'Terminal Width'; }
  getCategory(): string { return 'Workspace'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return 'Width: '; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext): string | null {
    const w = context.terminalWidth ?? context.data?.terminal_width;
    if (typeof w !== 'number' || !Number.isFinite(w) || w <= 0) {
      return formatRawOrLabeledValue(item, this.getLabelPrefix(), PLACEHOLDER_VALUE);
    }
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), String(w));
  }
}

export class FreeMemoryWidget implements Widget {
  getDefaultColor(): string { return 'green'; }
  getDescription(): string { return 'Available system RAM (GB or percentage)'; }
  getDisplayName(): string { return 'Free Memory'; }
  getCategory(): string { return 'Workspace'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return 'Mem: '; }
  getCustomKeybinds(): CustomKeybind[] {
    return [{ key: 'u', label: '(u)nit GB/%', action: 'toggle-unit' }];
  }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    return {
      displayText: this.getDisplayName(),
      modifierText: item.metadata?.unit === 'percent' ? '(%)' : '(GB)',
    };
  }
  handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
    if (action !== 'toggle-unit') return null;
    const next = item.metadata?.unit === 'percent' ? 'gb' : 'percent';
    return { ...item, metadata: { ...(item.metadata ?? {}), unit: next } };
  }
  render(item: WidgetItem): string | null {
    const free = os.freemem();
    const total = os.totalmem();
    const val =
      item.metadata?.unit === 'percent'
        ? (Number.isFinite(free) && Number.isFinite(total) && total > 0
            ? `${Math.round((free / total) * 100)}%`
            : `${PLACEHOLDER_VALUE}%`)
        : (Number.isFinite(free)
            ? `${(free / 1024 ** 3).toFixed(1)}GB`
            : `${PLACEHOLDER_VALUE}GB`);
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), val);
  }
}

export class CurrentTimeWidget implements Widget {
  getDefaultColor(): string { return 'brightBlack'; }
  getDescription(): string { return 'Current local wall-clock time (HH:MM or HH:MM:SS)'; }
  getDisplayName(): string { return 'Current Time'; }
  getCategory(): string { return 'Session'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return '🕒 '; }
  getCustomKeybinds(): CustomKeybind[] {
    return [{ key: 's', label: '(s)econds toggle', action: 'toggle-seconds' }];
  }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    return {
      displayText: this.getDisplayName(),
      modifierText: item.metadata?.seconds === 'true' ? '(HH:MM:SS)' : undefined,
    };
  }
  handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
    if (action !== 'toggle-seconds') return null;
    const next = item.metadata?.seconds === 'true' ? 'false' : 'true';
    return { ...item, metadata: { ...(item.metadata ?? {}), seconds: next } };
  }
  render(item: WidgetItem, context: RenderContext): string | null {
    const now = context.isPreview ? new Date('2026-12-08T14:30:45') : new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    const time = item.metadata?.seconds === 'true' ? `${hh}:${mm}:${ss}` : `${hh}:${mm}`;
    return item.rawValue ? time : formatRawOrLabeledValue(item, '', time);
  }
}
