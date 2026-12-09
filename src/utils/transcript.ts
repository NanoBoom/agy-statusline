import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { StatusJSON } from '../types/StatusJSON';
import { expandTilde, shortHash, writeAtomicJson } from './config';

export interface TranscriptTokenSpeeds { inputTps: number | null; outputTps: number | null; totalTps: number | null }
export interface GetSessionDurationOptions { now?: number; cacheDir?: string; skipDiskCache?: boolean; baseDirs?: string[] }

const MAX_TURN_MS = 600_000, MIN_TURN_MS = 1000, CLOCK_VER = 1, CLOCK_TTL_MS = 7 * 86_400_000;
const TS_RE = /(?<!\\)"(?:created_at|timestamp)"\s*:\s*(?:"([^"]+)"|(\d+(?:\.\d+)?))/;
const PAREN_EFFORT_RE = /(?:^|\s)\((low|medium|high|xhigh|max)\)\s*$/i;
const DELIM_EFFORT_RE = /(?:^|[-_/: ])(low|medium|high|xhigh|max)$/i;

interface ClockState { version: typeof CLOCK_VER; startedAt: number }
interface TailCache { size: number; mtimeMs: number; speeds?: TranscriptTokenSpeeds | null; plannerMs?: number | null; effort?: string | null }
interface HeadCache { ino: number; birthtimeMs: number; minSize: number; startMs: number | null }

const clockMem = new Map<string, ClockState>();
const tailMem = new Map<string, TailCache>();
const headMem = new Map<string, HeadCache>();

export function clearSessionClockCache(): void { clockMem.clear(); tailMem.clear(); headMem.clear(); }

export function parseTimestampMs(val: unknown): number | null {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val !== 'string') return null;
  const s = val.trim();
  if (!s) return null;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
}

function extractTs(line: string): number | null {
  if (line.charCodeAt(line.length - 1) === 0x7d) {
    try {
      const p = JSON.parse(line) as { created_at?: unknown; timestamp?: unknown };
      const ts = parseTimestampMs(p.created_at ?? p.timestamp);
      if (ts !== null) return ts;
    } catch { /* truncated */ }
  }
  const m = TS_RE.exec(line);
  return m ? (m[1] !== undefined ? parseTimestampMs(m[1]) : m[2] !== undefined ? parseTimestampMs(Number(m[2])) : null) : null;
}

const getStat = (p: string): fs.Stats | null => { try { return fs.statSync(p); } catch { return null; } };
const posNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

function forEachLineReverse(text: string, fn: (line: string) => boolean): void {
  for (let end = text.length; end > 0; ) {
    const nl = text.lastIndexOf('\n', end - 1);
    const line = text.slice(nl + 1, end).trim();
    if (line && fn(line)) return;
    end = nl;
  }
}

function scanTail<K extends 'speeds' | 'plannerMs' | 'effort', T>(
  tp: string | null | undefined,
  field: K,
  maxBytes: number,
  scanChunk: (text: string) => { done: boolean; value: T },
  fallback: T,
): T | null {
  if (!tp) return null;
  const stat0 = getStat(tp);
  if (!stat0) return null;
  const hit = tailMem.get(tp);
  if (hit && hit.size === stat0.size && hit.mtimeMs === stat0.mtimeMs && field in hit) {
    return (hit[field] ?? null) as T | null;
  }
  let fd: number;
  try { fd = fs.openSync(tp, 'r'); } catch { return null; }
  try {
    const st = fs.fstatSync(fd), size = st.size;
    let value: T = fallback;
    if (Number.isFinite(size) && size > 0) {
      const steps = maxBytes <= 8192 ? [maxBytes] : maxBytes <= 65_536 ? [8192, maxBytes] : [8192, 65_536, maxBytes];
      for (let s = 0; s < steps.length; s++) {
        const want = Math.min(size, steps[s]), start = size - want, buf = Buffer.allocUnsafe(want);
        const n = fs.readSync(fd, buf, 0, want, start);
        if (n <= 0) break;
        let text = buf.toString('utf8', 0, n);
        if (start > 0) {
          const nl = text.indexOf('\n');
          if (nl === -1) { if (want >= size || s === steps.length - 1) break; continue; }
          text = text.slice(nl + 1);
        }
        const res = scanChunk(text);
        value = res.value;
        if (res.done || want >= size || s === steps.length - 1) break;
      }
    }
    let entry = tailMem.get(tp);
    if (!entry || entry.size !== size || entry.mtimeMs !== st.mtimeMs) {
      if (tailMem.size >= 32) tailMem.clear();
      entry = { size, mtimeMs: st.mtimeMs };
      tailMem.set(tp, entry);
    }
    (entry as unknown as Record<string, unknown>)[field] = value;
    return value;
  } catch { return null; }
  finally { try { fs.closeSync(fd); } catch { /* ignore */ } }
}

