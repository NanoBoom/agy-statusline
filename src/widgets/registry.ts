import type { Settings } from '../types/Settings';
import type { Widget, WidgetItem, WidgetItemType } from '../types/Widget';
import { filterFuzzySearchRecords, type FuzzySearchRecord } from '../utils/fuzzy';
import {
  AccountEmailWidget,
  AgentStateWidget,
  AgentWidget,
  ArtifactsWidget,
  CycleModeWidget,
  ModelWidget,
  PendingInputWidget,
  PlanTierWidget,
  ProductWidget,
  SandboxStatusWidget,
  SessionIdWidget,
  SessionNameWidget,
  SubagentListWidget,
  SubagentsWidget,
  TaskCountWidget,
  ThinkingEffortWidget,
  ToolConfirmationWidget,
  TranscriptPathWidget,
  VcsTypeWidget,
  VersionWidget,
  VimModeWidget,
} from './agent-widgets';
import {
  CacheHitRateWidget,
  CacheReadWidget,
  CacheWriteWidget,
  ContextBarWidget,
  ContextLengthWidget,
  ContextPercentageUsableWidget,
  ContextPercentageWidget,
  ContextRemainingWidget,
  ContextWindowWidget,
  Exceeds200kWidget,
  InputSpeedWidget,
  OutputSpeedWidget,
  TokensCachedWidget,
  TokensInputWidget,
  TokensOutputWidget,
  TokensTotalWidget,
  TotalSpeedWidget,
} from './context-widgets';
import {
  CustomCommandWidget,
  CustomSymbolWidget,
  CustomTextWidget,
  LinkWidget,
} from './custom-widgets';
import {
  GitAheadBehindWidget,
  GitBranchWidget,
  GitChangesWidget,
  GitCiStatusWidget,
  GitCleanStatusWidget,
  GitConflictsWidget,
  GitDeletionsWidget,
  GitInsertionsWidget,
  GitIsForkWidget,
  GitOriginOwnerRepoWidget,
  GitOriginOwnerWidget,
  GitOriginRepoWidget,
  GitReviewWidget,
  GitRootDirWidget,
  GitShaWidget,
  GitStagedFilesWidget,
  GitStagedWidget,
  GitStatusWidget,
  GitUnstagedFilesWidget,
  GitUnstagedWidget,
  GitUntrackedFilesWidget,
  GitUntrackedWidget,
  GitUpstreamOwnerRepoWidget,
  GitUpstreamOwnerWidget,
  GitUpstreamRepoWidget,
  GitWorktreeBranchWidget,
  GitWorktreeModeWidget,
  GitWorktreeOriginalBranchWidget,
  GitWorktreeWidget,
} from './git-widgets';
import {
  JjBookmarksWidget,
  JjChangesWidget,
  JjDeletionsWidget,
  JjDescriptionWidget,
  JjInsertionsWidget,
  JjRevisionWidget,
  JjRootDirWidget,
  JjWorkspaceWidget,
} from './jj-widgets';
import {
  Gemini5hQuotaWidget,
  GeminiWeeklyQuotaWidget,
  Other5hQuotaWidget,
  OtherWeeklyQuotaWidget,
  QuotaBarWidget,
  QuotaResetTimerWidget,
  QuotaWidget,
  SessionClockWidget,
  SessionCostRateWidget,
  SessionCostWidget,
  SubagentCostWidget,
} from './quota-cost-widgets';
import {
  CurrentTimeWidget,
  CurrentWorkingDirWidget,
  FreeMemoryWidget,
  ProjectDirWidget,
  TerminalWidthWidget,
} from './workspace-widgets';

export interface WidgetManifestEntry {
  type: WidgetItemType;
  create: () => Widget;
}

export interface LayoutWidgetManifestEntry {
  type: WidgetItemType;
  displayName: string;
  description: string;
  category: string;
}

