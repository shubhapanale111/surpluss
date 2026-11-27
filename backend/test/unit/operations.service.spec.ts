/**
 * operations.service.spec.ts
 *
 * Unit tests for OperationsService.
 *
 * Coverage:
 *  ✅ listEvents delegates to repo with correct limit/offset
 *  ✅ getEvent returns event + attempts merged
 *  ✅ getEvent throws NotFoundException for unknown id
 *  ✅ retryEvent resets a FAILED event with fresh budget
 *  ✅ retryEvent returns queued=false for non-FAILED events
 *  ✅ retryEvent throws NotFoundException for unknown id
 *  ✅ Manual retry keeps max_attempts additive (attempt numbers don't reset)
 */

import { describe, it, expect, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { OperationsService } from '../../src/modules/operations/operations/operations.service.js';
import type { IEventRepository, EventRecord } from '../../src/modules/event/domain/event-repository.interface.js';
import type { IAttemptRepository, AttemptRecord } from '../../src/modules/attempt/domain/attempt-repository.interface.js';
import { EventStatus } from '../../src/common/enums/index.js';

// ── Helpers ────────────────────────────────────────────────────────────────

function makeEventRecord(overrides: Partial<EventRecord> = {}): EventRecord {
  return {
    id: 'evt_001',
    type: 'order.created',
    payload: {},
    status: EventStatus.FAILED,
    attemptCount: 5,
    maxAttempts: 5,
    lastError: 'Simulated permanent failure',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeAttempt(n: number): AttemptRecord {
  return {
    id: `att-${n}`,
    eventId: 'evt_001',
    attemptNumber: n,
    workerId: 'worker-1',
    startedAt: new Date(),
    finishedAt: new Date(),
    status: n < 5 ? 'RETRYING' : 'FAILED',
    error: n < 5 ? 'transient' : 'permanent',
  };
}

function makeService(eventRecord: EventRecord | null, attempts: AttemptRecord[] = []) {
  const eventRepo: Partial<IEventRepository> = {
    listAll: vi.fn().mockResolvedValue(eventRecord ? [eventRecord] : []),
    findById: vi.fn().mockResolvedValue(eventRecord),
    resetForRetry: vi.fn().mockResolvedValue(undefined),
  };
  const attemptRepo: Partial<IAttemptRepository> = {
    listByEvent: vi.fn().mockResolvedValue(attempts),
  };
  const config = { get: vi.fn().mockReturnValue(5) };

  const service = new OperationsService(
    eventRepo as IEventRepository,
    attemptRepo as IAttemptRepository,
    config as unknown as Parameters<typeof OperationsService.prototype['listEvents']>[0],
  );
  Reflect.set(service, 'eventRepo', eventRepo);
  Reflect.set(service, 'attemptRepo', attemptRepo);
  Reflect.set(service, 'config', config);

  return { service, eventRepo, attemptRepo };
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('OperationsService — listEvents', () => {
  it('calls listAll with correct limit and offset', async () => {
    const { service, eventRepo } = makeService(makeEventRecord());
    await service.listEvents(20, 40);
    expect(eventRepo.listAll).toHaveBeenCalledWith(20, 40);
  });

  it('returns empty array when no events', async () => {
    const { service } = makeService(null);
    const result = await service.listEvents(50, 0);
    expect(result).toEqual([]);
  });
});

describe('OperationsService — getEvent', () => {
  it('returns event with merged attempts', async () => {
    const attempts = [makeAttempt(1), makeAttempt(2)];
    const { service } = makeService(makeEventRecord(), attempts);
    const detail = await service.getEvent('evt_001');
    expect(detail.id).toBe('evt_001');
    expect(detail.attempts).toHaveLength(2);
    expect(detail.attempts[0].attemptNumber).toBe(1);
  });

  it('throws NotFoundException for unknown eventId', async () => {
    const { service } = makeService(null);
    await expect(service.getEvent('evt_unknown')).rejects.toThrow(NotFoundException);
  });

  it('returns empty attempts array when no history yet', async () => {
    const { service } = makeService(makeEventRecord(), []);
    const detail = await service.getEvent('evt_001');
    expect(detail.attempts).toEqual([]);
  });
});

describe('OperationsService — retryEvent', () => {
  it('resets a FAILED event and returns queued=true', async () => {
    const failedEvent = makeEventRecord({ status: EventStatus.FAILED, maxAttempts: 5 });
    const { service, eventRepo } = makeService(failedEvent);

    const result = await service.retryEvent('evt_001');

    expect(result).toEqual({ queued: true });
    // maxAttempts should be old(5) + fresh budget(5) = 10
    expect(eventRepo.resetForRetry).toHaveBeenCalledWith('evt_001', 5, 10);
  });

  it('returns queued=false for a PENDING event (not retryable)', async () => {
    const pendingEvent = makeEventRecord({ status: EventStatus.PENDING });
    const { service, eventRepo } = makeService(pendingEvent);

    const result = await service.retryEvent('evt_001');

    expect(result).toEqual({ queued: false });
    expect(eventRepo.resetForRetry).not.toHaveBeenCalled();
  });

  it('returns queued=false for a PROCESSING event', async () => {
    const { service } = makeService(makeEventRecord({ status: EventStatus.PROCESSING }));
    expect(await service.retryEvent('evt_001')).toEqual({ queued: false });
  });

  it('returns queued=false for a COMPLETED event', async () => {
    const { service } = makeService(makeEventRecord({ status: EventStatus.COMPLETED }));
    expect(await service.retryEvent('evt_001')).toEqual({ queued: false });
  });

  it('throws NotFoundException for unknown eventId', async () => {
    const { service } = makeService(null);
    await expect(service.retryEvent('evt_unknown')).rejects.toThrow(NotFoundException);
  });

  it('additively increases maxAttempts (attempt numbers keep growing)', async () => {
    // Scenario: event has used 8 attempts and maxAttempts=8.
    // Manual retry gives fresh budget of 5 → new maxAttempts = 13.
    const exhaustedEvent = makeEventRecord({
      status: EventStatus.FAILED,
      attemptCount: 8,
      maxAttempts: 8,
    });
    const { service, eventRepo } = makeService(exhaustedEvent);
    await service.retryEvent('evt_001');
    expect(eventRepo.resetForRetry).toHaveBeenCalledWith('evt_001', 5, 13);
  });
});
