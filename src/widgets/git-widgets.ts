import type { GitContextData, RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
  HideableState,
  Widget,
  WidgetEditorDisplay,
  WidgetItem,
} from '../types/Widget';
import { getGitData } from '../utils/git';
import { formatCount, resolveNumberFormat } from '../utils/number-format';
import { getHideModifierText, isHidden } from './shared/hideable';
import { PREVIEW_GIT } from './shared/preview-data';
import { PLACEHOLDER_VALUE, formatRawOrLabeledValue } from './shared/raw-or-labeled';

function resolveGit(
  context: RenderContext,
  opts?: { needRemote?: boolean; needAheadBehind?: boolean; needChanges?: boolean; needReview?: boolean },
): GitContextData {
  if (context.isPreview) return PREVIEW_GIT;
  return getGitData(context, opts);
}

const NO_GIT_HIDE: HideableState[] = [{ key: 'no-git', label: 'Hide outside git repo', defaultEnabled: true }];
const ZERO_HIDE: HideableState[] = [
  { key: 'no-git', label: 'Hide outside git repo', defaultEnabled: true },
  { key: 'zero', label: 'Hide when 0', defaultEnabled: true },
];

export class GitBranchWidget implements Widget {
  getDefaultColor(): string { return 'magenta'; }
  getDescription(): string { return 'Current Git branch or detached HEAD SHA'; }
  getDisplayName(): string { return 'Git Branch'; }
  getCategory(): string { return 'Git'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return '⎇ '; }
  getHideableStates(): HideableState[] { return NO_GIT_HIDE; }
  getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
    return { displayText: this.getDisplayName(), modifierText: getHideModifierText(item, NO_GIT_HIDE) };
  }
  render(item: WidgetItem, context: RenderContext): string | null {
    const git = resolveGit(context, { needChanges: false });
    if (!git.isGitRepo || !git.branch) {
      return isHidden(item, 'no-git', NO_GIT_HIDE) ? null : 'no git';
    }
    return item.rawValue ? git.branch : formatRawOrLabeledValue(item, '', git.branch);
  }
}

export class GitChangesWidget implements Widget {
  getDefaultColor(): string { return 'yellow'; }
  getDescription(): string { return 'Git working tree line insertions and deletions (+N −M)'; }
  getDisplayName(): string { return 'Git Changes'; }
  getCategory(): string { return 'Git'; }
  supportsRawValue(): boolean { return false; }
  supportsColors(): boolean { return true; }
  getHideableStates(): HideableState[] { return ZERO_HIDE; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext): string | null {
    const git = resolveGit(context, { needChanges: true });
    if (!git.isGitRepo) return isHidden(item, 'no-git', ZERO_HIDE) ? null : 'no git';
    if (git.insertions === undefined && git.deletions === undefined) {
      return `+${PLACEHOLDER_VALUE} −${PLACEHOLDER_VALUE}`;
    }
    const ins = git.insertions ?? 0;
    const del = git.deletions ?? 0;
    if (ins === 0 && del === 0) {
      return isHidden(item, 'zero', ZERO_HIDE) ? null : '+0 −0';
    }
    return `+${ins} −${del}`;
  }
}

