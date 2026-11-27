export default () => ({
  PORT: Number(process.env.PORT ?? 3000),
  DATABASE_URL: process.env.DATABASE_URL,
  WORKER_ID: process.env.WORKER_ID ?? `worker-${process.pid}`,
  MAX_ATTEMPTS: Number(process.env.MAX_ATTEMPTS ?? 5),
  LEASE_MS: Number(process.env.LEASE_MS ?? 30_000),
  HEARTBEAT_MS: Number(process.env.HEARTBEAT_MS ?? 10_000),
  POLL_MS: Number(process.env.POLL_MS ?? 500),
  BACKOFF_BASE_MS: Number(process.env.BACKOFF_BASE_MS ?? 1_000),
});
