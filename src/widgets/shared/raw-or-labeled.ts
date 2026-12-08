import type { WidgetItem } from '../../types/Widget';

export const PLACEHOLDER_VALUE = '--';

export function formatRawOrLabeledValue(
  item: WidgetItem,
  defaultLabel: string,
  value: string,
): string {
  if (item.rawValue) {
    return value;
  }
  const label = item.metadata?.label ?? defaultLabel;
  return `${label}${value}`;
}
