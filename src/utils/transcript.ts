import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { StatusJSON } from '../types/StatusJSON';
import { expandTilde, shortHash, writeAtomicJson } from './config';

export interface TranscriptTokenSpeeds { inputTps: number | null; outputTps: number | null; totalTps: number | null }
export interface GetSessionDurationOptions { now?: number; cacheDir?: string; skipDiskCache?: boolean; baseDirs?: string[] }

const MAX_TURN_MS = 600_000, MIN_TURN_MS = 1000, CLOCK_VER = 3, CLOCK_TTL_MS = 7 * 86_400_000;
const MAX_ACTIVE_GAP_MS = 600_000, MAX_SUBAGENT_FALLBACK_GAP_MS = 1_800_000, MAX_TRANSCRIPT_SCAN_BYTES = 8 * 1024 * 1024;
const MAX_SUBAGENT_DEPTH = 3, MAX_SUBAGENT_FILES = 64;
const ACTIVE_AGENT_STATES = new Set(['working', 'thinking', 'tool_use', 'tool']);
const ACTIVE_SUBAGENT_STATES = new Set(['running', 'working', 'thinking', 'tool_use', 'tool', 'in_progress']);
const PAREN_EFFORT_RE = /(?:^|\s)\((low|medium|high|xhigh|max)\)\s*$/i;
const DELIM_EFFORT_RE = /(?:^|[-_/: ])(low|medium|high|xhigh|max)$/i;
const SUBAGENT_ID_RE = /"conversationId"\s*:\s*"([^"]+)"/;
const SUBAGENT_LOG_URI_RE = /"logAbsoluteUri"\s*:\s*"([^"]+)"/;
const MSG_SENDER_RE = /\bsender=([^\s\]]+)/;

type TimeInterval = [number, number];
interface SubagentRef { id: string; logUri: string | null }
interface SubagentSpan { id: string; start: number; end: number }
interface ClockState { version: typeof CLOCK_VER; accumulatedMs: number; lastActiveAt: number | null; updatedAt: number }
interface TailCache { size: number; mtimeMs: number; speeds?: TranscriptTokenSpeeds | null; plannerMs?: number | null; effort?: string | null }
interface TranscriptActiveCache {
  size: number;
  mtimeMs: number;
  valid: boolean;
  intervals: TimeInterval[];
  subagents: SubagentRef[];
  fallbackSpans: SubagentSpan[];
  lastType: string | null;
  lastTs: number | null;
}

const clockMem = new Map<string, ClockState>();
const tailMem = new Map<string, TailCache>();
const activeMem = new Map<string, TranscriptActiveCache>();

export function clearSessionClockCache(): void { clockMem.clear(); tailMem.clear(); activeMem.clear(); }

export function hasActiveSubagent(data: StatusJSON | undefined): boolean {
  if (!data || !Array.isArray(data.subagents)) return false;
  for (let i = 0; i < data.subagents.length; i++) {
    const raw = data.subagents[i]?.status;
    if (typeof raw === 'string' && ACTIVE_SUBAGENT_STATES.has(raw.trim().toLowerCase())) return true;
  }
  return false;
}

export function isAgentActive(data: StatusJSON | undefined): boolean {
  if (!data || data.tool_confirmation_pending === true) return false;
  const st = typeof data.agent_state === 'string' ? data.agent_state.trim().toLowerCase() : '';
  return ACTIVE_AGENT_STATES.has(st) || hasActiveSubagent(data);
}

export function parseTimestampMs(val: unknown): number | null {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val !== 'string') return null;
  const s = val.trim();
  if (!s) return null;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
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

function unquoteToolArg(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  let s = val.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(s);
      if (typeof parsed === 'string') s = parsed.trim();
    } catch {
      s = s.slice(1, -1).trim();
    }
  }
  return s || null;
}

