import type { GitContextData, JjContextData } from '../../types/RenderContext';
import type { StatusJSON } from '../../types/StatusJSON';

export const PREVIEW_DATA: StatusJSON = {
  cwd: '/Users/dev/projects/agy-statusline',
  session_id: '12345678-abcd-ef01-2345-6789abcdef01',
  conversation_id: '12345678-abcd-ef01-2345-6789abcdef01',
  conversation_title: 'Status line customization',
  transcript_path: '/Users/dev/.gemini/antigravity/brain/12345678/.system_generated/logs/transcript.jsonl',
  model: {
    id: 'Gemini 4 Neon (High)',
    display_name: 'Gemini 4 Neon (High)',
    effort: 'high',
  },
  workspace: {
    current_dir: '/Users/dev/projects/agy-statusline',
    project_dir: '/Users/dev/projects/agy-statusline',
  },
  version: '1.5.25',
  context_window: {
    total_input_tokens: 88244,
    total_output_tokens: 14074,
    context_window_size: 1048576,
    used_percentage: 14.24,
    remaining_percentage: 85.76,
    current_usage: {
      input_tokens: 63382,
      output_tokens: 346,
      cache_creation_input_tokens: 4200,
      cache_read_input_tokens: 20857,
    },
  },
  exceeds_200k_tokens: false,
  agent: {
    name: 'reviewer',
  },
  product: 'antigravity',
  quota: {
    'gemini-weekly': {
      remaining_fraction: 0.86,
      reset_time: '2026-12-14T00:00:00Z',
      reset_in_seconds: 518400,
    },
    'gemini-5h': {
      remaining_fraction: 0.72,
      reset_time: '2026-12-08T10:00:00Z',
      reset_in_seconds: 10800,
    },
    '3p-weekly': {
      remaining_fraction: 0.94,
      reset_time: '2026-12-14T00:00:00Z',
      reset_in_seconds: 518400,
    },
    '3p-5h': {
      remaining_fraction: 1,
      reset_time: '2026-12-08T10:00:00Z',
      reset_in_seconds: 18000,
    },
  },
  agent_state: 'idle',
  vcs: {
    type: 'git',
    branch: 'main',
    dirty: true,
  },
  cycle_mode: 'plan',
  sandbox: {
    enabled: true,
  },
  subagents: [
    { name: 'research', role: 'Codebase Explorer', status: 'running' },
    { name: 'tester', role: 'Test Runner', status: 'completed' },
  ],
  artifact_count: 2,
  plan_tier: 'Pro',
  email: 'developer@example.com',
  pending_input_count: 1,
  tool_confirmation_pending: false,
  task_count: 2,
  terminal_width: 111,
  vim: {
    mode: 'NORMAL',
  },
  cost: {
    total_usd: 0.4213,
    subagent_usd: 0.085,
    estimated: false,
    total_duration_ms: 1512000,
  },
};

export const PREVIEW_GIT: GitContextData = {
  isGitRepo: true,
  branch: 'main',
  dirty: true,
  staged: 2,
  unstaged: 3,
  untracked: 1,
  conflicts: 0,
  insertions: 42,
  deletions: 10,
  ahead: 2,
  behind: 0,
  shortSha: 'a1b2c3d',
  rootDir: 'agy-statusline',
  isWorktree: false,
  worktreeMode: 'main',
  worktreeOriginalBranch: 'main',
  prNumber: 42,
  prState: 'OPEN',
  ciStatus: 'pass',
  originOwner: 'NanoBoom',
  originRepo: 'agy-statusline',
  upstreamOwner: 'NanoBoom',
  upstreamRepo: 'agy-statusline',
  isFork: false,
};

export const PREVIEW_JJ: JjContextData = {
  isJjRepo: true,
  bookmarks: 'main*',
  workspace: 'default',
  rootDir: 'agy-statusline',
  insertions: 18,
  deletions: 5,
  description: 'feat: statusline layout',
  revision: 'qpvuntsm',
};
