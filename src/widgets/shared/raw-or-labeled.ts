import type { WidgetItem } from '../../types/Widget';

export const PLACEHOLDER_VALUE = '--';

export function formatRawOrLabeledValue(item: WidgetItem, defaultLabel: string, value: string): string {
  return item.rawValue ? value : `${item.metadata?.label ?? defaultLabel}${value}`;
}