function parseStringListArg(val: unknown): string[] {
  if (Array.isArray(val)) {
    return val.map(unquoteToolArg).filter((s): s is string => s !== null);
  }
  if (typeof val === 'string') {
    const s = val.trim();
    if (s.startsWith('[')) {
      try {
        const parsed: unknown = JSON.parse(s);
        if (Array.isArray(parsed)) return parsed.map(unquoteToolArg).filter((x): x is string => x !== null);
      } catch { /* ignore */ }
    }
    const single = unquoteToolArg(s);
    return single ? [single] : [];
  }
  return [];
}

function scanTranscriptActive(tp: string, stat: fs.Stats): TranscriptActiveCache {
  const empty: TranscriptActiveCache = {
    size: stat.size, mtimeMs: stat.mtimeMs, valid: false, intervals: [], subagents: [], fallbackSpans: [], lastType: null, lastTs: null,
  };
  if (!Number.isFinite(stat.size) || stat.size <= 0) return empty;
  let text: string;
  try {
    if (stat.size <= MAX_TRANSCRIPT_SCAN_BYTES) {
      text = fs.readFileSync(tp, 'utf8');
    } else {
      const fd = fs.openSync(tp, 'r');
      try {
        const start = stat.size - MAX_TRANSCRIPT_SCAN_BYTES;
        const buf = Buffer.allocUnsafe(MAX_TRANSCRIPT_SCAN_BYTES);
        const n = fs.readSync(fd, buf, 0, MAX_TRANSCRIPT_SCAN_BYTES, start);
        if (n <= 0) return empty;
        text = buf.toString('utf8', 0, n);
        const nl = text.indexOf('\n');
        if (nl === -1) return empty;
        text = text.slice(nl + 1);
      } finally { fs.closeSync(fd); }
    }
  } catch { return empty; }

  const intervals: TimeInterval[] = [];
  const subagentMap = new Map<string, SubagentRef>();
  const activeSubagents = new Map<string, number>();
  const fallbackSpans: SubagentSpan[] = [];
  let validCount = 0;
  let turnStart: number | null = null, turnEnd: number | null = null, turnEnded = false;
  let lastType: string | null = null, lastTs: number | null = null;
  const flush = () => { if (turnStart !== null && turnEnd !== null && turnEnd > turnStart) intervals.push([turnStart, turnEnd]); };
  const closeSubagent = (id: string, endTs: number) => {
    const st = activeSubagents.get(id);
    if (st === undefined) return;
    activeSubagents.delete(id);
    if (endTs > st) fallbackSpans.push({ id, start: st, end: endTs });
  };

  for (let start = 0; start < text.length; ) {
    let end = text.indexOf('\n', start);
    if (end === -1) end = text.length;
    const line = text.slice(start, end).trim();
    start = end + 1;
    if (!line || line.charCodeAt(0) !== 0x7b || line.charCodeAt(line.length - 1) !== 0x7d) continue;
    let obj: Record<string, unknown>;
    try {
      const p: unknown = JSON.parse(line);
      if (!p || typeof p !== 'object' || Array.isArray(p)) continue;
      obj = p as Record<string, unknown>;
    } catch { continue; }
    const ts = parseTimestampMs(obj.created_at ?? obj.timestamp);
    if (ts === null) continue;
    validCount++;
    const type = typeof obj.type === 'string' ? obj.type : null;
    const toolCalls = Array.isArray(obj.tool_calls) ? obj.tool_calls : null;
    const hasToolCalls = Boolean(toolCalls && toolCalls.length > 0);
    lastType = type;
    lastTs = ts;

    const startsNewTurn = type === 'USER_INPUT' || (turnEnded && (type === 'SYSTEM_MESSAGE' || type === 'CHECKPOINT'));
    if (startsNewTurn) {
      flush();
      turnStart = ts;
      turnEnd = ts;
      turnEnded = false;
    } else {
      if (turnStart === null || turnEnd === null) {
        turnStart = ts;
        turnEnd = ts;
      } else if (ts - turnEnd > MAX_ACTIVE_GAP_MS) {
        flush();
        turnStart = ts;
        turnEnd = ts;
      } else {
        if (ts < turnStart && turnEnd - ts <= MAX_ACTIVE_GAP_MS) turnStart = ts;
        if (ts > turnEnd) turnEnd = ts;
      }
      turnEnded = (type === 'PLANNER_RESPONSE' && !hasToolCalls) || type === 'ERROR_MESSAGE';
    }

    const content = typeof obj.content === 'string' ? obj.content : null;
    if (type === 'GENERIC' && content && content.includes('Created the following subagent:')) {
      const idMatch = SUBAGENT_ID_RE.exec(content);
      const sid = idMatch?.[1]?.trim() ?? '';
      if (sid && isSafeId(sid)) {
        const uriMatch = SUBAGENT_LOG_URI_RE.exec(content);
        const logUri = uriMatch?.[1]?.trim() ?? null;
        if (!subagentMap.has(sid)) subagentMap.set(sid, { id: sid, logUri });
        else if (logUri && !subagentMap.get(sid)!.logUri) subagentMap.get(sid)!.logUri = logUri;
        activeSubagents.set(sid, ts);
      }
    } else if (type === 'SYSTEM_MESSAGE' && content && content.includes('sender=')) {
      const sm = MSG_SENDER_RE.exec(content);
      if (sm?.[1]) closeSubagent(sm[1], ts);
    } else if (type === 'PLANNER_RESPONSE' && toolCalls) {
      for (let i = 0; i < toolCalls.length; i++) {
        const call = toolCalls[i] as { name?: unknown; args?: Record<string, unknown> } | null;
        if (!call || typeof call !== 'object') continue;
        if (call.name === 'send_message' && call.args && typeof call.args === 'object') {
          const rec = unquoteToolArg(call.args.Recipient ?? call.args.recipient);
          if (rec && subagentMap.has(rec) && !activeSubagents.has(rec)) activeSubagents.set(rec, ts);
        } else if (call.name === 'manage_subagents' && call.args && typeof call.args === 'object') {
          const action = unquoteToolArg(call.args.Action ?? call.args.action)?.toLowerCase();
          if (action === 'kill_all') {
            for (const sid of [...activeSubagents.keys()]) closeSubagent(sid, ts);
          } else if (action === 'kill') {
            for (const sid of parseStringListArg(call.args.ConversationIds ?? call.args.conversationIds)) closeSubagent(sid, ts);
          }
        }
      }
    }
  }
  flush();
  return {
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    valid: validCount > 0,
    intervals,
    subagents: [...subagentMap.values()],
    fallbackSpans,
    lastType,
    lastTs,
  };
}

