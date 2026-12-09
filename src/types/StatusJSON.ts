export interface QuotaBucket {
  remaining_fraction?: number | null; remaining_amount?: number | null;
  reset_time?: string | null; reset_in_seconds?: number | null; disabled?: boolean | null;
  [key: string]: unknown;
}
export interface SubagentInfo { name?: string | null; role?: string | null; status?: string | null; [key: string]: unknown }
export interface CurrentUsage {
  input_tokens?: number | null; output_tokens?: number | null;
  cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null;
  [key: string]: unknown;
}
export interface ContextWindow {
  total_input_tokens?: number | null; total_output_tokens?: number | null;
  context_window_size?: number | null; used_percentage?: number | null;
  remaining_percentage?: number | null; current_usage?: CurrentUsage | null;
  [key: string]: unknown;
}
export type ModelInfo = string | { id?: string | null; display_name?: string | null; effort?: string | null; [key: string]: unknown };
export interface CostInfo {
  total_usd?: number | null; total_cost_usd?: number | null; subagent_usd?: number | null;
  estimated?: boolean | null; total_duration_ms?: number | null; total_api_duration_ms?: number | null;
  [key: string]: unknown;
}
export interface StatusJSON {
  cwd?: string | null; session_id?: string | null; conversation_id?: string | null;
  conversation_title?: string | null; transcript_path?: string | null; model?: ModelInfo | null;
  workspace?: { current_dir?: string | null; project_dir?: string | null; [key: string]: unknown } | null;
  version?: string | null; context_window?: ContextWindow | null; exceeds_200k_tokens?: boolean | null;
  agent?: { name?: string | null; [key: string]: unknown } | null; product?: string | null;
  quota?: Record<string, QuotaBucket | null | undefined> | null; agent_state?: string | null;
  vcs?: { type?: string | null; branch?: string | null; dirty?: boolean | null; [key: string]: unknown } | null;
  cycle_mode?: string | null; sandbox?: { enabled?: boolean | null; [key: string]: unknown } | null;
  subagents?: SubagentInfo[] | null; artifact_count?: number | null; plan_tier?: string | null;
  email?: string | null; pending_input_count?: number | null; tool_confirmation_pending?: boolean | null;
  task_count?: number | null; terminal_width?: number | null;
  vim?: { mode?: string | null; [key: string]: unknown } | null; cost?: CostInfo | null;
  [key: string]: unknown;
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const tStr = (v: unknown): string | null | undefined => (v === null || typeof v === 'string' ? v : undefined);
const tBool = (v: unknown): boolean | null | undefined => (v === null || typeof v === 'boolean' ? v : undefined);

function tNum(v: unknown): number | null | undefined {
  if (v === null) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string') {
    const s = v.trim();
    if (!s) return undefined;
    const n = Number(s);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function normQuota(q: unknown): Record<string, QuotaBucket | null | undefined> | null | undefined {
  if (q === null) return null;
  if (!isObj(q)) return undefined;
  const out: Record<string, QuotaBucket | null | undefined> = {};
  for (const k in q) {
    const b = q[k];
    if (b === null || b === undefined) { out[k] = b; continue; }
    if (!isObj(b)) { out[k] = undefined; continue; }
    const nb: QuotaBucket = {};
    for (const bk in b) {
      const bv = b[bk];
      nb[bk] = bk === 'remaining_fraction' || bk === 'remaining_amount' || bk === 'reset_in_seconds' ? tNum(bv) :
        bk === 'reset_time' ? tStr(bv) : bk === 'disabled' ? tBool(bv) : bv;
    }
    out[k] = nb;
  }
  return out;
}

function normCw(cw: unknown): ContextWindow | null | undefined {
  if (cw === null) return null;
  if (!isObj(cw)) return undefined;
  const out: ContextWindow = {};
  for (const k in cw) {
    const v = cw[k];
    if (k === 'current_usage') {
      if (v === null) out.current_usage = null;
      else if (isObj(v)) {
        const cu: CurrentUsage = {};
        for (const ck in v) cu[ck] = ck === 'input_tokens' || ck === 'output_tokens' || ck === 'cache_creation_input_tokens' || ck === 'cache_read_input_tokens' ? tNum(v[ck]) : v[ck];
        out.current_usage = cu;
      } else out.current_usage = undefined;
    } else if (k === 'total_input_tokens' || k === 'total_output_tokens' || k === 'context_window_size' || k === 'used_percentage' || k === 'remaining_percentage') {
      out[k] = tNum(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function parseStatusJSON(raw: unknown): StatusJSON | null {
  if (!isObj(raw)) return null;
  const out: StatusJSON = {};
  for (const k in raw) {
    const v = raw[k];
    switch (k) {
      case 'cwd': case 'session_id': case 'conversation_id': case 'conversation_title':
      case 'transcript_path': case 'version': case 'product': case 'agent_state':
      case 'cycle_mode': case 'plan_tier': case 'email':
        out[k] = tStr(v); break;
      case 'artifact_count': case 'pending_input_count': case 'task_count': case 'terminal_width':
        out[k] = tNum(v); break;
      case 'exceeds_200k_tokens': case 'tool_confirmation_pending':
        out[k] = tBool(v); break;
      case 'model':
        out.model = v === null || typeof v === 'string' ? v : isObj(v) ? { ...v, id: tStr(v.id), display_name: tStr(v.display_name), effort: tStr(v.effort) } : undefined; break;
      case 'workspace':
        out.workspace = v === null ? null : isObj(v) ? { ...v, current_dir: tStr(v.current_dir), project_dir: tStr(v.project_dir) } : undefined; break;
      case 'context_window':
        out.context_window = normCw(v); break;
      case 'agent':
        out.agent = v === null ? null : isObj(v) ? { ...v, name: tStr(v.name) } : undefined; break;
      case 'quota':
        out.quota = normQuota(v); break;
      case 'vcs':
        out.vcs = v === null ? null : isObj(v) ? { ...v, type: tStr(v.type), branch: tStr(v.branch), dirty: tBool(v.dirty) } : undefined; break;
      case 'sandbox':
        out.sandbox = v === null ? null : isObj(v) ? { ...v, enabled: tBool(v.enabled) } : undefined; break;
      case 'vim':
        out.vim = v === null ? null : isObj(v) ? { ...v, mode: tStr(v.mode) } : undefined; break;
      case 'subagents':
        if (v === null) out.subagents = null;
        else if (Array.isArray(v)) {
          const list: SubagentInfo[] = new Array(v.length);
          let ok = true;
          for (let i = 0; i < v.length; i++) {
            const el = v[i];
            if (!isObj(el)) { ok = false; break; }
            list[i] = { ...el, name: tStr(el.name), role: tStr(el.role), status: tStr(el.status) };
          }
          out.subagents = ok ? list : undefined;
        } else out.subagents = undefined;
        break;
      case 'cost':
        out.cost = v === null ? null : isObj(v) ? {
          ...v, total_usd: tNum(v.total_usd), total_cost_usd: tNum(v.total_cost_usd),
          subagent_usd: tNum(v.subagent_usd), estimated: tBool(v.estimated),
          total_duration_ms: tNum(v.total_duration_ms), total_api_duration_ms: tNum(v.total_api_duration_ms),
        } : undefined;
        break;
      default:
        out[k] = v;
    }
  }
  return out;
}

export const StatusJSONSchema = {
  parse(raw: unknown): StatusJSON {
    const parsed = parseStatusJSON(raw);
    if (!parsed) throw new Error('Expected JSON object for StatusJSON.');
    return parsed;
  },
  safeParse(raw: unknown): { success: true; data: StatusJSON } | { success: false; error: Error } {
    const data = parseStatusJSON(raw);
    return data ? { success: true, data } : { success: false, error: new Error('Expected JSON object for StatusJSON.') };
  },
};
