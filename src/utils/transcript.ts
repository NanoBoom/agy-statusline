import * as fs from 'node:fs';
import type { StatusJSON } from '../types/StatusJSON';

/**
 * Estimates elapsed session duration in milliseconds.
 * Uses `data.cost.total_duration_ms` when present, otherwise reads the first timestamp
 * from `data.transcript_path` or falls back to file creation time.
 */
export function getSessionDurationMs(data: StatusJSON | undefined): number | null {
  if (!data) return null;

  const reported = data.cost?.total_duration_ms;
  if (typeof reported === 'number' && Number.isFinite(reported) && reported >= 0) {
    return reported;
  }

  const transcriptPath = data.transcript_path;
  if (!transcriptPath) return null;

  try {
    const stat = fs.statSync(transcriptPath);
    const fd = fs.openSync(transcriptPath, 'r');
    try {
      const buf = Buffer.alloc(4096);
      const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
      if (bytesRead > 0) {
        const firstLine = buf.toString('utf8', 0, bytesRead).split('\n')[0]?.trim();
        if (firstLine) {
          const parsed = JSON.parse(firstLine) as { timestamp?: string | number };
          if (parsed.timestamp) {
            const startMs = typeof parsed.timestamp === 'number'
              ? parsed.timestamp
              : Date.parse(parsed.timestamp);
            if (Number.isFinite(startMs)) {
              return Math.max(0, Date.now() - startMs);
            }
          }
        }
      }
    } finally {
      fs.closeSync(fd);
    }

    const birth = stat.birthtimeMs || stat.ctimeMs;
    if (Number.isFinite(birth) && birth > 0) {
      return Math.max(0, Date.now() - birth);
    }
  } catch {
    return null;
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
