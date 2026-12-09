import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { TokenSpeedMetrics } from '../types/RenderContext';
import type { StatusJSON } from '../types/StatusJSON';
import { shortHash, writeAtomicJson } from './config';
import { getLatestPlannerStartMs, getTranscriptTokenSpeeds, resolveTranscriptPath } from './transcript';

const VER = 1, MIN_MS = 200, MIN_STREAM_MS = 500, MAX_TURN_MS = 600_000, TTL_MS = 86_400_000;

interface SpeedState {
  version: typeof VER; updatedAt: number; lastInputTokens: number; lastOutputTokens: number;
  windowStartMs: number | null; firstOutputDeltaMs: number | null;
  windowBaseInput: number; windowBaseOutput: number; firstDeltaOutput: number;
  lastInputTps: number | null; lastOutputTps: number | null; lastTotalTps: number | null;
}
export interface ResolveTokenSpeedOptions { now?: number; cacheDir?: string; skipDiskCache?: boolean; baseDirs?: string[] }

const memCache = new Map<string, SpeedState>();
export const clearTokenSpeedCache = (): void => memCache.clear();
const isFin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isNFin = (v: unknown): v is number | null => v === null || isFin(v);
const hasTps = (s: SpeedState) => s.lastInputTps !== null || s.lastOutputTps !== null || s.lastTotalTps !== null;

function isValid(raw: unknown, now: number): raw is SpeedState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const s = raw as Partial<SpeedState>;
  return s.version === VER && isFin(s.updatedAt) && now - s.updatedAt <= TTL_MS && s.updatedAt <= now + 5000 &&
    isFin(s.lastInputTokens) && isFin(s.lastOutputTokens) && isFin(s.windowBaseInput) &&
    isFin(s.windowBaseOutput) && isFin(s.firstDeltaOutput) && isNFin(s.windowStartMs) &&
    isNFin(s.firstOutputDeltaMs) && isNFin(s.lastInputTps) && isNFin(s.lastOutputTps) && isNFin(s.lastTotalTps);
}

function seed(s: SpeedState, tp: string | null): boolean {
  const t = getTranscriptTokenSpeeds(tp);
  if (!t) return false;
  s.lastInputTps = t.inputTps; s.lastOutputTps = t.outputTps; s.lastTotalTps = t.totalTps;
  return hasTps(s);
}

