import type { GitContextData, JjContextData, RenderContext } from '../types/RenderContext';
import type { HideableState } from '../types/Widget';
import { getGitData } from '../utils/git';
import { getJjData } from '../utils/jj';
import { formatCount, resolveNumberFormat } from '../utils/number-format';
import type { WidgetSpec } from './factory';
import { getHideModifierText, isHidden } from './shared/hideable';
import { PREVIEW_GIT, PREVIEW_JJ } from './shared/preview-data';
import { PLACEHOLDER_VALUE, formatRawOrLabeledValue } from './shared/raw-or-labeled';

const git = (ctx: RenderContext, opts: { needStatus?: boolean; needRemote?: boolean; needAheadBehind?: boolean; needChanges?: boolean; needReview?: boolean }): GitContextData =>
  ctx.isPreview ? PREVIEW_GIT : getGitData(ctx, opts);
const jj = (ctx: RenderContext): JjContextData => (ctx.isPreview ? PREVIEW_JJ : getJjData(ctx));
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const NO_GIT: HideableState[] = [{ key: 'no-git', label: 'Hide outside git repo', defaultEnabled: true }];
const ZERO_GIT: HideableState[] = [...NO_GIT, { key: 'zero', label: 'Hide when 0', defaultEnabled: true }];
const CLEAN_GIT: HideableState[] = [...NO_GIT, { key: 'clean', label: 'Hide when clean' }];

const gitCount = (type: string, name: string, desc: string, color: string, label: string, field: 'insertions' | 'deletions' | 'staged' | 'unstaged' | 'untracked' | 'conflicts', needChanges = false): WidgetSpec => ({
  type, name, desc, cat: 'Git', color, raw: true, numFmt: true, label, hide: ZERO_GIT,
  render(item, ctx, settings) {
    const g = git(ctx, needChanges ? { needStatus: false, needChanges: true } : { needStatus: true, needChanges: false });
    if (!g.isGitRepo) return isHidden(item, 'no-git', ZERO_GIT) ? null : formatRawOrLabeledValue(item, label, PLACEHOLDER_VALUE);
    const v = g[field];
    if (!fin(v)) return formatRawOrLabeledValue(item, label, PLACEHOLDER_VALUE);
    return v === 0 && isHidden(item, 'zero', ZERO_GIT) ? null : formatRawOrLabeledValue(item, label, formatCount(v, resolveNumberFormat('count', item, settings)));
  },
});

const gitFlag = (type: string, name: string, desc: string, color: string, sym: string, field: 'staged' | 'unstaged' | 'untracked'): WidgetSpec => ({
  type, name, desc, cat: 'Git', color, hide: ZERO_GIT,
  render: (i, ctx) => { const g = git(ctx, { needStatus: true, needChanges: false }); return !g.isGitRepo ? null : (g[field] ?? 0) > 0 ? sym : (isHidden(i, 'zero', ZERO_GIT) ? null : ''); },
});

const gitMeta = (type: string, name: string, desc: string, color: string, label: string, useLabelByDefault: boolean, select: (g: GitContextData) => string | null | undefined, needRemote = false): WidgetSpec => ({
  type, name, desc, cat: 'Git', color, raw: true, label,
  render: (i, ctx) => {
    const g = git(ctx, { needStatus: false, needChanges: false, needRemote });
    const v = g.isGitRepo ? select(g) : null;
    return v ? (i.rawValue ? v : formatRawOrLabeledValue(i, useLabelByDefault ? label : '', v)) : null;
  },
});

const jjField = (type: string, name: string, desc: string, color: string, label: string, select: (j: JjContextData) => string | null | undefined): WidgetSpec => ({
  type, name, desc, cat: 'Jujutsu', color, raw: true, label,
  render: (i, ctx) => { const j = jj(ctx), v = j.isJjRepo ? select(j) : null; return v ? (i.rawValue ? v : formatRawOrLabeledValue(i, label, v)) : null; },
});

const jjCount = (type: string, name: string, desc: string, color: string, label: string, field: 'insertions' | 'deletions'): WidgetSpec => ({
  type, name, desc, cat: 'Jujutsu', color, raw: true, label,
  render: (i, ctx) => {
    const j = jj(ctx);
    if (!j.isJjRepo) return null;
    const v = j[field];
    return !fin(v) ? formatRawOrLabeledValue(i, label, PLACEHOLDER_VALUE) : v === 0 ? null : formatRawOrLabeledValue(i, label, String(v));
  },
});