export class GitInsertionsWidget implements Widget {
  getDefaultColor(): string { return 'green'; }
  getDescription(): string { return 'Git inserted line count'; }
  getDisplayName(): string { return 'Git Insertions'; }
  getCategory(): string { return 'Git'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(): string { return '+'; }
  getHideableStates(): HideableState[] { return ZERO_HIDE; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const git = resolveGit(context, { needChanges: true });
    if (!git.isGitRepo) {
      return isHidden(item, 'no-git', ZERO_HIDE) ? null : formatRawOrLabeledValue(item, '+', PLACEHOLDER_VALUE);
    }
    if (typeof git.insertions !== 'number' || !Number.isFinite(git.insertions)) {
      return formatRawOrLabeledValue(item, '+', PLACEHOLDER_VALUE);
    }
    if (git.insertions === 0 && isHidden(item, 'zero', ZERO_HIDE)) return null;
    return formatRawOrLabeledValue(item, '+', formatCount(git.insertions, resolveNumberFormat('count', item, settings)));
  }
}

export class GitDeletionsWidget implements Widget {
  getDefaultColor(): string { return 'red'; }
  getDescription(): string { return 'Git deleted line count'; }
  getDisplayName(): string { return 'Git Deletions'; }
  getCategory(): string { return 'Git'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  supportsNumberFormat(): boolean { return true; }
  getLabelPrefix(): string { return '−'; }
  getHideableStates(): HideableState[] { return ZERO_HIDE; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
    const git = resolveGit(context, { needChanges: true });
    if (!git.isGitRepo) {
      return isHidden(item, 'no-git', ZERO_HIDE) ? null : formatRawOrLabeledValue(item, '−', PLACEHOLDER_VALUE);
    }
    if (typeof git.deletions !== 'number' || !Number.isFinite(git.deletions)) {
      return formatRawOrLabeledValue(item, '−', PLACEHOLDER_VALUE);
    }
    if (git.deletions === 0 && isHidden(item, 'zero', ZERO_HIDE)) return null;
    return formatRawOrLabeledValue(item, '−', formatCount(git.deletions, resolveNumberFormat('count', item, settings)));
  }
}

export class GitStatusWidget implements Widget {
  getDefaultColor(): string { return 'yellow'; }
  getDescription(): string { return 'Compact Git file status (+staged ~unstaged ?untracked)'; }
  getDisplayName(): string { return 'Git File Status'; }
  getCategory(): string { return 'Git'; }
  supportsRawValue(): boolean { return false; }
  supportsColors(): boolean { return true; }
  getHideableStates(): HideableState[] { return ZERO_HIDE; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext): string | null {
    const git = resolveGit(context, { needChanges: false });
    if (!git.isGitRepo) return isHidden(item, 'no-git', ZERO_HIDE) ? null : 'no git';
    if (git.staged === undefined) {
      return git.dirty ? 'Dirty' : (isHidden(item, 'zero', ZERO_HIDE) ? null : 'Clean');
    }
    const parts = [
      [git.staged ?? 0, '+'],
      [git.unstaged ?? 0, '~'],
      [git.untracked ?? 0, '?'],
    ]
      .filter(([n]) => Number(n) > 0)
      .map(([n, sym]) => `${sym}${n}`);
    if (parts.length === 0) return isHidden(item, 'zero', ZERO_HIDE) ? null : 'Clean';
    return parts.join(' ');
  }
}

export class GitCleanStatusWidget implements Widget {
  getDefaultColor(): string { return 'green'; }
  getDescription(): string { return 'Git working tree clean or dirty indicator'; }
  getDisplayName(): string { return 'Git Clean Status'; }
  getCategory(): string { return 'Git'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getHideableStates(): HideableState[] {
    return [
      ...NO_GIT_HIDE,
      { key: 'clean', label: 'Hide when clean' },
    ];
  }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext): string | null {
    const git = resolveGit(context, { needChanges: false });
    if (!git.isGitRepo || typeof git.dirty !== 'boolean') return null;
    if (!git.dirty && isHidden(item, 'clean', this.getHideableStates())) return null;
    if (item.rawValue) return git.dirty ? 'dirty' : 'clean';
    return git.dirty ? 'Dirty' : 'Clean';
  }
}

function makeGitCountWidget(
  displayName: string,
  description: string,
  defaultColor: string,
  label: string,
  field: 'staged' | 'unstaged' | 'untracked' | 'conflicts',
): new () => Widget {
  return class implements Widget {
    getDefaultColor(): string { return defaultColor; }
    getDescription(): string { return description; }
    getDisplayName(): string { return displayName; }
    getCategory(): string { return 'Git'; }
    supportsRawValue(): boolean { return true; }
    supportsColors(): boolean { return true; }
    supportsNumberFormat(): boolean { return true; }
    getLabelPrefix(): string { return label; }
    getHideableStates(): HideableState[] { return ZERO_HIDE; }
    getEditorDisplay(): WidgetEditorDisplay { return { displayText: displayName }; }
    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
      const git = resolveGit(context, { needChanges: false });
      if (!git.isGitRepo) {
        return isHidden(item, 'no-git', ZERO_HIDE) ? null : formatRawOrLabeledValue(item, label, PLACEHOLDER_VALUE);
      }
      const val = git[field];
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        return formatRawOrLabeledValue(item, label, PLACEHOLDER_VALUE);
      }
      if (val === 0 && isHidden(item, 'zero', ZERO_HIDE)) return null;
      return formatRawOrLabeledValue(item, label, formatCount(val, resolveNumberFormat('count', item, settings)));
    }
  };
}

function makeGitFlagWidget(
  displayName: string,
  description: string,
  defaultColor: string,
  symbol: string,
  field: 'staged' | 'unstaged' | 'untracked',
): new () => Widget {
  return class implements Widget {
    getDefaultColor(): string { return defaultColor; }
    getDescription(): string { return description; }
    getDisplayName(): string { return displayName; }
    getCategory(): string { return 'Git'; }
    supportsRawValue(): boolean { return false; }
    supportsColors(): boolean { return true; }
    getHideableStates(): HideableState[] { return ZERO_HIDE; }
    getEditorDisplay(): WidgetEditorDisplay { return { displayText: displayName }; }
    render(item: WidgetItem, context: RenderContext): string | null {
      const git = resolveGit(context, { needChanges: false });
      if (!git.isGitRepo) return null;
      const val = git[field] ?? 0;
      return val > 0 ? symbol : (isHidden(item, 'zero', ZERO_HIDE) ? null : '');
    }
  };
}

