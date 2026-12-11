import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../types/Settings';
import type { StatusJSON } from '../types/StatusJSON';
import { clearTokenSpeedCache, resolveTokenSpeed } from '../utils/token-speed';
import {
  clearSessionClockCache,
  extractEffortFromModelName,
  getLatestPlannerStartMs,
  getLatestTranscriptEffort,
  getSessionDurationMs,
  getTranscriptActiveDurationMs,
  getTranscriptTokenSpeeds,
  hasActiveSubagent,
  isAgentActive,
  resolveThinkingEffort,
  resolveTranscriptPath,
} from '../utils/transcript';
import { getWidget } from '../widgets/registry';

const tempDirs: string[] = [];
function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-speed-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  clearTokenSpeedCache();
  clearSessionClockCache();
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('getSessionDurationMs & transcript tail parsing', () => {
  it('computes active turn duration from Antigravity created_at and legacy timestamp fields without counting idle gaps', () => {
    const dir = makeTmpDir();
    const t1 = path.join(dir, 't1.jsonl');
    const t2 = path.join(dir, 't2.jsonl');

    // Turn 1: 15s active, then 2 hours idle, then Turn 2: 30s active -> total 45s (even hours later)
    fs.writeFileSync(
      t1,
      [
        JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-08T05:00:00Z' }),
        JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T05:00:00Z', tool_calls: [{ name: 'read_file' }] }),
        JSON.stringify({ step_index: 2, type: 'GENERIC', created_at: '2026-12-08T05:00:10Z' }),
        JSON.stringify({ step_index: 3, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T05:00:15Z' }),
        JSON.stringify({ step_index: 4, type: 'USER_INPUT', created_at: '2026-12-08T07:00:15Z' }),
        JSON.stringify({ step_index: 5, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T07:00:15Z', tool_calls: [{ name: 'edit_file' }] }),
        JSON.stringify({ step_index: 6, type: 'GENERIC', created_at: '2026-12-08T07:00:40Z' }),
        JSON.stringify({ step_index: 7, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T07:00:45Z' }),
      ].join('\n') + '\n',
    );
    fs.writeFileSync(
      t2,
      [
        JSON.stringify({ step_index: 0, timestamp: '2026-12-08T05:00:00Z' }),
        JSON.stringify({ step_index: 1, timestamp: '2026-12-08T05:00:45Z' }),
      ].join('\n') + '\n',
    );

    const later = Date.parse('2026-12-08T12:00:00Z');
    expect(getSessionDurationMs({ transcript_path: t1 }, { now: later })).toBe(45_000);
    expect(getSessionDurationMs({ transcript_path: t2 }, { now: later })).toBe(45_000);
  });

  it('parses lines >8 KB, excludes post-reply SYSTEM_MESSAGE & >10m stalls, and returns null on timestamp-less files', () => {
    const dir = makeTmpDir();
    const longFile = path.join(dir, 'long.jsonl');
    const longLine = JSON.stringify({
      step_index: 0,
      source: 'USER_EXPLICIT',
      type: 'USER_INPUT',
      created_at: '2026-12-08T05:00:00Z',
      content: 'x'.repeat(12_000),
    });
    expect(Buffer.byteLength(longLine, 'utf8')).toBeGreaterThan(8192);
    fs.writeFileSync(
      longFile,
      [
        longLine,
        JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T05:00:05Z', tool_calls: [{ name: 'read_file' }] }),
        JSON.stringify({ step_index: 2, type: 'GENERIC', created_at: '2026-12-08T05:00:25Z' }),
        // Final planner reply (no tool_calls) at +30s
        JSON.stringify({ step_index: 3, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T05:00:30Z' }),
        // 6-minute wait before background SYSTEM_MESSAGE -> excluded as idle
        JSON.stringify({ step_index: 4, type: 'SYSTEM_MESSAGE', created_at: '2026-12-08T05:06:30Z' }),
        JSON.stringify({ step_index: 5, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T05:06:30Z', tool_calls: [{ name: 'run_command' }] }),
        // 15-minute intra-turn stall (> 10m MAX_ACTIVE_GAP_MS) -> excluded
        JSON.stringify({ step_index: 6, type: 'GENERIC', created_at: '2026-12-08T05:21:30Z' }),
        JSON.stringify({ step_index: 7, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T05:21:40Z' }),
      ].join('\n') + '\n',
    );

    const later = Date.parse('2026-12-08T09:00:00Z');
    // Turn 1: 30s + final segment: 10s = 40s
    expect(getTranscriptActiveDurationMs(longFile, later)).toBe(40_000);
    expect(getSessionDurationMs({ transcript_path: longFile }, { now: later })).toBe(40_000);

    const corruptFile = path.join(dir, 'corrupt.jsonl');
    fs.writeFileSync(corruptFile, 'not-json-without-timestamp\n');
    expect(getTranscriptActiveDurationMs(corruptFile, later)).toBeNull();
    expect(getSessionDurationMs({ transcript_path: corruptFile }, { now: later })).toBeNull();
  });

  it('computes speeds from PLANNER_RESPONSE -> GENERIC while skipping PLANNER_RESPONSE -> USER_INPUT', () => {
    const dir = makeTmpDir();
    const transcript = path.join(dir, 'transcript.jsonl');
    const lines = [
      JSON.stringify({
        step_index: 0,
        type: 'USER_INPUT',
        created_at: '2026-12-08T05:00:00Z',
      }),
      // Completed tool-calling planner step: 10s duration, 1000 out, 4000 in + 6000 cache = 10000 in
      JSON.stringify({
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-08T05:00:00Z',
        input_tokens: 4000,
        cache_read_tokens: 6000,
        output_tokens: 1000,
      }),
      JSON.stringify({
        step_index: 2,
        type: 'GENERIC',
        created_at: '2026-12-08T05:00:10Z',
      }),
      // Final reply followed by USER_INPUT 120s later: must be skipped
      JSON.stringify({
        step_index: 3,
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-08T05:00:12Z',
        input_tokens: 2000,
        cache_read_tokens: 8000,
        output_tokens: 3000,
      }),
      JSON.stringify({
        step_index: 4,
        type: 'USER_INPUT',
        created_at: '2026-12-08T05:02:12Z',
      }),
    ];
    fs.writeFileSync(transcript, `${lines.join('\n')}\n`);

    const speeds = getTranscriptTokenSpeeds(transcript);
    expect(speeds).not.toBeNull();
    expect(speeds!.outputTps).toBeCloseTo(100, 3);
    expect(speeds!.inputTps).toBeCloseTo(1000, 3);
    expect(speeds!.totalTps).toBeCloseTo(1100, 3);

    expect(getLatestPlannerStartMs(transcript)).toBe(Date.parse('2026-12-08T05:00:12Z'));
  });

  it('handles transcripts larger than 128 KB and skips a corrupt partial trailing line', () => {
    const dir = makeTmpDir();
    const big = path.join(dir, 'big.jsonl');
    const filler = JSON.stringify({
      step_index: 0,
      type: 'GENERIC',
      created_at: '2026-12-08T05:00:00Z',
      content: 'a'.repeat(2000),
    });
    const chunks = Array.from({ length: 80 }, () => filler);
    chunks.push(
      JSON.stringify({
        step_index: 81,
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-08T05:05:00Z',
        input_tokens: 500,
        cache_read_tokens: 500,
        output_tokens: 400,
      }),
      JSON.stringify({
        step_index: 82,
        type: 'GENERIC',
        created_at: '2026-12-08T05:05:04Z',
      }),
      '{"step_index":83,"type":"GENERIC","partial":',
    );
    fs.writeFileSync(big, chunks.join('\n'));
    expect(fs.statSync(big).size).toBeGreaterThan(131_072);

    const speeds = getTranscriptTokenSpeeds(big);
    expect(speeds).not.toBeNull();
    expect(speeds!.outputTps).toBeCloseTo(100, 3);
    expect(speeds!.inputTps).toBeCloseTo(250, 3);
    expect(speeds!.totalTps).toBeCloseTo(350, 3);
  });
});

describe('resolveTokenSpeed state machine', () => {
  it('tracks live turn deltas across working -> tool_use -> working -> idle and locks speed during idle/tool wait', () => {
    const dir = makeTmpDir();
    const cacheDir = path.join(dir, 'cache');
    const base: StatusJSON = {
      conversation_id: 'conv-live-1',
      agent_state: 'idle',
      context_window: { total_input_tokens: 1000, total_output_tokens: 100 },
    };

    // Cold start on idle with no transcript -> null
    expect(resolveTokenSpeed(base, { now: 10_000, cacheDir })).toBeNull();

    // Enter working -> window opens, still no delta
    expect(
      resolveTokenSpeed({ ...base, agent_state: 'working' }, { now: 11_000, cacheDir }),
    ).toBeNull();

    // 4s later, enters tool_use with +2000 input, +400 output => out=100 tok/s, in=500 tok/s, total=600 tok/s
    const afterTool = resolveTokenSpeed(
      {
        ...base,
        agent_state: 'tool_use',
        context_window: { total_input_tokens: 3000, total_output_tokens: 500 },
      },
      { now: 15_000, cacheDir },
    );
    expect(afterTool).toEqual({
      inputTps: 500,
      outputTps: 100,
      totalTps: 600,
      source: 'live',
    });

    // Tool runs for 30s with no token change -> speed stays locked
    const duringToolWait = resolveTokenSpeed(
      {
        ...base,
        agent_state: 'tool_use',
        context_window: { total_input_tokens: 3000, total_output_tokens: 500 },
      },
      { now: 45_000, cacheDir },
    );
    expect(duringToolWait?.outputTps).toBe(100);

    // Next model turn starts at t=45_000
    const nextWorking = resolveTokenSpeed(
      {
        ...base,
        agent_state: 'working',
        context_window: { total_input_tokens: 3000, total_output_tokens: 500 },
      },
      { now: 45_500, cacheDir },
    );
    expect(nextWorking?.outputTps).toBe(100);

    // Finishes directly into idle 5s later with +1000 input, +750 output => out=150 tok/s
    const finalReply = resolveTokenSpeed(
      {
        ...base,
        agent_state: 'idle',
        context_window: { total_input_tokens: 4000, total_output_tokens: 1250 },
      },
      { now: 50_500, cacheDir },
    );
    expect(finalReply).toEqual({
      inputTps: 200,
      outputTps: 150,
      totalTps: 350,
      source: 'live',
    });

    // User idles for 10 minutes -> speed remains locked at 150 tok/s (does not decay)
    const longIdle = resolveTokenSpeed(
      {
        ...base,
        agent_state: 'idle',
        context_window: { total_input_tokens: 4000, total_output_tokens: 1250 },
      },
      { now: 650_500, cacheDir },
    );
    expect(longIdle?.outputTps).toBe(150);
  });

  it('strips TTFT during streaming mid-turn updates and persists across cold memory cache clears', () => {
    const dir = makeTmpDir();
    const cacheDir = path.join(dir, 'cache');
    const conv = 'conv-stream-1';

    // Start working at t=1000
    resolveTokenSpeed(
      {
        conversation_id: conv,
        agent_state: 'working',
        context_window: { total_input_tokens: 1000, total_output_tokens: 0 },
      },
      { now: 1000, cacheDir },
    );

    // First token arrives after 2s TTFT (100 tokens)
    const firstChunk = resolveTokenSpeed(
      {
        conversation_id: conv,
        agent_state: 'working',
        context_window: { total_input_tokens: 1000, total_output_tokens: 100 },
      },
      { now: 3000, cacheDir },
    );
    expect(firstChunk?.outputTps).toBeCloseTo(50, 3);

    // Simulate separate CLI subprocess invocation by clearing memory cache
    clearTokenSpeedCache();

    // 2s after first token, 300 more tokens arrive => decode speed = 300 / 2 = 150 tok/s
    const secondChunk = resolveTokenSpeed(
      {
        conversation_id: conv,
        agent_state: 'idle',
        context_window: { total_input_tokens: 1000, total_output_tokens: 400 },
      },
      { now: 5000, cacheDir },
    );
    expect(secondChunk?.outputTps).toBeCloseTo(150, 3);
  });

  it('seeds from transcript on cold start and recovers missed working transition via PLANNER_RESPONSE', () => {
    const dir = makeTmpDir();
    const cacheDir = path.join(dir, 'cache');
    const transcript = path.join(dir, 'transcript.jsonl');

    fs.writeFileSync(
      transcript,
      [
        JSON.stringify({
          step_index: 0,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-08T05:00:00Z',
          input_tokens: 1000,
          cache_read_tokens: 1000,
          output_tokens: 500,
        }),
        JSON.stringify({
          step_index: 1,
          type: 'GENERIC',
          created_at: '2026-12-08T05:00:05Z',
        }),
      ].join('\n') + '\n',
    );

    // Cold start seeds from completed transcript step (100 tok/s out, 400 tok/s in)
    const seeded = resolveTokenSpeed(
      {
        conversation_id: 'conv-seed',
        agent_state: 'idle',
        transcript_path: transcript,
        context_window: { total_input_tokens: 2000, total_output_tokens: 500 },
      },
      { now: Date.parse('2026-12-08T05:00:06Z'), cacheDir },
    );
    expect(seeded).toEqual({
      inputTps: 400,
      outputTps: 100,
      totalTps: 500,
      source: 'transcript',
    });

    // Missed 'working' event: append a new PLANNER_RESPONSE at 05:00:10Z and jump tokens at 05:00:14Z
    fs.appendFileSync(
      transcript,
      `${JSON.stringify({
        step_index: 2,
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-08T05:00:10Z',
      })}\n`,
    );

    const recovered = resolveTokenSpeed(
      {
        conversation_id: 'conv-seed',
        agent_state: 'idle',
        transcript_path: transcript,
        context_window: { total_input_tokens: 2800, total_output_tokens: 1300 },
      },
      { now: Date.parse('2026-12-08T05:00:14Z'), cacheDir },
    );
    expect(recovered).toEqual({
      inputTps: 200,
      outputTps: 200,
      totalTps: 400,
      source: 'live',
    });
  });

  it('resets baseline cleanly if token counters decrease without producing negative speeds', () => {
    const dir = makeTmpDir();
    const cacheDir = path.join(dir, 'cache');
    const conv = 'conv-reset';

    resolveTokenSpeed(
      {
        conversation_id: conv,
        agent_state: 'working',
        context_window: { total_input_tokens: 5000, total_output_tokens: 1000 },
      },
      { now: 1000, cacheDir },
    );
    resolveTokenSpeed(
      {
        conversation_id: conv,
        agent_state: 'idle',
        context_window: { total_input_tokens: 6000, total_output_tokens: 1500 },
      },
      { now: 6000, cacheDir },
    );

    // Counter drops -> resets baseline, retains previous valid speed without negative values
    const afterReset = resolveTokenSpeed(
      {
        conversation_id: conv,
        agent_state: 'working',
        context_window: { total_input_tokens: 200, total_output_tokens: 0 },
      },
      { now: 7000, cacheDir },
    );
    expect(afterReset?.outputTps).toBe(100);

    const newTurn = resolveTokenSpeed(
      {
        conversation_id: conv,
        agent_state: 'idle',
        context_window: { total_input_tokens: 700, total_output_tokens: 250 },
      },
      { now: 9500, cacheDir },
    );
    expect(newTurn?.outputTps).toBe(100);
    expect(newTurn?.inputTps).toBe(200);
  });

  it('opens a fresh window when working starts on the same tick as input token growth without using stale transcript timestamps', () => {
    const dir = makeTmpDir();
    const cacheDir = path.join(dir, 'cache');
    const transcript = path.join(dir, 'transcript.jsonl');
    const conv = 'conv-working-with-input';

    // Turn 1 happened at 05:00:00Z
    fs.writeFileSync(
      transcript,
      `${JSON.stringify({
        step_index: 0,
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-08T05:00:00Z',
        input_tokens: 1000,
        output_tokens: 200,
      })}\n${JSON.stringify({
        step_index: 1,
        type: 'GENERIC',
        created_at: '2026-12-08T05:00:04Z',
      })}\n`,
    );

    // Cold start at 05:00:05Z (idle)
    const t0 = Date.parse('2026-12-08T05:00:05Z');
    resolveTokenSpeed(
      {
        conversation_id: conv,
        agent_state: 'idle',
        transcript_path: transcript,
        context_window: { total_input_tokens: 1000, total_output_tokens: 200 },
      },
      { now: t0, cacheDir },
    );

    // 50s later, Turn 2 enters working AND bumps total_input_tokens at the same tick (before output starts)
    const tStart = t0 + 50_000;
    const onWorking = resolveTokenSpeed(
      {
        conversation_id: conv,
        agent_state: 'working',
        transcript_path: transcript,
        context_window: { total_input_tokens: 2500, total_output_tokens: 200 },
      },
      { now: tStart, cacheDir },
    );
    // Must retain Turn 1's speed (50 out, 250 in), NOT compute 1500 / 55s from Turn 1's timestamp
    expect(onWorking?.inputTps).toBeCloseTo(250, 3);
    expect(onWorking?.outputTps).toBeCloseTo(50, 3);

    // 4s later, Turn 2 completes into idle with +600 output tokens (input=1500/4=375, out=600/4=150)
    const onDone = resolveTokenSpeed(
      {
        conversation_id: conv,
        agent_state: 'idle',
        transcript_path: transcript,
        context_window: { total_input_tokens: 2500, total_output_tokens: 800 },
      },
      { now: tStart + 4000, cacheDir },
    );
    expect(onDone).toEqual({
      inputTps: 375,
      outputTps: 150,
      totalTps: 525,
      source: 'live',
    });
  });

  it('ignores stale PLANNER_RESPONSE older than state.updatedAt - 1000 during missed-working recovery', () => {
    const dir = makeTmpDir();
    const cacheDir = path.join(dir, 'cache');
    const transcript = path.join(dir, 'transcript.jsonl');
    const conv = 'conv-stale-planner';

    fs.writeFileSync(
      transcript,
      `${JSON.stringify({
        step_index: 0,
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-08T05:00:00Z',
        input_tokens: 1000,
        output_tokens: 200,
      })}\n${JSON.stringify({
        step_index: 1,
        type: 'GENERIC',
        created_at: '2026-12-08T05:00:02Z',
      })}\n`,
    );

    const tSeed = Date.parse('2026-12-08T05:00:10Z');
    const seeded = resolveTokenSpeed(
      {
        conversation_id: conv,
        agent_state: 'idle',
        transcript_path: transcript,
        context_window: { total_input_tokens: 1000, total_output_tokens: 200 },
      },
      { now: tSeed, cacheDir },
    );
    expect(seeded?.outputTps).toBeCloseTo(100, 3);

    // 60s later, tokens jump while idle and transcript still only has the old 05:00:00Z PLANNER_RESPONSE
    const afterJump = resolveTokenSpeed(
      {
        conversation_id: conv,
        agent_state: 'idle',
        transcript_path: transcript,
        context_window: { total_input_tokens: 1500, total_output_tokens: 500 },
      },
      { now: tSeed + 60_000, cacheDir },
    );
    // Must keep previous speed (100 tok/s) rather than dividing by 70s from stale PLANNER_RESPONSE
    expect(afterJump?.outputTps).toBeCloseTo(100, 3);
  });

  it('discards corrupted disk cache state missing numeric fields instead of producing NaN', () => {
    const dir = makeTmpDir();
    const cacheDir = path.join(dir, 'cache');
    const conv = 'conv-corrupt-cache';
    const hash = createHash('sha256').update(conv).digest('hex').slice(0, 16);
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(
      path.join(cacheDir, `speed-${hash}.json`),
      JSON.stringify({
        version: 1,
        updatedAt: Date.now(),
        lastInputTokens: 100,
        lastOutputTokens: 50,
        // missing windowBaseInput, windowBaseOutput, firstDeltaOutput, and invalid lastOutputTps
        lastOutputTps: 'NaN',
      }),
    );

    const res = resolveTokenSpeed(
      {
        conversation_id: conv,
        agent_state: 'idle',
        context_window: { total_input_tokens: 100, total_output_tokens: 50 },
      },
      { cacheDir },
    );
    expect(res).toBeNull();
  });
});

describe('transcript & widget fallback regressions', () => {
  it('ignores PLANNER_RESPONSE -> SYSTEM_MESSAGE and PLANNER_RESPONSE with empty tool_calls', () => {
    const dir = makeTmpDir();
    const transcript = path.join(dir, 'transcript.jsonl');
    fs.writeFileSync(
      transcript,
      [
        JSON.stringify({
          step_index: 0,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-08T05:00:00Z',
          input_tokens: 1000,
          output_tokens: 400,
          tool_calls: [{ name: 'read_file' }],
        }),
        JSON.stringify({
          step_index: 1,
          type: 'GENERIC',
          created_at: '2026-12-08T05:00:04Z',
        }),
        // Has empty tool_calls -> GENERIC following it should still be ignored
        JSON.stringify({
          step_index: 2,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-08T05:00:10Z',
          input_tokens: 500,
          output_tokens: 100,
          tool_calls: [],
        }),
        JSON.stringify({
          step_index: 3,
          type: 'GENERIC',
          created_at: '2026-12-08T05:00:20Z',
        }),
        // Followed by SYSTEM_MESSAGE 30s later -> must be ignored
        JSON.stringify({
          step_index: 4,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-08T05:00:25Z',
          input_tokens: 500,
          output_tokens: 300,
        }),
        JSON.stringify({
          step_index: 5,
          type: 'SYSTEM_MESSAGE',
          created_at: '2026-12-08T05:00:55Z',
        }),
      ].join('\n') + '\n',
    );

    const speeds = getTranscriptTokenSpeeds(transcript);
    expect(speeds).not.toBeNull();
    expect(speeds!.outputTps).toBeCloseTo(100, 3);
    expect(speeds!.inputTps).toBeCloseTo(250, 3);
  });

  it('ignores escaped \\"timestamp\\" inside content and computes real turn duration', () => {
    const dir = makeTmpDir();
    const transcript = path.join(dir, 'escaped.jsonl');
    const content = `discussed \\"timestamp\\": \\"2020-01-01T00:00:00Z\\" ${'z'.repeat(9000)}`;
    const lines = [
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', content, created_at: '2026-12-08T05:00:00Z' }),
      JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T05:00:12Z' }),
    ];
    fs.writeFileSync(transcript, `${lines.join('\n')}\n`);

    const dur = getSessionDurationMs(
      { transcript_path: transcript },
      { now: Date.parse('2026-12-08T09:00:00Z') },
    );
    expect(dur).toBe(12_000);
  });

  it('does not fall back to decaying wall-clock duration when tokenSpeed is explicitly provided', () => {
    const outWidget = getWidget('output-speed')!;
    const inWidget = getWidget('input-speed')!;
    const data: StatusJSON = {
      context_window: { total_input_tokens: 5000, total_output_tokens: 1000 },
    };

    // When tokenSpeed is explicitly null without cost.total_duration_ms, render placeholder (wait for real measurement)
    expect(
      outWidget.render(
        { id: '1', type: 'output-speed' },
        { data, sessionDurationMs: 100_000, tokenSpeed: null },
        DEFAULT_SETTINGS,
      ),
    ).toBe('Out: -- tok/s');

    // When tokenSpeed has outputTps but inputTps is null, input-speed renders placeholder instead of decaying average
    expect(
      inWidget.render(
        { id: '2', type: 'input-speed' },
        {
          data,
          sessionDurationMs: 100_000,
          tokenSpeed: { inputTps: null, outputTps: 120, totalTps: 120, source: 'live' },
        },
        DEFAULT_SETTINGS,
      ),
    ).toBe('In: -- tok/s');

    // When cost.total_duration_ms is explicitly provided, fallback is allowed
    expect(
      outWidget.render(
        { id: '3', type: 'output-speed' },
        {
          data: { ...data, cost: { total_duration_ms: 10_000 } },
          tokenSpeed: null,
        },
        DEFAULT_SETTINGS,
      ),
    ).toBe('Out: 100 tok/s');
  });

  it('resolves Antigravity CLI transcript paths from conversation_id and legacy/mismatched transcript_path', () => {
    const dir = makeTmpDir();
    const cacheDir = path.join(dir, 'clock-cache');
    const convId = 'conv-resolve-1';
    const logsDir = path.join(dir, 'brain', convId, '.system_generated', 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    const realTranscript = path.join(logsDir, 'transcript.jsonl');
    const now = Date.parse('2026-12-08T08:00:00Z');
    const transcriptLines = [
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-08T05:00:00Z' }),
      JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T05:00:00Z', tool_calls: [{ name: 'read_file' }] }),
      JSON.stringify({ step_index: 2, type: 'GENERIC', created_at: '2026-12-08T05:02:05Z' }),
    ].join('\n') + '\n';
    fs.writeFileSync(realTranscript, transcriptLines);

    // 1. Omitted transcript_path: resolves via conversation_id + baseDirs and seeds active duration (125s, not 3h idle)
    expect(resolveTranscriptPath({ conversation_id: convId }, [dir])).toBe(realTranscript);
    const durFromConv = getSessionDurationMs({ conversation_id: convId, agent_state: 'idle' }, { now, baseDirs: [dir], cacheDir });
    expect(durFromConv).toBe(125_000);

    // 2. transcript_path missing .system_generated/logs/ segment
    const shortPath = path.join(dir, 'brain', convId, 'transcript.jsonl');
    expect(resolveTranscriptPath({ transcript_path: shortPath }, [dir])).toBe(realTranscript);

    // 3. Mismatched .gemini/antigravity/ -> .gemini/antigravity-cli/ directory
    const geminiRoot = path.join(dir, '.gemini');
    const cliLogsDir = path.join(geminiRoot, 'antigravity-cli', 'brain', convId, '.system_generated', 'logs');
    fs.mkdirSync(cliLogsDir, { recursive: true });
    const cliTranscript = path.join(cliLogsDir, 'transcript.jsonl');
    fs.writeFileSync(cliTranscript, transcriptLines);
    const legacyTranscriptPath = path.join(geminiRoot, 'antigravity', 'brain', convId, 'transcript.jsonl');
    expect(resolveTranscriptPath({ transcript_path: legacyTranscriptPath }, [])).toBe(cliTranscript);

    // 4. Prefers resolved transcript active duration over cost.total_duration_ms: 0,
    //    prefers cost.total_api_duration_ms over cost.total_duration_ms,
    //    and returns 0 when cost.total_duration_ms: 0 has no transcript
    expect(
      getSessionDurationMs(
        { conversation_id: convId, agent_state: 'idle', cost: { total_duration_ms: 0 } },
        { now, baseDirs: [dir], cacheDir },
      ),
    ).toBe(125_000);
    expect(
      getSessionDurationMs(
        { conversation_id: convId, cost: { total_duration_ms: 3_600_000, total_api_duration_ms: 90_000 } },
        { now, baseDirs: [dir], cacheDir },
      ),
    ).toBe(90_000);
    expect(
      getSessionDurationMs(
        { conversation_id: 'missing-conv', agent_state: 'idle', cost: { total_duration_ms: 0 } },
        { now, baseDirs: [dir], cacheDir },
      ),
    ).toBe(0);
  });

  it('tracks active agent runtime only (pauses during idle/reviewing/confirmation, resumes across turns, drops stale gaps and v1 cache)', () => {
    const dir = makeTmpDir();
    const cacheDir = path.join(dir, 'clock-cache');
    const t0 = 1_700_000_000_000;

    // isAgentActive classification
    expect(isAgentActive({ agent_state: 'working' })).toBe(true);
    expect(isAgentActive({ agent_state: 'thinking' })).toBe(true);
    expect(isAgentActive({ agent_state: 'tool_use' })).toBe(true);
    expect(isAgentActive({ agent_state: 'tool' })).toBe(true);
    expect(isAgentActive({ agent_state: 'tool_use', tool_confirmation_pending: true })).toBe(false);
    expect(isAgentActive({ agent_state: 'idle' })).toBe(false);
    expect(isAgentActive({ agent_state: 'reviewing' })).toBe(false);
    expect(isAgentActive({ agent_state: 'initializing' })).toBe(false);
    expect(isAgentActive({ agent_state: 'authenticating' })).toBe(false);
    expect(isAgentActive({ agent_state: 'error' })).toBe(false);
    expect(isAgentActive({})).toBe(false);

    // Empty payload or non-existent transcript_path without session id stays null
    expect(getSessionDurationMs({}, { now: t0, cacheDir, baseDirs: [dir] })).toBeNull();
    expect(
      getSessionDurationMs(
        { transcript_path: path.join(dir, 'does-not-exist.jsonl') },
        { now: t0, cacheDir, baseDirs: [dir] },
      ),
    ).toBeNull();

    const conv = 'active-session-1';
    // Idle session starts at 0 and stays frozen at 0 even after sitting idle for 1 hour
    expect(getSessionDurationMs({ conversation_id: conv, agent_state: 'idle' }, { now: t0, cacheDir, baseDirs: [dir] })).toBe(0);
    expect(getSessionDurationMs({ conversation_id: conv, agent_state: 'idle' }, { now: t0 + 3_600_000, cacheDir, baseDirs: [dir] })).toBe(0);

    // Turn 1 starts at t1 (working -> tool_use -> confirmation pause -> tool_use -> idle)
    const t1 = t0 + 3_600_000;
    expect(getSessionDurationMs({ conversation_id: conv, agent_state: 'working' }, { now: t1, cacheDir, baseDirs: [dir] })).toBe(0);
    expect(getSessionDurationMs({ conversation_id: conv, agent_state: 'tool_use' }, { now: t1 + 5_000, cacheDir, baseDirs: [dir] })).toBe(5_000);

    // Confirmation prompt pauses clock after banking 3s (total 8s), user waits 2 min -> still 8s
    expect(
      getSessionDurationMs(
        { conversation_id: conv, agent_state: 'tool_use', tool_confirmation_pending: true },
        { now: t1 + 8_000, cacheDir, baseDirs: [dir] },
      ),
    ).toBe(8_000);
    expect(
      getSessionDurationMs(
        { conversation_id: conv, agent_state: 'reviewing', tool_confirmation_pending: true },
        { now: t1 + 128_000, cacheDir, baseDirs: [dir] },
      ),
    ).toBe(8_000);

    // User approves -> resumes for 7s -> finishes into idle => 15s total
    expect(
      getSessionDurationMs(
        { conversation_id: conv, agent_state: 'tool_use', tool_confirmation_pending: false },
        { now: t1 + 129_000, cacheDir, baseDirs: [dir] },
      ),
    ).toBe(8_000);
    clearSessionClockCache(); // verify disk persistence across processes
    expect(
      getSessionDurationMs({ conversation_id: conv, agent_state: 'idle' }, { now: t1 + 136_000, cacheDir, baseDirs: [dir] }),
    ).toBe(15_000);

    // Session sits idle for 5 hours -> stays frozen at 15s
    clearSessionClockCache();
    const t2 = t1 + 136_000 + 5 * 3_600_000;
    expect(getSessionDurationMs({ conversation_id: conv, agent_state: 'idle' }, { now: t2, cacheDir, baseDirs: [dir] })).toBe(15_000);

    // Turn 2 runs for 10s (thinking -> idle) => 25s total
    expect(getSessionDurationMs({ conversation_id: conv, agent_state: 'thinking' }, { now: t2 + 1_000, cacheDir, baseDirs: [dir] })).toBe(15_000);
    expect(getSessionDurationMs({ conversation_id: conv, agent_state: 'idle' }, { now: t2 + 11_000, cacheDir, baseDirs: [dir] })).toBe(25_000);

    // Stale crash/sleep gap (>10 min while active) is NOT counted
    const t3 = t2 + 20_000;
    expect(getSessionDurationMs({ conversation_id: conv, agent_state: 'working' }, { now: t3, cacheDir, baseDirs: [dir] })).toBe(25_000);
    expect(getSessionDurationMs({ conversation_id: conv, agent_state: 'idle' }, { now: t3 + 2 * 3_600_000, cacheDir, baseDirs: [dir] })).toBe(25_000);

    // Legacy v1 & v2 cache files are automatically discarded on upgrade
    const legacyConv = 'legacy-v1-conv';
    const hash = createHash('sha256').update(legacyConv).digest('hex').slice(0, 16);
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(path.join(cacheDir, `session-${hash}.json`), JSON.stringify({ version: 1, startedAt: t0 - 7_200_000 }));
    expect(getSessionDurationMs({ conversation_id: legacyConv, agent_state: 'idle' }, { now: t0, cacheDir, baseDirs: [dir] })).toBe(0);

    const legacyV2Conv = 'legacy-v2-conv';
    const hashV2 = createHash('sha256').update(legacyV2Conv).digest('hex').slice(0, 16);
    fs.writeFileSync(
      path.join(cacheDir, `session-${hashV2}.json`),
      JSON.stringify({ version: 2, accumulatedMs: 999_000, lastActiveAt: null, updatedAt: t0 }),
    );
    expect(getSessionDurationMs({ conversation_id: legacyV2Conv, agent_state: 'idle' }, { now: t0, cacheDir, baseDirs: [dir] })).toBe(0);
  });

  it('keeps session-clock running while subagents are active even when the main thread is idle', () => {
    const dir = makeTmpDir();
    const cacheDir = path.join(dir, 'clock-cache');
    const t0 = 1_700_000_000_000;

    // hasActiveSubagent & isAgentActive with subagent states
    expect(hasActiveSubagent({ subagents: [{ name: 'a', status: 'running' }] })).toBe(true);
    expect(hasActiveSubagent({ subagents: [{ name: 'a', status: 'WORKING' }] })).toBe(true);
    expect(hasActiveSubagent({ subagents: [{ name: 'a', status: 'completed' }, { name: 'b', status: 'tool_use' }] })).toBe(true);
    expect(hasActiveSubagent({ subagents: [{ name: 'a', status: 'completed' }, { name: 'b', status: 'failed' }] })).toBe(false);
    expect(hasActiveSubagent({ subagents: [{ name: 'a', status: 'waiting' }] })).toBe(false);
    expect(hasActiveSubagent({ subagents: [] })).toBe(false);
    expect(hasActiveSubagent({})).toBe(false);

    expect(isAgentActive({ agent_state: 'idle', subagents: [{ name: 'worker', status: 'running' }] })).toBe(true);
    expect(isAgentActive({ agent_state: 'reviewing', subagents: [{ name: 'worker', status: 'running' }] })).toBe(true);
    expect(
      isAgentActive({
        agent_state: 'idle',
        tool_confirmation_pending: true,
        subagents: [{ name: 'worker', status: 'running' }],
      }),
    ).toBe(false);
    expect(isAgentActive({ agent_state: 'idle', subagents: [{ name: 'worker', status: 'completed' }] })).toBe(false);

    const conv = 'subagent-live-conv';
    // Main thread works for 10s, spawns subagent, then main thread goes idle while subagent runs for 45s
    expect(getSessionDurationMs({ conversation_id: conv, agent_state: 'working' }, { now: t0, cacheDir, baseDirs: [dir] })).toBe(0);
    expect(
      getSessionDurationMs(
        { conversation_id: conv, agent_state: 'idle', subagents: [{ name: 'research', status: 'running' }] },
        { now: t0 + 10_000, cacheDir, baseDirs: [dir] },
      ),
    ).toBe(10_000);
    // Mid-run tick while main is still idle and subagent is still running
    clearSessionClockCache();
    expect(
      getSessionDurationMs(
        { conversation_id: conv, agent_state: 'idle', subagents: [{ name: 'research', status: 'running' }] },
        { now: t0 + 35_000, cacheDir, baseDirs: [dir] },
      ),
    ).toBe(35_000);
    // Subagent finishes -> final 20s banked (total 55s), clock pauses
    expect(
      getSessionDurationMs(
        { conversation_id: conv, agent_state: 'idle', subagents: [{ name: 'research', status: 'completed' }] },
        { now: t0 + 55_000, cacheDir, baseDirs: [dir] },
      ),
    ).toBe(55_000);
    // Idle for 2 hours with only completed subagents -> remains frozen at 55s
    expect(
      getSessionDurationMs(
        { conversation_id: conv, agent_state: 'idle', subagents: [{ name: 'research', status: 'completed' }] },
        { now: t0 + 55_000 + 7_200_000, cacheDir, baseDirs: [dir] },
      ),
    ).toBe(55_000);
  });

  it('merges main thread and subagent transcript intervals without double-counting parallel runs or losing >10m subagents', () => {
    const dir = makeTmpDir();
    const cacheDir = path.join(dir, 'clock-cache');
    const parentId = 'parent-conv-1';
    const subA = 'subagent-a-1';
    const subB = 'subagent-b-2';
    const subNested = 'subagent-nested-3';

    const writeBrainTranscript = (id: string, entries: Record<string, unknown>[]) => {
      const logs = path.join(dir, 'brain', id, '.system_generated', 'logs');
      fs.mkdirSync(logs, { recursive: true });
      const filePath = path.join(logs, 'transcript.jsonl');
      fs.writeFileSync(filePath, `${entries.map((e) => JSON.stringify(e)).join('\n')}\n`);
      return filePath;
    };

    // Subagent A runs 05:00:10 -> 05:12:10 (12m total via active steps, > 10m MAX_ACTIVE_GAP_MS) and spawns nested subagent
    writeBrainTranscript(subNested, [
      { step_index: 0, type: 'SYSTEM_MESSAGE', created_at: '2026-12-08T05:11:00Z' },
      { step_index: 1, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T05:11:00Z', tool_calls: [{ name: 'read_file' }] },
      { step_index: 2, type: 'GENERIC', created_at: '2026-12-08T05:13:00Z' },
      { step_index: 3, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T05:13:10Z' },
    ]);
    const subAPath = writeBrainTranscript(subA, [
      { step_index: 0, type: 'SYSTEM_MESSAGE', created_at: '2026-12-08T05:00:10Z' },
      { step_index: 1, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T05:00:10Z', tool_calls: [{ name: 'read_file' }] },
      { step_index: 2, type: 'GENERIC', created_at: '2026-12-08T05:05:10Z' },
      { step_index: 3, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T05:05:10Z', tool_calls: [{ name: 'invoke_subagent' }] },
      {
        step_index: 4,
        type: 'GENERIC',
        created_at: '2026-12-08T05:11:00Z',
        content: `Created the following subagent:\n{"conversationId":"${subNested}"}`,
      },
      { step_index: 5, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T05:12:10Z' },
    ]);

    // Subagent B runs in parallel with A from 05:00:10 -> 05:03:10 (completely overlapped -> must NOT double-count)
    const subBPath = writeBrainTranscript(subB, [
      { step_index: 0, type: 'SYSTEM_MESSAGE', created_at: '2026-12-08T05:00:10Z' },
      { step_index: 1, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T05:00:10Z', tool_calls: [{ name: 'run_command' }] },
      { step_index: 2, type: 'GENERIC', created_at: '2026-12-08T05:03:00Z' },
      { step_index: 3, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T05:03:10Z' },
    ]);

    // Parent: Turn 1 (05:00:00 -> 05:00:10) spawns A & B, waits idle while A/B/nested run until 05:13:10,
    // gets reply at 05:13:10 -> finishes at 05:13:20. Then 2h real user idle gap. Then Turn 2: 07:13:20 -> 07:13:40 (20s).
    const parentPath = writeBrainTranscript(parentId, [
      { step_index: 0, type: 'USER_INPUT', created_at: '2026-12-08T05:00:00Z' },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-08T05:00:00Z',
        tool_calls: [{ name: 'invoke_subagent' }, { name: 'invoke_subagent' }],
      },
      {
        step_index: 2,
        type: 'GENERIC',
        created_at: '2026-12-08T05:00:05Z',
        content: `Created the following subagent:\n{"conversationId":"${subA}","logAbsoluteUri":"file://${subAPath}"}`,
      },
      {
        step_index: 3,
        type: 'GENERIC',
        created_at: '2026-12-08T05:00:08Z',
        content: `Created the following subagent:\n{"conversationId":"${subB}","logAbsoluteUri":"file://${subBPath}"}`,
      },
      { step_index: 4, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T05:00:10Z' },
      {
        step_index: 5,
        type: 'SYSTEM_MESSAGE',
        created_at: '2026-12-08T05:13:10Z',
        content: `[Message] timestamp=2026-12-08T05:13:10Z sender=${subA} priority=MESSAGE_PRIORITY_HIGH content=done`,
      },
      { step_index: 6, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T05:13:20Z' },
      // 2-hour idle gap
      { step_index: 7, type: 'USER_INPUT', created_at: '2026-12-08T07:13:20Z' },
      { step_index: 8, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T07:13:40Z' },
    ]);

    const later = Date.parse('2026-12-08T10:00:00Z');
    // Union: [05:00:00, 05:13:20] = 800s + [07:13:20, 07:13:40] = 20s => 820s (820_000 ms)
    expect(getTranscriptActiveDurationMs(parentPath, later)).toBe(820_000);
    expect(
      getSessionDurationMs({ conversation_id: parentId, agent_state: 'idle' }, { now: later, baseDirs: [dir], cacheDir }),
    ).toBe(820_000);

    // Fallback when child transcript files do NOT exist: uses parent spawn -> reply, send_message -> reply, and kill spans;
    // unreplied subagents without child transcript files do NOT inflate idle time.
    const fallbackPath = path.join(dir, 'parent-fallback.jsonl');
    fs.writeFileSync(
      fallbackPath,
      [
        { step_index: 0, type: 'USER_INPUT', created_at: '2026-12-08T05:00:00Z' },
        { step_index: 1, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T05:00:00Z', tool_calls: [{ name: 'invoke_subagent' }] },
        {
          step_index: 2,
          type: 'GENERIC',
          created_at: '2026-12-08T05:00:05Z',
          content: 'Created the following subagent:\n{"conversationId":"missing-sub-1"}',
        },
        { step_index: 3, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T05:00:10Z' },
        // Subagent 1 replies after 2m (05:02:10) -> fallback span [05:00:05, 05:02:10]
        {
          step_index: 4,
          type: 'SYSTEM_MESSAGE',
          created_at: '2026-12-08T05:02:10Z',
          content: '[Message] timestamp=2026-12-08T05:02:10Z sender=missing-sub-1 content=part1',
        },
        // Parent resumes subagent 1 via send_message and spawns an unreplied subagent 2
        {
          step_index: 5,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-08T05:02:15Z',
          tool_calls: [
            { name: 'send_message', args: { Recipient: '"missing-sub-1"', Message: 'continue' } },
            { name: 'invoke_subagent' },
          ],
        },
        {
          step_index: 6,
          type: 'GENERIC',
          created_at: '2026-12-08T05:02:20Z',
          content: 'Created the following subagent:\n{"conversationId":"unreplied-sub-2"}',
        },
        { step_index: 7, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T05:02:20Z' },
        // Subagent 1 replies again at 05:03:00 -> fallback span [05:02:15, 05:03:00]
        {
          step_index: 8,
          type: 'SYSTEM_MESSAGE',
          created_at: '2026-12-08T05:03:00Z',
          content: '[Message] timestamp=2026-12-08T05:03:00Z sender=missing-sub-1 content=part2',
        },
        {
          step_index: 9,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-08T05:03:10Z',
          tool_calls: [{ name: 'manage_subagents', args: { Action: '"kill"', ConversationIds: '["unreplied-sub-2"]' } }],
        },
        { step_index: 10, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T05:03:15Z' },
        // Another subagent spawned at 05:03:15 that never replies or gets killed -> must not extend to `later` (10:00:00)
        {
          step_index: 11,
          type: 'GENERIC',
          created_at: '2026-12-08T05:03:15Z',
          content: 'Created the following subagent:\n{"conversationId":"orphan-sub-3"}',
        },
        { step_index: 12, type: 'PLANNER_RESPONSE', created_at: '2026-12-08T05:03:15Z' },
      ].map((e) => JSON.stringify(e)).join('\n') + '\n',
    );
    // Continuous union from 05:00:00 -> 05:03:15 = 195s (195_000 ms), NOT hours up to `later`
    expect(getTranscriptActiveDurationMs(fallbackPath, later)).toBe(195_000);
  });

  it('covers resolveTranscriptPath edge cases (session_id, transcript_full.jsonl, directory path, path traversal, antigravity swap)', () => {
    const dir = makeTmpDir();

    // 1. Resolves via session_id when conversation_id is omitted, falling back to transcript_full.jsonl
    const sessId = 'sess-only-1';
    const sessLogsDir = path.join(dir, 'brain', sessId, '.system_generated', 'logs');
    fs.mkdirSync(sessLogsDir, { recursive: true });
    const fullTranscript = path.join(sessLogsDir, 'transcript_full.jsonl');
    fs.writeFileSync(fullTranscript, `${JSON.stringify({ step_index: 0, created_at: '2026-12-08T05:00:00Z' })}\n`);
    expect(resolveTranscriptPath({ session_id: sessId }, [dir])).toBe(fullTranscript);

    // 2. Resolves when transcript_path is a directory path (no .jsonl suffix)
    const dirConv = 'dir-path-conv';
    const dirLogs = path.join(dir, 'brain', dirConv, '.system_generated', 'logs');
    fs.mkdirSync(dirLogs, { recursive: true });
    const dirTranscript = path.join(dirLogs, 'transcript.jsonl');
    fs.writeFileSync(dirTranscript, `${JSON.stringify({ step_index: 0, created_at: '2026-12-08T05:00:00Z' })}\n`);
    expect(resolveTranscriptPath({ transcript_path: path.join(dir, 'brain', dirConv) }, [dir])).toBe(dirTranscript);

    // 3. Rejects path-traversal conversation_id values without escaping brain/
    fs.writeFileSync(path.join(dir, 'escape.jsonl'), '{"step_index":0}\n');
    expect(resolveTranscriptPath({ conversation_id: '../escape' }, [dir])).toBeNull();
    expect(resolveTranscriptPath({ conversation_id: 'foo/bar' }, [dir])).toBeNull();
    expect(resolveTranscriptPath({ conversation_id: '..' }, [dir])).toBeNull();

    // 4. Swaps .gemini/antigravity-cli/ -> .gemini/antigravity/ when transcript only exists there
    const geminiRoot = path.join(dir, '.gemini');
    const agyConv = 'agy-swap-conv';
    const agyLogs = path.join(geminiRoot, 'antigravity', 'brain', agyConv, '.system_generated', 'logs');
    fs.mkdirSync(agyLogs, { recursive: true });
    const agyTranscript = path.join(agyLogs, 'transcript.jsonl');
    fs.writeFileSync(agyTranscript, `${JSON.stringify({ step_index: 0, created_at: '2026-12-08T05:00:00Z' })}\n`);
    const cliPath = path.join(geminiRoot, 'antigravity-cli', 'brain', agyConv, 'transcript.jsonl');
    expect(resolveTranscriptPath({ transcript_path: cliPath }, [])).toBe(agyTranscript);
  });

  it('renders session-clock and session-cost-rate across resolved transcript, zero-reported duration, and active cache fallback', () => {
    const dir = makeTmpDir();
    const cacheDir = path.join(dir, 'clock-cache');
    const convId = 'conv-clock-widgets';
    const logsDir = path.join(dir, 'brain', convId, '.system_generated', 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    const t0 = 1_700_000_000_000;
    // 3 turns of 10m each = 30m active, separated by 2h idle gaps (total wall time > 4h, active = 30m)
    const turn = (startOffsetMs: number, durMs: number, stepBase: number) => [
      JSON.stringify({ step_index: stepBase, type: 'USER_INPUT', created_at: new Date(t0 - startOffsetMs).toISOString() }),
      JSON.stringify({ step_index: stepBase + 1, type: 'PLANNER_RESPONSE', created_at: new Date(t0 - startOffsetMs).toISOString(), tool_calls: [{ name: 'run_command' }] }),
      JSON.stringify({ step_index: stepBase + 2, type: 'GENERIC', created_at: new Date(t0 - startOffsetMs + durMs).toISOString() }),
    ];
    fs.writeFileSync(
      path.join(logsDir, 'transcript.jsonl'),
      [...turn(16_000_000, 600_000, 0), ...turn(9_000_000, 600_000, 3), ...turn(2_000_000, 600_000, 6)].join('\n') + '\n',
    );

    const clockWidget = getWidget('session-clock')!;
    const rateWidget = getWidget('session-cost-rate')!;

    // Direct widget -> getSessionDurationMs(context.data) via AGY_STATUSLINE_SETTINGS
    const prevSettingsEnv = process.env.AGY_STATUSLINE_SETTINGS;
    const prevCacheEnv = process.env.AGY_STATUSLINE_CACHE_DIR;
    process.env.AGY_STATUSLINE_SETTINGS = path.join(dir, 'settings.json');
    process.env.AGY_STATUSLINE_CACHE_DIR = path.join(dir, 'env-cache');
    try {
      const dataConv: StatusJSON = { conversation_id: convId, agent_state: 'idle', cost: { total_usd: 1 } };
      const renderedClock = clockWidget.render({ id: 'c1', type: 'session-clock' }, { data: dataConv }, DEFAULT_SETTINGS);
      expect(renderedClock).toBe('⏱ 30m 0s');
      expect(
        rateWidget.render({ id: 'r1', type: 'session-cost-rate' }, { data: dataConv }, DEFAULT_SETTINGS),
      ).toBe('$2.00/hr');
    } finally {
      if (prevSettingsEnv === undefined) delete process.env.AGY_STATUSLINE_SETTINGS;
      else process.env.AGY_STATUSLINE_SETTINGS = prevSettingsEnv;
      if (prevCacheEnv === undefined) delete process.env.AGY_STATUSLINE_CACHE_DIR;
      else process.env.AGY_STATUSLINE_CACHE_DIR = prevCacheEnv;
    }

    // Deterministic checks with injected `now` for conversation_id, session_id, rawValue, custom label, and cost.total_duration_ms: 0
    const durConv = getSessionDurationMs(
      { conversation_id: convId, agent_state: 'idle', cost: { total_duration_ms: 0 } },
      { now: t0, baseDirs: [dir], cacheDir },
    );
    expect(durConv).toBe(1_800_000);
    expect(
      clockWidget.render(
        { id: 'c2', type: 'session-clock' },
        { data: { conversation_id: convId }, sessionDurationMs: durConv },
        DEFAULT_SETTINGS,
      ),
    ).toBe('⏱ 30m 0s');
    expect(
      clockWidget.render(
        { id: 'c3', type: 'session-clock', rawValue: true },
        { data: { conversation_id: convId }, sessionDurationMs: durConv },
        DEFAULT_SETTINGS,
      ),
    ).toBe('30m 0s');
    expect(
      clockWidget.render(
        { id: 'c4', type: 'session-clock', metadata: { label: 'Time: ' } },
        { data: { conversation_id: convId }, sessionDurationMs: durConv },
        DEFAULT_SETTINGS,
      ),
    ).toBe('Time: 30m 0s');
    expect(
      rateWidget.render(
        { id: 'r2', type: 'session-cost-rate' },
        { data: { conversation_id: convId, cost: { total_usd: 1, total_duration_ms: 0 } }, sessionDurationMs: durConv },
        DEFAULT_SETTINGS,
      ),
    ).toBe('$2.00/hr');

    // session_id only
    const durSess = getSessionDurationMs({ session_id: convId, agent_state: 'idle' }, { now: t0, baseDirs: [dir], cacheDir });
    expect(durSess).toBe(1_800_000);

    // cost.total_duration_ms: 0 with no transcript renders ⏱ 0s and $--/hr (< 60s)
    const durZero = getSessionDurationMs(
      { conversation_id: 'no-transcript-conv', agent_state: 'idle', cost: { total_duration_ms: 0 } },
      { now: t0, baseDirs: [dir], cacheDir },
    );
    expect(durZero).toBe(0);
    expect(
      clockWidget.render(
        { id: 'c5', type: 'session-clock' },
        { sessionDurationMs: durZero },
        DEFAULT_SETTINGS,
      ),
    ).toBe('⏱ 0s');
    expect(
      rateWidget.render(
        { id: 'r3', type: 'session-cost-rate' },
        { data: { cost: { total_usd: 1 } }, sessionDurationMs: durZero },
        DEFAULT_SETTINGS,
      ),
    ).toBe('$--/hr');

    // Fresh conversation_id active cache: stays 0s while idle, advances 15s while working, freezes on idle
    const dIdle1 = getSessionDurationMs({ conversation_id: 'fresh-widget-conv', agent_state: 'idle' }, { now: t0, baseDirs: [dir], cacheDir });
    const dIdle2 = getSessionDurationMs({ conversation_id: 'fresh-widget-conv', agent_state: 'idle' }, { now: t0 + 60_000, baseDirs: [dir], cacheDir });
    expect(dIdle1).toBe(0);
    expect(dIdle2).toBe(0);
    getSessionDurationMs({ conversation_id: 'fresh-widget-conv', agent_state: 'working' }, { now: t0 + 60_000, baseDirs: [dir], cacheDir });
    const dAfterWork = getSessionDurationMs(
      { conversation_id: 'fresh-widget-conv', agent_state: 'idle' },
      { now: t0 + 75_000, baseDirs: [dir], cacheDir },
    );
    expect(
      clockWidget.render({ id: 'c6', type: 'session-clock' }, { sessionDurationMs: dIdle1 }, DEFAULT_SETTINGS),
    ).toBe('⏱ 0s');
    expect(
      clockWidget.render({ id: 'c7', type: 'session-clock' }, { sessionDurationMs: dAfterWork }, DEFAULT_SETTINGS),
    ).toBe('⏱ 15s');
    expect(
      rateWidget.render(
        { id: 'r4', type: 'session-cost-rate' },
        { data: { cost: { total_usd: 1 } }, sessionDurationMs: dAfterWork },
        DEFAULT_SETTINGS,
      ),
    ).toBe('$--/hr');
  });

  it('wires resolveTranscriptPath into resolveTokenSpeed for omitted and mismatched transcript paths and missed-transition recovery', () => {
    const dir = makeTmpDir();
    const cacheDir = path.join(dir, 'speed-cache');
    const inWidget = getWidget('input-speed')!;
    const outWidget = getWidget('output-speed')!;
    const totalWidget = getWidget('total-speed')!;

    // 1. Cold-start with ONLY conversation_id (no transcript_path)
    const convId = 'speed-conv-only';
    const logsDir = path.join(dir, 'brain', convId, '.system_generated', 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    fs.writeFileSync(
      path.join(logsDir, 'transcript.jsonl'),
      [
        JSON.stringify({
          step_index: 0,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-08T05:00:00Z',
          input_tokens: 1500,
          cache_read_tokens: 500,
          output_tokens: 500,
        }),
        JSON.stringify({
          step_index: 1,
          type: 'GENERIC',
          created_at: '2026-12-08T05:00:05Z',
        }),
      ].join('\n') + '\n',
    );

    const coldData: StatusJSON = {
      conversation_id: convId,
      agent_state: 'idle',
      context_window: { total_input_tokens: 2000, total_output_tokens: 500 },
    };
    const coldSpeed = resolveTokenSpeed(coldData, { cacheDir, baseDirs: [dir] });
    expect(coldSpeed).toEqual({ inputTps: 400, outputTps: 100, totalTps: 500, source: 'transcript' });
    expect(inWidget.render({ id: 'i1', type: 'input-speed' }, { data: coldData, tokenSpeed: coldSpeed }, DEFAULT_SETTINGS)).toBe('In: 400 tok/s');
    expect(outWidget.render({ id: 'o1', type: 'output-speed' }, { data: coldData, tokenSpeed: coldSpeed }, DEFAULT_SETTINGS)).toBe('Out: 100 tok/s');
    expect(totalWidget.render({ id: 't1', type: 'total-speed' }, { data: coldData, tokenSpeed: coldSpeed }, DEFAULT_SETTINGS)).toBe('Speed: 500 tok/s');

    // 2. Cold-start with mismatched legacy .gemini/antigravity/brain/<id>/transcript.jsonl
    const legacyConv = 'speed-legacy-swap';
    const geminiRoot = path.join(dir, '.gemini');
    const cliLogsDir = path.join(geminiRoot, 'antigravity-cli', 'brain', legacyConv, '.system_generated', 'logs');
    fs.mkdirSync(cliLogsDir, { recursive: true });
    fs.writeFileSync(
      path.join(cliLogsDir, 'transcript.jsonl'),
      [
        JSON.stringify({
          step_index: 0,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-08T05:01:00Z',
          input_tokens: 3000,
          output_tokens: 600,
        }),
        JSON.stringify({
          step_index: 1,
          type: 'GENERIC',
          created_at: '2026-12-08T05:01:10Z',
        }),
      ].join('\n') + '\n',
    );
    const legacyData: StatusJSON = {
      conversation_id: legacyConv,
      transcript_path: path.join(geminiRoot, 'antigravity', 'brain', legacyConv, 'transcript.jsonl'),
      agent_state: 'idle',
      context_window: { total_input_tokens: 3000, total_output_tokens: 600 },
    };
    const legacySpeed = resolveTokenSpeed(legacyData, { cacheDir, baseDirs: [] });
    expect(legacySpeed).toEqual({ inputTps: 300, outputTps: 60, totalTps: 360, source: 'transcript' });
    expect(inWidget.render({ id: 'i2', type: 'input-speed' }, { data: legacyData, tokenSpeed: legacySpeed }, DEFAULT_SETTINGS)).toBe('In: 300 tok/s');
    expect(outWidget.render({ id: 'o2', type: 'output-speed' }, { data: legacyData, tokenSpeed: legacySpeed }, DEFAULT_SETTINGS)).toBe('Out: 60 tok/s');
    expect(totalWidget.render({ id: 't2', type: 'total-speed' }, { data: legacyData, tokenSpeed: legacySpeed }, DEFAULT_SETTINGS)).toBe('Speed: 360 tok/s');

    // 3. Missed-transition recovery via getLatestPlannerStartMs with transcript_path omitted
    const missedConv = 'speed-missed-conv';
    const missedLogs = path.join(dir, 'brain', missedConv, '.system_generated', 'logs');
    fs.mkdirSync(missedLogs, { recursive: true });
    const missedTranscript = path.join(missedLogs, 'transcript.jsonl');
    const t0 = 1_700_000_000_000;
    fs.writeFileSync(
      missedTranscript,
      `${JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: new Date(t0 - 10_000).toISOString() })}\n`,
    );

    resolveTokenSpeed(
      {
        conversation_id: missedConv,
        agent_state: 'idle',
        context_window: { total_input_tokens: 1000, total_output_tokens: 100 },
      },
      { now: t0, cacheDir, baseDirs: [dir] },
    );

    // Planner started 4s after t0 without an intermediate working tick; idle tick at t0 + 9s
    fs.appendFileSync(
      missedTranscript,
      `${JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', created_at: new Date(t0 + 4_000).toISOString() })}\n`,
    );
    const missedRes = resolveTokenSpeed(
      {
        conversation_id: missedConv,
        agent_state: 'idle',
        context_window: { total_input_tokens: 3000, total_output_tokens: 600 },
      },
      { now: t0 + 9_000, cacheDir, baseDirs: [dir] },
    );
    expect(missedRes).not.toBeNull();
    expect(missedRes!.source).toBe('live');
    expect(missedRes!.inputTps).toBeCloseTo(400, 3);
    expect(missedRes!.outputTps).toBeCloseTo(100, 3);
    expect(missedRes!.totalTps).toBeCloseTo(500, 3);
  });
});

describe('extractEffortFromModelName, getLatestTranscriptEffort & resolveThinkingEffort', () => {
  it('extracts effort levels from parenthesized and delimited model names without false positives', () => {
    expect(extractEffortFromModelName('Gemini 4 Neon (High)')).toBe('high');
    expect(extractEffortFromModelName('Gemini 4 Neon (XHigh)')).toBe('xhigh');
    expect(extractEffortFromModelName('Claude Opus 5.5 (Low)')).toBe('low');
    expect(extractEffortFromModelName('gemini-4-neon-high')).toBe('high');
    expect(extractEffortFromModelName('gemini-4-neon-xhigh')).toBe('xhigh');
    expect(extractEffortFromModelName('claude_sonnet_medium')).toBe('medium');
    expect(extractEffortFromModelName('model/max')).toBe('max');

    expect(extractEffortFromModelName('Orchestrator (Neon)')).toBeNull();
    expect(extractEffortFromModelName('gemini-pro-orchestrator-neon')).toBeNull();
    expect(extractEffortFromModelName('gemini-3.8-pro')).toBeNull();
    expect(extractEffortFromModelName('maximus')).toBeNull();
    expect(extractEffortFromModelName('')).toBeNull();
    expect(extractEffortFromModelName(null)).toBeNull();
  });

  it('resolves transcript effort from latest PLANNER_RESPONSE and stops when latest model has no effort', () => {
    const dir = makeTmpDir();
    const t1 = path.join(dir, 't1.jsonl');
    fs.writeFileSync(
      t1,
      [
        JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-08T05:00:00Z' }),
        JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-low' }),
        JSON.stringify({ step_index: 2, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-xhigh' }),
        JSON.stringify({ step_index: 3, type: 'GENERIC' }),
      ].join('\n') + '\n',
    );
    expect(getLatestTranscriptEffort(t1)).toBe('xhigh');

    // If the latest PLANNER_RESPONSE uses a model without effort, do NOT fall back to older turns
    const t2 = path.join(dir, 't2.jsonl');
    fs.writeFileSync(
      t2,
      [
        JSON.stringify({ step_index: 0, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-high' }),
        JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', model: 'gemini-pro-orchestrator-neon' }),
      ].join('\n') + '\n',
    );
    expect(getLatestTranscriptEffort(t2)).toBeNull();

    // Direct entry.effort or object entry.model.effort takes precedence
    const t3 = path.join(dir, 't3.jsonl');
    fs.writeFileSync(
      t3,
      `${JSON.stringify({ step_index: 0, type: 'PLANNER_RESPONSE', effort: 'max', model: 'gemini-4-neon-low' })}\n`,
    );
    expect(getLatestTranscriptEffort(t3)).toBe('max');
    expect(getLatestTranscriptEffort(path.join(dir, 'missing.jsonl'))).toBeNull();
  });

  it('follows full resolveThinkingEffort precedence chain and conversation_id lookup', () => {
    const dir = makeTmpDir();
    const convId = 'effort-conv-1';
    const logsDir = path.join(dir, 'brain', convId, '.system_generated', 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    fs.writeFileSync(
      path.join(logsDir, 'transcript.jsonl'),
      `${JSON.stringify({ step_index: 0, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-high' })}\n`,
    );

    // 1. Explicit model.effort wins over model name and transcript
    expect(
      resolveThinkingEffort(
        {
          conversation_id: convId,
          model: { id: 'gemini-4-neon-low', display_name: 'Gemini 4 Neon (Medium)', effort: 'xhigh' },
        },
        [dir],
      ),
    ).toBe('xhigh');

    // 2. model.display_name / model.id / string model parsed before transcript
    expect(
      resolveThinkingEffort(
        { conversation_id: convId, model: { display_name: 'Gemini 4 Neon (Medium)' } },
        [dir],
      ),
    ).toBe('medium');
    expect(
      resolveThinkingEffort(
        { conversation_id: convId, model: { id: 'gemini-4-neon-low', display_name: 'Custom Model' } },
        [dir],
      ),
    ).toBe('low');
    expect(
      resolveThinkingEffort({ conversation_id: convId, model: 'Claude Opus 5.5 (Max)' }, [dir]),
    ).toBe('max');

    // 3. Orchestrator (Neon) has no effort in model field -> resolves from conversation_id transcript
    expect(
      resolveThinkingEffort(
        {
          conversation_id: convId,
          model: { id: 'Orchestrator (Neon)', display_name: 'Orchestrator (Neon)' },
        },
        [dir],
      ),
    ).toBe('high');

    // 4. Missing transcript -> null
    expect(
      resolveThinkingEffort(
        {
          conversation_id: 'non-existent-conv',
          model: { id: 'Orchestrator (Neon)', display_name: 'Orchestrator (Neon)' },
        },
        [dir],
      ),
    ).toBeNull();
  });
});
