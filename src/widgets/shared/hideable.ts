import type { HideableState, WidgetItem } from '../../types/Widget';

export function parseHideStates(item: WidgetItem, states?: HideableState[]): Set<string> {
  const raw = item.metadata?.hide;
  if (raw === undefined) {
    const defaults = new Set<string>();
    for (const st of states ?? []) if (st.defaultEnabled) defaults.add(st.key);
    return defaults;
  }
  if (!raw.trim()) return new Set();
  return new Set(raw.split(',').map((s) => s.trim()).filter(Boolean));
}

/** Zero-allocation fast path for checking whether `stateKey` is hidden. */
export function isHidden(item: WidgetItem, stateKey: string, states?: HideableState[]): boolean {
  const raw = item.metadata?.hide;
  if (raw === undefined) {
    if (!states) return false;
    for (let i = 0; i < states.length; i++) {
      if (states[i].key === stateKey) return Boolean(states[i].defaultEnabled);
    }
    return false;
  }
  if (!raw) return false;
  if (raw === stateKey) return true;
  if (raw.indexOf(',') === -1) return raw.trim() === stateKey;
  const parts = raw.split(',');
  for (let i = 0; i < parts.length; i++) if (parts[i].trim() === stateKey) return true;
  return false;
}

export function toggleHideState(item: WidgetItem, stateKey: string, states?: HideableState[]): WidgetItem {
  const active = parseHideStates(item, states);
  if (active.has(stateKey)) active.delete(stateKey);
  else active.add(stateKey);
  return { ...item, metadata: { ...(item.metadata ?? {}), hide: [...active].join(',') } };
}

export function getHideModifierText(item: WidgetItem, states?: HideableState[]): string | undefined {
  const active = parseHideStates(item, states);
  return active.size > 0 ? `hide: ${[...active].join(',')}` : undefined;
}
