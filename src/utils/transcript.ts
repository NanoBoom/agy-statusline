import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { StatusJSON } from '../types/StatusJSON';

export interface TranscriptTokenSpeeds {
  inputTps: number | null;
  outputTps: number | null;
  totalTps: number | null;
}

const MAX_TRANSCRIPT_TURN_MS = 600_000;
const MIN_TRANSCRIPT_TURN_MS = 1000;

export function parseTimestampMs(val: unknown): number | null {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed.length === 0) return null;
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function extractTimestampFromRawLine(line: string): number | null {
  try {
    const parsed = JSON.parse(line) as { created_at?: unknown; timestamp?: unknown };
    const ts = parseTimestampMs(parsed.created_at ?? parsed.timestamp);
    if (ts !== null) return ts;
  } catch {
    // Line may be truncated at the buffer boundary; fall back to regex extraction.
  }

  const match = /(?<!\\)"(?:created_at|timestamp)"\s*:\s*(?:"([^"]+)"|(\d+(?:\.\d+)?))/.exec(line);
  if (!match) return null;
  if (match[1] !== undefined) return parseTimestampMs(match[1]);
  if (match[2] !== undefined) return parseTimestampMs(Number(match[2]));
  return null;
}

function readTailTranscriptEntries(
  transcriptPath: string,
  maxBytes: number,
): Array<Record<string, unknown>> {
  let fd: number;
  try {
    fd = fs.openSync(transcriptPath, 'r');
  } catch {
    return [];
  }

  try {
    const stat = fs.fstatSync(fd);
    const size = stat.size;
    if (!Number.isFinite(size) || size <= 0) return [];

    const startPos = Math.max(0, size - maxBytes);
    const bytesToRead = size - startPos;
    const buf = Buffer.alloc(bytesToRead);
    const bytesRead = fs.readSync(fd, buf, 0, bytesToRead, startPos);
    if (bytesRead <= 0) return [];

    let text = buf.toString('utf8', 0, bytesRead);
    if (startPos > 0) {
      const firstNewline = text.indexOf('\n');
      if (firstNewline === -1) return [];
      text = text.slice(firstNewline + 1);
    }

    const entries: Array<Record<string, unknown>> = [];
    for (const rawLine of text.split('\n')) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          entries.push(parsed as Record<string, unknown>);
        }
      } catch {
        // Skip malformed or concurrently flushed partial lines.
      }
    }
    return entries;
  } catch {
    return [];
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      // ignore close errors
    }
  }
}

/**
 * Estimates token throughput from the most recent completed PLANNER_RESPONSE -> non-USER_INPUT
 * step pair at the tail of `transcript.jsonl`.
 */
export function getTranscriptTokenSpeeds(
  transcriptPath: string | null | undefined,
): TranscriptTokenSpeeds | null {
  if (!transcriptPath) return null;
  const entries = readTailTranscriptEntries(transcriptPath, 131_072);
  if (entries.length < 2) return null;

  for (let i = entries.length - 2; i >= 0; i--) {
    const cur = entries[i];
    const next = entries[i + 1];
    if (!cur || cur.type !== 'PLANNER_RESPONSE') continue;
    if (Array.isArray(cur.tool_calls) && cur.tool_calls.length === 0) continue;
    if (!next || next.type !== 'GENERIC') continue;

    const startMs = parseTimestampMs(cur.created_at ?? cur.timestamp);
    const endMs = parseTimestampMs(next.created_at ?? next.timestamp);
    if (startMs === null || endMs === null) continue;

    const dtMs = endMs - startMs;
    if (dtMs < MIN_TRANSCRIPT_TURN_MS || dtMs > MAX_TRANSCRIPT_TURN_MS) continue;

    const outTokens =
      typeof cur.output_tokens === 'number' && Number.isFinite(cur.output_tokens) && cur.output_tokens >= 0
        ? cur.output_tokens
        : null;
    const inTokens =
      typeof cur.input_tokens === 'number' && Number.isFinite(cur.input_tokens) && cur.input_tokens >= 0
        ? cur.input_tokens +
          (typeof cur.cache_read_tokens === 'number' &&
          Number.isFinite(cur.cache_read_tokens) &&
          cur.cache_read_tokens >= 0
            ? cur.cache_read_tokens
            : 0)
        : null;

    const dtSec = dtMs / 1000;
    const outputTps = outTokens !== null && outTokens > 0 ? outTokens / dtSec : null;
    const inputTps = inTokens !== null && inTokens > 0 ? inTokens / dtSec : null;
    const totalTokens = (inTokens ?? 0) + (outTokens ?? 0);
    const totalTps =
      (inTokens !== null || outTokens !== null) && totalTokens > 0 ? totalTokens / dtSec : null;

    if (outputTps !== null || inputTps !== null || totalTps !== null) {
      return { inputTps, outputTps, totalTps };
    }
  }

  return null;
}

