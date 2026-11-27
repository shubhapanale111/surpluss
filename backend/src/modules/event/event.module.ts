import { Module } from '@nestjs/common';
import {
  EVENT_REPOSITORY,
  PrismaEventRepository,
} from './infrastructure/prisma-event.repository.js';

@Module({
  providers: [
    {
      provide: EVENT_REPOSITORY,
      useClass: PrismaEventRepository,
    },
  ],
  exports: [EVENT_REPOSITORY],
})
export class EventModule {}