function inferBrainDir(transcriptPath: string): string | null {
  const dir = path.dirname(transcriptPath);
  if (path.basename(dir) === 'logs' && path.basename(path.dirname(dir)) === '.system_generated') {
    const convDir = path.dirname(path.dirname(dir));
    const brainDir = path.dirname(convDir);
    if (path.basename(brainDir) === 'brain') return brainDir;
  }
  const maybeBrain = path.dirname(dir);
  return path.basename(maybeBrain) === 'brain' ? maybeBrain : null;
}

function resolveSubagentTranscript(parentPath: string, ref: SubagentRef): { path: string; stat: fs.Stats } | null {
  const seen = new Set<string>(), candidates: string[] = [];
  const add = (p: string) => { const s = p.trim(); if (s && !seen.has(s)) { seen.add(s); candidates.push(s); } };
  const brainDir = inferBrainDir(parentPath);
  if (brainDir) {
    add(path.join(brainDir, ref.id, '.system_generated', 'logs', 'transcript.jsonl'));
    add(path.join(brainDir, ref.id, '.system_generated', 'logs', 'transcript_full.jsonl'));
    add(path.join(brainDir, ref.id, 'transcript.jsonl'));
  }
  if (ref.logUri && ref.logUri.startsWith('file://')) {
    try {
      const p = fileURLToPath(ref.logUri);
      const base = path.basename(p);
      if (base === 'transcript.jsonl' || base === 'transcript_full.jsonl') add(p);
    } catch { /* ignore invalid URI */ }
  }
  for (let i = 0; i < candidates.length; i++) {
    const st = getStat(candidates[i]);
    if (st?.isFile()) return { path: candidates[i], stat: st };
  }
  return null;
}