export function resolveTokenSpeed(data: StatusJSON | undefined, opts?: ResolveTokenSpeedOptions): TokenSpeedMetrics | null {
  if (!data) return null;
  const now = opts?.now ?? Date.now();
  const st = typeof data.agent_state === 'string' ? data.agent_state : null;
  const curIn = isFin(data.context_window?.total_input_tokens) ? data.context_window!.total_input_tokens : null;
  const curOut = isFin(data.context_window?.total_output_tokens) ? data.context_window!.total_output_tokens : null;
  const key = data.conversation_id || data.session_id || data.transcript_path || null;
  const tp = resolveTranscriptPath(data, opts?.baseDirs);

  if (!key) { const fb = getTranscriptTokenSpeeds(tp); return fb ? { ...fb, source: 'transcript' } : null; }

  const dir = opts?.cacheDir ?? (process.env.AGY_STATUSLINE_CACHE_DIR
    ? path.join(process.env.AGY_STATUSLINE_CACHE_DIR, 'speed-cache')
    : path.join(os.homedir(), '.cache', 'agy-statusline', 'speed-cache'));
  const memKey = `${dir}\0${key}`;
  const file = opts?.skipDiskCache ? null : path.join(dir, `speed-${shortHash(key)}.json`);

  let state: SpeedState | null = null;
  const mem = memCache.get(memKey);
  if (mem && isValid(mem, now)) state = { ...mem };
  else if (file) { try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); if (isValid(d, now)) state = d; } catch { /* miss */ } }

  const save = (s: SpeedState) => { memCache.set(memKey, { ...s }); if (file) { try { writeAtomicJson(file, s, false); } catch { /* ignore */ } } };

  if (!state) {
    const i0 = curIn ?? 0, o0 = curOut ?? 0;
    const fresh: SpeedState = {
      version: VER, updatedAt: now, lastInputTokens: i0, lastOutputTokens: o0,
      windowStartMs: st === 'working' ? now : null, firstOutputDeltaMs: null,
      windowBaseInput: i0, windowBaseOutput: o0, firstDeltaOutput: o0,
      lastInputTps: null, lastOutputTps: null, lastTotalTps: null,
    };
    const ok = seed(fresh, tp);
    save(fresh);
    return ok ? { inputTps: fresh.lastInputTps, outputTps: fresh.lastOutputTps, totalTps: fresh.lastTotalTps, source: 'transcript' } : null;
  }

  const reset = (bi: number, bo: number, ws: number | null) => {
    state!.windowStartMs = ws; state!.firstOutputDeltaMs = null;
    state!.windowBaseInput = bi; state!.windowBaseOutput = bo; state!.firstDeltaOutput = bo;
  };
  if ((curOut !== null && curOut < state.lastOutputTokens) || (curIn !== null && curIn < state.lastInputTokens)) {
    state.lastInputTokens = curIn ?? state.lastInputTokens;
    state.lastOutputTokens = curOut ?? state.lastOutputTokens;
    reset(state.lastInputTokens, state.lastOutputTokens, st === 'working' ? now : null);
  }
  if (state.windowStartMs !== null && now - state.windowStartMs > MAX_TURN_MS) {
    reset(curIn ?? state.lastInputTokens, curOut ?? state.lastOutputTokens, null);
  }

  const inInc = curIn !== null && curIn > state.lastInputTokens;
  const outInc = curOut !== null && curOut > state.lastOutputTokens;
  let source: 'live' | 'transcript' = 'live';

  if (inInc || outInc) {
    if (st === 'working' && state.windowStartMs === null && inInc && !outInc) {
      reset(state.lastInputTokens, curOut ?? state.lastOutputTokens, now);
      state.lastInputTokens = curIn;
      if (curOut !== null) state.lastOutputTokens = curOut;
    } else {
      let eff = state.windowStartMs;
      if (eff === null) {
        const ps = getLatestPlannerStartMs(tp);
        if (ps !== null && ps >= state.updatedAt - 1000 && now - ps >= MIN_MS && now - ps <= MAX_TURN_MS) eff = ps;
      }
      if (eff !== null) {
        const dt = now - eff;
        if (outInc && curOut !== null) {
          const sdt = state.firstOutputDeltaMs !== null ? now - state.firstOutputDeltaMs : -1;
          if (sdt >= MIN_STREAM_MS && sdt <= MAX_TURN_MS && curOut > state.firstDeltaOutput) {
            state.lastOutputTps = (curOut - state.firstDeltaOutput) / (sdt / 1000);
          } else if (dt >= MIN_MS && dt <= MAX_TURN_MS && curOut > state.windowBaseOutput) {
            state.lastOutputTps = (curOut - state.windowBaseOutput) / (dt / 1000);
          }
          if (state.firstOutputDeltaMs === null && st === 'working') { state.firstOutputDeltaMs = now; state.firstDeltaOutput = curOut; }
        }
        if (dt >= MIN_MS && dt <= MAX_TURN_MS) {
          const dIn = curIn !== null ? Math.max(0, curIn - state.windowBaseInput) : 0;
          const dOut = curOut !== null ? Math.max(0, curOut - state.windowBaseOutput) : 0;
          if (dIn > 0) state.lastInputTps = dIn / (dt / 1000);
          if (dIn + dOut > 0) state.lastTotalTps = (dIn + dOut) / (dt / 1000);
        }
      }
      if (curIn !== null) state.lastInputTokens = curIn;
      if (curOut !== null) state.lastOutputTokens = curOut;
      if (st === 'working') { if (state.windowStartMs === null) state.windowStartMs = eff ?? now; }
      else reset(state.lastInputTokens, state.lastOutputTokens, null);
    }
  } else if (st === 'working' && state.windowStartMs === null) {
    reset(curIn ?? state.lastInputTokens, curOut ?? state.lastOutputTokens, now);
  } else if (st !== 'working') {
    reset(curIn ?? state.lastInputTokens, curOut ?? state.lastOutputTokens, null);
  }

  if (!hasTps(state) && tp && seed(state, tp)) source = 'transcript';
  state.updatedAt = now;
  save(state);
  return hasTps(state) ? { inputTps: state.lastInputTps, outputTps: state.lastOutputTps, totalTps: state.lastTotalTps, source } : null;
}
