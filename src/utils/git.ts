import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { GitContextData, RenderContext } from '../types/RenderContext';

const GIT_COMMAND_TIMEOUT_MS = 2500;
const GIT_CACHE_VERSION = 1;

interface GitCacheEntry {
  version: typeof GIT_CACHE_VERSION;
  createdAt: number;
  headMtimeMs: number | null;
  indexMtimeMs: number | null;
  data: GitContextData;
}

const memoryGitCache = new Map<string, GitCacheEntry>();

export function clearGitCache(): void {
  memoryGitCache.clear();
}

export function resolveGitCwd(context: RenderContext): string | null {
  const candidate = context.data?.workspace?.current_dir || context.data?.cwd;
  if (typeof candidate !== 'string' || !candidate) return null;
  try {
    const resolved = path.resolve(candidate);
    const stat = fs.statSync(resolved);
    return stat.isDirectory() ? resolved : path.dirname(resolved);
  } catch {
    return null;
  }
}

function readGitDirFile(gitFilePath: string): string | null {
  try {
    const content = fs.readFileSync(gitFilePath, 'utf8').trim();
    const match = /^gitdir:\s*(\S.*)$/i.exec(content);
    if (!match?.[1]) return null;
    return path.resolve(path.dirname(gitFilePath), match[1]);
  } catch {
    return null;
  }
}

