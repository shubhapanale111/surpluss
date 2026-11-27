import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import type {
  AttemptRecord,
  IAttemptRepository,
} from '../domain/attempt-repository.interface.js';

export const ATTEMPT_REPOSITORY = 'ATTEMPT_REPOSITORY';

type RawAttemptRow = {
  id: string;
  event_id: string;
  attempt_number: number;
  worker_id: string;
  started_at: Date;
  finished_at: Date | null;
  status: string;
  error: string | null;
};

@Injectable()
export class PrismaAttemptRepository implements IAttemptRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(attempt: {
    eventId: string;
    attemptNumber: number;
    workerId: string;
  }): Promise<string> {
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      INSERT INTO processing_attempts (id, event_id, attempt_number, worker_id, started_at, status)
      VALUES (gen_random_uuid(), ${attempt.eventId}, ${attempt.attemptNumber}, ${attempt.workerId}, NOW(), 'RETRYING')
      RETURNING id
    `;
    return rows[0].id;
  }

  async complete(
    id: string,
    status: 'SUCCESS' | 'FAILED' | 'RETRYING',
    error?: string,
  ): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE processing_attempts
      SET finished_at = NOW(), status = ${status}, error = ${error ?? null}
      WHERE id = ${id}
    `;
  }

  async listByEvent(eventId: string): Promise<AttemptRecord[]> {
    const rows = await this.prisma.$queryRaw<RawAttemptRow[]>`
      SELECT id, event_id, attempt_number, worker_id, started_at, finished_at, status, error
      FROM processing_attempts
      WHERE event_id = ${eventId}
      ORDER BY attempt_number ASC
    `;
    return rows.map((r) => ({
      id: r.id,
      eventId: r.event_id,
      attemptNumber: r.attempt_number,
      workerId: r.worker_id,
      startedAt: r.started_at,
      finishedAt: r.finished_at,
      status: r.status,
      error: r.error,
    }));
  }
}
