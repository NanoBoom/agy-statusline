import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { JjContextData, RenderContext } from '../types/RenderContext';
import { resolveGitCwd } from './git';

const JJ_COMMAND_TIMEOUT_MS = 2500;

function hasJjDir(startDir: string): boolean {
  let current = startDir;
  for (;;) {
    if (fs.existsSync(path.join(current, '.jj'))) return true;
    const parent = path.dirname(current);
    if (parent === current) return false;
    current = parent;
  }
}

export function parseJjDiffStat(stat: string): { insertions: number; deletions: number } {
  const summaryLine = stat.trim().split('\n').pop() ?? '';
  const insertMatch = /(\d+)\s+insertions?/.exec(summaryLine);
  const deleteMatch = /(\d+)\s+deletions?/.exec(summaryLine);
  return {
    insertions: insertMatch?.[1] ? Number.parseInt(insertMatch[1], 10) : 0,
    deletions: deleteMatch?.[1] ? Number.parseInt(deleteMatch[1], 10) : 0,
  };
}

export function getJjData(context: RenderContext): JjContextData {
  if (context.jjData) return context.jjData;

  const vcs = context.data?.vcs;
  if (vcs?.type && vcs.type !== 'jj') {
    return { isJjRepo: false };
  }

  const cwd = resolveGitCwd(context);
  if (!cwd || !hasJjDir(cwd)) {
    return { isJjRepo: false };
  }

  const runJj = (args: string[]): string | null => {
    try {
      const out = execFileSync('jj', ['--color=never', ...args], {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: JJ_COMMAND_TIMEOUT_MS,
        windowsHide: true,
      }).trimEnd();
      return out.length > 0 ? out : null;
    } catch {
      return null;
    }
  };

  const rootPath = runJj(['root']);
  if (!rootPath) return { isJjRepo: false };

  const bookmarks = runJj(['log', '-r', '@', '--no-graph', '-T', 'bookmarks']);
  const description = runJj(['log', '-r', '@', '--no-graph', '-T', 'description.first_line()']);
  const revision = runJj(['log', '-r', '@', '--no-graph', '-T', 'change_id.shortest(8)']);
  const workspace = runJj(['workspace', 'list'])?.split('\n').find((l) => l.includes('(current)'))?.split(':')[0]?.trim() ?? null;
  const diffOut = runJj(['diff', '--stat']) ?? '';
  const { insertions, deletions } = parseJjDiffStat(diffOut);

  return {
    isJjRepo: true,
    bookmarks,
    workspace,
    rootDir: path.basename(rootPath.trim()),
    insertions,
    deletions,
    description,
    revision,
  };
}
