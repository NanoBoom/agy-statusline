import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { TokenSpeedMetrics } from '../types/RenderContext';
import type { StatusJSON } from '../types/StatusJSON';
import { getLatestPlannerStartMs, getTranscriptTokenSpeeds, resolveTranscriptPath } from './transcript';

const SPEED_CACHE_VERSION = 1;
const MIN_MEASURE_MS = 200;
const MIN_STREAM_DECODE_MS = 500;
const MAX_TURN_MS = 600_000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface SpeedState {
  version: typeof SPEED_CACHE_VERSION;
  updatedAt: number;
  lastInputTokens: number;
  lastOutputTokens: number;
  windowStartMs: number | null;
  firstOutputDeltaMs: number | null;
  windowBaseInput: number;
  windowBaseOutput: number;
  firstDeltaOutput: number;
  lastInputTps: number | null;
  lastOutputTps: number | null;
  lastTotalTps: number | null;
}

export interface ResolveTokenSpeedOptions {
  now?: number;
  cacheDir?: string;
  skipDiskCache?: boolean;
  baseDirs?: string[];
}

const memorySpeedCache = new Map<string, SpeedState>();

export function clearTokenSpeedCache(): void {
  memorySpeedCache.clear();
}

function finiteNumberOrNull(val: unknown): number | null {
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

function resolveCacheDir(overrideDir?: string): string {
  if (overrideDir) return overrideDir;
  if (process.env.AGY_STATUSLINE_CACHE_DIR) {
    return path.join(process.env.AGY_STATUSLINE_CACHE_DIR, 'speed-cache');
  }
  return path.join(os.homedir(), '.cache', 'agy-statusline', 'speed-cache');
}

function getCacheFilePath(sessionKey: string, cacheDir: string): string {
  const hash = createHash('sha256').update(sessionKey).digest('hex').slice(0, 16);
  return path.join(cacheDir, `speed-${hash}.json`);
}

function isFiniteNum(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val);
}

function isNullableFiniteNum(val: unknown): val is number | null {
  return val === null || isFiniteNum(val);
}

function isValidState(raw: unknown, now: number): raw is SpeedState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const s = raw as Partial<SpeedState>;
  if (s.version !== SPEED_CACHE_VERSION) return false;
  if (!isFiniteNum(s.updatedAt)) return false;
  if (now - s.updatedAt > CACHE_TTL_MS || s.updatedAt > now + 5000) return false;
  if (!isFiniteNum(s.lastInputTokens) || !isFiniteNum(s.lastOutputTokens)) return false;
  if (!isFiniteNum(s.windowBaseInput) || !isFiniteNum(s.windowBaseOutput) || !isFiniteNum(s.firstDeltaOutput)) {
    return false;
  }
  if (!isNullableFiniteNum(s.windowStartMs) || !isNullableFiniteNum(s.firstOutputDeltaMs)) return false;
  if (!isNullableFiniteNum(s.lastInputTps) || !isNullableFiniteNum(s.lastOutputTps) || !isNullableFiniteNum(s.lastTotalTps)) {
    return false;
  }
  return true;
}

function readDiskState(cacheFile: string, now: number): SpeedState | null {
  try {
    if (!fs.existsSync(cacheFile)) return null;
    const raw = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as unknown;
    return isValidState(raw, now) ? raw : null;
  } catch {
    return null;
  }
}

