import { Injectable } from '@nestjs/common';
import { SimulationMode } from '../../../common/enums/index.js';
import { parseSimulationSpec } from '../domain/simulation-spec.js';
import { sleep } from '../../../common/utils/backoff.util.js';

export class SimulationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SimulationError';
  }
}

@Injectable()
export class SimulationEngineService {
  /**
   * Runs the simulation for the given attempt number.
   * Throws SimulationError if this attempt should fail.
   * Maintains the heartbeat callback during slow events so the lease never expires.
   *
   * @param simulate   raw simulate string from event data
   * @param attemptNumber  current 1-based attempt number (monotonically increasing)
   * @param heartbeat  optional async fn called every heartbeatIntervalMs during slow events
   * @param heartbeatIntervalMs  interval between heartbeats (ms)
   */
  async run(
    simulate: string | undefined,
    attemptNumber: number,
    heartbeat?: () => Promise<void>,
    heartbeatIntervalMs = 10_000,
  ): Promise<void> {
    const spec = parseSimulationSpec(simulate);

    switch (spec.mode) {
      case SimulationMode.OK:
        return; // immediate success

      case SimulationMode.ALWAYS_FAIL:
        throw new SimulationError('Simulated permanent failure (always_fail)');

      case SimulationMode.FAIL_THEN_SUCCEED:
        // Fail on the first N attempts (by attempt number, not 0-indexed count)
        if (attemptNumber <= spec.param) {
          throw new SimulationError(
            `Simulated transient failure (attempt ${attemptNumber} of ${spec.param})`,
          );
        }
        return; // succeeds from attempt N+1 onward

      case SimulationMode.SLOW: {
        // Sleep for spec.param seconds, pinging heartbeat periodically.
        // This ensures the lease stays alive even if spec.param > LEASE_MS/1000.
        const totalMs = spec.param * 1_000;
        const start = Date.now();
        while (Date.now() - start < totalMs) {
          const remaining = totalMs - (Date.now() - start);
          const wait = Math.min(heartbeatIntervalMs, remaining);
          if (wait > 0) await sleep(wait);
          if (heartbeat && Date.now() - start < totalMs) {
            await heartbeat();
          }
        }
        return;
      }
    }
  }
}
