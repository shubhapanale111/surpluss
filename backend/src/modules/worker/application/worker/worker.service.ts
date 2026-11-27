import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { IEventRepository } from '../../../event/domain/event-repository.interface.js';
import { EVENT_REPOSITORY } from '../../../event/infrastructure/prisma-event.repository.js';
import { ProcessEventService } from '../../../processing/application/process-event/process-event.service.js';
import { StructuredLoggerService } from '../../../../common/logger/structured-logger.service.js';
import { addMs, sleep } from '../../../../common/utils/backoff.util.js';
import { PrismaService } from '../../../../infrastructure/database/prisma.service.js';

@Injectable()
export class WorkerLoopService implements OnApplicationShutdown {
  private running = true;
  private readonly workerId: string;
  private readonly pollMs: number;
  private readonly leaseMs: number;

  constructor(
    @Inject(EVENT_REPOSITORY)
    private readonly eventRepo: IEventRepository,
    private readonly processEvent: ProcessEventService,
    private readonly logger: StructuredLoggerService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    this.workerId = this.config.get<string>('worker.id', `worker-${process.pid}`);
    this.pollMs = this.config.get<number>('worker.pollMs', 500);
    this.leaseMs = this.config.get<number>('worker.leaseMs', 30_000);
    this.logger.setContext(`WorkerLoop[${this.workerId}]`);
  }

  async start(): Promise<void> {
    this.logger.log(`Worker started`, { workerId: this.workerId });

    while (this.running) {
      try {
        await this.processNextEvent();
      } catch (err) {
        this.logger.error(`Unexpected loop error`, String(err));
      }

      if (this.running) {
        await sleep(this.pollMs);
      }
    }

    this.logger.log(`Worker stopped`, { workerId: this.workerId });
  }

  private async processNextEvent(): Promise<void> {
    // Run the SKIP LOCKED claim inside a transaction so the advisory holds for
    // both the SELECT and the UPDATE atomically, preventing double-claims.
    await this.prisma.$transaction(async () => {
      const now = new Date();
      const event = await this.eventRepo.findClaimable(now);
      if (!event) return;

      const nextAttemptCount = event.attemptCount + 1;
      const lockedUntil = addMs(now, this.leaseMs);

      const claimed = await this.eventRepo.claimEvent(
        event.id,
        this.workerId,
        lockedUntil,
        nextAttemptCount,
      );

      if (!claimed) return;

      const capturedEvent = { ...event, attemptCount: nextAttemptCount };

      // Kick off processing after the transaction commits — this releases the
      // row lock immediately so other workers can claim different events.
      setImmediate(async () => {
        const heartbeat = async () => {
          const newLockedUntil = addMs(new Date(), this.leaseMs);
          await this.eventRepo.refreshLease(capturedEvent.id, newLockedUntil);
        };

        await this.processEvent.execute(capturedEvent, heartbeat);
      });
    });
  }

  onApplicationShutdown(): void {
    this.logger.log(`Shutdown signal received — stopping worker loop`);
    this.running = false;
  }
}
