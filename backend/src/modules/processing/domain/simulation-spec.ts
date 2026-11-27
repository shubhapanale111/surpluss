import { SimulationMode } from '../../../common/enums/index.js';

export interface SimulationSpec {
  mode: SimulationMode;
  param: number; // N for fail_then_succeed:N or slow:N; 0 otherwise
}

/**
 * Parses the simulate field from event data payload.
 * Defaults to { mode: OK, param: 0 } when absent or unrecognised.
 */
export function parseSimulationSpec(simulate?: string): SimulationSpec {
  if (!simulate || simulate === 'ok') {
    return { mode: SimulationMode.OK, param: 0 };
  }
  if (simulate === 'always_fail') {
    return { mode: SimulationMode.ALWAYS_FAIL, param: 0 };
  }
  const failMatch = simulate.match(/^fail_then_succeed:(\d+)$/);
  if (failMatch) {
    return { mode: SimulationMode.FAIL_THEN_SUCCEED, param: parseInt(failMatch[1], 10) };
  }
  const slowMatch = simulate.match(/^slow:(\d+)$/);
  if (slowMatch) {
    return { mode: SimulationMode.SLOW, param: parseInt(slowMatch[1], 10) };
  }
  // Unknown simulate value → treat as ok
  return { mode: SimulationMode.OK, param: 0 };
}
