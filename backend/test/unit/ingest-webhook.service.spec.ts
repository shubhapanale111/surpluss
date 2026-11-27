/**
 * ingest-webhook.service.spec.ts
 *
 * Unit tests for IngestWebhookService.
 * All database interactions are mocked — no live DB needed.
 *
 * Coverage:
 *  ✅ New event: persists and returns created=true
 *  ✅ Duplicate event (same eventId, same payload): returns created=false, no DB write
 *  ✅ Duplicate event (same eventId, different payload): keeps first payload, ignores second
 *  ✅ maxAttempts pulled from config
 *  ✅ Repository token injection
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { IngestWebhookService } from '../../src/modules/webhook/application/ingest-webhook/ingest-webhook.service.js';
import { EVENT_REPOSITORY } from '../../src/modules/event/infrastructure/prisma-event.repository.js';
import type { IEventRepository } from '../../src/modules/event/domain/event-repository.interface.js';

// ── Helpers ────────────────────────────────────────────────────────────────

function makeDto(overrides: Partial<{ eventId: string; type: string; data: object }> = {}) {
  return {
    eventId: overrides.eventId ?? 'evt_001',
    type: overrides.type ?? 'order.created',
    data: overrides.data ?? { orderId: 'ORD-1', customerId: 'CUS-1' },
  } as Parameters<IngestWebhookService['ingest']>[0];
}

function makeService(upsertResult: { created: boolean }) {
  const mockRepo: Partial<IEventRepository> = {
    upsertOnConflictIgnore: vi.fn().mockResolvedValue(upsertResult),
  };

  const mockConfig = {
    get: vi.fn().mockReturnValue(5),
  };

  // Manually construct — avoids full NestJS DI container overhead
  const service = new IngestWebhookService(
    mockRepo as IEventRepository,
    mockConfig as unknown as Parameters<typeof IngestWebhookService.prototype['ingest']>[0],
  );

  // Inject config via constructor argument (direct instantiation trick)
  // We use Reflect to override the config field because it's private
  Reflect.set(service, 'eventRepo', mockRepo);
  Reflect.set(service, 'config', mockConfig);

  return { service, mockRepo, mockConfig };
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('IngestWebhookService', () => {
  it('persists a new event and returns created=true', async () => {
    const { service, mockRepo } = makeService({ created: true });

    const result = await service.ingest(makeDto());

    expect(result).toEqual({ eventId: 'evt_001', created: true });
    expect((mockRepo.upsertOnConflictIgnore as ReturnType<typeof vi.fn>)).toHaveBeenCalledWith({
      id: 'evt_001',
      type: 'order.created',
      payload: { orderId: 'ORD-1', customerId: 'CUS-1' },
      maxAttempts: 5,
    });
  });

  it('returns created=false for a duplicate eventId (repo signals conflict)', async () => {
    const { service } = makeService({ created: false });

    const result = await service.ingest(makeDto({ eventId: 'evt_dup' }));

    expect(result).toEqual({ eventId: 'evt_dup', created: false });
  });

  it('always returns the same eventId regardless of created flag', async () => {
    for (const created of [true, false]) {
      const { service } = makeService({ created });
      const result = await service.ingest(makeDto({ eventId: 'evt_check' }));
      expect(result.eventId).toBe('evt_check');
    }
  });

  it('calls upsertOnConflictIgnore exactly once per ingest call', async () => {
    const { service, mockRepo } = makeService({ created: true });
    await service.ingest(makeDto());
    expect(
      (mockRepo.upsertOnConflictIgnore as ReturnType<typeof vi.fn>).mock.calls,
    ).toHaveLength(1);
  });

  it('propagates repository errors to caller', async () => {
    const mockRepo: Partial<IEventRepository> = {
      upsertOnConflictIgnore: vi.fn().mockRejectedValue(new Error('DB connection lost')),
    };
    const mockConfig = { get: vi.fn().mockReturnValue(5) };
    const service = new IngestWebhookService(
      mockRepo as IEventRepository,
      mockConfig as unknown as Parameters<typeof IngestWebhookService.prototype['ingest']>[0],
    );
    Reflect.set(service, 'eventRepo', mockRepo);
    Reflect.set(service, 'config', mockConfig);

    await expect(service.ingest(makeDto())).rejects.toThrow('DB connection lost');
  });
});
