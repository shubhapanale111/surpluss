/**
 * Exponential backoff with full jitter.
 *
 * nextRetryAt = now + clamp(0, baseMs * 2^attempt + jitter, capMs)
 *
 * Full jitter avoids thundering-herd when many workers restart simultaneously.
 */
export function computeBackoffMs(
  attemptNumber: number,
  baseMs: number,
  capMs = 60_000,
): number {
  const exponential = baseMs * Math.pow(2, attemptNumber - 1);
  const capped = Math.min(exponential, capMs);
  const jitter = Math.random() * capped;
  return Math.floor(jitter);
}

export function addSeconds(date: Date, seconds: number): Date {
  return new Date(date.getTime() + seconds * 1000);
}

export function addMs(date: Date, ms: number): Date {
  return new Date(date.getTime() + ms);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