export const getTranscriptTokenSpeeds = (tp: string | null | undefined): TranscriptTokenSpeeds | null =>
  scanTail(tp, 'speeds', 131_072, (text) => {
    let nextGenMs: number | null = null, found: TranscriptTokenSpeeds | null = null;
    forEachLineReverse(text, (line) => {
      if (line.charCodeAt(0) !== 0x7b || line.charCodeAt(line.length - 1) !== 0x7d) return false;
      const hasGen = line.includes('"GENERIC"'), hasPlan = nextGenMs !== null && line.includes('"PLANNER_RESPONSE"');
      if (!hasGen && !hasPlan) {
        if (nextGenMs !== null) {
          try { const o = JSON.parse(line); if (o && typeof o === 'object' && !Array.isArray(o)) nextGenMs = null; } catch { /* skip */ }
        }
        return false;
      }
      let obj: Record<string, unknown>;
      try {
        const p: unknown = JSON.parse(line);
        if (!p || typeof p !== 'object' || Array.isArray(p)) return false;
        obj = p as Record<string, unknown>;
      } catch { return false; }
      if (obj.type === 'GENERIC') { nextGenMs = parseTimestampMs(obj.created_at ?? obj.timestamp); return false; }
      if (obj.type === 'PLANNER_RESPONSE' && nextGenMs !== null) {
        const endMs = nextGenMs; nextGenMs = null;
        if (Array.isArray(obj.tool_calls) && obj.tool_calls.length === 0) return false;
        const startMs = parseTimestampMs(obj.created_at ?? obj.timestamp);
        if (startMs === null) return false;
        const dt = endMs - startMs;
        if (dt < MIN_TURN_MS || dt > MAX_TURN_MS) return false;
        const outTok = posNum(obj.output_tokens), rawIn = posNum(obj.input_tokens);
        const inTok = rawIn !== null ? rawIn + (posNum(obj.cache_read_tokens) ?? 0) : null;
        const sec = dt / 1000;
        const outputTps = outTok !== null && outTok > 0 ? outTok / sec : null;
        const inputTps = inTok !== null && inTok > 0 ? inTok / sec : null;
        const tot = (inTok ?? 0) + (outTok ?? 0);
        const totalTps = (inTok !== null || outTok !== null) && tot > 0 ? tot / sec : null;
        if (outputTps !== null || inputTps !== null || totalTps !== null) { found = { inputTps, outputTps, totalTps }; return true; }
      } else nextGenMs = null;
      return false;
    });
    return { done: found !== null, value: found };
  }, null);

export const getLatestPlannerStartMs = (tp: string | null | undefined): number | null =>
  scanTail(tp, 'plannerMs', 65_536, (text) => {
    let found: number | null = null;
    forEachLineReverse(text, (line) => {
      if (!line.includes('"PLANNER_RESPONSE"')) return false;
      try {
        const o = JSON.parse(line) as Record<string, unknown>;
        if (o?.type === 'PLANNER_RESPONSE') {
          const ts = parseTimestampMs(o.created_at ?? o.timestamp);
          if (ts !== null) { found = ts; return true; }
        }
      } catch { /* skip */ }
      return false;
    });
    return { done: found !== null, value: found };
  }, null);

export function extractEffortFromModelName(name: string | null | undefined): string | null {
  if (typeof name !== 'string') return null;
  const s = name.trim();
  if (!s) return null;
  const m = PAREN_EFFORT_RE.exec(s) ?? DELIM_EFFORT_RE.exec(s);
  return m?.[1] ? m[1].toLowerCase() : null;
}

