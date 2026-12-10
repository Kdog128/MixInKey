/**
 * Browser side of our rate limits: a limited route answers 429 `{ error,
 * code: "rate_limited", retry_after_ms }` with `Retry-After`
 * (`lib/rate-limit.ts`). `rateLimitWait(res)` reads how long to wait;
 * `fetchWaitingOutLimits` is `fetch` that waits that long (at most
 * `maxWaitMs`, telling `onWait`) and tries again, for batch work like the
 * Rekordbox import that should slow down rather than fail.
 *
 * `jsonOrEmpty` reads a body that may not be JSON without swallowing an
 * abort, so cancelled batch work stops instead of carrying on with `{}`.
 *
 * Key exports: `rateLimitWait`, `fetchWaitingOutLimits`, `waitSeconds`,
 * `jsonOrEmpty`.
 */
import { retryAfterMs } from "@/lib/http/retry-after";

/** How long a 429 asks to wait, in ms (null for any other answer). */
export function rateLimitWait(res: Response): number | null {
  if (res.status !== 429) return null;
  return retryAfterMs(res.headers.get("retry-after")) ?? 5000;
}

/** A response's JSON, or `{}` when the body isn't JSON; an abort while reading the body still throws. */
export async function jsonOrEmpty<T extends object>(res: Response): Promise<Partial<T>> {
  try {
    return (await res.json()) as T;
  } catch (err) {
    if ((err as Error | null)?.name === "AbortError") throw err;
    return {};
  }
}

/** "12 s" for a wait in ms (at least 1 s). */
export const waitSeconds = (ms: number) => `${Math.max(1, Math.ceil(ms / 1000))} s`;

function pause(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => (clearTimeout(timer), reject(signal.reason)), { once: true });
  });
}

/**
 * `fetch`, waiting out up to `retries` 429s of at most `maxWaitMs` each
 * (`onWait(ms)` before each wait). Answers the last response, 429 included;
 * aborts with `init.signal`.
 */
export async function fetchWaitingOutLimits(
  input: RequestInfo | URL,
  init: RequestInit = {},
  { retries = 3, maxWaitMs = 60_000, onWait }: { retries?: number; maxWaitMs?: number; onWait?: (ms: number) => void } = {}
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(input, init);
    const wait = rateLimitWait(res);
    if (wait == null || attempt >= retries || wait > maxWaitMs) return res;
    onWait?.(wait);
    await pause(wait, init.signal);
  }
}
