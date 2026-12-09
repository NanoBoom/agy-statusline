import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { GitContextData, RenderContext } from '../types/RenderContext';
import { shortHash } from './config';

const GIT_TIMEOUT_MS = 2500, CACHE_VER = 2;

interface GitCacheEntry {
  version: typeof CACHE_VER; createdAt: number; headMtimeMs: number | null; indexMtimeMs: number | null;
  hasStatus: boolean; hasChanges: boolean; hasRemote: boolean; hasReview: boolean; data: GitContextData;
}

const memCache = new Map<string, GitCacheEntry>();
const dirCache = new Map<string, { cwd: string; gitDir: string | null }>();
export function clearGitCache(): void { memCache.clear(); dirCache.clear(); }

const readTrim = (p: string): string | null => { try { return fs.readFileSync(p, 'utf8').trim(); } catch { return null; } };
const mtime = (p: string): number | null => { try { return fs.statSync(p).mtimeMs; } catch { return null; } };

function discoverGitDir(startDir: string): string | null {
  for (let cur = startDir; ; ) {
    const gp = path.join(cur, '.git');
    try {
      const st = fs.statSync(gp);
      if (st.isDirectory()) return gp;
      if (st.isFile()) {
        const m = /^gitdir:\s*(\S.*)$/i.exec(readTrim(gp) ?? '');
        if (m?.[1]) return path.resolve(cur, m[1]);
      }
    } catch { /* walk up */ }
    const parent = path.dirname(cur);
    if (parent === cur) return null;
    cur = parent;
  }
}

export function resolveGitCwd(context: RenderContext): string | null {
  const cand = context.data?.workspace?.current_dir || context.data?.cwd;
  if (typeof cand !== 'string' || !cand) return null;
  const hit = dirCache.get(cand);
  if (hit) return hit.cwd;
  try {
    const res = path.resolve(cand);
    const cwd = fs.statSync(res).isDirectory() ? res : path.dirname(res);
    if (dirCache.size >= 32) dirCache.clear();
    dirCache.set(cand, { cwd, gitDir: discoverGitDir(cwd) });
    return cwd;
  } catch { return null; }
}

function parseOwnerRepo(url: string | null): [string | null, string | null] {
  if (!url) return [null, null];
  const t = url.trim().replace(/\.git$/i, '');
  const ssh = /^[^@]+@[^:]+:([^/]+)\/([^/]+)$/.exec(t);
  if (ssh) return [ssh[1] ?? null, ssh[2] ?? null];
  try {
    const p = new URL(t).pathname.split('/').filter(Boolean);
    if (p.length >= 2) return [p[p.length - 2] ?? null, p[p.length - 1] ?? null];
  } catch { /* invalid */ }
  return [null, null];
}

function readGitMetaFromFs(gitDir: string, fallbackBranch: string | null): { commonDir: string; meta: Partial<GitContextData> } {
  const cdRaw = readTrim(path.join(gitDir, 'commondir'));
  const isWt = Boolean(cdRaw);
  const commonDir = cdRaw ? path.resolve(gitDir, cdRaw) : gitDir;
  const wtGit = isWt ? readTrim(path.join(gitDir, 'gitdir')) : null;
  const rootDir = path.basename(path.dirname(wtGit ?? commonDir));

  let branch = fallbackBranch, shortSha: string | null = null;
  const head = readTrim(path.join(gitDir, 'HEAD'));
  if (head) {
    if (head.startsWith('ref:')) {
      const ref = head.slice(4).trim();
      if (!branch) branch = ref.startsWith('refs/heads/') ? ref.slice(11) : ref;
      const loose = readTrim(path.join(commonDir, ref));
      if (loose && /^[0-9a-f]{7,40}$/i.test(loose)) shortSha = loose.slice(0, 7);
      else {
        const packed = readTrim(path.join(commonDir, 'packed-refs'));
        const needle = ' ' + ref;
        const line = packed?.split('\n').find((l) => l.endsWith(needle) && !l.startsWith('#'));
        if (line) shortSha = line.slice(0, 7);
      }
    } else if (/^[0-9a-f]{7,40}$/i.test(head)) {
      shortSha = head.slice(0, 7);
      if (!branch) branch = shortSha;
    }
  }
  const mainHead = isWt ? readTrim(path.join(commonDir, 'HEAD')) : null;
  return {
    commonDir,
    meta: {
      branch: branch || null, shortSha, rootDir, isWorktree: isWt,
      worktreeMode: isWt ? 'linked' : 'main', worktreeName: isWt ? path.basename(gitDir) : null,
      worktreeBranch: isWt ? (branch || null) : null,
      worktreeOriginalBranch: mainHead?.startsWith('ref: refs/heads/') ? mainHead.slice(16).trim() : null,
    },
  };
}

