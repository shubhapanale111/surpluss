import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import configuration from './config/configuration.js';
import { validateEnvironment } from './config/env.validation.js';
import { DatabaseModule } from './infrastructure/database/database.module.js';
import { WebhookModule } from './modules/webhook/webhook.module.js';
import { EventModule } from './modules/event/event.module.js';
import { OperationsModule } from './modules/operations/operations.module.js';
import { HealthController } from './infrastructure/health/health.controller.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validate: validateEnvironment,
    }),
    DatabaseModule,
    EventModule,
    WebhookModule,
    OperationsModule,
  ],
  controllers: [HealthController],
})
export class ApiModule {}
