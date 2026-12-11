/**
 * `Retry-After` parsing shared by the server backoff (`lib/http/backoff.ts`)
 * and the browser helpers (`lib/http/client-retry.ts`). Pure.
 *
 * Key export: `retryAfterMs`.
 */

/** `Retry-After` in ms (delta seconds or an HTTP date), or null when absent or unreadable. */
export function retryAfterMs(header: string | null | undefined, now = Date.now()): number | null {
  if (header == null || header.trim() === "") return null;
  const value = header.trim();
  if (/^\d+(\.\d+)?$/.test(value)) return Math.round(Number.parseFloat(value) * 1000);
  const at = Date.parse(value);
  return Number.isFinite(at) ? Math.max(0, at - now) : null;
}
