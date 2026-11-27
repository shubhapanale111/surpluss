import { EventStatus } from '../../../common/enums/index.js';

export interface IEventRepository {
  /**
   * Idempotent insert: if the event already exists, the existing row is returned
   * and `created` is false. ON CONFLICT (id) DO NOTHING at the DB level.
   */
  upsertOnConflictIgnore(event: {
    id: string;
    type: string;
    payload: object;
    maxAttempts: number;
  }): Promise<{ created: boolean }>;

  findClaimable(now: Date): Promise<ClaimableEvent | null>;

  claimEvent(
    eventId: string,
    workerId: string,
    lockedUntil: Date,
    attemptCount: number,
  ): Promise<boolean>;

  refreshLease(eventId: string, lockedUntil: Date): Promise<void>;

  markCompleted(eventId: string): Promise<void>;

  markFailed(eventId: string, error: string): Promise<void>;

  scheduleRetry(
    eventId: string,
    error: string,
    nextRetryAt: Date,
  ): Promise<void>;

  findById(eventId: string): Promise<EventRecord | null>;

  listAll(limit: number, offset: number): Promise<EventRecord[]>;

  resetForRetry(
    eventId: string,
    extraAttempts: number,
    maxAttempts: number,
  ): Promise<void>;
}

export interface ClaimableEvent {
  id: string;
  type: string;
  payload: object;
  attemptCount: number;
  maxAttempts: number;
  lockedBy: string | null;
}

export interface EventRecord {
  id: string;
  type: string;
  payload: object;
  status: EventStatus;
  attemptCount: number;
  maxAttempts: number;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}