/**
 * Returns the `created_at`/`timestamp` epoch ms of the latest PLANNER_RESPONSE entry
 * near the tail of `transcript.jsonl`.
 */
export function getLatestPlannerStartMs(transcriptPath: string | null | undefined): number | null {
  if (!transcriptPath) return null;
  const entries = readTailTranscriptEntries(transcriptPath, 65_536);
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (entry?.type === 'PLANNER_RESPONSE') {
      const ts = parseTimestampMs(entry.created_at ?? entry.timestamp);
      if (ts !== null) return ts;
    }
  }
  return null;
}

const PAREN_EFFORT_RE = /(?:^|\s)\((low|medium|high|xhigh|max)\)\s*$/i;
const DELIMITED_EFFORT_RE = /(?:^|[-_/: ])(low|medium|high|xhigh|max)$/i;

/**
 * Extracts a reasoning effort level from a model ID or display name suffix
 * (e.g. "Gemini 4 Neon (High)" or "gemini-4-neon-high" -> "high").
 */
export function extractEffortFromModelName(name: string | null | undefined): string | null {
  if (typeof name !== 'string') return null;
  const trimmed = name.trim();
  if (!trimmed) return null;

  const parenMatch = PAREN_EFFORT_RE.exec(trimmed);
  if (parenMatch?.[1]) {
    return parenMatch[1].toLowerCase();
  }

  const delimitedMatch = DELIMITED_EFFORT_RE.exec(trimmed);
  if (delimitedMatch?.[1]) {
    return delimitedMatch[1].toLowerCase();
  }

  return null;
}

/**
 * Reads the effort level from the latest `PLANNER_RESPONSE` entry in `transcript.jsonl`.
 * Stops immediately once the latest `PLANNER_RESPONSE` with model/effort metadata is inspected.
 */
export function getLatestTranscriptEffort(transcriptPath: string | null | undefined): string | null {
  if (!transcriptPath) return null;
  const entries = readTailTranscriptEntries(transcriptPath, 262_144);
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (!entry || entry.type !== 'PLANNER_RESPONSE') continue;

    if (typeof entry.effort === 'string' && entry.effort.trim()) {
      return entry.effort.trim();
    }

    if (typeof entry.model === 'string' && entry.model.trim()) {
      return extractEffortFromModelName(entry.model);
    }

    if (entry.model && typeof entry.model === 'object' && !Array.isArray(entry.model)) {
      const modelObj = entry.model as { effort?: unknown; display_name?: unknown; id?: unknown };
      if (typeof modelObj.effort === 'string' && modelObj.effort.trim()) {
        return modelObj.effort.trim();
      }
      const displayName = typeof modelObj.display_name === 'string' ? modelObj.display_name.trim() : '';
      const id = typeof modelObj.id === 'string' ? modelObj.id.trim() : '';
      if (displayName || id) {
        return extractEffortFromModelName(displayName) ?? extractEffortFromModelName(id);
      }
    }
  }
  return null;
}

/**
 * Resolves reasoning effort from `data.model` (`effort`, `display_name`, `id`, or string)
 * and falls back to the latest `PLANNER_RESPONSE` in the resolved conversation transcript.
 */
export function resolveThinkingEffort(
  data: StatusJSON | undefined,
  baseDirsOverride?: string[],
): string | null {
  if (!data) return null;

  const model = data.model;
  if (typeof model === 'object' && model !== null) {
    if (typeof model.effort === 'string' && model.effort.trim()) {
      return model.effort.trim();
    }
    const fromDisplay = extractEffortFromModelName(model.display_name);
    if (fromDisplay) return fromDisplay;
    const fromId = extractEffortFromModelName(model.id);
    if (fromId) return fromId;
  } else if (typeof model === 'string') {
    const fromStr = extractEffortFromModelName(model);
    if (fromStr) return fromStr;
  }

  const transcriptPath = resolveTranscriptPath(data, baseDirsOverride);
  return getLatestTranscriptEffort(transcriptPath);
}

export interface GetSessionDurationOptions {
  now?: number;
  cacheDir?: string;
  skipDiskCache?: boolean;
  baseDirs?: string[];
}

const SESSION_CLOCK_CACHE_VERSION = 1;
const SESSION_CLOCK_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface SessionClockState {
  version: typeof SESSION_CLOCK_CACHE_VERSION;
  startedAt: number;
}

const memorySessionClockCache = new Map<string, SessionClockState>();

export function clearSessionClockCache(): void {
  memorySessionClockCache.clear();
}

