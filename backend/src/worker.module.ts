import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import configuration from './config/configuration.js';
import { validateEnvironment } from './config/env.validation.js';
import { DatabaseModule } from './infrastructure/database/database.module.js';
import { EventModule } from './modules/event/event.module.js';
import { ProcessingModule } from './modules/processing/processing.module.js';
import { WorkerModule } from './modules/worker/worker.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validate: validateEnvironment,
    }),
    DatabaseModule,
    EventModule,
    ProcessingModule,
    WorkerModule,
  ],
})
export class WorkerRootModule {}
