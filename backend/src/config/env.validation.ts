import { plainToInstance } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  validateSync,
} from 'class-validator';

class EnvironmentVariables {
  @IsInt()
  @Min(1)
  PORT: number = 8000;

  @IsString()
  @IsNotEmpty()
  DATABASE_URL!: string;

  @IsOptional()
  @IsString()
  WORKER_ID?: string;

  @IsOptional()
  @IsNumber()
  @Min(1)
  MAX_ATTEMPTS?: number;

  @IsOptional()
  @IsNumber()
  @Min(1000)
  LEASE_MS?: number;

  @IsOptional()
  @IsNumber()
  @Min(1000)
  HEARTBEAT_MS?: number;

  @IsOptional()
  @IsNumber()
  @Min(100)
  POLL_MS?: number;

  @IsOptional()
  @IsNumber()
  @Min(100)
  BACKOFF_BASE_MS?: number;
}

export function validateEnvironment(config: Record<string, unknown>) {
  console.log('Validating environment configuration:', JSON.stringify(config, null, 2));
  const validated = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true,
  });
  const errors = validateSync(validated, { skipMissingProperties: false });
  if (errors.length) {
    throw new Error(
      errors
        .map((e) => Object.values(e.constraints ?? {}).join(', '))
        .join('; '),
    );
  }
  return validated;
}
