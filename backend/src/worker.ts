import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { WorkerRootModule } from './worker.module.js';
import { WorkerLoopService } from './modules/worker/application/worker/worker.service.js';
import { StructuredLoggerService } from './common/logger/structured-logger.service.js';

async function bootstrap() {
  const logger = new StructuredLoggerService('WorkerBootstrap');

  const app = await NestFactory.createApplicationContext(WorkerRootModule, {
    bufferLogs: true,
  });

  app.useLogger(new StructuredLoggerService('WorkerApp'));
  app.enableShutdownHooks();

  const workerLoop = app.get(WorkerLoopService);

  // Start the polling loop — this blocks until shutdown
  await workerLoop.start();

  await app.close();
  logger.log('Worker process exited cleanly');
}

bootstrap().catch((err) => {
  console.error('Fatal worker startup error', err);
  process.exit(1);
});
