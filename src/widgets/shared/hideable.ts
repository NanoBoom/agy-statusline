import type { HideableState, WidgetItem } from '../../types/Widget';

export function parseHideStates(
  item: WidgetItem,
  states?: HideableState[],
): Set<string> {
  const raw = item.metadata?.hide;
  if (raw === undefined) {
    const defaults = new Set<string>();
    for (const st of states ?? []) {
      if (st.defaultEnabled) defaults.add(st.key);
    }
    return defaults;
  }
  if (!raw.trim()) return new Set();
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

export function isHidden(
  item: WidgetItem,
  stateKey: string,
  states?: HideableState[],
): boolean {
  return parseHideStates(item, states).has(stateKey);
}

export function toggleHideState(
  item: WidgetItem,
  stateKey: string,
  states?: HideableState[],
): WidgetItem {
  const active = parseHideStates(item, states);
  if (active.has(stateKey)) {
    active.delete(stateKey);
  } else {
    active.add(stateKey);
  }
  return {
    ...item,
    metadata: {
      ...(item.metadata ?? {}),
      hide: [...active].join(','),
    },
  };
}

export function getHideModifierText(
  item: WidgetItem,
  states?: HideableState[],
): string | undefined {
  const active = parseHideStates(item, states);
  if (active.size === 0) return undefined;
  return `hide: ${[...active].join(',')}`;
}
