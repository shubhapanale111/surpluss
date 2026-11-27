import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { IEventRepository } from '../../../event/domain/event-repository.interface.js';
import { EVENT_REPOSITORY } from '../../../event/infrastructure/prisma-event.repository.js';
import type { IAttemptRepository } from '../../../attempt/domain/attempt-repository.interface.js';
import { ATTEMPT_REPOSITORY } from '../../../attempt/infrastructure/prisma-attempt.repository.js';
import type { IProcessedOrderRepository } from '../../domain/processed-order-repository.interface.js';
import { PROCESSED_ORDER_REPOSITORY } from '../../infrastructure/prisma-processed-order.repository.js';
import { SimulationEngineService } from '../simulation-engine.service.js';
import { StructuredLoggerService } from '../../../../common/logger/structured-logger.service.js';
import { computeBackoffMs, addMs } from '../../../../common/utils/backoff.util.js';
import type { ClaimableEvent } from '../../../event/domain/event-repository.interface.js';

@Injectable()
export class ProcessEventService {
  private readonly workerId: string;
  private readonly backoffBaseMs: number;

  constructor(
    @Inject(EVENT_REPOSITORY)
    private readonly eventRepo: IEventRepository,
    @Inject(ATTEMPT_REPOSITORY)
    private readonly attemptRepo: IAttemptRepository,
    @Inject(PROCESSED_ORDER_REPOSITORY)
    private readonly orderRepo: IProcessedOrderRepository,
    private readonly simulation: SimulationEngineService,
    private readonly logger: StructuredLoggerService,
    private readonly config: ConfigService,
  ) {
    this.workerId = this.config.get<string>('worker.id', `worker-${process.pid}`);
    this.backoffBaseMs = this.config.get<number>('worker.backoffBaseMs', 1_000);
    this.logger.setContext('ProcessEventService');
  }

  async execute(
    event: ClaimableEvent,
    heartbeat: () => Promise<void>,
  ): Promise<void> {
    const attemptNumber = event.attemptCount;
    const payload = event.payload as {
      orderId?: string;
      simulate?: string;
    };

    this.logger.log(`Processing event`, {
      eventId: event.id,
      attempt: attemptNumber,
      workerId: this.workerId,
    });

    const attemptId = await this.attemptRepo.create({
      eventId: event.id,
      attemptNumber,
      workerId: this.workerId,
    });

    try {
      await this.simulation.run(
        payload.simulate,
        attemptNumber,
        heartbeat,
        this.config.get<number>('worker.heartbeatMs', 10_000),
      );

      const orderId = payload.orderId ?? event.id;
      await this.orderRepo.insertIfAbsent(orderId, event.id);

      await this.eventRepo.markCompleted(event.id);
      await this.attemptRepo.complete(attemptId, 'SUCCESS');

      this.logger.log(`Event completed`, {
        eventId: event.id,
        attempt: attemptNumber,
      });
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Event processing failed`, {
        eventId: event.id,
        attempt: attemptNumber,
        error,
      });

      const isExhausted = attemptNumber >= event.maxAttempts;

      if (isExhausted) {
        await this.eventRepo.markFailed(event.id, error);
        await this.attemptRepo.complete(attemptId, 'FAILED', error);
        this.logger.warn(`Event permanently failed`, {
          eventId: event.id,
          totalAttempts: attemptNumber,
        });
      } else {
        const backoffMs = computeBackoffMs(attemptNumber, this.backoffBaseMs);
        const nextRetryAt = addMs(new Date(), backoffMs);
        await this.eventRepo.scheduleRetry(event.id, error, nextRetryAt);
        await this.attemptRepo.complete(attemptId, 'RETRYING', error);
        this.logger.log(`Event scheduled for retry`, {
          eventId: event.id,
          nextRetryAt,
          backoffMs,
        });
      }
    }
  }
}
