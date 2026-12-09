import type { Settings } from '../types/Settings';
import type { Widget, WidgetItem, WidgetItemType } from '../types/Widget';
import { filterFuzzySearchRecords, letterMask, type FuzzySearchRecord } from '../utils/fuzzy';
import { CORE_WIDGET_SPECS, LEGACY_QUOTA_SPEC } from './defs-core';
import { VCS_WIDGET_SPECS } from './defs-vcs';
import { createWidget, type WidgetSpec } from './factory';

export interface WidgetManifestEntry { type: WidgetItemType; create: () => Widget }
export interface LayoutWidgetManifestEntry { type: WidgetItemType; displayName: string; description: string; category: string }
export interface WidgetCatalogEntry { type: WidgetItemType; displayName: string; description: string; category: string; searchText: string }

const ALL_SPECS: WidgetSpec[] = [...CORE_WIDGET_SPECS, ...VCS_WIDGET_SPECS];
const specByType = new Map<string, WidgetSpec>(ALL_SPECS.map((s) => [s.type, s]));
specByType.set(LEGACY_QUOTA_SPEC.type, LEGACY_QUOTA_SPEC);

export const WIDGET_MANIFEST: WidgetManifestEntry[] = ALL_SPECS.map((s) => ({ type: s.type, create: () => createWidget(s) }));
export const LAYOUT_WIDGET_MANIFEST: LayoutWidgetManifestEntry[] = [
  { type: 'separator', displayName: 'Separator', description: 'Explicit separator character between adjacent widgets', category: 'Layout' },
  { type: 'flex-separator', displayName: 'Flex Separator', description: 'Expands to fill available terminal width', category: 'Layout' },
];

export const WIDGET_ALIASES: Record<string, string> = {
  sandbox: 'sandbox-status', project: 'project-dir', 'claude-session-id': 'session-id', 'claude-account-email': 'account-email',
  'reset-timer': 'quota-reset-timer', 'weekly-reset-timer': 'quota-reset-timer',
  'quota-gemini-5h': 'gemini-5h-quota', 'quota-gemini-weekly': 'gemini-weekly-quota',
  'quota-other-5h': 'other-5h-quota', 'quota-other-weekly': 'other-weekly-quota',
  '3p-5h-quota': 'other-5h-quota', '3p-weekly-quota': 'other-weekly-quota',
  'quota-3p-5h': 'other-5h-quota', 'quota-3p-weekly': 'other-weekly-quota',
  'git-pr': 'git-review', 'worktree-name': 'git-worktree', 'worktree-branch': 'git-worktree-branch',
  'worktree-mode': 'git-worktree-mode', 'worktree-original-branch': 'git-worktree-original-branch',
};

const widgetCache = new Map<string, Widget>();
const layoutTypes = new Set(LAYOUT_WIDGET_MANIFEST.map((e) => e.type));

export const resolveWidgetType = (type: string): string => WIDGET_ALIASES[type] ?? type;

export function getWidget(type: string): Widget | null {
  const resolved = WIDGET_ALIASES[type] ?? type;
  let w = widgetCache.get(resolved);
  if (w) return w;
  const spec = specByType.get(resolved);
  if (!spec) return null;
  w = createWidget(spec);
  widgetCache.set(resolved, w);
  return w;
}

export const isKnownWidgetType = (type: string): boolean => {
  const r = WIDGET_ALIASES[type] ?? type;
  return specByType.has(r) || layoutTypes.has(r);
};
export const widgetPreservesColors = (item: WidgetItem): boolean => getWidget(item.type)?.preservesRenderedColors?.(item) ?? false;
export const widgetColorsOnlyItsRuns = (item: WidgetItem): boolean => getWidget(item.type)?.colorsOnlyItsRuns?.(item) ?? false;
export const getAllWidgetTypes = (_s: Settings): WidgetItemType[] => [...LAYOUT_WIDGET_MANIFEST.map((e) => e.type), ...ALL_SPECS.map((s) => s.type)];

let cachedCatalog: WidgetCatalogEntry[] | null = null;
let cachedRecords: Map<string, FuzzySearchRecord<WidgetCatalogEntry>[]> | null = null;

export function getWidgetCatalog(_settings: Settings): WidgetCatalogEntry[] {
  return (cachedCatalog ??= [
    ...LAYOUT_WIDGET_MANIFEST.map((e) => ({ ...e, searchText: `${e.displayName} ${e.description} ${e.type}`.toLowerCase() })),
    ...ALL_SPECS.map((s) => ({ type: s.type, displayName: s.name, description: s.desc, category: s.cat, searchText: `${s.name} ${s.desc} ${s.type}`.toLowerCase() })),
  ]);
}

export const getWidgetCatalogCategories = (catalog: WidgetCatalogEntry[]): string[] =>
  ['All', ...new Set(catalog.map((e) => e.category))];

const toRec = (e: WidgetCatalogEntry): FuzzySearchRecord<WidgetCatalogEntry> => {
  const nameLower = e.displayName.toLowerCase(), typeLower = e.type.toLowerCase();
  return { item: e, nameLower, typeLower, searchText: e.searchText, sortText: e.displayName, nameMask: letterMask(nameLower), typeMask: letterMask(typeLower), searchMask: letterMask(e.searchText) };
};

export function filterWidgetCatalog(catalog: WidgetCatalogEntry[], category: string, query: string): WidgetCatalogEntry[] {
  let recs: FuzzySearchRecord<WidgetCatalogEntry>[];
  if (catalog === cachedCatalog) {
    cachedRecords ??= new Map();
    let hit = cachedRecords.get(category);
    if (!hit) {
      hit = (category === 'All' ? catalog : catalog.filter((e) => e.category === category)).map(toRec);
      cachedRecords.set(category, hit);
    }
    recs = hit;
  } else {
    recs = (category === 'All' ? catalog : catalog.filter((e) => e.category === category)).map(toRec);
  }
  return filterFuzzySearchRecords(recs, query);
}
