import { describe, expect, it } from 'vitest';
import { StatusJSONSchema } from '../types/StatusJSON';

describe('StatusJSONSchema (Antigravity CLI 27 fields)', () => {
  it('parses the full official Antigravity JSON payload', () => {
    const payload = {
      cwd: '/home/user/my-project',
      session_id: '12345678-abcd-ef01-2345-6789abcdef01',
      conversation_id: '12345678-abcd-ef01-2345-6789abcdef01',
      transcript_path: '/home/user/.gemini/antigravity/brain/1234/transcript.jsonl',
      conversation_title: 'Explain the factorial function',
      model: {
        id: 'Gemini 4 Argon (Medium)',
        display_name: 'Gemini 4 Argon (Medium)',
        effort: 'medium',
      },
      workspace: {
        current_dir: '/home/user/my-project',
        project_dir: '/home/user/my-project',
      },
      version: '1.4.5',
      context_window: {
        total_input_tokens: 88244,
        total_output_tokens: 61074,
        context_window_size: 1048576,
        used_percentage: 14.24,
        remaining_percentage: 85.76,
        current_usage: {
          input_tokens: 63382,
          output_tokens: 346,
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: 20857,
        },
      },
      exceeds_200k_tokens: false,
      agent: { name: 'reviewer' },
      product: 'antigravity',
      quota: {
        'gemini-weekly': {
          remaining_fraction: 0.9378,
          reset_time: '2026-07-06T07:50:32Z',
          reset_in_seconds: 560580,
        },
      },
      agent_state: 'idle',
      vcs: { type: 'git', branch: 'main', dirty: false },
      cycle_mode: 'plan',
      sandbox: { enabled: false },
      subagents: [{ name: 'research', role: 'Explorer', status: 'running' }],
      artifact_count: 2,
      plan_tier: 'Pro',
      email: 'developer@example.com',
      pending_input_count: 1,
      tool_confirmation_pending: true,
      task_count: 1,
      terminal_width: 111,
      vim: { mode: 'NORMAL' },
      cost: {
        total_usd: 0.4213,
        subagent_usd: 0,
        estimated: false,
      },
    };

    const parsed = StatusJSONSchema.parse(payload);
    expect(parsed.agent_state).toBe('idle');
    expect(parsed.context_window?.used_percentage).toBe(14.24);
    expect(parsed.quota?.['gemini-weekly']?.remaining_fraction).toBe(0.9378);
    expect(parsed.pending_input_count).toBe(1);
    expect(parsed.tool_confirmation_pending).toBe(true);
    expect(parsed.plan_tier).toBe('Pro');
    expect(parsed.email).toBe('developer@example.com');
  });

  it('tolerates initial screen null fields, string numbers, and unknown malformed fields', () => {
    const parsed = StatusJSONSchema.parse({
      agent_state: 'initializing',
      model: null,
      context_window: {
        used_percentage: null,
        current_usage: null,
        total_input_tokens: '1200',
      },
      exceeds_200k_tokens: null,
      artifact_count: 'not-a-number',
      future_field: { nested: true },
    });

    expect(parsed.agent_state).toBe('initializing');
    expect(parsed.model).toBeNull();
    expect(parsed.context_window?.total_input_tokens).toBe(1200);
    expect(parsed.artifact_count).toBeUndefined();
  });
});