function getCachedTranscriptActive(tp: string, stat: fs.Stats): TranscriptActiveCache {
  let entry = activeMem.get(tp);
  if (!entry || entry.size !== stat.size || entry.mtimeMs !== stat.mtimeMs) {
    entry = scanTranscriptActive(tp, stat);
    if (activeMem.size >= 128) activeMem.clear();
    activeMem.set(tp, entry);
  }
  return entry;
}

function collectTranscriptIntervals(
  tp: string,
  stat: fs.Stats,
  now: number,
  visited: Set<string>,
  depth: number,
  budget: { remaining: number },
): TimeInterval[] | null {
  const key = path.resolve(tp);
  if (visited.has(key) || depth > MAX_SUBAGENT_DEPTH || budget.remaining <= 0) return null;
  visited.add(key);
  budget.remaining--;

  const entry = getCachedTranscriptActive(tp, stat);
  if (!entry.valid) return null;

  const out: TimeInterval[] = entry.intervals.slice();
  if (
    entry.lastType === 'PLANNER_RESPONSE' &&
    entry.lastTs !== null &&
    stat.mtimeMs > entry.lastTs &&
    stat.mtimeMs <= now + 5000 &&
    stat.mtimeMs - entry.lastTs <= MAX_ACTIVE_GAP_MS
  ) {
    out.push([entry.lastTs, stat.mtimeMs]);
  }

  for (let i = 0; i < entry.subagents.length; i++) {
    const ref = entry.subagents[i];
    const child = depth < MAX_SUBAGENT_DEPTH && budget.remaining > 0 ? resolveSubagentTranscript(tp, ref) : null;
    const childIntervals = child ? collectTranscriptIntervals(child.path, child.stat, now, visited, depth + 1, budget) : null;
    if (childIntervals !== null) {
      for (let j = 0; j < childIntervals.length; j++) out.push(childIntervals[j]);
    } else {
      for (let j = 0; j < entry.fallbackSpans.length; j++) {
        const sp = entry.fallbackSpans[j];
        if (sp.id === ref.id && sp.end > sp.start && sp.end - sp.start <= MAX_SUBAGENT_FALLBACK_GAP_MS) {
          out.push([sp.start, sp.end]);
        }
      }
    }
  }
  return out;
}

function mergeIntervalsDurationMs(intervals: TimeInterval[]): number {
  if (intervals.length === 0) return 0;
  if (intervals.length === 1) return Math.max(0, intervals[0][1] - intervals[0][0]);
  intervals.sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
  let total = 0;
  let curStart = intervals[0][0], curEnd = intervals[0][1];
  for (let i = 1; i < intervals.length; i++) {
    const [s, e] = intervals[i];
    if (s <= curEnd) {
      if (e > curEnd) curEnd = e;
    } else {
      total += curEnd - curStart;
      curStart = s;
      curEnd = e;
    }
  }
  return total + (curEnd - curStart);
}

function computeTranscriptActiveDuration(tp: string, stat: fs.Stats, now: number): number | null {
  const intervals = collectTranscriptIntervals(tp, stat, now, new Set(), 0, { remaining: MAX_SUBAGENT_FILES });
  return intervals === null ? null : mergeIntervalsDurationMs(intervals);
}

export function getTranscriptActiveDurationMs(tp: string | null | undefined, now = Date.now()): number | null {
  if (!tp) return null;
  const stat = getStat(tp);
  if (!stat?.isFile()) return null;
  return computeTranscriptActiveDuration(tp, stat, now);
}

function isValidClock(raw: unknown, now: number): raw is ClockState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const s = raw as Partial<ClockState>;
  return (
    s.version === CLOCK_VER &&
    typeof s.accumulatedMs === 'number' && Number.isFinite(s.accumulatedMs) && s.accumulatedMs >= 0 &&
    (s.lastActiveAt === null || (typeof s.lastActiveAt === 'number' && Number.isFinite(s.lastActiveAt) && s.lastActiveAt <= now + 5000)) &&
    typeof s.updatedAt === 'number' && Number.isFinite(s.updatedAt) &&
    now - s.updatedAt <= CLOCK_TTL_MS && s.updatedAt <= now + 5000
  );
}