export const getLatestTranscriptEffort = (tp: string | null | undefined): string | null =>
  scanTail(tp, 'effort', 262_144, (text) => {
    let decided = false, found: string | null = null;
    forEachLineReverse(text, (line) => {
      if (!line.includes('"PLANNER_RESPONSE"')) return false;
      try {
        const e = JSON.parse(line) as Record<string, unknown>;
        if (!e || e.type !== 'PLANNER_RESPONSE') return false;
        if (typeof e.effort === 'string' && e.effort.trim()) { decided = true; found = e.effort.trim(); return true; }
        if (typeof e.model === 'string' && e.model.trim()) { decided = true; found = extractEffortFromModelName(e.model); return true; }
        if (e.model && typeof e.model === 'object' && !Array.isArray(e.model)) {
          const m = e.model as { effort?: unknown; display_name?: unknown; id?: unknown };
          if (typeof m.effort === 'string' && m.effort.trim()) { decided = true; found = m.effort.trim(); return true; }
          const dn = typeof m.display_name === 'string' ? m.display_name.trim() : '';
          const id = typeof m.id === 'string' ? m.id.trim() : '';
          if (dn || id) { decided = true; found = extractEffortFromModelName(dn) ?? extractEffortFromModelName(id); return true; }
        }
      } catch { /* skip */ }
      return false;
    });
    return { done: decided, value: found };
  }, null);

export function resolveThinkingEffort(data: StatusJSON | undefined, baseDirs?: string[]): string | null {
  if (!data) return null;
  const m = data.model;
  if (typeof m === 'object' && m !== null) {
    if (typeof m.effort === 'string' && m.effort.trim()) return m.effort.trim();
    const n = extractEffortFromModelName(m.display_name) ?? extractEffortFromModelName(m.id);
    if (n) return n;
  } else if (typeof m === 'string') {
    const n = extractEffortFromModelName(m);
    if (n) return n;
  }
  return getLatestTranscriptEffort(resolveTranscriptPath(data, baseDirs));
}

const isSafeId = (id: string) => id.length > 0 && id !== '.' && id !== '..' && !/[\\/\0]/.test(id);

function resolveTranscriptWithStat(data: StatusJSON | undefined, baseDirsOverride?: string[]): { path: string; stat: fs.Stats } | null {
  if (!data) return null;
  const seen = new Set<string>(), candidates: string[] = [];
  const add = (p: string) => { const s = p.trim(); if (s && !seen.has(s)) { seen.add(s); candidates.push(s); } };
  const addVariants = (rawPath: string) => {
    add(rawPath);
    const base = path.basename(rawPath), dir = path.dirname(rawPath);
    if (base === 'transcript.jsonl' || base === 'transcript_full.jsonl') {
      add(path.join(dir, '.system_generated', 'logs', base));
      add(path.join(dir, '.system_generated', 'logs', 'transcript.jsonl'));
      add(path.join(dir, 'transcript_full.jsonl'));
      add(path.join(dir, '.system_generated', 'logs', 'transcript_full.jsonl'));
    } else if (!rawPath.endsWith('.jsonl')) {
      add(path.join(rawPath, '.system_generated', 'logs', 'transcript.jsonl'));
      add(path.join(rawPath, 'transcript.jsonl'));
    }
  };

  const rawTp = typeof data.transcript_path === 'string' ? data.transcript_path.trim() : '';
  if (rawTp) {
    const exp = expandTilde(rawTp);
    addVariants(exp);
    if (/([/\\]\.gemini[/\\])antigravity([/\\])/.test(exp)) addVariants(exp.replace(/([/\\]\.gemini[/\\])antigravity([/\\])/, '$1antigravity-cli$2'));
    else if (/([/\\]\.gemini[/\\])antigravity-cli([/\\])/.test(exp)) addVariants(exp.replace(/([/\\]\.gemini[/\\])antigravity-cli([/\\])/, '$1antigravity$2'));
  }

  const ids = [...new Set([data.conversation_id, data.session_id].filter((x): x is string => typeof x === 'string').map((s) => s.trim()).filter(isSafeId))];
  if (ids.length > 0) {
    const rawDirs = baseDirsOverride ?? [
      ...(process.env.AGY_STATUSLINE_SETTINGS ? [path.dirname(path.resolve(process.env.AGY_STATUSLINE_SETTINGS))] : []),
      path.join(os.homedir(), '.gemini', 'antigravity-cli'),
      path.join(os.homedir(), '.gemini', 'antigravity'),
    ];
    const dirs = [...new Set(rawDirs.map((d) => expandTilde(d.trim())).filter(Boolean))];
    for (const id of ids) {
      for (const bd of dirs) {
        add(path.join(bd, 'brain', id, '.system_generated', 'logs', 'transcript.jsonl'));
        add(path.join(bd, 'brain', id, '.system_generated', 'logs', 'transcript_full.jsonl'));
        add(path.join(bd, 'brain', id, 'transcript.jsonl'));
      }
    }
  }
  for (let i = 0; i < candidates.length; i++) {
    const st = getStat(candidates[i]);
    if (st?.isFile()) return { path: candidates[i], stat: st };
  }
  return null;
}

