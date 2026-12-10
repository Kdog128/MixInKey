/**
 * How a research run keeps going between requests: after a route responds,
 * `after()` runs the next worker step in the same invocation, and a step
 * that didn't finish asks for the next one with a self-fetch to
 * `POST /api/dig/runs/[id]/tick` (a fresh invocation with its own time
 * budget). Polling routes also kick a stalled run. Server only.
 *
 * With Vercel deployment protection on (preview deploys), set
 * `VERCEL_AUTOMATION_BYPASS_SECRET` so the self-fetch gets through; without
 * it the chain stops at the protection wall and the run continues whenever
 * the gig page polls.
 *
 * Tests mock this module (`after()` needs a request scope). Key exports:
 * `runInBackground`, `requestNextStep`.
 */
import { after } from "next/server";
import { VISITOR_ID_HEADER } from "@/lib/visitor-id";

/** Runs `task` after the response is sent (Next's `after`); errors are logged. */
export function runInBackground(task: () => Promise<unknown>): void {
  after(() =>
    task().catch((err: unknown) => {
      console.error("[dig] Background step failed:", err);
    })
  );
}

/** Asks the app for the run's next step (fire-and-forget; the tick route answers at once). */
export async function requestNextStep(origin: string, runId: string, clientId: string): Promise<void> {
  const headers: Record<string, string> = { [VISITOR_ID_HEADER]: clientId };
  const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim();
  if (bypass) headers["x-vercel-protection-bypass"] = bypass;
  try {
    const res = await fetch(`${origin}/api/dig/runs/${encodeURIComponent(runId)}/tick`, {
      method: "POST",
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    await res.body?.cancel().catch(() => undefined);
    if (!res.ok) console.warn("[dig] Next step request failed:", { runId, status: res.status });
  } catch (err) {
    console.warn("[dig] Next step request failed:", { runId, error: err instanceof Error ? err.message : String(err) });
  }
}
