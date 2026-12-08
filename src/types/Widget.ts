import { z } from 'zod';
import { NumberFormatSchema } from './NumberFormat';
import type { RenderContext } from './RenderContext';
import type { Settings } from './Settings';

export const WidgetItemSchema = z.object({
  id: z.string(),
  type: z.string(),
  color: z.string().optional(),
  backgroundColor: z.string().optional(),
  bold: z.boolean().optional(),
  dim: z.union([z.boolean(), z.literal('parens')]).optional(),
  numberFormat: NumberFormatSchema.optional(),
  character: z.string().optional(),
  rawValue: z.boolean().optional(),
  customText: z.string().optional(),
  customSymbol: z.string().optional(),
  commandPath: z.string().optional(),
  maxWidth: z.number().int().positive().optional(),
  preserveColors: z.boolean().optional(),
  timeout: z.number().int().positive().optional(),
  merge: z.union([z.boolean(), z.literal('no-padding')]).optional(),
  excludeFromAutoAlign: z.boolean().optional(),
  metadata: z.record(z.string(), z.string()).optional(),
});

export type WidgetItem = z.infer<typeof WidgetItemSchema>;
export type WidgetItemType = string;

export interface WidgetEditorDisplay {
  displayText: string;
  modifierText?: string;
}

export interface HideableState {
  key: string;
  label: string;
  defaultEnabled?: boolean;
}

export interface CustomKeybind {
  key: string;
  label: string;
  action: string;
}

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