export const WIDGET_MANIFEST: WidgetManifestEntry[] = [
  // Antigravity & Agent
  { type: 'agent-state', create: () => new AgentStateWidget() },
  { type: 'model', create: () => new ModelWidget() },
  { type: 'thinking-effort', create: () => new ThinkingEffortWidget() },
  { type: 'cycle-mode', create: () => new CycleModeWidget() },
  { type: 'agent', create: () => new AgentWidget() },
  { type: 'sandbox-status', create: () => new SandboxStatusWidget() },
  { type: 'task-count', create: () => new TaskCountWidget() },
  { type: 'subagents', create: () => new SubagentsWidget() },
  { type: 'subagent-list', create: () => new SubagentListWidget() },
  { type: 'artifacts', create: () => new ArtifactsWidget() },
  { type: 'pending-input', create: () => new PendingInputWidget() },
  { type: 'tool-confirmation', create: () => new ToolConfirmationWidget() },
  { type: 'plan-tier', create: () => new PlanTierWidget() },
  { type: 'vcs-type', create: () => new VcsTypeWidget() },

  // Context & Tokens
  { type: 'context-percentage', create: () => new ContextPercentageWidget() },
  { type: 'context-percentage-usable', create: () => new ContextPercentageUsableWidget() },
  { type: 'context-bar', create: () => new ContextBarWidget() },
  { type: 'context-length', create: () => new ContextLengthWidget() },
  { type: 'context-remaining', create: () => new ContextRemainingWidget() },
  { type: 'context-window', create: () => new ContextWindowWidget() },
  { type: 'exceeds-200k', create: () => new Exceeds200kWidget() },
  { type: 'tokens-input', create: () => new TokensInputWidget() },
  { type: 'tokens-output', create: () => new TokensOutputWidget() },
  { type: 'tokens-cached', create: () => new TokensCachedWidget() },
  { type: 'tokens-total', create: () => new TokensTotalWidget() },
  { type: 'cache-read', create: () => new CacheReadWidget() },
  { type: 'cache-write', create: () => new CacheWriteWidget() },
  { type: 'cache-hit-rate', create: () => new CacheHitRateWidget() },
  { type: 'input-speed', create: () => new InputSpeedWidget() },
  { type: 'output-speed', create: () => new OutputSpeedWidget() },
  { type: 'total-speed', create: () => new TotalSpeedWidget() },

  // Quota & Cost
  { type: 'gemini-5h-quota', create: () => new Gemini5hQuotaWidget() },
  { type: 'gemini-weekly-quota', create: () => new GeminiWeeklyQuotaWidget() },
  { type: 'other-5h-quota', create: () => new Other5hQuotaWidget() },
  { type: 'other-weekly-quota', create: () => new OtherWeeklyQuotaWidget() },
  { type: 'quota-bar', create: () => new QuotaBarWidget() },
  { type: 'quota-reset-timer', create: () => new QuotaResetTimerWidget() },
  { type: 'session-cost', create: () => new SessionCostWidget() },
  { type: 'subagent-cost', create: () => new SubagentCostWidget() },
  { type: 'session-cost-rate', create: () => new SessionCostRateWidget() },
  { type: 'session-clock', create: () => new SessionClockWidget() },
  { type: 'current-time', create: () => new CurrentTimeWidget() },

  // Session & Workspace
  { type: 'session-name', create: () => new SessionNameWidget() },
  { type: 'session-id', create: () => new SessionIdWidget() },
  { type: 'transcript-path', create: () => new TranscriptPathWidget() },
  { type: 'account-email', create: () => new AccountEmailWidget() },
  { type: 'vim-mode', create: () => new VimModeWidget() },
  { type: 'version', create: () => new VersionWidget() },
  { type: 'product', create: () => new ProductWidget() },
  { type: 'current-working-dir', create: () => new CurrentWorkingDirWidget() },
  { type: 'project-dir', create: () => new ProjectDirWidget() },
  { type: 'terminal-width', create: () => new TerminalWidthWidget() },
  { type: 'free-memory', create: () => new FreeMemoryWidget() },

  // Git
  { type: 'git-branch', create: () => new GitBranchWidget() },
  { type: 'git-changes', create: () => new GitChangesWidget() },
  { type: 'git-insertions', create: () => new GitInsertionsWidget() },
  { type: 'git-deletions', create: () => new GitDeletionsWidget() },
  { type: 'git-status', create: () => new GitStatusWidget() },
  { type: 'git-clean-status', create: () => new GitCleanStatusWidget() },
  { type: 'git-staged-files', create: () => new GitStagedFilesWidget() },
  { type: 'git-unstaged-files', create: () => new GitUnstagedFilesWidget() },
  { type: 'git-untracked-files', create: () => new GitUntrackedFilesWidget() },
  { type: 'git-staged', create: () => new GitStagedWidget() },
  { type: 'git-unstaged', create: () => new GitUnstagedWidget() },
  { type: 'git-untracked', create: () => new GitUntrackedWidget() },
  { type: 'git-ahead-behind', create: () => new GitAheadBehindWidget() },
  { type: 'git-conflicts', create: () => new GitConflictsWidget() },
  { type: 'git-sha', create: () => new GitShaWidget() },
  { type: 'git-root-dir', create: () => new GitRootDirWidget() },
  { type: 'git-worktree', create: () => new GitWorktreeWidget() },
  { type: 'git-worktree-branch', create: () => new GitWorktreeBranchWidget() },
  { type: 'git-worktree-mode', create: () => new GitWorktreeModeWidget() },
  { type: 'git-worktree-original-branch', create: () => new GitWorktreeOriginalBranchWidget() },
  { type: 'git-review', create: () => new GitReviewWidget() },
  { type: 'git-ci-status', create: () => new GitCiStatusWidget() },
  { type: 'git-origin-owner', create: () => new GitOriginOwnerWidget() },
  { type: 'git-origin-repo', create: () => new GitOriginRepoWidget() },
  { type: 'git-origin-owner-repo', create: () => new GitOriginOwnerRepoWidget() },
  { type: 'git-upstream-owner', create: () => new GitUpstreamOwnerWidget() },
  { type: 'git-upstream-repo', create: () => new GitUpstreamRepoWidget() },
  { type: 'git-upstream-owner-repo', create: () => new GitUpstreamOwnerRepoWidget() },
  { type: 'git-is-fork', create: () => new GitIsForkWidget() },

  // Jujutsu
  { type: 'jj-bookmarks', create: () => new JjBookmarksWidget() },
  { type: 'jj-workspace', create: () => new JjWorkspaceWidget() },
  { type: 'jj-root-dir', create: () => new JjRootDirWidget() },
  { type: 'jj-changes', create: () => new JjChangesWidget() },
  { type: 'jj-insertions', create: () => new JjInsertionsWidget() },
  { type: 'jj-deletions', create: () => new JjDeletionsWidget() },
  { type: 'jj-description', create: () => new JjDescriptionWidget() },
  { type: 'jj-revision', create: () => new JjRevisionWidget() },

  // Custom
  { type: 'custom-text', create: () => new CustomTextWidget() },
  { type: 'custom-symbol', create: () => new CustomSymbolWidget() },
  { type: 'custom-command', create: () => new CustomCommandWidget() },
  { type: 'link', create: () => new LinkWidget() },
];

