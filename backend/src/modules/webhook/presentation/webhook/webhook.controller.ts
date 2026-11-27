import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { IncomingWebhookDto } from '../dto/incoming-webhook.dto.js';
import { IngestWebhookService } from '../../application/ingest-webhook/ingest-webhook.service.js';

@Controller('webhooks')
export class WebhookController {
  constructor(private readonly ingestService: IngestWebhookService) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  @UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
  async receiveWebhook(
    @Body() dto: IncomingWebhookDto,
  ): Promise<{ status: string; eventId: string }> {
    const result = await this.ingestService.ingest(dto);
    return { status: 'accepted', eventId: result.eventId };
  }
}