export const resolveTranscriptPath = (data: StatusJSON | undefined, baseDirs?: string[]): string | null =>
  resolveTranscriptWithStat(data, baseDirs)?.path ?? null;

function isValidClock(raw: unknown, now: number): raw is ClockState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const s = raw as Partial<ClockState>;
  return s.version === CLOCK_VER && typeof s.startedAt === 'number' && Number.isFinite(s.startedAt) &&
    now - s.startedAt <= CLOCK_TTL_MS && s.startedAt <= now + 5000;
}

function cachedSessionStart(key: string, now: number, opts?: GetSessionDurationOptions): number {
  const dir = opts?.cacheDir ?? (process.env.AGY_STATUSLINE_CACHE_DIR
    ? path.join(process.env.AGY_STATUSLINE_CACHE_DIR, 'session-clock')
    : path.join(os.homedir(), '.cache', 'agy-statusline', 'session-clock'));
  const memKey = `${dir}\0${key}`;
  const mem = clockMem.get(memKey);
  if (mem && isValidClock(mem, now)) return mem.startedAt;
  const file = opts?.skipDiskCache ? null : path.join(dir, `session-${shortHash(key)}.json`);
  if (file) {
    try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); if (isValidClock(d, now)) { clockMem.set(memKey, d); return d.startedAt; } } catch { /* miss */ }
  }
  const fresh: ClockState = { version: CLOCK_VER, startedAt: now };
  clockMem.set(memKey, fresh);
  if (file) { try { writeAtomicJson(file, fresh, false); } catch { /* ignore */ } }
  return fresh.startedAt;
}

export function getSessionDurationMs(data: StatusJSON | undefined, opts?: GetSessionDurationOptions): number | null {
  if (!data) return null;
  const now = opts?.now ?? Date.now();
  const rep = data.cost?.total_duration_ms;
  if (typeof rep === 'number' && Number.isFinite(rep) && rep > 0) return rep;

  const resolved = resolveTranscriptWithStat(data, opts?.baseDirs);
  if (resolved) {
    const { path: tp, stat } = resolved;
    const cached = headMem.get(tp);
    let startMs: number | null;
    if (cached && cached.ino === stat.ino && cached.birthtimeMs === stat.birthtimeMs && stat.size >= cached.minSize) {
      startMs = cached.startMs;
    } else {
      startMs = null;
      try {
        const fd = fs.openSync(tp, 'r');
        try {
          const want = Math.min(8192, Math.max(0, stat.size));
          if (want > 0) {
            const buf = Buffer.allocUnsafe(want), n = fs.readSync(fd, buf, 0, want, 0);
            if (n > 0) {
              const raw = buf.toString('utf8', 0, n), nl = raw.indexOf('\n');
              const first = (nl === -1 ? raw : raw.slice(0, nl)).trim();
              if (first) startMs = extractTs(first);
            }
          }
        } finally { fs.closeSync(fd); }
      } catch { /* fallback */ }
      if (headMem.size >= 32) headMem.clear();
      headMem.set(tp, { ino: stat.ino, birthtimeMs: stat.birthtimeMs, minSize: stat.size > 0 ? 1 : 0, startMs });
    }
    if (startMs !== null) return Math.max(0, now - startMs);
    const birth = stat.birthtimeMs > 0 ? stat.birthtimeMs : stat.ctimeMs;
    if (Number.isFinite(birth) && birth > 0) return Math.max(0, now - birth);
  }
  if (typeof rep === 'number' && Number.isFinite(rep) && rep === 0) return 0;
  const key = (typeof data.conversation_id === 'string' && data.conversation_id.trim()) ||
    (typeof data.session_id === 'string' && data.session_id.trim()) || null;
  return key ? Math.max(0, now - cachedSessionStart(key, now, opts)) : null;
}

export function formatDurationMs(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : m > 0 ? `${m}m ${s % 60}s` : `${s}s`;
}