export const LAYOUT_WIDGET_MANIFEST: LayoutWidgetManifestEntry[] = [
  {
    type: 'separator',
    displayName: 'Separator',
    description: 'Explicit separator character between adjacent widgets',
    category: 'Layout',
  },
  {
    type: 'flex-separator',
    displayName: 'Flex Separator',
    description: 'Expands to fill available terminal width',
    category: 'Layout',
  },
];

export const WIDGET_ALIASES: Record<string, string> = {
  sandbox: 'sandbox-status',
  project: 'project-dir',
  'claude-session-id': 'session-id',
  'claude-account-email': 'account-email',
  'reset-timer': 'quota-reset-timer',
  'weekly-reset-timer': 'quota-reset-timer',
  'quota-gemini-5h': 'gemini-5h-quota',
  'quota-gemini-weekly': 'gemini-weekly-quota',
  'quota-other-5h': 'other-5h-quota',
  'quota-other-weekly': 'other-weekly-quota',
  '3p-5h-quota': 'other-5h-quota',
  '3p-weekly-quota': 'other-weekly-quota',
  'quota-3p-5h': 'other-5h-quota',
  'quota-3p-weekly': 'other-weekly-quota',
  'git-pr': 'git-review',
  'worktree-name': 'git-worktree',
  'worktree-branch': 'git-worktree-branch',
  'worktree-mode': 'git-worktree-mode',
  'worktree-original-branch': 'git-worktree-original-branch',
};

