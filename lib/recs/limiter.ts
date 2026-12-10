/**
 * Concurrency limiting, request budgets and 429 backoff for outbound provider calls.
 *
 * `createLimiter(n)` runs at most n tasks at once. `createWindowBudget` caps
 * calls per rolling window. `fetchWithBackoff` retries 429/503 responses,
 * honouring `Retry-After`, and reports a cooldown so callers can stop sending
 * requests to a provider that is rate-limiting them.
 */

export type Limiter = <T>(task: () => Promise<T>) => Promise<T>;

export function createLimiter(concurrency: number): Limiter {
  let active = 0;
  const queue: Array<() => void> = [];

  const next = () => {
    if (active >= concurrency) return;
    const start = queue.shift();
    if (start) {
      active++;
      start();
    }
  };

  return (task) =>
    new Promise((resolve, reject) => {
      queue.push(() => {
        // Started from a promise, so a task that throws before returning one still frees its slot.
        Promise.resolve()
          .then(task)
          .then(resolve, reject)
          .finally(() => {
            active--;
            next();
          });
      });
      next();
    });
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Seconds or HTTP-date `Retry-After` → milliseconds, or null. */
export function retryAfterMs(header: string | null, now = Date.now()): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(header);
  return Number.isFinite(date) ? Math.max(0, date - now) : null;
}

export interface BackoffOptions {
  retries?: number;
  baseDelayMs?: number;
  /** Waits longer than this are not worth holding a request for: give up instead. */
  maxDelayMs?: number;
  /** Called with the server's requested wait whenever a 429 arrives. */
  onRateLimited?: (waitMs: number) => void;
  wait?: (ms: number) => Promise<void>;
  fetcher?: typeof fetch;
}

const RETRYABLE = new Set([429, 503]);

export async function fetchWithBackoff(
  input: string | URL,
  init: RequestInit = {},
  {
    retries = 2,
    baseDelayMs = 500,
    maxDelayMs = 4000,
    onRateLimited,
    wait = sleep,
    fetcher = fetch,
  }: BackoffOptions = {}
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetcher(input, init);
    if (!RETRYABLE.has(res.status)) return res;

    const requested = retryAfterMs(res.headers.get("retry-after"));
    if (res.status === 429) onRateLimited?.(requested ?? baseDelayMs * 2 ** attempt);

    const delay = requested ?? baseDelayMs * 2 ** attempt;
    if (attempt >= retries || delay > maxDelayMs) return res;
    await wait(delay);
  }
}

/**
 * At most `max` calls per rolling `windowMs`. `take()` returns false instead of
 * waiting, so callers skip optional work rather than queueing behind it.
 */
export function createWindowBudget(max: number, windowMs: number, now: () => number = Date.now) {
  const stamps: number[] = [];
  return {
    take(): boolean {
      const t = now();
      while (stamps.length > 0 && t - stamps[0] >= windowMs) stamps.shift();
      if (stamps.length >= max) return false;
      stamps.push(t);
      return true;
    },
    reset(): void {
      stamps.length = 0;
    },
  };
}
