import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { IEventRepository } from '../../../event/domain/event-repository.interface.js';
import { EVENT_REPOSITORY } from '../../../event/infrastructure/prisma-event.repository.js';
import type { IncomingWebhookDto } from '../../presentation/dto/incoming-webhook.dto.js';

export interface IngestResult {
  eventId: string;
  created: boolean;
}

@Injectable()
export class IngestWebhookService {
  constructor(
    @Inject(EVENT_REPOSITORY)
    private readonly eventRepo: IEventRepository,
    private readonly config: ConfigService,
  ) {}

  async ingest(dto: IncomingWebhookDto): Promise<IngestResult> {
    const maxAttempts: number = this.config.get<number>(
      'worker.maxAttempts',
      5,
    );

    const { created } = await this.eventRepo.upsertOnConflictIgnore({
      id: dto.eventId,
      type: dto.type,
      payload: dto.data as unknown as object,
      maxAttempts,
    });

    return { eventId: dto.eventId, created };
  }
}