const widgetRegistry = new Map<WidgetItemType, Widget>(
  WIDGET_MANIFEST.map((entry) => [entry.type, entry.create()]),
);

const legacyWidgetRegistry = new Map<WidgetItemType, Widget>([
  ['quota', new QuotaWidget()],
]);

const layoutWidgetTypes = new Set(LAYOUT_WIDGET_MANIFEST.map((e) => e.type));

export function resolveWidgetType(type: string): string {
  return WIDGET_ALIASES[type] ?? type;
}

export function getWidget(type: string): Widget | null {
  const resolved = resolveWidgetType(type);
  return widgetRegistry.get(resolved) ?? legacyWidgetRegistry.get(resolved) ?? null;
}

export function isKnownWidgetType(type: string): boolean {
  const resolved = resolveWidgetType(type);
  return widgetRegistry.has(resolved) || legacyWidgetRegistry.has(resolved) || layoutWidgetTypes.has(resolved);
}

export function widgetPreservesColors(item: WidgetItem): boolean {
  return getWidget(item.type)?.preservesRenderedColors?.(item) ?? false;
}

export function widgetColorsOnlyItsRuns(item: WidgetItem): boolean {
  return getWidget(item.type)?.colorsOnlyItsRuns?.(item) ?? false;
}

export interface WidgetCatalogEntry {
  type: WidgetItemType;
  displayName: string;
  description: string;
  category: string;
  searchText: string;
}

export function getAllWidgetTypes(_settings: Settings): WidgetItemType[] {
  // Always expose every layout and data widget in the picker regardless of Powerline/defaultSeparator settings.
  return [
    ...LAYOUT_WIDGET_MANIFEST.map((entry) => entry.type),
    ...WIDGET_MANIFEST.map((entry) => entry.type),
  ];
}

export function getWidgetCatalog(settings: Settings): WidgetCatalogEntry[] {
  return getAllWidgetTypes(settings).map((type) => {
    const layout = LAYOUT_WIDGET_MANIFEST.find((e) => e.type === type);
    if (layout) {
      return {
        ...layout,
        searchText: `${layout.displayName} ${layout.description} ${layout.type}`.toLowerCase(),
      };
    }
    const widget = getWidget(type);
    const displayName = widget?.getDisplayName() ?? type;
    const description = widget?.getDescription() ?? '';
    const category = widget?.getCategory() ?? 'Other';
    return {
      type,
      displayName,
      description,
      category,
      searchText: `${displayName} ${description} ${type}`.toLowerCase(),
    };
  });
}

export function getWidgetCatalogCategories(catalog: WidgetCatalogEntry[]): string[] {
  const categories = new Set<string>(['All']);
  for (const entry of catalog) {
    categories.add(entry.category);
  }
  return [...categories];
}

export function filterWidgetCatalog(
  catalog: WidgetCatalogEntry[],
  category: string,
  query: string,
): WidgetCatalogEntry[] {
  const filtered = category === 'All' ? catalog : catalog.filter((e) => e.category === category);
  const records: FuzzySearchRecord<WidgetCatalogEntry>[] = filtered.map((e) => ({
    item: e,
    name: e.displayName,
    type: e.type,
    description: e.description,
    searchText: e.searchText,
    sortText: e.displayName,
    secondarySortText: e.type,
  }));
  return filterFuzzySearchRecords(records, query);
}
