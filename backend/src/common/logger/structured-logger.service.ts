import { Injectable, LoggerService, Scope, Inject } from '@nestjs/common';

const LOGGER_CONTEXT_TOKEN = 'LOGGER_CONTEXT_TOKEN';

type LogLevel = 'info' | 'warn' | 'error' | 'debug';

@Injectable({ scope: Scope.DEFAULT })
export class StructuredLoggerService implements LoggerService {
  private context: string;

  constructor(@Inject(LOGGER_CONTEXT_TOKEN) context = 'App') {
    this.context = context;
  }

  setContext(context: string): void {
    this.context = context;
  }

  private write(level: LogLevel, message: string, meta?: unknown): void {
    const entry = {
      ts: new Date().toISOString(),
      level,
      ctx: this.context,
      workerId: process.env.WORKER_ID ?? process.pid,
      msg: message,
      ...(meta !== undefined ? { meta } : {}),
    };
    if (level === 'error') {
      process.stderr.write(JSON.stringify(entry) + '\n');
    } else {
      process.stdout.write(JSON.stringify(entry) + '\n');
    }
  }

  log(message: string, meta?: unknown): void {
    this.write('info', message, meta);
  }

  warn(message: string, meta?: unknown): void {
    this.write('warn', message, meta);
  }

  error(message: string, trace?: string, meta?: unknown): void {
    this.write('error', message, { trace, ...(meta as object | undefined) });
  }

  debug(message: string, meta?: unknown): void {
    this.write('debug', message, meta);
  }

  verbose(message: string, meta?: unknown): void {
    this.write('debug', message, meta);
  }
}
