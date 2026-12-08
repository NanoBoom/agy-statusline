import type { StatusJSON } from './StatusJSON';

export interface GitContextData {
  isGitRepo: boolean;
  branch?: string | null;
  dirty?: boolean;
  staged?: number;
  unstaged?: number;
  untracked?: number;
  conflicts?: number;
  insertions?: number;
  deletions?: number;
  ahead?: number | null;
  behind?: number | null;
  shortSha?: string | null;
  rootDir?: string | null;
  isWorktree?: boolean;
  worktreeName?: string | null;
  worktreeBranch?: string | null;
  worktreeMode?: string | null;
  worktreeOriginalBranch?: string | null;
  prNumber?: number | null;
  prState?: string | null;
  ciStatus?: 'pass' | 'fail' | 'pending' | null;
  originOwner?: string | null;
  originRepo?: string | null;
  upstreamOwner?: string | null;
  upstreamRepo?: string | null;
  isFork?: boolean | null;
}

export interface JjContextData {
  isJjRepo: boolean;
  bookmarks?: string | null;
  workspace?: string | null;
  rootDir?: string | null;
  insertions?: number;
  deletions?: number;
  description?: string | null;
  revision?: string | null;
}

export interface TokenSpeedMetrics {
  inputTps: number | null;
  outputTps: number | null;
  totalTps: number | null;
  source?: 'live' | 'transcript' | 'session';
}

export interface RenderContext {
  data?: StatusJSON;
  rawData?: Record<string, unknown>;
  terminalWidth?: number | null;
  isPreview?: boolean;
  minimalist?: boolean;
  gitCacheTtlSeconds?: number;
  customCommandCacheTtlSeconds?: number;
  sessionDurationMs?: number | null;
  tokenSpeed?: TokenSpeedMetrics | null;
  thinkingEffort?: string | null;
  lineIndex?: number;
  globalSeparatorIndex?: number;
  globalPowerlineThemeIndex?: number;
  globalPowerlineStartCapIndex?: number;
  gitData?: GitContextData;
  jjData?: JjContextData;
}