export const VCS_WIDGET_SPECS: WidgetSpec[] = [
  {
    type: 'git-branch', name: 'Git Branch', desc: 'Current Git branch or detached HEAD SHA', cat: 'Git', color: 'magenta', raw: true, label: '⎇ ', hide: NO_GIT,
    mod: (i) => getHideModifierText(i, NO_GIT),
    render: (i, ctx) => { const g = git(ctx, { needStatus: false, needChanges: false }); return !g.isGitRepo || !g.branch ? (isHidden(i, 'no-git', NO_GIT) ? null : 'no git') : i.rawValue ? g.branch : formatRawOrLabeledValue(i, '', g.branch); },
  },
  {
    type: 'git-changes', name: 'Git Changes', desc: 'Git working tree line insertions and deletions (+N −M)', cat: 'Git', color: 'yellow', hide: ZERO_GIT,
    render(i, ctx) {
      const g = git(ctx, { needStatus: false, needChanges: true });
      if (!g.isGitRepo) return isHidden(i, 'no-git', ZERO_GIT) ? null : 'no git';
      if (g.insertions === undefined && g.deletions === undefined) return `+${PLACEHOLDER_VALUE} −${PLACEHOLDER_VALUE}`;
      const ins = g.insertions ?? 0, del = g.deletions ?? 0;
      return ins === 0 && del === 0 ? (isHidden(i, 'zero', ZERO_GIT) ? null : '+0 −0') : `+${ins} −${del}`;
    },
  },
  gitCount('git-insertions', 'Git Insertions', 'Git inserted line count', 'green', '+', 'insertions', true),
  gitCount('git-deletions', 'Git Deletions', 'Git deleted line count', 'red', '−', 'deletions', true),
  {
    type: 'git-status', name: 'Git File Status', desc: 'Compact Git file status (+staged ~unstaged ?untracked)', cat: 'Git', color: 'yellow', hide: ZERO_GIT,
    render(i, ctx) {
      const g = git(ctx, { needStatus: true, needChanges: false });
      if (!g.isGitRepo) return isHidden(i, 'no-git', ZERO_GIT) ? null : 'no git';
      if (g.staged === undefined) return g.dirty ? 'Dirty' : (isHidden(i, 'zero', ZERO_GIT) ? null : 'Clean');
      const p = [g.staged ? `+${g.staged}` : '', g.unstaged ? `~${g.unstaged}` : '', g.untracked ? `?${g.untracked}` : ''].filter(Boolean);
      return p.length ? p.join(' ') : (isHidden(i, 'zero', ZERO_GIT) ? null : 'Clean');
    },
  },
  {
    type: 'git-clean-status', name: 'Git Clean Status', desc: 'Git working tree clean or dirty indicator', cat: 'Git', color: 'green', raw: true, hide: CLEAN_GIT,
    render: (i, ctx) => { const g = git(ctx, { needStatus: true, needChanges: false }); return !g.isGitRepo || typeof g.dirty !== 'boolean' || (!g.dirty && isHidden(i, 'clean', CLEAN_GIT)) ? null : i.rawValue ? (g.dirty ? 'dirty' : 'clean') : (g.dirty ? 'Dirty' : 'Clean'); },
  },
  gitCount('git-staged-files', 'Git Staged Files', 'Number of staged files', 'green', 'Staged: ', 'staged'),
  gitCount('git-unstaged-files', 'Git Unstaged Files', 'Number of unstaged modified files', 'yellow', 'Modified: ', 'unstaged'),
  gitCount('git-untracked-files', 'Git Untracked Files', 'Number of untracked files', 'cyan', 'Untracked: ', 'untracked'),
  gitFlag('git-staged', 'Git Staged Indicator', 'Indicator shown when staged files exist', 'green', '+', 'staged'),
  gitFlag('git-unstaged', 'Git Unstaged Indicator', 'Indicator shown when unstaged changes exist', 'yellow', '~', 'unstaged'),
  gitFlag('git-untracked', 'Git Untracked Indicator', 'Indicator shown when untracked files exist', 'cyan', '?', 'untracked'),
  {
    type: 'git-ahead-behind', name: 'Git Ahead/Behind', desc: 'Commits ahead/behind upstream tracking branch', cat: 'Git', color: 'cyan', hide: ZERO_GIT,
    render(i, ctx) {
      const g = git(ctx, { needAheadBehind: true, needChanges: false });
      if (!g.isGitRepo) return isHidden(i, 'no-git', ZERO_GIT) ? null : PLACEHOLDER_VALUE;
      if (!fin(g.ahead) || !fin(g.behind)) return PLACEHOLDER_VALUE;
      if (g.ahead === 0 && g.behind === 0 && isHidden(i, 'zero', ZERO_GIT)) return null;
      return [g.ahead > 0 ? `↑${g.ahead}` : '', g.behind > 0 ? `↓${g.behind}` : ''].filter(Boolean).join(' ') || '≡';
    },
  },
  gitCount('git-conflicts', 'Git Conflicts', 'Number of conflicted files', 'brightRed', 'Conflicts: ', 'conflicts'),
  gitMeta('git-sha', 'Git SHA', 'Short Git commit SHA', 'brightBlack', '@', false, (g) => g.shortSha),
  gitMeta('git-root-dir', 'Git Root Dir', 'Git repository root folder name', 'blue', '', true, (g) => g.rootDir),
  gitMeta('git-worktree', 'Git Worktree', 'Current Git worktree name if inside a linked worktree', 'cyan', 'wt:', true, (g) => (g.isWorktree ? g.worktreeName : null)),
  gitMeta('git-worktree-branch', 'Git Worktree Branch', 'Branch checked out in current Git worktree', 'cyan', 'wt:', true, (g) => (g.isWorktree ? g.worktreeBranch : null)),
  gitMeta('git-worktree-mode', 'Git Worktree Mode', 'Git worktree mode (main or linked)', 'cyan', 'wt:', false, (g) => g.worktreeMode),
  gitMeta('git-worktree-original-branch', 'Git Worktree Original Branch', 'Original branch of the main worktree', 'magenta', 'base:', true, (g) => g.worktreeOriginalBranch),
  {
    type: 'git-review', name: 'Git PR / Review', desc: 'Open Pull Request number via GitHub CLI (gh)', cat: 'Git', color: 'cyan', raw: true, label: 'PR #',
    render: (i, ctx) => { const g = git(ctx, { needStatus: false, needChanges: false, needReview: true }); return g.isGitRepo && g.prNumber ? formatRawOrLabeledValue(i, 'PR #', String(g.prNumber)) : null; },
  },
  {
    type: 'git-ci-status', name: 'Git CI Status', desc: 'PR CI check rollup status via GitHub CLI (gh)', cat: 'Git', color: 'green', raw: true, label: 'CI ',
    render: (i, ctx) => { const g = git(ctx, { needStatus: false, needChanges: false, needReview: true }); return !g.isGitRepo || !g.ciStatus ? null : i.rawValue ? g.ciStatus : formatRawOrLabeledValue(i, 'CI ', g.ciStatus === 'pass' ? '✓' : g.ciStatus === 'fail' ? '✗' : '●'); },
  },
  gitMeta('git-origin-owner', 'Git Origin Owner', 'Origin remote repository owner', 'blue', '', true, (g) => g.originOwner, true),
  gitMeta('git-origin-repo', 'Git Origin Repo', 'Origin remote repository name', 'blue', '', true, (g) => g.originRepo, true),
  gitMeta('git-origin-owner-repo', 'Git Origin Owner/Repo', 'Origin owner/repo slug', 'blue', '', true, (g) => (g.originOwner && g.originRepo ? `${g.originOwner}/${g.originRepo}` : null), true),
  gitMeta('git-upstream-owner', 'Git Upstream Owner', 'Upstream remote repository owner', 'blue', '', true, (g) => g.upstreamOwner, true),
  gitMeta('git-upstream-repo', 'Git Upstream Repo', 'Upstream remote repository name', 'blue', '', true, (g) => g.upstreamRepo, true),
  gitMeta('git-upstream-owner-repo', 'Git Upstream Owner/Repo', 'Upstream owner/repo slug', 'blue', '', true, (g) => (g.upstreamOwner && g.upstreamRepo ? `${g.upstreamOwner}/${g.upstreamRepo}` : null), true),
  { type: 'git-is-fork', name: 'Git Is Fork', desc: 'Shows [fork] when upstream differs from origin', cat: 'Git', color: 'yellow', render: (_i, ctx) => (git(ctx, { needStatus: false, needChanges: false, needRemote: true }).isFork ? 'fork' : null) },

  // Jujutsu
  jjField('jj-bookmarks', 'JJ Bookmarks', 'Jujutsu bookmarks on @', 'magenta', '', (j) => j.bookmarks),
  jjField('jj-workspace', 'JJ Workspace', 'Current Jujutsu workspace name', 'cyan', 'ws:', (j) => j.workspace),
  jjField('jj-root-dir', 'JJ Root Dir', 'Jujutsu repository root folder name', 'blue', '', (j) => j.rootDir),
  {
    type: 'jj-changes', name: 'JJ Changes', desc: 'Jujutsu working copy diff insertions and deletions', cat: 'Jujutsu', color: 'yellow',
    render(_i, ctx) {
      const j = jj(ctx);
      if (!j.isJjRepo) return null;
      if (j.insertions === undefined && j.deletions === undefined) return `+${PLACEHOLDER_VALUE} −${PLACEHOLDER_VALUE}`;
      const ins = j.insertions ?? 0, del = j.deletions ?? 0;
      return ins === 0 && del === 0 ? null : `+${ins} −${del}`;
    },
  },
  jjCount('jj-insertions', 'JJ Insertions', 'Jujutsu diff insertion line count', 'green', '+', 'insertions'),
  jjCount('jj-deletions', 'JJ Deletions', 'Jujutsu diff deletion line count', 'red', '−', 'deletions'),
  jjField('jj-description', 'JJ Description', 'First line of current JJ change description', 'white', '', (j) => j.description),
  jjField('jj-revision', 'JJ Revision', 'Short JJ change ID for @', 'brightBlack', '', (j) => j.revision),
];
