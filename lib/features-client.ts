/**
 * Browser: BPM/key lookups through `POST /api/spotify/features` with the
 * analysis deadline (`CLIENT_ANALYSIS_TIMEOUT_MS`, `lib/analysis-timing.ts`).
 * Never throws for a slow or failed lookup: the reply says what happened —
 * `timedOut` (the server answered with what it had, or the browser stopped
 * waiting), `rateLimited` (429: when to try again), or `error`. A caller's
 * own abort still rejects.
 *
 * Used by Compatibility (`app/page.tsx`), the Set Planner, the vibe seed and
 * the Rekordbox import. Key exports: `requestFeatures`, `FeaturesReply`.
 */
import { CLIENT_ANALYSIS_TIMEOUT_MS } from "@/lib/analysis-timing";
import { rateLimitWait } from "@/lib/http/client-retry";

export interface FeaturesReply<T> {
  features: T[] | null;
  timedOut: boolean;
  /** ms to wait, when the lookup was rate limited. */
  rateLimited: number | null;
  error: string | null;
}

/** The caller's signal and the deadline as one (AbortSignal.any where the browser has it). */
function withDeadline(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const deadline = AbortSignal.timeout(ms);
  if (!signal) return deadline;
  if (typeof AbortSignal.any === "function") return AbortSignal.any([signal, deadline]);
  const controller = new AbortController();
  for (const s of [signal, deadline]) {
    if (s.aborted) controller.abort(s.reason);
    else s.addEventListener("abort", () => controller.abort(s.reason), { once: true });
  }
  return controller.signal;
}

export async function requestFeatures<T>(tracks: readonly unknown[], { signal, timeoutMs = CLIENT_ANALYSIS_TIMEOUT_MS }: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<FeaturesReply<T>> {
  const combined = withDeadline(signal, timeoutMs);
  try {
    const res = await fetch("/api/spotify/features", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tracks }),
      signal: combined,
    });
    // A body that isn't JSON reads as {}; a deadline or the caller's abort while reading goes to the catch below.
    const data = (await res.json().catch((err: unknown) => {
      if (combined.aborted) throw err;
      return {};
    })) as { features?: T[]; timed_out?: boolean; error?: string };
    return {
      features: res.ok && Array.isArray(data.features) ? data.features : null,
      timedOut: Boolean(data.timed_out),
      rateLimited: rateLimitWait(res),
      error: res.ok ? null : (data.error ?? `Lookup failed (${res.status})`),
    };
  } catch (err) {
    if (signal?.aborted) throw err;
    const timedOut = err instanceof DOMException && err.name === "TimeoutError";
    return { features: null, timedOut, rateLimited: null, error: timedOut ? "The lookup took too long." : "The lookup failed. Check your connection." };
  }
}
