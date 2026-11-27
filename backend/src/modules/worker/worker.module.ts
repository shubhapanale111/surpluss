import { Module } from '@nestjs/common';
import { WorkerLoopService } from './application/worker/worker.service.js';
import { ProcessingModule } from '../processing/processing.module.js';
import { EventModule } from '../event/event.module.js';

@Module({
  imports: [EventModule, ProcessingModule],
  providers: [WorkerLoopService],
  exports: [WorkerLoopService],
})
export class WorkerModule {}
