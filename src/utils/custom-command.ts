import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { RenderContext } from '../types/RenderContext';
import { shortHash } from './config';

export interface CustomCommandResult {
  status: 'ok' | 'failed';
  output?: string;
  marker?: string;
}

const memoryCmdCache = new Map<string, { createdAt: number; result: CustomCommandResult }>();
export const clearCustomCommandCache = (): void => memoryCmdCache.clear();

function executeShellCommand(commandPath: string, timeoutMs: number, rawData: Record<string, unknown>, cwd?: string): CustomCommandResult {
  try {
    const isWin = process.platform === 'win32';
    const result = spawnSync(isWin ? 'cmd.exe' : '/bin/sh', [isWin ? '/c' : '-c', commandPath], {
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
      return { status: 'failed', marker: code === 'ETIMEDOUT' ? '[Timeout]' : code === 'ENOENT' ? '[Cmd not found]' : code === 'EACCES' ? '[Permission denied]' : '[Error]' };
    }
    if (result.signal === 'SIGTERM' || result.signal === 'SIGKILL') return { status: 'failed', marker: '[Timeout]' };
    if (typeof result.status === 'number' && result.status !== 0) return { status: 'failed', marker: `[Exit: ${result.status}]` };
    return { status: 'ok', output: (result.stdout ?? '').replace(/[\r\n]+$/, '').slice(0, 512) };
  } catch {
    return { status: 'failed', marker: '[Error]' };
  }
}

export function runCustomCommand(commandPath: string, timeoutMs: number, context: RenderContext): CustomCommandResult {
  const ttlSeconds = context.customCommandCacheTtlSeconds ?? 0;
  const sessionId = context.data?.conversation_id || context.data?.session_id || '';
  const rawCwd = context.data?.workspace?.current_dir || context.data?.cwd;
  const cwd = rawCwd && fs.existsSync(rawCwd) ? rawCwd : process.cwd();
  const rawData = context.rawData ?? (context.data as Record<string, unknown> | undefined) ?? {};
  if (ttlSeconds <= 0) return executeShellCommand(commandPath, timeoutMs, rawData, cwd);

  const key = `${commandPath}\0${timeoutMs}\0${sessionId}\0${context.terminalWidth ?? ''}\0${cwd}`;
  const now = Date.now();
  const ttlMs = ttlSeconds * 1000;
  const mem = memoryCmdCache.get(key);
  if (mem && now - mem.createdAt < ttlMs) return mem.result;

  const cacheFile = sessionId
    ? path.join(os.homedir(), '.cache', 'agy-statusline', 'cmd-cache', `cmd-${shortHash(key)}.json`)
    : null;
  if (cacheFile) {
    try {
      const disk = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as { createdAt: number; result: CustomCommandResult };
      if (now - disk.createdAt < ttlMs) {
        memoryCmdCache.set(key, disk);
        return disk.result;
      }
    } catch { /* miss */ }
  }

  const entry = { createdAt: Date.now(), result: executeShellCommand(commandPath, timeoutMs, rawData, cwd) };
  memoryCmdCache.set(key, entry);
  if (cacheFile) {
    try {
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(entry), 'utf8');
    } catch { /* ignore */ }
  }
  return entry.result;
}