export function getSessionDurationMs(data: StatusJSON | undefined, opts?: GetSessionDurationOptions): number | null {
  if (!data) return null;
  const now = opts?.now ?? Date.now();
  const repApi = data.cost?.total_api_duration_ms;
  if (typeof repApi === 'number' && Number.isFinite(repApi) && repApi > 0) return repApi;
  const rep = data.cost?.total_duration_ms;
  if (typeof rep === 'number' && Number.isFinite(rep) && rep > 0) return rep;

  const resolved = resolveTranscriptWithStat(data, opts?.baseDirs);
  const sessionKey = (typeof data.conversation_id === 'string' && data.conversation_id.trim()) ||
    (typeof data.session_id === 'string' && data.session_id.trim()) || null;
  const active = isAgentActive(data);

  if (!sessionKey) {
    if (resolved) {
      const fromTranscript = computeTranscriptActiveDuration(resolved.path, resolved.stat, now);
      if (fromTranscript !== null) return fromTranscript;
    }
    return typeof rep === 'number' && Number.isFinite(rep) && rep === 0 ? 0 : null;
  }

  const dir = opts?.cacheDir ?? (process.env.AGY_STATUSLINE_CACHE_DIR
    ? path.join(process.env.AGY_STATUSLINE_CACHE_DIR, 'session-clock')
    : path.join(os.homedir(), '.cache', 'agy-statusline', 'session-clock'));
  const memKey = `${dir}\0${sessionKey}`;
  const file = opts?.skipDiskCache ? null : path.join(dir, `session-${shortHash(sessionKey)}.json`);

  let state: ClockState | null = null;
  const mem = clockMem.get(memKey);
  if (mem && isValidClock(mem, now)) state = { ...mem };
  else if (file) {
    try {
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (isValidClock(d, now)) state = d;
    } catch { /* miss */ }
  }

  const save = (s: ClockState) => {
    if (clockMem.size >= 64) clockMem.clear();
    clockMem.set(memKey, { ...s });
    if (file) { try { writeAtomicJson(file, s, false); } catch { /* ignore */ } }
  };

  if (!state) {
    const seedMs = resolved ? (computeTranscriptActiveDuration(resolved.path, resolved.stat, now) ?? 0) : 0;
    const fresh: ClockState = {
      version: CLOCK_VER,
      accumulatedMs: seedMs,
      lastActiveAt: active ? now : null,
      updatedAt: now,
    };
    save(fresh);
    return fresh.accumulatedMs;
  }

  let dirty = false;
  if (state.lastActiveAt !== null) {
    const dt = now - state.lastActiveAt;
    if (dt > 0 && dt <= MAX_ACTIVE_GAP_MS) {
      state.accumulatedMs += dt;
      dirty = true;
    } else if (dt > MAX_ACTIVE_GAP_MS && resolved) {
      const mt = resolved.stat.mtimeMs;
      if (mt > state.lastActiveAt && mt <= now + 5000 && mt - state.lastActiveAt <= MAX_ACTIVE_GAP_MS) {
        state.accumulatedMs += mt - state.lastActiveAt;
        dirty = true;
      }
    }
    const nextActiveAt = active ? now : null;
    if (state.lastActiveAt !== nextActiveAt) {
      state.lastActiveAt = nextActiveAt;
      dirty = true;
    }
  } else if (active) {
    state.lastActiveAt = now;
    dirty = true;
  }

  if (dirty || now - state.updatedAt >= 3_600_000) {
    state.updatedAt = now;
    save(state);
  } else if (!mem) {
    if (clockMem.size >= 64) clockMem.clear();
    clockMem.set(memKey, { ...state });
  }
  return state.accumulatedMs;
}

export function formatDurationMs(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : m > 0 ? `${m}m ${s % 60}s` : `${s}s`;
}
