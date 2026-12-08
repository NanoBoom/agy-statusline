import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { RenderContext } from '../types/RenderContext';

export interface CustomCommandResult {
  status: 'ok' | 'failed';
  output?: string;
  marker?: string;
}

interface CustomCommandCacheEntry {
  createdAt: number;
  result: CustomCommandResult;
}

const MAX_OUTPUT_CHARS = 512;
const memoryCmdCache = new Map<string, CustomCommandCacheEntry>();

export function clearCustomCommandCache(): void {
  memoryCmdCache.clear();
}

function getCacheFilePath(key: string): string {
  const hash = createHash('sha256').update(key).digest('hex').slice(0, 16);
  return path.join(os.homedir(), '.cache', 'agy-statusline', 'cmd-cache', `cmd-${hash}.json`);
}

function executeShellCommand(
  commandPath: string,
  timeoutMs: number,
  rawData: Record<string, unknown>,
  cwd?: string,
): CustomCommandResult {
  try {
    const shell = process.platform === 'win32' ? 'cmd.exe' : '/bin/sh';
    const args = process.platform === 'win32' ? ['/c', commandPath] : ['-c', commandPath];
    const result = spawnSync(shell, args, {
      cwd,
      input: JSON.stringify(rawData),
      encoding: 'utf8',
      timeout: timeoutMs,
      maxBuffer: 1024 * 1024,
      stdio: ['pipe', 'pipe', 'ignore'],
      env: process.env,
      windowsHide: true,
    });

    if (result.error) {
      const code = (result.error as NodeJS.ErrnoException).code;
      if (code === 'ETIMEDOUT') return { status: 'failed', marker: '[Timeout]' };
      if (code === 'ENOENT') return { status: 'failed', marker: '[Cmd not found]' };
      if (code === 'EACCES') return { status: 'failed', marker: '[Permission denied]' };
      return { status: 'failed', marker: '[Error]' };
    }
    if (result.signal === 'SIGTERM' || result.signal === 'SIGKILL') {
      return { status: 'failed', marker: '[Timeout]' };
    }
    if (typeof result.status === 'number' && result.status !== 0) {
      return { status: 'failed', marker: `[Exit: ${result.status}]` };
    }
    const text = (result.stdout ?? '').replace(/[\r\n]+$/, '').slice(0, MAX_OUTPUT_CHARS);
    return { status: 'ok', output: text };
  } catch {
    return { status: 'failed', marker: '[Error]' };
  }
}

export function runCustomCommand(
  commandPath: string,
  timeoutMs: number,
  context: RenderContext,
): CustomCommandResult {
  const ttlSeconds = context.customCommandCacheTtlSeconds ?? 0;
  const sessionId = context.data?.conversation_id || context.data?.session_id || '';
  const rawCwd = context.data?.workspace?.current_dir || context.data?.cwd;
  const cwd = rawCwd && fs.existsSync(rawCwd) ? rawCwd : process.cwd();
  const rawData = context.rawData ?? (context.data as Record<string, unknown> | undefined) ?? {};

  if (ttlSeconds <= 0) {
    return executeShellCommand(commandPath, timeoutMs, rawData, cwd);
  }

  const key = JSON.stringify([commandPath, timeoutMs, sessionId, context.terminalWidth ?? null, cwd]);
  const now = Date.now();
  const ttlMs = ttlSeconds * 1000;

  const mem = memoryCmdCache.get(key);
  if (mem && now - mem.createdAt < ttlMs) {
    return mem.result;
  }

  const cacheFile = sessionId ? getCacheFilePath(key) : null;
  if (cacheFile) {
    try {
      if (fs.existsSync(cacheFile)) {
        const disk = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as CustomCommandCacheEntry;
        if (now - disk.createdAt < ttlMs) {
          memoryCmdCache.set(key, disk);
          return disk.result;
        }
      }
    } catch {
      // ignore corrupt cache
    }
  }

  const result = executeShellCommand(commandPath, timeoutMs, rawData, cwd);
  const entry: CustomCommandCacheEntry = { createdAt: Date.now(), result };
  memoryCmdCache.set(key, entry);

  if (cacheFile) {
    try {
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(entry), 'utf8');
    } catch {
      // ignore write error
    }
  }

  return result;
}
