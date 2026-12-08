import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../types/Settings';
import type { StatusJSON } from '../types/StatusJSON';
import { clearTokenSpeedCache, resolveTokenSpeed } from '../utils/token-speed';
import {
  getLatestPlannerStartMs,
  getSessionDurationMs,
  getTranscriptTokenSpeeds,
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
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('getSessionDurationMs & transcript tail parsing', () => {
  it('parses Antigravity created_at and legacy timestamp fields', () => {
    const dir = makeTmpDir();
    const t1 = path.join(dir, 't1.jsonl');
    const t2 = path.join(dir, 't2.jsonl');
    const startedAt = new Date(Date.now() - 45_000).toISOString();

    fs.writeFileSync(t1, `${JSON.stringify({ step_index: 0, created_at: startedAt })}\n`);
    fs.writeFileSync(t2, `${JSON.stringify({ step_index: 0, timestamp: startedAt })}\n`);

    const d1 = getSessionDurationMs({ transcript_path: t1 });
    const d2 = getSessionDurationMs({ transcript_path: t2 });
    expect(d1).not.toBeNull();
    expect(d2).not.toBeNull();
    expect(d1!).toBeGreaterThanOrEqual(44_000);
    expect(d1!).toBeLessThan(60_000);
    expect(d2!).toBeGreaterThanOrEqual(44_000);
    expect(d2!).toBeLessThan(60_000);
  });

  it('extracts created_at when line 1 exceeds 8 KB and falls back to birthtime on unparseable line 1', () => {
    const dir = makeTmpDir();
    const longFile = path.join(dir, 'long.jsonl');
    const startedAt = new Date(Date.now() - 90_000).toISOString();
    const longLine = JSON.stringify({
      step_index: 0,
      source: 'USER_EXPLICIT',
      type: 'USER_INPUT',
      created_at: startedAt,
      content: 'x'.repeat(12_000),
    });
    expect(Buffer.byteLength(longLine, 'utf8')).toBeGreaterThan(8192);
    fs.writeFileSync(longFile, `${longLine}\n`);

    const dLong = getSessionDurationMs({ transcript_path: longFile });
    expect(dLong).not.toBeNull();
    expect(dLong!).toBeGreaterThanOrEqual(89_000);
    expect(dLong!).toBeLessThan(110_000);

    const corruptFile = path.join(dir, 'corrupt.jsonl');
    fs.writeFileSync(corruptFile, 'not-json-without-timestamp\n');
    const dCorrupt = getSessionDurationMs({ transcript_path: corruptFile });
    expect(dCorrupt).not.toBeNull();
    expect(dCorrupt!).toBeGreaterThanOrEqual(0);
    expect(dCorrupt!).toBeLessThan(10_000);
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

  it('ignores escaped \\"timestamp\\" inside truncated content when created_at appears later', () => {
    const dir = makeTmpDir();
    const transcript = path.join(dir, 'escaped.jsonl');
    const realStart = new Date(Date.now() - 30_000).toISOString();
    const content = `discussed \\"timestamp\\": \\"2020-01-01T00:00:00Z\\" ${'z'.repeat(9000)}`;
    const line = `{"step_index":0,"content":"${content}","created_at":"${realStart}"}`;
    fs.writeFileSync(transcript, `${line}\n`);

    const dur = getSessionDurationMs({ transcript_path: transcript });
    expect(dur).not.toBeNull();
    // Should fall back to birthtimeMs (<10s) rather than matching 2020-01-01 inside escaped content
    expect(dur!).toBeLessThan(15_000);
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
});
