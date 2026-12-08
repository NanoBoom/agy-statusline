import * as fs from 'node:fs';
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

/**
 * Estimates elapsed session duration in milliseconds.
 * Uses `data.cost.total_duration_ms` when present, otherwise reads the first timestamp
 * (`created_at` or `timestamp`) from `data.transcript_path` or falls back to file creation time.
 */
export function getSessionDurationMs(data: StatusJSON | undefined): number | null {
  if (!data) return null;

  const reported = data.cost?.total_duration_ms;
  if (typeof reported === 'number' && Number.isFinite(reported) && reported >= 0) {
    return reported;
  }

  const transcriptPath = data.transcript_path;
  if (!transcriptPath) return null;

  let stat: fs.Stats;
  try {
    stat = fs.statSync(transcriptPath);
  } catch {
    return null;
  }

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
            return Math.max(0, Date.now() - startMs);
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
    return Math.max(0, Date.now() - birth);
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