function expandHomeDir(inputPath: string): string {
  if (inputPath === '~') return os.homedir();
  if (inputPath.startsWith('~/') || inputPath.startsWith('~\\')) {
    return path.join(os.homedir(), inputPath.slice(2));
  }
  return inputPath;
}

function isSafeSessionId(id: string): boolean {
  return (
    id.length > 0 &&
    id !== '.' &&
    id !== '..' &&
    !id.includes('/') &&
    !id.includes('\\') &&
    !id.includes('\0')
  );
}

function isExistingFile(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/**
 * Resolves the actual transcript JSONL file path for an Antigravity CLI session.
 * Handles omitted `transcript_path`, legacy/non-`.system_generated/logs/` paths,
 * `.gemini/antigravity` vs `.gemini/antigravity-cli` mismatches, and lookup by `conversation_id`/`session_id`.
 */
export function resolveTranscriptPath(
  data: StatusJSON | undefined,
  baseDirsOverride?: string[],
): string | null {
  if (!data) return null;

  const candidates: string[] = [];
  const seen = new Set<string>();
  const addCandidate = (p: string): void => {
    const trimmed = p.trim();
    if (!trimmed) return;
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      candidates.push(trimmed);
    }
  };

  const addPathVariants = (rawPath: string): void => {
    addCandidate(rawPath);
    const base = path.basename(rawPath);
    const dir = path.dirname(rawPath);
    if (base === 'transcript.jsonl' || base === 'transcript_full.jsonl') {
      addCandidate(path.join(dir, '.system_generated', 'logs', base));
      addCandidate(path.join(dir, '.system_generated', 'logs', 'transcript.jsonl'));
      addCandidate(path.join(dir, 'transcript_full.jsonl'));
      addCandidate(path.join(dir, '.system_generated', 'logs', 'transcript_full.jsonl'));
    } else if (!rawPath.endsWith('.jsonl')) {
      addCandidate(path.join(rawPath, '.system_generated', 'logs', 'transcript.jsonl'));
      addCandidate(path.join(rawPath, 'transcript.jsonl'));
    }
  };

  const rawTranscriptPath = typeof data.transcript_path === 'string' ? data.transcript_path.trim() : '';
  if (rawTranscriptPath) {
    const expanded = expandHomeDir(rawTranscriptPath);
    addPathVariants(expanded);

    if (/([/\\]\.gemini[/\\])antigravity([/\\])/.test(expanded)) {
      addPathVariants(expanded.replace(/([/\\]\.gemini[/\\])antigravity([/\\])/, '$1antigravity-cli$2'));
    } else if (/([/\\]\.gemini[/\\])antigravity-cli([/\\])/.test(expanded)) {
      addPathVariants(expanded.replace(/([/\\]\.gemini[/\\])antigravity-cli([/\\])/, '$1antigravity$2'));
    }
  }

  const ids: string[] = [];
  for (const rawId of [data.conversation_id, data.session_id]) {
    if (typeof rawId !== 'string') continue;
    const trimmed = rawId.trim();
    if (isSafeSessionId(trimmed) && !ids.includes(trimmed)) {
      ids.push(trimmed);
    }
  }

  if (ids.length > 0) {
    const rawBaseDirs = baseDirsOverride ?? [
      ...(process.env.AGY_STATUSLINE_SETTINGS
        ? [path.dirname(path.resolve(process.env.AGY_STATUSLINE_SETTINGS))]
        : []),
      path.join(os.homedir(), '.gemini', 'antigravity-cli'),
      path.join(os.homedir(), '.gemini', 'antigravity'),
    ];
    const baseDirs: string[] = [];
    for (const d of rawBaseDirs) {
      const resolved = expandHomeDir(d.trim());
      if (resolved && !baseDirs.includes(resolved)) {
        baseDirs.push(resolved);
      }
    }

    for (const id of ids) {
      for (const baseDir of baseDirs) {
        addCandidate(path.join(baseDir, 'brain', id, '.system_generated', 'logs', 'transcript.jsonl'));
        addCandidate(path.join(baseDir, 'brain', id, '.system_generated', 'logs', 'transcript_full.jsonl'));
        addCandidate(path.join(baseDir, 'brain', id, 'transcript.jsonl'));
      }
    }
  }

  for (const candidate of candidates) {
    if (isExistingFile(candidate)) {
      return candidate;
    }
  }
  return null;
}

function resolveSessionClockCacheDir(overrideDir?: string): string {
  if (overrideDir) return overrideDir;
  if (process.env.AGY_STATUSLINE_CACHE_DIR) {
    return path.join(process.env.AGY_STATUSLINE_CACHE_DIR, 'session-clock');
  }
  return path.join(os.homedir(), '.cache', 'agy-statusline', 'session-clock');
}

