import { z } from 'zod';

const CoercedNumberSchema = z.preprocess((value) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (trimmed.length === 0) return value;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : value;
}, z.number().finite());

function tolerant<T extends z.ZodType>(schema: T) {
  return schema.nullable().optional().catch(undefined);
}

export const QuotaBucketSchema = z.looseObject({
  remaining_fraction: tolerant(CoercedNumberSchema),
  remaining_amount: tolerant(CoercedNumberSchema),
  reset_time: tolerant(z.string()),
  reset_in_seconds: tolerant(CoercedNumberSchema),
  disabled: tolerant(z.boolean()),
});

export type QuotaBucket = z.infer<typeof QuotaBucketSchema>;

export const SubagentInfoSchema = z.looseObject({
  name: tolerant(z.string()),
  role: tolerant(z.string()),
  status: tolerant(z.string()),
});

export type SubagentInfo = z.infer<typeof SubagentInfoSchema>;

export const CurrentUsageSchema = z.looseObject({
  input_tokens: tolerant(CoercedNumberSchema),
  output_tokens: tolerant(CoercedNumberSchema),
  cache_creation_input_tokens: tolerant(CoercedNumberSchema),
  cache_read_input_tokens: tolerant(CoercedNumberSchema),
});

export const ContextWindowSchema = z.looseObject({
  total_input_tokens: tolerant(CoercedNumberSchema),
  total_output_tokens: tolerant(CoercedNumberSchema),
  context_window_size: tolerant(CoercedNumberSchema),
  used_percentage: tolerant(CoercedNumberSchema),
  remaining_percentage: tolerant(CoercedNumberSchema),
  current_usage: tolerant(CurrentUsageSchema),
});

export const ModelInfoSchema = z.union([
  z.string(),
  z.looseObject({
    id: tolerant(z.string()),
    display_name: tolerant(z.string()),
    effort: tolerant(z.string()),
  }),
]);

export const CostInfoSchema = z.looseObject({
  total_usd: tolerant(CoercedNumberSchema),
  total_cost_usd: tolerant(CoercedNumberSchema),
  subagent_usd: tolerant(CoercedNumberSchema),
  estimated: tolerant(z.boolean()),
  total_duration_ms: tolerant(CoercedNumberSchema),
  total_api_duration_ms: tolerant(CoercedNumberSchema),
});

/**
 * Official Antigravity CLI statusLine JSON payload schema (all 27 top-level fields).
 * Uses looseObject + tolerant wrappers so unknown or future fields never break rendering.
 */
export const StatusJSONSchema = z.looseObject({
  cwd: tolerant(z.string()),
  session_id: tolerant(z.string()),
  conversation_id: tolerant(z.string()),
  conversation_title: tolerant(z.string()),
  transcript_path: tolerant(z.string()),
  model: tolerant(ModelInfoSchema),
  workspace: tolerant(
    z.looseObject({
      current_dir: tolerant(z.string()),
      project_dir: tolerant(z.string()),
    }),
  ),
  version: tolerant(z.string()),
  context_window: tolerant(ContextWindowSchema),
  exceeds_200k_tokens: tolerant(z.boolean()),
  agent: tolerant(
    z.looseObject({
      name: tolerant(z.string()),
    }),
  ),
  product: tolerant(z.string()),
  quota: tolerant(z.record(z.string(), QuotaBucketSchema.nullable().optional())),
  agent_state: tolerant(z.string()),
  vcs: tolerant(
    z.looseObject({
      type: tolerant(z.string()),
      branch: tolerant(z.string()),
      dirty: tolerant(z.boolean()),
    }),
  ),
  cycle_mode: tolerant(z.string()),
  sandbox: tolerant(
    z.looseObject({
      enabled: tolerant(z.boolean()),
    }),
  ),
  subagents: tolerant(z.array(SubagentInfoSchema)),
  artifact_count: tolerant(CoercedNumberSchema),
  plan_tier: tolerant(z.string()),
  email: tolerant(z.string()),
  pending_input_count: tolerant(CoercedNumberSchema),
  tool_confirmation_pending: tolerant(z.boolean()),
  task_count: tolerant(CoercedNumberSchema),
  terminal_width: tolerant(CoercedNumberSchema),
  vim: tolerant(
    z.looseObject({
      mode: tolerant(z.string()),
    }),
  ),
  cost: tolerant(CostInfoSchema),
});

export type StatusJSON = z.infer<typeof StatusJSONSchema>;
