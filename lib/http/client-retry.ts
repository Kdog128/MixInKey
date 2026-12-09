/**
 * Browser side of our rate limits: a limited route answers 429 `{ error,
 * code: "rate_limited", retry_after_ms }` with `Retry-After`
 * (`lib/rate-limit.ts`). `rateLimitWait(res)` reads how long to wait;
 * `fetchWaitingOutLimits` is `fetch` that waits that long (at most
 * `maxWaitMs`, telling `onWait`) and tries again, for batch work like the
 * Rekordbox import that should slow down rather than fail.
 *
 * Key exports: `rateLimitWait`, `fetchWaitingOutLimits`, `waitSeconds`.
 */
import { retryAfterMs } from "@/lib/http/retry-after";

/** How long a 429 asks to wait, in ms (null for any other answer). */
export function rateLimitWait(res: Response): number | null {
  if (res.status !== 429) return null;
  return retryAfterMs(res.headers.get("retry-after")) ?? 5000;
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