function discoverGitDir(startDir: string): string | null {
  let current = startDir;
  for (;;) {
    const gitPath = path.join(current, '.git');
    try {
      const stat = fs.statSync(gitPath);
      if (stat.isDirectory()) return gitPath;
      if (stat.isFile()) return readGitDirFile(gitPath);
    } catch {
      // walk up
    }
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

function getMtimeMs(filePath: string): number | null {
  try {
    return fs.statSync(filePath).mtimeMs;
  } catch {
    return null;
  }
}

function getCacheFilePath(gitDir: string, cwd: string): string {
  const hash = createHash('sha256')
    .update(`${gitDir}\0${cwd}`)
    .digest('hex')
    .slice(0, 16);
  return path.join(os.homedir(), '.cache', 'agy-statusline', 'git-cache', `git-${hash}.json`);
}

function parseRemoteOwnerRepo(remoteUrl: string | null): { owner: string | null; repo: string | null } {
  if (!remoteUrl) return { owner: null, repo: null };
  const trimmed = remoteUrl.trim().replace(/\.git$/i, '');
  // SSH: git@github.com:owner/repo or ssh://git@host/owner/repo
  const sshMatch = /^[^@]+@[^:]+:([^/]+)\/([^/]+)$/.exec(trimmed);
  if (sshMatch) {
    return { owner: sshMatch[1] ?? null, repo: sshMatch[2] ?? null };
  }
  try {
    const url = new URL(trimmed);
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length >= 2) {
      return { owner: parts[parts.length - 2] ?? null, repo: parts[parts.length - 1] ?? null };
    }
  } catch {
    // ignore unparseable URLs
  }
  return { owner: null, repo: null };
}

function isCacheFresh(
  entry: GitCacheEntry,
  ttlSeconds: number,
  headMtimeMs: number | null,
  indexMtimeMs: number | null,
  now: number,
): boolean {
  if (entry.version !== GIT_CACHE_VERSION) return false;
  if (entry.headMtimeMs !== headMtimeMs || entry.indexMtimeMs !== indexMtimeMs) return false;
  if (ttlSeconds > 0 && now - entry.createdAt >= ttlSeconds * 1000) return false;
  return true;
}

export function getGitData(
  context: RenderContext,
  options: {
    needRemote?: boolean;
    needAheadBehind?: boolean;
    needChanges?: boolean;
    needReview?: boolean;
  } = {},
): GitContextData {
  if (context.gitData) return context.gitData;

  const vcs = context.data?.vcs;
  if (vcs?.type && vcs.type !== 'git') {
    return { isGitRepo: false };
  }

  const cwd = resolveGitCwd(context);
  if (!cwd) {
    return {
      isGitRepo: Boolean(vcs?.type === 'git' || vcs?.branch),
      branch: vcs?.branch ?? null,
      dirty: vcs?.dirty ?? undefined,
    };
  }

  const gitDir = discoverGitDir(cwd);
  if (!gitDir) {
    return { isGitRepo: false };
  }

  const ttlSeconds = context.gitCacheTtlSeconds ?? 5;
  const headMtimeMs = getMtimeMs(path.join(gitDir, 'HEAD'));
  const indexMtimeMs = getMtimeMs(path.join(gitDir, 'index'));
  const memKey = `${gitDir}\0${cwd}`;
  const now = Date.now();

  // Only serve from cache when requested extra fields are already populated
  const canUseEntry = (entry: GitCacheEntry | undefined): entry is GitCacheEntry => {
    if (!entry || !isCacheFresh(entry, ttlSeconds, headMtimeMs, indexMtimeMs, now)) return false;
    if (options.needChanges && entry.data.insertions === undefined) return false;
    if (options.needAheadBehind && entry.data.ahead === undefined) return false;
    if (options.needRemote && entry.data.originRepo === undefined) return false;
    if (options.needReview && entry.data.prNumber === undefined) return false;
    return true;
  };

  const memEntry = memoryGitCache.get(memKey);
  if (canUseEntry(memEntry)) return memEntry.data;

  const cacheFile = getCacheFilePath(gitDir, cwd);
  try {
    if (fs.existsSync(cacheFile)) {
      const diskEntry = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as GitCacheEntry;
      if (canUseEntry(diskEntry)) {
        memoryGitCache.set(memKey, diskEntry);
        return diskEntry.data;
      }
    }
  } catch {
    // ignore corrupt cache
  }

  const deadline = Date.now() + GIT_COMMAND_TIMEOUT_MS;
  const runGit = (args: string[]): string | null => {
    const remaining = deadline - Date.now();
    if (remaining < 10) return null;
    try {
      const out = execFileSync(
        'git',
        ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args],
        {
          cwd,
          env: { ...process.env, LC_ALL: 'C' },
          encoding: 'utf8',
          timeout: remaining,
          maxBuffer: 2 * 1024 * 1024,
          stdio: ['ignore', 'pipe', 'ignore'],
          windowsHide: true,
        },
      );
      return out;
    } catch {
      return null;
    }
  };

  const result: GitContextData = {
    isGitRepo: true,
    branch: vcs?.branch ?? null,
    dirty: vcs?.dirty ?? undefined,
  };

  // Status + branch
  const statusOut = runGit(['status', '--porcelain=v1', '-z', '--branch', '--ignore-submodules=dirty']);
  if (statusOut !== null) {
    const [head = '', ...entries] = statusOut.split('\0');
    const rawBranch = head
      .slice(3)
      .replace(/^(No commits yet on |Initial commit on )/, '')
      .split('...')[0];

    if (!result.branch) {
      if (rawBranch.startsWith('HEAD ')) {
        result.branch = runGit(['rev-parse', '--short', 'HEAD'])?.trim() || 'HEAD';
      } else {
        result.branch = rawBranch || null;
      }
    }

    let staged = 0;
    let unstaged = 0;
    let untracked = 0;
    let conflicts = 0;

    for (let i = 0; i < entries.length; i++) {
      const line = entries[i];
      if (!line || line.length < 2) continue;
      if (line.startsWith('??')) {
        untracked++;
      } else {
        if (/^(DD|AU|UD|UA|DU|AA|UU)/.test(line)) conflicts++;
        if (/^[MADRCTU]/.test(line)) staged++;
        if (/^.[MADRCTU]/.test(line)) unstaged++;
        if (/[RC]/.test(line.slice(0, 2))) i++; // -z includes original path as next NUL entry
      }
    }

    result.staged = staged;
    result.unstaged = unstaged;
    result.untracked = untracked;
    result.conflicts = conflicts;
    result.dirty = Boolean(staged || unstaged || untracked || conflicts);
  }

  // Short SHA + root dir + worktree detection
  const revParseOut = runGit(['rev-parse', '--show-toplevel', '--git-dir', '--git-common-dir']);
  if (revParseOut !== null) {
    const lines = revParseOut.trim().split('\n');
    if (lines[0]) {
      result.rootDir = path.basename(lines[0]);
    }
    if (lines[1] && lines[2]) {
      const resolvedGitDir = path.resolve(cwd, lines[1]);
      const resolvedCommonDir = path.resolve(cwd, lines[2]);
      const isWt = resolvedGitDir !== resolvedCommonDir;
      result.isWorktree = isWt;
      result.worktreeMode = isWt ? 'linked' : 'main';
      if (isWt) {
        result.worktreeName = path.basename(resolvedGitDir);
        result.worktreeBranch = result.branch;
        const wtListOut = runGit(['worktree', 'list', '--porcelain']);
        if (wtListOut) {
          const firstBlock = wtListOut.split(/\r?\n\r?\n/)[0] ?? '';
          const branchMatch = /^branch\s+refs\/heads\/(.+)$/m.exec(firstBlock);
          result.worktreeOriginalBranch = branchMatch?.[1] ?? null;
        }
      }
    }
  }

  result.shortSha = runGit(['rev-parse', '--short', 'HEAD'])?.trim() || null;

  // Line diff stats
  if (options.needChanges !== false) {
    const diffArgs = ['--no-ext-diff', '--no-textconv', '--ignore-submodules=dirty', '--numstat'];
    let diffOut = runGit(['diff', ...diffArgs, 'HEAD', '--']);
    if (diffOut === null) {
      const cached = runGit(['diff', ...diffArgs, '--cached', '--']);
      const unstagedDiff = runGit(['diff', ...diffArgs, '--']);
      if (cached !== null || unstagedDiff !== null) {
        diffOut = [cached ?? '', unstagedDiff ?? ''].join('\n');
      }
    }
    if (diffOut !== null) {
      let insertions = 0;
      let deletions = 0;
      for (const line of diffOut.split('\n')) {
        const match = /^(\d+)\t(\d+)\t/.exec(line);
        if (match) {
          insertions += Number(match[1]);
          deletions += Number(match[2]);
        }
      }
      result.insertions = insertions;
      result.deletions = deletions;
    }
  }

  if (options.needAheadBehind) {
    const abOut = runGit(['rev-list', '--left-right', '--count', 'HEAD...@{upstream}']);
    if (abOut) {
      const parts = abOut.trim().split(/\s+/);
      const ahead = Number.parseInt(parts[0] ?? '', 10);
      const behind = Number.parseInt(parts[1] ?? '', 10);
      if (Number.isFinite(ahead) && Number.isFinite(behind)) {
        result.ahead = ahead;
        result.behind = behind;
      } else {
        result.ahead = null;
        result.behind = null;
      }
    } else {
      result.ahead = null;
      result.behind = null;
    }
  }

  if (options.needRemote) {
    const originUrl = runGit(['remote', 'get-url', 'origin']);
    const upstreamUrl = runGit(['remote', 'get-url', 'upstream']);
    const origin = parseRemoteOwnerRepo(originUrl);
    const upstream = parseRemoteOwnerRepo(upstreamUrl);
    result.originOwner = origin.owner;
    result.originRepo = origin.repo;
    result.upstreamOwner = upstream.owner;
    result.upstreamRepo = upstream.repo;
    result.isFork =
      upstream.owner && origin.owner
        ? upstream.owner.toLowerCase() !== origin.owner.toLowerCase()
        : upstreamUrl !== null;
  }

  if (options.needReview) {
    result.prNumber = null;
    result.prState = null;
    result.ciStatus = null;
    const remaining = deadline - Date.now();
    if (remaining >= 100) {
      try {
        const ghOut = execFileSync(
          'gh',
          ['pr', 'view', '--json', 'number,state,statusCheckRollup'],
          {
            cwd,
            env: { ...process.env, LC_ALL: 'C' },
            encoding: 'utf8',
            timeout: Math.min(remaining, 1500),
            stdio: ['ignore', 'pipe', 'ignore'],
            windowsHide: true,
          },
        );
        const pr = JSON.parse(ghOut) as {
          number?: number;
          state?: string;
          statusCheckRollup?: Array<{ state?: string; conclusion?: string; status?: string }>;
        };
        result.prNumber = typeof pr.number === 'number' ? pr.number : null;
        result.prState = typeof pr.state === 'string' ? pr.state : null;
        const checks = Array.isArray(pr.statusCheckRollup) ? pr.statusCheckRollup : [];
        if (checks.length > 0) {
          const hasFail = checks.some((c) =>
            ['FAILURE', 'ERROR', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED'].includes(
              String(c.conclusion || c.state || '').toUpperCase(),
            ),
          );
          const hasPending = checks.some((c) =>
            ['PENDING', 'IN_PROGRESS', 'QUEUED', 'EXPECTED'].includes(
              String(c.status || c.state || '').toUpperCase(),
            ),
          );
          result.ciStatus = hasFail ? 'fail' : hasPending ? 'pending' : 'pass';
        }
      } catch {
        // gh unavailable or no active PR
      }
    }
  }

  const entry: GitCacheEntry = {
    version: GIT_CACHE_VERSION,
    createdAt: Date.now(),
    headMtimeMs,
    indexMtimeMs,
    data: result,
  };
  memoryGitCache.set(memKey, entry);
  try {
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify(entry), 'utf8');
  } catch {
    // non-fatal cache write error
  }

  return result;
}
