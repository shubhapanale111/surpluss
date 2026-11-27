export interface IAttemptRepository {
  create(attempt: {
    eventId: string;
    attemptNumber: number;
    workerId: string;
  }): Promise<string>; // returns attempt id

  complete(id: string, status: 'SUCCESS' | 'FAILED' | 'RETRYING', error?: string): Promise<void>;

  listByEvent(eventId: string): Promise<AttemptRecord[]>;
}

export interface AttemptRecord {
  id: string;
  eventId: string;
  attemptNumber: number;
  workerId: string;
  startedAt: Date;
  finishedAt: Date | null;
  status: string;
  error: string | null;
}