function writeDiskState(cacheFile: string, state: SpeedState): void {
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

function hasAnyTps(state: Pick<SpeedState, 'lastInputTps' | 'lastOutputTps' | 'lastTotalTps'>): boolean {
  return state.lastInputTps !== null || state.lastOutputTps !== null || state.lastTotalTps !== null;
}

function seedFromTranscript(state: SpeedState, transcriptPath: string | null | undefined): boolean {
  if (!transcriptPath) return false;
  const seeded = getTranscriptTokenSpeeds(transcriptPath);
  if (!seeded) return false;
  state.lastInputTps = seeded.inputTps;
  state.lastOutputTps = seeded.outputTps;
  state.lastTotalTps = seeded.totalTps;
  return hasAnyTps(state);
}

/**
 * Resolves per-session token throughput using a stateful per-turn delta tracker
 * (`agent_state` + `total_input_tokens` / `total_output_tokens`), with
 * `transcript.jsonl` step parsing as cold-start and missed-transition fallback.
 */
export function resolveTokenSpeed(
  data: StatusJSON | undefined,
  options?: ResolveTokenSpeedOptions,
): TokenSpeedMetrics | null {
  if (!data) return null;

  const now = options?.now ?? Date.now();
  const agentState = typeof data.agent_state === 'string' ? data.agent_state : null;
  const curIn = finiteNumberOrNull(data.context_window?.total_input_tokens);
  const curOut = finiteNumberOrNull(data.context_window?.total_output_tokens);
  const sessionKey = data.conversation_id || data.session_id || data.transcript_path || null;
  const transcriptPath = resolveTranscriptPath(data, options?.baseDirs);

  if (!sessionKey) {
    const fallback = getTranscriptTokenSpeeds(transcriptPath);
    return fallback ? { ...fallback, source: 'transcript' } : null;
  }

  const cacheDir = resolveCacheDir(options?.cacheDir);
  const memKey = `${cacheDir}\0${sessionKey}`;
  const cacheFile = options?.skipDiskCache ? null : getCacheFilePath(sessionKey, cacheDir);

  let state: SpeedState | null = null;
  const mem = memorySpeedCache.get(memKey);
  if (mem && isValidState(mem, now)) {
    state = { ...mem };
  } else if (cacheFile) {
    state = readDiskState(cacheFile, now);
  }

  const persist = (s: SpeedState): void => {
    memorySpeedCache.set(memKey, { ...s });
    if (cacheFile) {
      writeDiskState(cacheFile, s);
    }
  };

  if (!state) {
    const initialIn = curIn ?? 0;
    const initialOut = curOut ?? 0;
    const fresh: SpeedState = {
      version: SPEED_CACHE_VERSION,
      updatedAt: now,
      lastInputTokens: initialIn,
      lastOutputTokens: initialOut,
      windowStartMs: agentState === 'working' ? now : null,
      firstOutputDeltaMs: null,
      windowBaseInput: initialIn,
      windowBaseOutput: initialOut,
      firstDeltaOutput: initialOut,
      lastInputTps: null,
      lastOutputTps: null,
      lastTotalTps: null,
    };

    const seeded = seedFromTranscript(fresh, transcriptPath);
    persist(fresh);
    return seeded
      ? {
          inputTps: fresh.lastInputTps,
          outputTps: fresh.lastOutputTps,
          totalTps: fresh.lastTotalTps,
          source: 'transcript',
        }
      : null;
  }

  // Handle counter reset (e.g., new session reusing key or reset metrics)
  if (
    (curOut !== null && curOut < state.lastOutputTokens) ||
    (curIn !== null && curIn < state.lastInputTokens)
  ) {
    const resetIn = curIn ?? state.lastInputTokens;
    const resetOut = curOut ?? state.lastOutputTokens;
    state.lastInputTokens = resetIn;
    state.lastOutputTokens = resetOut;
    state.windowBaseInput = resetIn;
    state.windowBaseOutput = resetOut;
    state.firstDeltaOutput = resetOut;
    state.windowStartMs = agentState === 'working' ? now : null;
    state.firstOutputDeltaMs = null;
  }

  // Discard stale active measurement window
  if (state.windowStartMs !== null && now - state.windowStartMs > MAX_TURN_MS) {
    state.windowStartMs = null;
    state.firstOutputDeltaMs = null;
    state.windowBaseInput = curIn ?? state.lastInputTokens;
    state.windowBaseOutput = curOut ?? state.lastOutputTokens;
    state.firstDeltaOutput = state.windowBaseOutput;
  }

  const inIncreased = curIn !== null && curIn > state.lastInputTokens;
  const outIncreased = curOut !== null && curOut > state.lastOutputTokens;
  let source: 'live' | 'transcript' = 'live';

  if (inIncreased || outIncreased) {
    if (agentState === 'working' && state.windowStartMs === null && inIncreased && !outIncreased) {
      state.windowStartMs = now;
      state.firstOutputDeltaMs = null;
      state.windowBaseInput = state.lastInputTokens;
      state.windowBaseOutput = curOut ?? state.lastOutputTokens;
      state.firstDeltaOutput = state.windowBaseOutput;
      state.lastInputTokens = curIn;
      if (curOut !== null) state.lastOutputTokens = curOut;
    } else {
      let effectiveStartMs = state.windowStartMs;
      if (effectiveStartMs === null) {
        const plannerStartMs = getLatestPlannerStartMs(transcriptPath);
        if (
          plannerStartMs !== null &&
          plannerStartMs >= state.updatedAt - 1000 &&
          now - plannerStartMs >= MIN_MEASURE_MS &&
          now - plannerStartMs <= MAX_TURN_MS
        ) {
          effectiveStartMs = plannerStartMs;
        }
      }

      if (effectiveStartMs !== null) {
        const totalElapsedMs = now - effectiveStartMs;

        if (outIncreased && curOut !== null) {
          if (
            state.firstOutputDeltaMs !== null &&
            curOut > state.firstDeltaOutput &&
            now - state.firstOutputDeltaMs >= MIN_STREAM_DECODE_MS &&
            now - state.firstOutputDeltaMs <= MAX_TURN_MS
          ) {
            state.lastOutputTps =
              (curOut - state.firstDeltaOutput) / ((now - state.firstOutputDeltaMs) / 1000);
          } else if (
            totalElapsedMs >= MIN_MEASURE_MS &&
            totalElapsedMs <= MAX_TURN_MS &&
            curOut > state.windowBaseOutput
          ) {
            state.lastOutputTps =
              (curOut - state.windowBaseOutput) / (totalElapsedMs / 1000);
          }

          if (state.firstOutputDeltaMs === null && agentState === 'working') {
            state.firstOutputDeltaMs = now;
            state.firstDeltaOutput = curOut;
          }
        }

        if (totalElapsedMs >= MIN_MEASURE_MS && totalElapsedMs <= MAX_TURN_MS) {
          const deltaIn = curIn !== null ? Math.max(0, curIn - state.windowBaseInput) : 0;
          const deltaOut = curOut !== null ? Math.max(0, curOut - state.windowBaseOutput) : 0;
          if (deltaIn > 0) {
            state.lastInputTps = deltaIn / (totalElapsedMs / 1000);
          }
          if (deltaIn + deltaOut > 0) {
            state.lastTotalTps = (deltaIn + deltaOut) / (totalElapsedMs / 1000);
          }
        }
      }

      if (curIn !== null) state.lastInputTokens = curIn;
      if (curOut !== null) state.lastOutputTokens = curOut;

      if (agentState === 'working') {
        if (state.windowStartMs === null) {
          state.windowStartMs = effectiveStartMs ?? now;
        }
      } else {
        state.windowStartMs = null;
        state.firstOutputDeltaMs = null;
        state.windowBaseInput = state.lastInputTokens;
        state.windowBaseOutput = state.lastOutputTokens;
        state.firstDeltaOutput = state.lastOutputTokens;
      }
    }
  } else {
    if (agentState === 'working' && state.windowStartMs === null) {
      state.windowStartMs = now;
      state.firstOutputDeltaMs = null;
      state.windowBaseInput = curIn ?? state.lastInputTokens;
      state.windowBaseOutput = curOut ?? state.lastOutputTokens;
      state.firstDeltaOutput = state.windowBaseOutput;
    } else if (agentState !== 'working') {
      state.windowStartMs = null;
      state.firstOutputDeltaMs = null;
      state.windowBaseInput = curIn ?? state.lastInputTokens;
      state.windowBaseOutput = curOut ?? state.lastOutputTokens;
      state.firstDeltaOutput = state.windowBaseOutput;
    }
  }

  if (!hasAnyTps(state) && transcriptPath) {
    if (seedFromTranscript(state, transcriptPath)) {
      source = 'transcript';
    }
  }

  state.updatedAt = now;
  persist(state);

  if (!hasAnyTps(state)) return null;

  return {
    inputTps: state.lastInputTps,
    outputTps: state.lastOutputTps,
    totalTps: state.lastTotalTps,
    source,
  };
}
