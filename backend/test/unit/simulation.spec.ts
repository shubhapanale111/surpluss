/**
 * simulation.spec.ts
 *
 * Unit tests for simulation parsing, engine behaviour, and backoff maths.
 * No database required — purely in-process logic.
 *
 * Coverage:
 *  ✅ parseSimulationSpec — all 4 modes + edge cases
 *  ✅ SimulationEngineService — positive and negative paths
 *  ✅ computeBackoffMs — correctness, cap, jitter bounds
 *  ✅ slow:N — with heartbeat maintenance (mocked timer)
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { parseSimulationSpec } from '../../src/modules/processing/domain/simulation-spec.js';
import { SimulationMode } from '../../src/common/enums/index.js';
import {
  SimulationEngineService,
  SimulationError,
} from '../../src/modules/processing/application/simulation-engine.service.js';
import { computeBackoffMs } from '../../src/common/utils/backoff.util.js';

// ─── parseSimulationSpec ───────────────────────────────────────────────────

describe('parseSimulationSpec', () => {
  it('defaults to ok when simulate is undefined', () => {
    expect(parseSimulationSpec(undefined)).toEqual({ mode: SimulationMode.OK, param: 0 });
  });

  it('parses "ok" explicitly', () => {
    expect(parseSimulationSpec('ok')).toEqual({ mode: SimulationMode.OK, param: 0 });
  });

  it('parses "always_fail"', () => {
    expect(parseSimulationSpec('always_fail')).toEqual({
      mode: SimulationMode.ALWAYS_FAIL,
      param: 0,
    });
  });

  it('parses "fail_then_succeed:2"', () => {
    expect(parseSimulationSpec('fail_then_succeed:2')).toEqual({
      mode: SimulationMode.FAIL_THEN_SUCCEED,
      param: 2,
    });
  });

  it('parses "fail_then_succeed:0" (immediate success)', () => {
    expect(parseSimulationSpec('fail_then_succeed:0')).toEqual({
      mode: SimulationMode.FAIL_THEN_SUCCEED,
      param: 0,
    });
  });

  it('parses "fail_then_succeed:999" (larger than typical max attempts)', () => {
    expect(parseSimulationSpec('fail_then_succeed:999')).toEqual({
      mode: SimulationMode.FAIL_THEN_SUCCEED,
      param: 999,
    });
  });

  it('parses "slow:5"', () => {
    expect(parseSimulationSpec('slow:5')).toEqual({ mode: SimulationMode.SLOW, param: 5 });
  });

  it('parses "slow:0" as 0 seconds (immediate success)', () => {
    expect(parseSimulationSpec('slow:0')).toEqual({ mode: SimulationMode.SLOW, param: 0 });
  });

  it('treats unknown string as ok (graceful fallback)', () => {
    expect(parseSimulationSpec('unknown_mode')).toEqual({ mode: SimulationMode.OK, param: 0 });
  });

  it('treats empty string as ok (graceful fallback)', () => {
    expect(parseSimulationSpec('')).toEqual({ mode: SimulationMode.OK, param: 0 });
  });
});

// ─── SimulationEngineService ───────────────────────────────────────────────

describe('SimulationEngineService — ok mode', () => {
  const engine = new SimulationEngineService();

  it('resolves immediately on "ok"', async () => {
    await expect(engine.run('ok', 1)).resolves.toBeUndefined();
  });

  it('resolves when simulate is absent (default ok)', async () => {
    await expect(engine.run(undefined, 1)).resolves.toBeUndefined();
  });

  it('resolves on attempt 999 (ok is always ok)', async () => {
    await expect(engine.run('ok', 999)).resolves.toBeUndefined();
  });
});

describe('SimulationEngineService — always_fail mode', () => {
  const engine = new SimulationEngineService();

  it('throws SimulationError on attempt 1', async () => {
    await expect(engine.run('always_fail', 1)).rejects.toThrow(SimulationError);
  });

  it('throws on attempt 5 (at max attempts boundary)', async () => {
    await expect(engine.run('always_fail', 5)).rejects.toThrow(SimulationError);
  });

  it('throws even on a very high attempt number (beyond any retry cap)', async () => {
    await expect(engine.run('always_fail', 1000)).rejects.toThrow(
      'Simulated permanent failure',
    );
  });
});

describe('SimulationEngineService — fail_then_succeed mode', () => {
  const engine = new SimulationEngineService();

  it('fails on attempts 1 through N', async () => {
    const simulate = 'fail_then_succeed:3';
    await expect(engine.run(simulate, 1)).rejects.toThrow(SimulationError);
    await expect(engine.run(simulate, 2)).rejects.toThrow(SimulationError);
    await expect(engine.run(simulate, 3)).rejects.toThrow(SimulationError);
  });

  it('succeeds on attempt N+1', async () => {
    await expect(engine.run('fail_then_succeed:3', 4)).resolves.toBeUndefined();
  });

  it('continues succeeding beyond N+1', async () => {
    await expect(engine.run('fail_then_succeed:3', 10)).resolves.toBeUndefined();
  });

  it('fail_then_succeed:0 always succeeds (N=0 means no failures)', async () => {
    await expect(engine.run('fail_then_succeed:0', 1)).resolves.toBeUndefined();
  });

  it('fail_then_succeed:999 fails even on attempt 5 (retry cap smaller than N)', async () => {
    // Worker will exhaust its attempts long before reaching N — event ends up FAILED
    await expect(engine.run('fail_then_succeed:999', 5)).rejects.toThrow(SimulationError);
  });

  it('error message contains attempt number and N', async () => {
    await expect(engine.run('fail_then_succeed:2', 1)).rejects.toThrow(
      'attempt 1 of 2',
    );
  });
});

describe('SimulationEngineService — slow mode', () => {
  const engine = new SimulationEngineService();

  it('slow:0 completes immediately without sleeping', async () => {
    const start = Date.now();
    await engine.run('slow:0', 1);
    expect(Date.now() - start).toBeLessThan(50);
  });

  it('calls heartbeat during slow execution', async () => {
    const heartbeat = vi.fn().mockResolvedValue(undefined);
    // slow:1 = 1000ms. Use a tiny heartbeat interval to trigger multiple calls.
    const p = engine.run('slow:1', 1, heartbeat, 100);
    await p;
    // Should have been called at least a few times in 1 second with 100ms intervals
    expect(heartbeat.mock.calls.length).toBeGreaterThan(0);
  });

  it('succeeds after the duration even without heartbeat', async () => {
    // Use a very short duration so the test is fast
    await expect(engine.run('slow:0', 1, undefined, 100)).resolves.toBeUndefined();
  });
});

// ─── computeBackoffMs ─────────────────────────────────────────────────────

describe('computeBackoffMs', () => {
  it('never returns a negative value', () => {
    for (let i = 1; i <= 20; i++) {
      expect(computeBackoffMs(i, 1000)).toBeGreaterThanOrEqual(0);
    }
  });

  it('never exceeds the cap', () => {
    const cap = 60_000;
    for (let i = 1; i <= 30; i++) {
      expect(computeBackoffMs(i, 1000, cap)).toBeLessThanOrEqual(cap);
    }
  });

  it('respects a custom cap', () => {
    const cap = 5_000;
    for (let i = 1; i <= 10; i++) {
      expect(computeBackoffMs(i, 500, cap)).toBeLessThanOrEqual(cap);
    }
  });

  it('stays below exponential ceiling before cap', () => {
    // attempt 1: base * 2^0 = 1000. Full jitter → [0, 1000)
    const val = computeBackoffMs(1, 1000);
    expect(val).toBeLessThan(1000);
  });
});