export const GitStagedFilesWidget = makeGitCountWidget('Git Staged Files', 'Number of staged files', 'green', 'Staged: ', 'staged');
export const GitUnstagedFilesWidget = makeGitCountWidget('Git Unstaged Files', 'Number of unstaged modified files', 'yellow', 'Modified: ', 'unstaged');
export const GitUntrackedFilesWidget = makeGitCountWidget('Git Untracked Files', 'Number of untracked files', 'cyan', 'Untracked: ', 'untracked');
export const GitConflictsWidget = makeGitCountWidget('Git Conflicts', 'Number of conflicted files', 'brightRed', 'Conflicts: ', 'conflicts');

export const GitStagedWidget = makeGitFlagWidget('Git Staged Indicator', 'Indicator shown when staged files exist', 'green', '+', 'staged');
export const GitUnstagedWidget = makeGitFlagWidget('Git Unstaged Indicator', 'Indicator shown when unstaged changes exist', 'yellow', '~', 'unstaged');
export const GitUntrackedWidget = makeGitFlagWidget('Git Untracked Indicator', 'Indicator shown when untracked files exist', 'cyan', '?', 'untracked');

export class GitAheadBehindWidget implements Widget {
  getDefaultColor(): string { return 'cyan'; }
  getDescription(): string { return 'Commits ahead/behind upstream tracking branch'; }
  getDisplayName(): string { return 'Git Ahead/Behind'; }
  getCategory(): string { return 'Git'; }
  supportsRawValue(): boolean { return false; }
  supportsColors(): boolean { return true; }
  getHideableStates(): HideableState[] { return ZERO_HIDE; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext): string | null {
    const git = resolveGit(context, { needAheadBehind: true, needChanges: false });
    if (!git.isGitRepo) {
      return isHidden(item, 'no-git', ZERO_HIDE) ? null : PLACEHOLDER_VALUE;
    }
    if (
      typeof git.ahead !== 'number' || !Number.isFinite(git.ahead) ||
      typeof git.behind !== 'number' || !Number.isFinite(git.behind)
    ) {
      return PLACEHOLDER_VALUE;
    }
    if (git.ahead === 0 && git.behind === 0 && isHidden(item, 'zero', ZERO_HIDE)) return null;
    const parts: string[] = [];
    if (git.ahead > 0) parts.push(`↑${git.ahead}`);
    if (git.behind > 0) parts.push(`↓${git.behind}`);
    return parts.join(' ') || '≡';
  }
}

export class GitShaWidget implements Widget {
  getDefaultColor(): string { return 'brightBlack'; }
  getDescription(): string { return 'Short Git commit SHA'; }
  getDisplayName(): string { return 'Git SHA'; }
  getCategory(): string { return 'Git'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return '@'; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext): string | null {
    const git = resolveGit(context, { needChanges: false });
    if (!git.isGitRepo || !git.shortSha) return null;
    return item.rawValue ? git.shortSha : formatRawOrLabeledValue(item, '', git.shortSha);
  }
}

export class GitRootDirWidget implements Widget {
  getDefaultColor(): string { return 'blue'; }
  getDescription(): string { return 'Git repository root folder name'; }
  getDisplayName(): string { return 'Git Root Dir'; }
  getCategory(): string { return 'Git'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return ''; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext): string | null {
    const git = resolveGit(context, { needChanges: false });
    if (!git.isGitRepo || !git.rootDir) return null;
    return formatRawOrLabeledValue(item, '', git.rootDir);
  }
}

export class GitWorktreeWidget implements Widget {
  getDefaultColor(): string { return 'cyan'; }
  getDescription(): string { return 'Current Git worktree name if inside a linked worktree'; }
  getDisplayName(): string { return 'Git Worktree'; }
  getCategory(): string { return 'Git'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return 'wt:'; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext): string | null {
    const git = resolveGit(context, { needChanges: false });
    if (!git.isGitRepo || !git.isWorktree || !git.worktreeName) return null;
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), git.worktreeName);
  }
}

export class GitWorktreeBranchWidget implements Widget {
  getDefaultColor(): string { return 'cyan'; }
  getDescription(): string { return 'Branch checked out in current Git worktree'; }
  getDisplayName(): string { return 'Git Worktree Branch'; }
  getCategory(): string { return 'Git'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return 'wt:'; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext): string | null {
    const git = resolveGit(context, { needChanges: false });
    if (!git.isGitRepo || !git.isWorktree || !git.worktreeBranch) return null;
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), git.worktreeBranch);
  }
}

