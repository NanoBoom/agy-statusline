import type { RenderContext } from '../types/RenderContext';
import type {
  CustomKeybind,
  Widget,
  WidgetEditorDisplay,
  WidgetItem,
} from '../types/Widget';
import { wrapOsc8Link } from '../utils/ansi';
import { runCustomCommand } from '../utils/custom-command';

export class CustomTextWidget implements Widget {
  getDefaultColor(): string { return 'white'; }
  getDescription(): string { return 'Static custom text snippet'; }
  getDisplayName(): string { return 'Custom Text'; }
  getCategory(): string { return 'Custom'; }
  supportsRawValue(): boolean { return false; }
  supportsColors(): boolean { return true; }
  getCustomKeybinds(): CustomKeybind[] {
    return [{ key: 'e', label: '(e)dit text', action: 'edit-text' }];
  }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    return {
      displayText: this.getDisplayName(),
      modifierText: item.customText ? `"${item.customText}"` : '(empty)',
    };
  }
  render(item: WidgetItem): string | null {
    return item.customText || null;
  }
}

export class CustomSymbolWidget implements Widget {
  getDefaultColor(): string { return 'white'; }
  getDescription(): string { return 'Static icon, emoji, or Nerd Font symbol'; }
  getDisplayName(): string { return 'Custom Symbol'; }
  getCategory(): string { return 'Custom'; }
  supportsRawValue(): boolean { return false; }
  supportsColors(): boolean { return true; }
  getCustomKeybinds(): CustomKeybind[] {
    return [{ key: 'e', label: '(e)dit symbol', action: 'edit-symbol' }];
  }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    return {
      displayText: this.getDisplayName(),
      modifierText: item.customSymbol ? `"${item.customSymbol}"` : '(empty)',
    };
  }
  render(item: WidgetItem): string | null {
    return item.customSymbol || null;
  }
}

export class CustomCommandWidget implements Widget {
  getDefaultColor(): string { return 'white'; }
  getDescription(): string { return 'Executes a shell command with Antigravity JSON on stdin'; }
  getDisplayName(): string { return 'Custom Command'; }
  getCategory(): string { return 'Custom'; }
  supportsRawValue(): boolean { return false; }
  supportsColors(item: WidgetItem): boolean { return !item.preserveColors; }
  preservesRenderedColors(item: WidgetItem): boolean { return Boolean(item.preserveColors); }
  getCustomKeybinds(): CustomKeybind[] {
    return [
      { key: 'e', label: '(e)dit command', action: 'edit-command' },
      { key: 't', label: '(t)imeout', action: 'edit-timeout' },
      { key: 'p', label: '(p)reserve ANSI colors', action: 'toggle-preserve-colors' },
    ];
  }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    const mods: string[] = [];
    if (item.commandPath) mods.push(item.commandPath);
    if (item.timeout && item.timeout !== 1000) mods.push(`${item.timeout}ms`);
    if (item.preserveColors) mods.push('preserveColors');
    return {
      displayText: this.getDisplayName(),
      modifierText: mods.length ? `(${mods.join(', ')})` : '(no command)',
    };
  }
  handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
    if (action === 'toggle-preserve-colors') {
      return { ...item, preserveColors: !item.preserveColors };
    }
    return null;
  }
  render(item: WidgetItem, context: RenderContext): string | null {
    if (!item.commandPath) return null;
    if (context.isPreview) {
      return `[cmd: ${item.commandPath}]`;
    }
    const timeoutMs = item.timeout ?? 1000;
    const res = runCustomCommand(item.commandPath, timeoutMs, context);
    if (res.status === 'failed') return res.marker ?? '[Error]';
    return res.output || null;
  }
}

export class LinkWidget implements Widget {
  getDefaultColor(): string { return 'cyan'; }
  getDescription(): string { return 'Clickable terminal hyperlink (OSC 8)'; }
  getDisplayName(): string { return 'Link'; }
  getCategory(): string { return 'Custom'; }
  supportsRawValue(): boolean { return false; }
  supportsColors(): boolean { return true; }
  getCustomKeybinds(): CustomKeybind[] {
    return [
      { key: 'e', label: '(e)dit URL', action: 'edit-url' },
      { key: 't', label: 'edit (t)ext', action: 'edit-link-text' },
    ];
  }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    const url = item.metadata?.url || '';
    const text = item.metadata?.text || url || '(empty)';
    return { displayText: this.getDisplayName(), modifierText: `(${text})` };
  }
  render(item: WidgetItem): string | null {
    const url = item.metadata?.url;
    if (!url) return null;
    const text = item.metadata?.text || url;
    return wrapOsc8Link(url, text);
  }
}
