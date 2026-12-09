import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { JjContextData, RenderContext } from '../types/RenderContext';
import { resolveGitCwd } from './git';

function hasJjDir(startDir: string): boolean {
  for (let cur = startDir; ; ) {
    if (fs.existsSync(path.join(cur, '.jj'))) return true;
    const parent = path.dirname(cur);
    if (parent === cur) return false;
    cur = parent;
  }
}

export function parseJjDiffStat(stat: string): { insertions: number; deletions: number } {
  const line = stat.trim().split('\n').pop() ?? '';
  return {
    insertions: Number.parseInt(/(\d+)\s+insertions?/.exec(line)?.[1] ?? '0', 10),
    deletions: Number.parseInt(/(\d+)\s+deletions?/.exec(line)?.[1] ?? '0', 10),
  };
}

export function getJjData(context: RenderContext): JjContextData {
  if (context.jjData) return context.jjData;
  if (context.data?.vcs?.type && context.data.vcs.type !== 'jj') return { isJjRepo: false };
  const cwd = resolveGitCwd(context);
  if (!cwd || !hasJjDir(cwd)) return { isJjRepo: false };

  const runJj = (args: string[]): string | null => {
    try {
      const out = execFileSync('jj', ['--color=never', ...args], {
        cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 2500, windowsHide: true,
      }).trimEnd();
      return out || null;
    } catch { return null; }
  };

  const rootPath = runJj(['root']);
  if (!rootPath) return { isJjRepo: false };

  // Fetch bookmarks, description, and revision in a single jj invocation
  const [bookmarks = null, description = null, revision = null] = (
    runJj(['log', '-r', '@', '--no-graph', '-T', 'bookmarks ++ "\x1f" ++ description.first_line() ++ "\x1f" ++ change_id.shortest(8)']) ?? ''
  ).split('\x1f').map((s) => s || null);
  const workspace = runJj(['workspace', 'list'])?.split('\n').find((l) => l.includes('(current)'))?.split(':')[0]?.trim() ?? null;
  const { insertions, deletions } = parseJjDiffStat(runJj(['diff', '--stat']) ?? '');

  return { isJjRepo: true, bookmarks, workspace, rootDir: path.basename(rootPath.trim()), insertions, deletions, description, revision };
}
