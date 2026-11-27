import { Module } from '@nestjs/common';
import {
  ATTEMPT_REPOSITORY,
  PrismaAttemptRepository,
} from './infrastructure/prisma-attempt.repository.js';

@Module({
  providers: [
    {
      provide: ATTEMPT_REPOSITORY,
      useClass: PrismaAttemptRepository,
    },
  ],
  exports: [ATTEMPT_REPOSITORY],
})
export class AttemptModule {}
