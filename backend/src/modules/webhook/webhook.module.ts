import { Module } from '@nestjs/common';
import { WebhookController } from './presentation/webhook/webhook.controller.js';
import { IngestWebhookService } from './application/ingest-webhook/ingest-webhook.service.js';
import { EventModule } from '../event/event.module.js';

@Module({
  imports: [EventModule],
  controllers: [WebhookController],
  providers: [IngestWebhookService],
})
export class WebhookModule {}
