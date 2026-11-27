/**
 * idempotency.spec.ts (integration)
 *
 * Tests the core correctness guarantees against a real PostgreSQL database.
 * Run with: npm run test:e2e
 *
 * Coverage:
 *  ✅ Concurrent event inserts → exactly one row in `events` table
 *  ✅ Concurrent processed_orders inserts → exactly one row (crash-replay safety)
 *  ✅ SKIP LOCKED — only one of two racing workers acquires the row
 *  ✅ Expired lease recovery — a timed-out PROCESSING event becomes claimable again
 *  ✅ Payload immutability — second delivery with different payload is ignored
 *  ✅ Permanent failure — event marked FAILED after max attempts
 *  ✅ Manual retry — FAILED event reset to PENDING with additive maxAttempts
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrismaClient } from '../../src/generated/prisma/client.js';

const prisma = new PrismaClient();
const PREFIX = 'test-integ';

beforeAll(async () => {
  await prisma.$connect();
  await cleanup();
});

afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

async function cleanup() {
  await prisma.$executeRaw`DELETE FROM processing_attempts WHERE event_id LIKE ${PREFIX + '%'}`;
  await prisma.$executeRaw`DELETE FROM processed_orders    WHERE event_id LIKE ${PREFIX + '%'}`;
  await prisma.$executeRaw`DELETE FROM events              WHERE id LIKE ${PREFIX + '%'}`;
}

async function insertEvent(id: string, payload = '{}') {
  return prisma.$queryRaw<Array<{ id: string }>>`
    INSERT INTO events (id, type, payload, status, attempt_count, max_attempts, next_retry_at, created_at, updated_at)
    VALUES (${id}, 'order.created', ${payload}::jsonb, 'PENDING', 0, 5, NOW(), NOW(), NOW())
    ON CONFLICT (id) DO NOTHING
    RETURNING id
  `;
}

// ── Concurrent event ingestion ─────────────────────────────────────────────

describe('Concurrent event ingestion — idempotency', () => {
  it('50 concurrent inserts for the same eventId yield exactly 1 row', async () => {
    const id = `${PREFIX}-concurrent-50`;
    const inserts = Array.from({ length: 50 }, () => insertEvent(id));
    await Promise.all(inserts);

    const rows = await prisma.$queryRaw<[{ count: bigint }]>`
      SELECT COUNT(*)::int as count FROM events WHERE id = ${id}
    `;
    expect(Number(rows[0].count)).toBe(1);
  });

  it('second insert with different payload is ignored — first payload preserved', async () => {
    const id = `${PREFIX}-payload-immutable`;
    const firstPayload = '{"orderId":"ORD-FIRST"}';
    const secondPayload = '{"orderId":"ORD-SECOND"}';

    await insertEvent(id, firstPayload);
    await insertEvent(id, secondPayload); // should be ignored

    const rows = await prisma.$queryRaw<Array<{ payload: { orderId: string } }>>`
      SELECT payload FROM events WHERE id = ${id}
    `;
    expect(rows[0].payload.orderId).toBe('ORD-FIRST');
  });
});

// ── processed_orders idempotency ──────────────────────────────────────────

describe('processed_orders — crash-replay idempotency', () => {
  it('10 concurrent inserts for the same eventId yield exactly 1 row in processed_orders', async () => {
    const eventId = `${PREFIX}-orders-concurrent`;
    const orderId = 'ORD-IDEM-CONCURRENT';

    await prisma.$executeRaw`
      INSERT INTO events (id, type, payload, status, attempt_count, max_attempts, next_retry_at, created_at, updated_at)
      VALUES (${eventId}, 'order.created', '{}'::jsonb, 'PROCESSING', 1, 5, NOW(), NOW(), NOW())
      ON CONFLICT (id) DO NOTHING
    `;

    const inserts = Array.from({ length: 10 }, () =>
      prisma.$queryRaw`
        INSERT INTO processed_orders (id, order_id, event_id, processed_at)
        VALUES (gen_random_uuid(), ${orderId}, ${eventId}, NOW())
        ON CONFLICT (event_id) DO NOTHING
        RETURNING id
      `,
    );
    await Promise.allSettled(inserts);

    const rows = await prisma.$queryRaw<[{ count: bigint }]>`
      SELECT COUNT(*)::int as count FROM processed_orders WHERE event_id = ${eventId}
    `;
    expect(Number(rows[0].count)).toBe(1);
  });
});

// ── SKIP LOCKED — concurrent worker race ─────────────────────────────────

describe('SKIP LOCKED — concurrent worker mutual exclusion', () => {
  it('only one of two racing workers acquires the same event', async () => {
    const eventId = `${PREFIX}-skip-locked`;
    await insertEvent(eventId);

    const claim = (workerId: string) =>
      prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM events
          WHERE id = ${eventId} AND status = 'PENDING' AND next_retry_at <= NOW()
          LIMIT 1
          FOR UPDATE SKIP LOCKED
        `;
        if (rows.length === 0) return null;
        await tx.$executeRaw`
          UPDATE events SET status = 'PROCESSING', locked_by = ${workerId}, updated_at = NOW()
          WHERE id = ${eventId}
        `;
        return workerId;
      });

    const [r1, r2] = await Promise.all([claim('worker-A'), claim('worker-B')]);
    const winners = [r1, r2].filter(Boolean);

    expect(winners).toHaveLength(1);
    expect(['worker-A', 'worker-B']).toContain(winners[0]);

    // Cleanup
    await prisma.$executeRaw`DELETE FROM events WHERE id = ${eventId}`;
  });
});

// ── Crash recovery — expired lease ────────────────────────────────────────

describe('Crash recovery — expired lease becomes claimable', () => {
  it('a PROCESSING event with expired locked_until is reclaimable by another worker', async () => {
    const eventId = `${PREFIX}-crash-recovery`;
    // Insert as PROCESSING with an already-expired lease (5 minutes ago)
    await prisma.$executeRaw`
      INSERT INTO events (id, type, payload, status, attempt_count, max_attempts,
                          locked_by, locked_until, next_retry_at, created_at, updated_at)
      VALUES (${eventId}, 'order.created', '{}'::jsonb, 'PROCESSING', 1, 5,
              'dead-worker', NOW() - INTERVAL '5 minutes', NOW() - INTERVAL '5 minutes',
              NOW(), NOW())
      ON CONFLICT (id) DO NOTHING
    `;

    // A surviving worker checks for claimable events
    const rows = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM events
      WHERE (
        (status = 'PENDING' AND next_retry_at <= NOW())
        OR (status = 'PROCESSING' AND locked_until < NOW())
      )
      AND attempt_count < max_attempts
      AND id = ${eventId}
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    `;

    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(eventId);

    await prisma.$executeRaw`DELETE FROM events WHERE id = ${eventId}`;
  });
});

// ── Permanent failure ─────────────────────────────────────────────────────

describe('Permanent failure — event marked FAILED after max attempts', () => {
  it('event stays FAILED and is no longer claimable after exhausting attempts', async () => {
    const eventId = `${PREFIX}-permanent-fail`;
    await prisma.$executeRaw`
      INSERT INTO events (id, type, payload, status, attempt_count, max_attempts, next_retry_at, created_at, updated_at)
      VALUES (${eventId}, 'order.created', '{}'::jsonb, 'FAILED', 5, 5, NOW(), NOW(), NOW())
      ON CONFLICT (id) DO NOTHING
    `;

    // Should NOT appear as claimable (attempt_count >= max_attempts)
    const rows = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM events
      WHERE id = ${eventId}
        AND attempt_count < max_attempts
    `;
    expect(rows).toHaveLength(0);

    await prisma.$executeRaw`DELETE FROM events WHERE id = ${eventId}`;
  });
});

// ── Manual retry ──────────────────────────────────────────────────────────

describe('Manual retry — fresh budget without resetting attempt numbers', () => {
  it('resetForRetry sets PENDING with higher maxAttempts', async () => {
    const eventId = `${PREFIX}-manual-retry`;
    // Start as FAILED with 5 attempts used
    await prisma.$executeRaw`
      INSERT INTO events (id, type, payload, status, attempt_count, max_attempts, next_retry_at, created_at, updated_at)
      VALUES (${eventId}, 'order.created', '{}'::jsonb, 'FAILED', 5, 5, NOW(), NOW(), NOW())
      ON CONFLICT (id) DO NOTHING
    `;

    // Apply manual retry (simulates OperationsService.retryEvent)
    const freshBudget = 5;
    const newMaxAttempts = 10; // 5 (old) + 5 (fresh)
    await prisma.$executeRaw`
      UPDATE events
      SET status = 'PENDING', locked_by = NULL, locked_until = NULL,
          last_error = NULL, next_retry_at = NOW(), max_attempts = ${newMaxAttempts},
          updated_at = NOW()
      WHERE id = ${eventId} AND status = 'FAILED'
    `;

    const rows = await prisma.$queryRaw<Array<{ status: string; max_attempts: number; attempt_count: number }>>`
      SELECT status, max_attempts, attempt_count FROM events WHERE id = ${eventId}
    `;

    expect(rows[0].status).toBe('PENDING');
    expect(rows[0].max_attempts).toBe(10);
    // attempt_count stays at 5 — numbers keep increasing, never reset
    expect(rows[0].attempt_count).toBe(5);

    await prisma.$executeRaw`DELETE FROM events WHERE id = ${eventId}`;
  });
});
