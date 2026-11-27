import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import type {
  ClaimableEvent,
  EventRecord,
  IEventRepository,
} from '../domain/event-repository.interface.js';
import { EventStatus } from '../../../common/enums/index.js';

export const EVENT_REPOSITORY = 'EVENT_REPOSITORY';

type RawEventRow = {
  id: string;
  type: string;
  payload: object;
  attempt_count: number;
  max_attempts: number;
  locked_by: string | null;
};

type RawCountRow = { count: string | bigint };

@Injectable()
export class PrismaEventRepository implements IEventRepository {
  constructor(private readonly prisma: PrismaService) {}

  async upsertOnConflictIgnore(event: {
    id: string;
    type: string;
    payload: object;
    maxAttempts: number;
  }): Promise<{ created: boolean }> {
    const result = await this.prisma.$queryRaw<Array<{ id: string }>>`
      INSERT INTO events (id, type, payload, status, attempt_count, max_attempts, next_retry_at, created_at, updated_at)
      VALUES (
        ${event.id},
        ${event.type},
        ${JSON.stringify(event.payload)}::jsonb,
        'PENDING',
        0,
        ${event.maxAttempts},
        NOW(),
        NOW(),
        NOW()
      )
      ON CONFLICT (id) DO NOTHING
      RETURNING id
    `;
    return { created: result.length > 0 };
  }

  async findClaimable(now: Date): Promise<ClaimableEvent | null> {
    const rows = await this.prisma.$queryRaw<RawEventRow[]>`
      SELECT id, type, payload, attempt_count, max_attempts, locked_by
      FROM events
      WHERE (
        (status = 'PENDING' AND next_retry_at <= ${now})
        OR (status = 'PROCESSING' AND locked_until < ${now})
      )
      AND attempt_count < max_attempts
      ORDER BY next_retry_at ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    `;

    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      id: r.id,
      type: r.type,
      payload: r.payload as object,
      attemptCount: r.attempt_count,
      maxAttempts: r.max_attempts,
      lockedBy: r.locked_by,
    };
  }

  async claimEvent(
    eventId: string,
    workerId: string,
    lockedUntil: Date,
    attemptCount: number,
  ): Promise<boolean> {
    const result = await this.prisma.$executeRaw`
      UPDATE events
      SET
        status = 'PROCESSING',
        locked_by = ${workerId},
        locked_until = ${lockedUntil},
        attempt_count = ${attemptCount},
        updated_at = NOW()
      WHERE id = ${eventId}
        AND (
          (status = 'PENDING' AND next_retry_at <= NOW())
          OR (status = 'PROCESSING' AND locked_until < NOW())
        )
    `;
    return result > 0;
  }

  async refreshLease(eventId: string, lockedUntil: Date): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE events
      SET locked_until = ${lockedUntil}, updated_at = NOW()
      WHERE id = ${eventId} AND status = 'PROCESSING'
    `;
  }

  async markCompleted(eventId: string): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE events
      SET status = 'COMPLETED', locked_by = NULL, locked_until = NULL, updated_at = NOW()
      WHERE id = ${eventId}
    `;
  }

  async markFailed(eventId: string, error: string): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE events
      SET status = 'FAILED', locked_by = NULL, locked_until = NULL,
          last_error = ${error}, updated_at = NOW()
      WHERE id = ${eventId}
    `;
  }

  async scheduleRetry(
    eventId: string,
    error: string,
    nextRetryAt: Date,
  ): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE events
      SET status = 'PENDING',
          locked_by = NULL,
          locked_until = NULL,
          last_error = ${error},
          next_retry_at = ${nextRetryAt},
          updated_at = NOW()
      WHERE id = ${eventId}
    `;
  }

  async findById(eventId: string): Promise<EventRecord | null> {
    type RawRow = {
      id: string; type: string; payload: object;
      status: string; attempt_count: number; max_attempts: number;
      last_error: string | null; created_at: Date; updated_at: Date;
    };
    const rows = await this.prisma.$queryRaw<RawRow[]>`
      SELECT id, type, payload, status, attempt_count, max_attempts,
             last_error, created_at, updated_at
      FROM events WHERE id = ${eventId}
    `;
    if (rows.length === 0) return null;
    const ev = rows[0];
    return {
      id: ev.id,
      type: ev.type,
      payload: ev.payload as object,
      status: ev.status as EventStatus,
      attemptCount: ev.attempt_count,
      maxAttempts: ev.max_attempts,
      lastError: ev.last_error,
      createdAt: ev.created_at,
      updatedAt: ev.updated_at,
    };
  }

  async listAll(limit: number, offset: number): Promise<EventRecord[]> {
    type RawRow = {
      id: string; type: string; payload: object;
      status: string; attempt_count: number; max_attempts: number;
      last_error: string | null; created_at: Date; updated_at: Date;
    };
    const rows = await this.prisma.$queryRaw<RawRow[]>`
      SELECT id, type, payload, status, attempt_count, max_attempts,
             last_error, created_at, updated_at
      FROM events
      ORDER BY created_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `;
    return rows.map((ev) => ({
      id: ev.id,
      type: ev.type,
      payload: ev.payload as object,
      status: ev.status as EventStatus,
      attemptCount: ev.attempt_count,
      maxAttempts: ev.max_attempts,
      lastError: ev.last_error,
      createdAt: ev.created_at,
      updatedAt: ev.updated_at,
    }));
  }

  async resetForRetry(
    eventId: string,
    _extraAttempts: number,
    maxAttempts: number,
  ): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE events
      SET status = 'PENDING',
          locked_by = NULL,
          locked_until = NULL,
          last_error = NULL,
          next_retry_at = NOW(),
          max_attempts = ${maxAttempts},
          updated_at = NOW()
      WHERE id = ${eventId} AND status = 'FAILED'
    `;
  }
}