function makeGitRemoteWidget(
  displayName: string,
  description: string,
  select: (g: GitContextData) => string | null,
): new () => Widget {
  return class implements Widget {
    getDefaultColor(): string { return 'blue'; }
    getDescription(): string { return description; }
    getDisplayName(): string { return displayName; }
    getCategory(): string { return 'Git'; }
    supportsRawValue(): boolean { return true; }
    supportsColors(): boolean { return true; }
    getLabelPrefix(): string { return ''; }
    getEditorDisplay(): WidgetEditorDisplay { return { displayText: displayName }; }
    render(item: WidgetItem, context: RenderContext): string | null {
      const git = resolveGit(context, { needRemote: true, needChanges: false });
      if (!git.isGitRepo) return null;
      const val = select(git);
      if (!val) return null;
      return formatRawOrLabeledValue(item, '', val);
    }
  };
}

export const GitOriginOwnerWidget = makeGitRemoteWidget('Git Origin Owner', 'Origin remote repository owner', (g) => g.originOwner ?? null);
export const GitOriginRepoWidget = makeGitRemoteWidget('Git Origin Repo', 'Origin remote repository name', (g) => g.originRepo ?? null);
export const GitOriginOwnerRepoWidget = makeGitRemoteWidget(
  'Git Origin Owner/Repo',
  'Origin owner/repo slug',
  (g) => (g.originOwner && g.originRepo ? `${g.originOwner}/${g.originRepo}` : null),
);
export const GitUpstreamOwnerWidget = makeGitRemoteWidget('Git Upstream Owner', 'Upstream remote repository owner', (g) => g.upstreamOwner ?? null);
export const GitUpstreamRepoWidget = makeGitRemoteWidget('Git Upstream Repo', 'Upstream remote repository name', (g) => g.upstreamRepo ?? null);
export const GitUpstreamOwnerRepoWidget = makeGitRemoteWidget(
  'Git Upstream Owner/Repo',
  'Upstream owner/repo slug',
  (g) => (g.upstreamOwner && g.upstreamRepo ? `${g.upstreamOwner}/${g.upstreamRepo}` : null),
);

export class GitIsForkWidget implements Widget {
  getDefaultColor(): string { return 'yellow'; }
  getDescription(): string { return 'Shows [fork] when upstream differs from origin'; }
  getDisplayName(): string { return 'Git Is Fork'; }
  getCategory(): string { return 'Git'; }
  supportsRawValue(): boolean { return false; }
  supportsColors(): boolean { return true; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(_item: WidgetItem, context: RenderContext): string | null {
    const git = resolveGit(context, { needRemote: true, needChanges: false });
    return git.isGitRepo && git.isFork ? 'fork' : null;
  }
}

export class GitWorktreeModeWidget implements Widget {
  getDefaultColor(): string { return 'cyan'; }
  getDescription(): string { return 'Git worktree mode (main or linked)'; }
  getDisplayName(): string { return 'Git Worktree Mode'; }
  getCategory(): string { return 'Git'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return 'wt:'; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext): string | null {
    const git = resolveGit(context, { needChanges: false });
    if (!git.isGitRepo || !git.worktreeMode) return null;
    return item.rawValue ? git.worktreeMode : formatRawOrLabeledValue(item, '', git.worktreeMode);
  }
}

export class GitWorktreeOriginalBranchWidget implements Widget {
  getDefaultColor(): string { return 'magenta'; }
  getDescription(): string { return 'Original branch of the main worktree'; }
  getDisplayName(): string { return 'Git Worktree Original Branch'; }
  getCategory(): string { return 'Git'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return 'base:'; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext): string | null {
    const git = resolveGit(context, { needChanges: false });
    if (!git.isGitRepo || !git.worktreeOriginalBranch) return null;
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), git.worktreeOriginalBranch);
  }
}

export class GitReviewWidget implements Widget {
  getDefaultColor(): string { return 'cyan'; }
  getDescription(): string { return 'Open Pull Request number via GitHub CLI (gh)'; }
  getDisplayName(): string { return 'Git PR / Review'; }
  getCategory(): string { return 'Git'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return 'PR #'; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext): string | null {
    const git = resolveGit(context, { needReview: true, needChanges: false });
    if (!git.isGitRepo || !git.prNumber) return null;
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), String(git.prNumber));
  }
}

export class GitCiStatusWidget implements Widget {
  getDefaultColor(): string { return 'green'; }
  getDescription(): string { return 'PR CI check rollup status via GitHub CLI (gh)'; }
  getDisplayName(): string { return 'Git CI Status'; }
  getCategory(): string { return 'Git'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return 'CI '; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext): string | null {
    const git = resolveGit(context, { needReview: true, needChanges: false });
    if (!git.isGitRepo || !git.ciStatus) return null;
    if (item.rawValue) return git.ciStatus;
    const sym = git.ciStatus === 'pass' ? '✓' : git.ciStatus === 'fail' ? '✗' : '●';
    return formatRawOrLabeledValue(item, this.getLabelPrefix(), sym);
  }
}
