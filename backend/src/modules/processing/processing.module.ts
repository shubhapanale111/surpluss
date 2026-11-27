import { Module } from '@nestjs/common';
import { ProcessEventService } from './application/process-event/process-event.service.js';
import { SimulationEngineService } from './application/simulation-engine.service.js';
import { EventModule } from '../event/event.module.js';
import { AttemptModule } from '../attempt/attempt.module.js';
import {
  PROCESSED_ORDER_REPOSITORY,
  PrismaProcessedOrderRepository,
} from './infrastructure/prisma-processed-order.repository.js';
import { StructuredLoggerService } from '../../common/logger/structured-logger.service.js';
import { DEFAULT_LOGGER_CONTEXT, LOGGER_CONTEXT_TOKEN } from '../../common/logger/logger-token.constant.js';

@Module({
  imports: [EventModule, AttemptModule],
  providers: [
    {
      provide: LOGGER_CONTEXT_TOKEN,
      useValue: DEFAULT_LOGGER_CONTEXT,
    },
    StructuredLoggerService,
    ProcessEventService,
    SimulationEngineService,
    {
      provide: PROCESSED_ORDER_REPOSITORY,
      useClass: PrismaProcessedOrderRepository,
    },
  ],
  exports: [ProcessEventService, StructuredLoggerService],
})
export class ProcessingModule {}
