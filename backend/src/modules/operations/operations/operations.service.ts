import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { IEventRepository, EventRecord } from '../../event/domain/event-repository.interface.js';
import { EVENT_REPOSITORY } from '../../event/infrastructure/prisma-event.repository.js';
import type { IAttemptRepository, AttemptRecord } from '../../attempt/domain/attempt-repository.interface.js';
import { ATTEMPT_REPOSITORY } from '../../attempt/infrastructure/prisma-attempt.repository.js';

export interface EventDetail extends EventRecord {
  attempts: AttemptRecord[];
}

@Injectable()
export class OperationsService {
  constructor(
    @Inject(EVENT_REPOSITORY)
    private readonly eventRepo: IEventRepository,
    @Inject(ATTEMPT_REPOSITORY)
    private readonly attemptRepo: IAttemptRepository,
    private readonly config: ConfigService,
  ) {}

  async listEvents(limit = 50, offset = 0): Promise<EventRecord[]> {
    return this.eventRepo.listAll(limit, offset);
  }

  async getEvent(eventId: string): Promise<EventDetail> {
    const event = await this.eventRepo.findById(eventId);
    if (!event) throw new NotFoundException(`Event ${eventId} not found`);
    const attempts = await this.attemptRepo.listByEvent(eventId);
    return { ...event, attempts };
  }

  async retryEvent(eventId: string): Promise<{ queued: boolean }> {
    const event = await this.eventRepo.findById(eventId);
    if (!event) throw new NotFoundException(`Event ${eventId} not found`);

    if (event.status !== 'FAILED') {
      return { queued: false };
    }

    const freshBudget: number = this.config.get<number>('worker.maxAttempts', 5);
    const newMaxAttempts = event.maxAttempts + freshBudget;

    await this.eventRepo.resetForRetry(eventId, freshBudget, newMaxAttempts);
    return { queued: true };
  }
}