function readRemotesFromFs(commonDir: string): Partial<GitContextData> {
  const cfg = readTrim(path.join(commonDir, 'config')) ?? '';
  let sec: 'origin' | 'upstream' | null = null, originUrl: string | null = null, upstreamUrl: string | null = null;
  for (const raw of cfg.split('\n')) {
    const l = raw.trim();
    if (l.startsWith('[')) sec = l === '[remote "origin"]' ? 'origin' : l === '[remote "upstream"]' ? 'upstream' : null;
    else if (sec && l.startsWith('url')) { const eq = l.indexOf('='); if (eq !== -1) { const v = l.slice(eq + 1).trim(); if (sec === 'origin') originUrl = v; else upstreamUrl = v; } }
  }
  const [originOwner, originRepo] = parseOwnerRepo(originUrl);
  const [upstreamOwner, upstreamRepo] = parseOwnerRepo(upstreamUrl);
  return { originOwner, originRepo, upstreamOwner, upstreamRepo, isFork: upstreamOwner && originOwner ? upstreamOwner.toLowerCase() !== originOwner.toLowerCase() : upstreamUrl !== null };
}

export function getGitData(
  context: RenderContext,
  options: { needStatus?: boolean; needRemote?: boolean; needAheadBehind?: boolean; needChanges?: boolean; needReview?: boolean } = {},
): GitContextData {
  if (context.gitData) return context.gitData;
  const vcs = context.data?.vcs;
  if (vcs?.type && vcs.type !== 'git') return { isGitRepo: false };
  const rawCand = context.data?.workspace?.current_dir || context.data?.cwd;
  const cwd = resolveGitCwd(context);
  if (!cwd) return { isGitRepo: Boolean(vcs?.type === 'git' || vcs?.branch), branch: vcs?.branch ?? null, dirty: vcs?.dirty ?? undefined };
  const gitDir = (typeof rawCand === 'string' ? dirCache.get(rawCand)?.gitDir : undefined) ?? discoverGitDir(cwd);
  if (!gitDir) return { isGitRepo: false };

  const needStatus = options.needStatus !== false || Boolean(options.needAheadBehind);
  const needChanges = options.needChanges !== false;
  const needsSubprocess = needStatus || needChanges || Boolean(options.needReview);
  const ttlMs = (context.gitCacheTtlSeconds ?? 5) * 1000;
  const headMtimeMs = mtime(path.join(gitDir, 'HEAD'));
  const indexMtimeMs = needsSubprocess ? mtime(path.join(gitDir, 'index')) : null;
  const memKey = `${gitDir}\0${cwd}`, now = Date.now();
  const fresh = (e: GitCacheEntry | undefined): e is GitCacheEntry =>
    Boolean(e && e.version === CACHE_VER && e.headMtimeMs === headMtimeMs && (!needsSubprocess || e.indexMtimeMs === indexMtimeMs) && (ttlMs <= 0 || now - e.createdAt < ttlMs));

  let entry = memCache.get(memKey);
  const cacheFile = needsSubprocess ? path.join(os.homedir(), '.cache', 'agy-statusline', 'git-cache', `git-${shortHash(memKey)}.json`) : null;
  if (!fresh(entry)) {
    entry = undefined;
    if (cacheFile) {
      try { const d = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as GitCacheEntry; if (fresh(d)) { entry = d; memCache.set(memKey, entry); } } catch { /* miss */ }
    }
  }

  let commonDir: string | null = null, dirtyCache = false;
  if (!entry) {
    const fsInfo = readGitMetaFromFs(gitDir, vcs?.branch ?? null);
    commonDir = fsInfo.commonDir;
    entry = { version: CACHE_VER, createdAt: now, headMtimeMs, indexMtimeMs, hasStatus: false, hasChanges: false, hasRemote: false, hasReview: false, data: { isGitRepo: true, dirty: vcs?.dirty ?? undefined, ...fsInfo.meta } };
    dirtyCache = true;
  }

  const res = entry.data, deadline = now + GIT_TIMEOUT_MS;
  const runGit = (args: string[]): string | null => {
    const rem = deadline - Date.now();
    if (rem < 10) return null;
    try {
      return execFileSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args], {
        cwd, env: { ...process.env, LC_ALL: 'C' }, encoding: 'utf8', timeout: rem, maxBuffer: 2 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
      });
    } catch { return null; }
  };

  if (needStatus && !entry.hasStatus) {
    const out = runGit(['status', '--porcelain=v2', '-z', '--branch', '--ignore-submodules=dirty']);
    if (out !== null) {
      let staged = 0, unstaged = 0, untracked = 0, conflicts = 0, ahead: number | null = null, behind: number | null = null;
      const toks = out.split('\0');
      for (let i = 0; i < toks.length; i++) {
        const l = toks[i];
        if (!l) continue;
        const c0 = l[0];
        if (c0 === '#') {
          if (l.startsWith('# branch.oid ')) { const o = l.slice(13); if (o !== '(initial)' && !res.shortSha) res.shortSha = o.slice(0, 7); }
          else if (l.startsWith('# branch.head ')) { const h = l.slice(14); if (!res.branch) res.branch = h === '(detached)' ? (res.shortSha || 'HEAD') : h; }
          else if (l.startsWith('# branch.ab ')) { const m = /^\+(\d+)\s+-(\d+)$/.exec(l.slice(12)); if (m) { ahead = Number(m[1]); behind = Number(m[2]); } }
        } else if (c0 === '?') untracked++;
        else if (c0 === '1' || c0 === '2') { if (l[2] !== '.') staged++; if (l[3] !== '.') unstaged++; if (c0 === '2') i++; }
        else if (c0 === 'u') { conflicts++; if (l[2] !== '.') staged++; if (l[3] !== '.') unstaged++; }
      }
      Object.assign(res, { staged, unstaged, untracked, conflicts, dirty: Boolean(staged || unstaged || untracked || conflicts), ahead, behind });
    }
    entry.hasStatus = true; dirtyCache = true;
  }

  if (needChanges && !entry.hasChanges) {
    const diffArgs = ['--no-ext-diff', '--no-textconv', '--ignore-submodules=dirty', '--numstat'];
    let out = runGit(['diff', ...diffArgs, 'HEAD', '--']);
    if (out === null) {
      const c = runGit(['diff', ...diffArgs, '--cached', '--']), u = runGit(['diff', ...diffArgs, '--']);
      if (c !== null || u !== null) out = `${c ?? ''}\n${u ?? ''}`;
    }
    if (out !== null) {
      let insertions = 0, deletions = 0;
      for (const l of out.split('\n')) { const m = /^(\d+)\t(\d+)\t/.exec(l); if (m) { insertions += Number(m[1]); deletions += Number(m[2]); } }
      res.insertions = insertions; res.deletions = deletions;
    }
    entry.hasChanges = true; dirtyCache = true;
  }

  if (options.needRemote && !entry.hasRemote) {
    commonDir ??= readGitMetaFromFs(gitDir, res.branch ?? null).commonDir;
    Object.assign(res, readRemotesFromFs(commonDir));
    entry.hasRemote = true; dirtyCache = true;
  }

  if (options.needReview && !entry.hasReview) {
    res.prNumber = null; res.prState = null; res.ciStatus = null;
    const rem = deadline - Date.now();
    if (rem >= 100) {
      try {
        const pr = JSON.parse(execFileSync('gh', ['pr', 'view', '--json', 'number,state,statusCheckRollup'], {
          cwd, env: { ...process.env, LC_ALL: 'C' }, encoding: 'utf8', timeout: Math.min(rem, 1500), stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
        })) as { number?: number; state?: string; statusCheckRollup?: Array<{ state?: string; conclusion?: string; status?: string }> };
        res.prNumber = typeof pr.number === 'number' ? pr.number : null;
        res.prState = typeof pr.state === 'string' ? pr.state : null;
        const checks = Array.isArray(pr.statusCheckRollup) ? pr.statusCheckRollup : [];
        if (checks.length) {
          res.ciStatus = checks.some((c) => /^(FAILURE|ERROR|CANCELLED|TIMED_OUT|ACTION_REQUIRED)$/.test(String(c.conclusion || c.state || '').toUpperCase())) ? 'fail'
            : checks.some((c) => /^(PENDING|IN_PROGRESS|QUEUED|EXPECTED)$/.test(String(c.status || c.state || '').toUpperCase())) ? 'pending' : 'pass';
        }
      } catch { /* gh unavailable */ }
    }
    entry.hasReview = true; dirtyCache = true;
  }

  if (dirtyCache) {
    entry.createdAt = Date.now();
    memCache.set(memKey, entry);
    if (cacheFile && (entry.hasStatus || entry.hasChanges || entry.hasReview)) {
      try { fs.mkdirSync(path.dirname(cacheFile), { recursive: true }); fs.writeFileSync(cacheFile, JSON.stringify(entry), 'utf8'); } catch { /* ignore */ }
    }
  }
  return res;
}