function getSessionClockCacheFile(sessionKey: string, cacheDir: string): string {
  const hash = createHash('sha256').update(sessionKey).digest('hex').slice(0, 16);
  return path.join(cacheDir, `session-${hash}.json`);
}

function isValidSessionClockState(raw: unknown, now: number): raw is SessionClockState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const s = raw as Partial<SessionClockState>;
  if (s.version !== SESSION_CLOCK_CACHE_VERSION) return false;
  if (typeof s.startedAt !== 'number' || !Number.isFinite(s.startedAt)) return false;
  if (now - s.startedAt > SESSION_CLOCK_TTL_MS || s.startedAt > now + 5000) return false;
  return true;
}

function readDiskSessionClock(cacheFile: string, now: number): SessionClockState | null {
  try {
    if (!fs.existsSync(cacheFile)) return null;
    const raw = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as unknown;
    return isValidSessionClockState(raw, now) ? raw : null;
  } catch {
    return null;
  }
}

function writeDiskSessionClock(cacheFile: string, state: SessionClockState): void {
  const tmp = `${cacheFile}.${process.pid}.${randomUUID()}.tmp`;
  try {
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(state), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, cacheFile);
  } catch {
    // Never fail statusline rendering due to cache write issues.
  } finally {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      // ignore cleanup error
    }
  }
}

function resolveCachedSessionStartMs(
  sessionKey: string,
  now: number,
  options?: GetSessionDurationOptions,
): number {
  const cacheDir = resolveSessionClockCacheDir(options?.cacheDir);
  const memKey = `${cacheDir}\0${sessionKey}`;
  const mem = memorySessionClockCache.get(memKey);
  if (mem && isValidSessionClockState(mem, now)) {
    return mem.startedAt;
  }

  const cacheFile = options?.skipDiskCache ? null : getSessionClockCacheFile(sessionKey, cacheDir);
  if (cacheFile) {
    const disk = readDiskSessionClock(cacheFile, now);
    if (disk) {
      memorySessionClockCache.set(memKey, disk);
      return disk.startedAt;
    }
  }

  const fresh: SessionClockState = {
    version: SESSION_CLOCK_CACHE_VERSION,
    startedAt: now,
  };
  memorySessionClockCache.set(memKey, fresh);
  if (cacheFile) {
    writeDiskSessionClock(cacheFile, fresh);
  }
  return fresh.startedAt;
}

/**
 * Estimates elapsed session duration in milliseconds.
 * Uses `data.cost.total_duration_ms` (> 0) when present, otherwise resolves `transcript.jsonl`
 * (from `data.transcript_path` or `conversation_id`/`session_id`) to read its first timestamp
 * or file creation time, and finally falls back to a stateful per-session start-time cache.
 */
export function getSessionDurationMs(
  data: StatusJSON | undefined,
  options?: GetSessionDurationOptions,
): number | null {
  if (!data) return null;

  const now = options?.now ?? Date.now();
  const reported = data.cost?.total_duration_ms;
  if (typeof reported === 'number' && Number.isFinite(reported) && reported > 0) {
    return reported;
  }

  const transcriptPath = resolveTranscriptPath(data, options?.baseDirs);
  if (transcriptPath) {
    try {
      const stat = fs.statSync(transcriptPath);
      try {
        const fd = fs.openSync(transcriptPath, 'r');
        try {
          const buf = Buffer.alloc(8192);
          const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
          if (bytesRead > 0) {
            const firstLine = buf.toString('utf8', 0, bytesRead).split('\n')[0]?.trim();
            if (firstLine) {
              const startMs = extractTimestampFromRawLine(firstLine);
              if (startMs !== null) {
                return Math.max(0, now - startMs);
              }
            }
          }
        } finally {
          fs.closeSync(fd);
        }
      } catch {
        // Fall through to file birthtime/ctime fallback if reading/parsing fails.
      }

      const birth = stat.birthtimeMs > 0 ? stat.birthtimeMs : stat.ctimeMs;
      if (Number.isFinite(birth) && birth > 0) {
        return Math.max(0, now - birth);
      }
    } catch {
      // Fall through to reported === 0 / stateful cache fallback.
    }
  }

  if (typeof reported === 'number' && Number.isFinite(reported) && reported === 0) {
    return 0;
  }

  const convId = typeof data.conversation_id === 'string' ? data.conversation_id.trim() : '';
  const sessId = typeof data.session_id === 'string' ? data.session_id.trim() : '';
  const sessionKey = convId || sessId || null;
  if (sessionKey) {
    const startedAt = resolveCachedSessionStartMs(sessionKey, now, options);
    return Math.max(0, now - startedAt);
  }

  return null;
}

export function formatDurationMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;

  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}
