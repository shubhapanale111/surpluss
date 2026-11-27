import { Module } from '@nestjs/common';
import { OperationsController } from './operations/operations.controller.js';
import { OperationsService } from './operations/operations.service.js';
import { EventModule } from '../event/event.module.js';
import { AttemptModule } from '../attempt/attempt.module.js';

@Module({
  imports: [EventModule, AttemptModule],
  controllers: [OperationsController],
  providers: [OperationsService],
})
export class OperationsModule {}
