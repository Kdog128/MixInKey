/**
 * How long a BPM/key lookup may take, in one place for the server and the
 * browser (Phase 8: the Build Log's "raise the 8 s analysis timeout to ~12 s
 * and show 'still analyzing…' so slow first lookups don't vanish").
 *
 * - The features route (`/api/spotify/features`) answers with whatever it has
 *   after `SERVER_ANALYSIS_BUDGET_MS` (was 6 s), marks the answer
 *   `timed_out`, and keeps the provider lookups running to fill the cache.
 * - The browser gives up on a features request after
 *   `CLIENT_ANALYSIS_TIMEOUT_MS`, a second above the server's budget.
 * - After `STILL_ANALYZING_AFTER_MS` the waiting UI says "Still analyzing…"
 *   instead of looking stuck (`useStillAnalyzing`).
 *
 * Client-safe. Key exports: `SERVER_ANALYSIS_BUDGET_MS`,
 * `CLIENT_ANALYSIS_TIMEOUT_MS`, `STILL_ANALYZING_AFTER_MS`,
 * `STILL_ANALYZING_COPY`.
 */

export const SERVER_ANALYSIS_BUDGET_MS = 11_000;
export const CLIENT_ANALYSIS_TIMEOUT_MS = 12_000;
export const STILL_ANALYZING_AFTER_MS = 4_000;

export const STILL_ANALYZING_COPY = {
  title: "Still analyzing…",
  detail: "First lookups can take up to 12 seconds while every BPM and key source is checked.",
} as const;
