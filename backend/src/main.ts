import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { ApiModule } from './api.module.js';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter.js';
import { StructuredLoggerService } from './common/logger/structured-logger.service.js';

async function bootstrap() {
  const logger = new StructuredLoggerService('Bootstrap');

  const app = await NestFactory.create(ApiModule, { bufferLogs: true });

  app.useLogger(new StructuredLoggerService('NestApp'));
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
  );
  app.useGlobalFilters(new GlobalExceptionFilter());
  app.enableShutdownHooks();

  // Allow Next.js frontend on port 3001 by default
  app.enableCors({ origin: '*' });

  const port = process.env.PORT ?? '8000';
  await app.listen(port);
  logger.log(`API server listening on port ${port}`);
}

bootstrap().catch((err) => {
  console.error('Fatal startup error', err);
  process.exit(1);
});
