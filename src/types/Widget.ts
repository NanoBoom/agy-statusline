import type { RenderContext } from './RenderContext';
import type { Settings, WidgetItem } from './Settings';

export type { WidgetItem };
export type WidgetItemType = string;
export interface WidgetEditorDisplay { displayText: string; modifierText?: string }
export interface HideableState { key: string; label: string; defaultEnabled?: boolean }
export interface CustomKeybind { key: string; label: string; action: string }

export interface Widget {
  getDefaultColor(): string;
  getDescription(): string;
  getDisplayName(): string;
  getCategory(): string;
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay;
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null;
  getCustomKeybinds?(item?: WidgetItem): CustomKeybind[];
  getHideableStates?(): HideableState[];
  supportsRawValue(): boolean;
  supportsColors(item: WidgetItem): boolean;
  supportsNumberFormat?(): boolean;
  getLabelPrefix?(item: WidgetItem): string | undefined;
  handleEditorAction?(action: string, item: WidgetItem): WidgetItem | null;
  preservesRenderedColors?(item: WidgetItem): boolean;
  colorsOnlyItsRuns?(item: WidgetItem): boolean;
}
