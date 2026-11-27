/**
 * process-event.service.spec.ts
 *
 * Unit tests for ProcessEventService — the core processing orchestrator.
 * All collaborators are mocked.
 *
 * Coverage:
 *  ✅ Positive: event succeeds → processed_orders written, status COMPLETED
 *  ✅ Negative (transient): event fails, attempts remaining → retry scheduled
 *  ✅ Negative (exhausted): event fails, no attempts left → permanently FAILED
 *  ✅ Idempotency: insertIfAbsent called even on crash-replay (attempt already exists)
 *  ✅ Simulation error propagated correctly through the pipeline
 *  ✅ Attempt record created then closed for every execution path
 *  ✅ orderId defaults to eventId when not in payload
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ProcessEventService } from '../../src/modules/processing/application/process-event/process-event.service.js';
import { SimulationEngineService, SimulationError } from '../../src/modules/processing/application/simulation-engine.service.js';
import { StructuredLoggerService } from '../../src/common/logger/structured-logger.service.js';
import type { IEventRepository, ClaimableEvent } from '../../src/modules/event/domain/event-repository.interface.js';
import type { IAttemptRepository } from '../../src/modules/attempt/domain/attempt-repository.interface.js';
import type { IProcessedOrderRepository } from '../../src/modules/processing/domain/processed-order-repository.interface.js';

// ── Factory helpers ────────────────────────────────────────────────────────

function makeEvent(overrides: Partial<ClaimableEvent> = {}): ClaimableEvent {
  return {
    id: 'evt_001',
    type: 'order.created',
    payload: { orderId: 'ORD-1', customerId: 'CUS-1' },
    attemptCount: 1,
    maxAttempts: 5,
    lockedBy: 'worker-1',
    ...overrides,
  };
}

function makeMocks(simulateResult: 'success' | Error = 'success') {
  const eventRepo: Partial<IEventRepository> = {
    markCompleted: vi.fn().mockResolvedValue(undefined),
    markFailed: vi.fn().mockResolvedValue(undefined),
    scheduleRetry: vi.fn().mockResolvedValue(undefined),
  };

  const attemptRepo: Partial<IAttemptRepository> = {
    create: vi.fn().mockResolvedValue('attempt-id-123'),
    complete: vi.fn().mockResolvedValue(undefined),
  };

  const orderRepo: Partial<IProcessedOrderRepository> = {
    insertIfAbsent: vi.fn().mockResolvedValue({ inserted: true }),
  };

  const simulation = new SimulationEngineService();
  vi.spyOn(simulation, 'run').mockImplementation(async () => {
    if (simulateResult instanceof Error) throw simulateResult;
  });

  const logger = new StructuredLoggerService('Test');
  vi.spyOn(logger, 'log').mockReturnValue(undefined);
  vi.spyOn(logger, 'warn').mockReturnValue(undefined);
  vi.spyOn(logger, 'error').mockReturnValue(undefined);

  const config = { get: vi.fn().mockImplementation((key: string, def: unknown) => {
    if (key === 'worker.id') return 'worker-test';
    if (key === 'worker.backoffBaseMs') return 1000;
    if (key === 'worker.heartbeatMs') return 10_000;
    return def;
  })};

  const service = new ProcessEventService(
    eventRepo as IEventRepository,
    attemptRepo as IAttemptRepository,
    orderRepo as IProcessedOrderRepository,
    simulation,
    logger,
    config as unknown as Parameters<typeof ProcessEventService.prototype['execute']>[0],
  );
  Reflect.set(service, 'eventRepo', eventRepo);
  Reflect.set(service, 'attemptRepo', attemptRepo);
  Reflect.set(service, 'orderRepo', orderRepo);
  Reflect.set(service, 'simulation', simulation);
  Reflect.set(service, 'logger', logger);
  Reflect.set(service, 'config', config);
  Reflect.set(service, 'workerId', 'worker-test');
  Reflect.set(service, 'backoffBaseMs', 1000);

  return { service, eventRepo, attemptRepo, orderRepo, simulation };
}

const noop = async () => {};

// ── Tests ──────────────────────────────────────────────────────────────────

describe('ProcessEventService — success path', () => {
  it('creates attempt record, writes processed_orders, marks COMPLETED', async () => {
    const { service, eventRepo, attemptRepo, orderRepo } = makeMocks('success');
    await service.execute(makeEvent(), noop);

    expect(attemptRepo.create).toHaveBeenCalledWith({
      eventId: 'evt_001',
      attemptNumber: 1,
      workerId: 'worker-test',
    });
    expect(orderRepo.insertIfAbsent).toHaveBeenCalledWith('ORD-1', 'evt_001');
    expect(eventRepo.markCompleted).toHaveBeenCalledWith('evt_001');
    expect(attemptRepo.complete).toHaveBeenCalledWith('attempt-id-123', 'SUCCESS');
  });

  it('defaults orderId to eventId when payload has no orderId', async () => {
    const { service, orderRepo } = makeMocks('success');
    await service.execute(
      makeEvent({ id: 'evt_no_order', payload: { customerId: 'CUS-1' } }),
      noop,
    );
    expect(orderRepo.insertIfAbsent).toHaveBeenCalledWith('evt_no_order', 'evt_no_order');
  });

  it('never calls markFailed or scheduleRetry on success', async () => {
    const { service, eventRepo } = makeMocks('success');
    await service.execute(makeEvent(), noop);
    expect(eventRepo.markFailed).not.toHaveBeenCalled();
    expect(eventRepo.scheduleRetry).not.toHaveBeenCalled();
  });
});

describe('ProcessEventService — transient failure (retryable)', () => {
  it('schedules retry when attempts < maxAttempts', async () => {
    const err = new SimulationError('Transient failure');
    const { service, eventRepo, attemptRepo, orderRepo } = makeMocks(err);

    await service.execute(makeEvent({ attemptCount: 2, maxAttempts: 5 }), noop);

    expect(eventRepo.scheduleRetry).toHaveBeenCalledWith(
      'evt_001',
      'Transient failure',
      expect.any(Date),
    );
    expect(attemptRepo.complete).toHaveBeenCalledWith('attempt-id-123', 'RETRYING', 'Transient failure');
    expect(eventRepo.markFailed).not.toHaveBeenCalled();
    expect(orderRepo.insertIfAbsent).not.toHaveBeenCalled();
  });

  it('nextRetryAt is in the future', async () => {
    const err = new SimulationError('temp fail');
    const { service, eventRepo } = makeMocks(err);
    const before = new Date();

    await service.execute(makeEvent({ attemptCount: 1, maxAttempts: 5 }), noop);

    const [, , nextRetryAt] = (eventRepo.scheduleRetry as ReturnType<typeof vi.fn>).mock.calls[0] as [string, string, Date];
    expect(nextRetryAt.getTime()).toBeGreaterThan(before.getTime());
  });
});

describe('ProcessEventService — permanent failure (exhausted)', () => {
  it('marks FAILED when attemptCount === maxAttempts', async () => {
    const err = new SimulationError('always fail');
    const { service, eventRepo, attemptRepo, orderRepo } = makeMocks(err);

    // attempt 5 of 5 → exhausted
    await service.execute(makeEvent({ attemptCount: 5, maxAttempts: 5 }), noop);

    expect(eventRepo.markFailed).toHaveBeenCalledWith('evt_001', 'always fail');
    expect(attemptRepo.complete).toHaveBeenCalledWith('attempt-id-123', 'FAILED', 'always fail');
    expect(eventRepo.scheduleRetry).not.toHaveBeenCalled();
    expect(orderRepo.insertIfAbsent).not.toHaveBeenCalled();
  });

  it('marks FAILED when attemptCount exceeds maxAttempts (edge case)', async () => {
    const err = new SimulationError('always fail');
    const { service, eventRepo } = makeMocks(err);
    await service.execute(makeEvent({ attemptCount: 10, maxAttempts: 5 }), noop);
    expect(eventRepo.markFailed).toHaveBeenCalled();
  });
});

describe('ProcessEventService — crash-replay idempotency', () => {
  it('calls insertIfAbsent even when attempt is a replay (ON CONFLICT DO NOTHING at DB level)', async () => {
    // Simulate: worker crashed after writing processed_orders but before markCompleted.
    // On replay, insertIfAbsent is called again — the DB-level unique constraint ensures safety.
    const { service, orderRepo } = makeMocks('success');
    await service.execute(makeEvent({ attemptCount: 2 }), noop);
    expect(orderRepo.insertIfAbsent).toHaveBeenCalledOnce();
  });
});
