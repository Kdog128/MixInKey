/**
 * Browser calls for the post-set review (Phase 6), scoped to the visitor
 * (`visitorFetch`), and the fallback to the log this browser kept: when the
 * site's database can't store perform logs yet, Perform mode keeps the whole
 * log in its outbox (`lib/perform/outbox.ts`), and `localSetLog` reads a
 * gig's latest set back from it.
 *
 * Failures throw `GigsApiError` (`lib/gigs/client.ts`). Used by
 * `components/review/`. Key exports: `fetchGigReview`, `saveGigReview`,
 * `fetchReviewOverview`, `localSetLog`, `ReviewOverview`, `ReviewedGig`.
 */
import { GigsApiError } from "@/lib/gigs/client";
import type { Gig, ReviewGigInput } from "@/lib/gigs/model";
import { readOutbox } from "@/lib/perform/outbox";
import { readSetLog, type SetLog } from "@/lib/review/log";
import type { Insight, SetPatterns } from "@/lib/review/patterns";
import type { SetSummary } from "@/lib/review/review";
import type { GigReviewView, ReviewSession } from "@/lib/review/store";
import { visitorFetch } from "@/lib/visitor-id";

async function call<T>(path: string, init?: { method: string; body?: unknown }): Promise<T> {
  const res = await visitorFetch(path, {
    method: init?.method ?? "GET",
    ...(init?.body !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(init.body) }),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!res.ok) throw new GigsApiError(data.error ?? `Request failed (${res.status})`, res.status, data.code);
  return data;
}

const reviewPath = (id: string) => `/api/gigs/${encodeURIComponent(id)}/review`;

export const fetchGigReview = (id: string) => call<GigReviewView>(reviewPath(id));

/** Saves the rating and notes; `learned` says whether the taste profile took something from the visitor's sets. */
export const saveGigReview = (id: string, input: ReviewGigInput) => call<{ gig: Gig; learned: boolean }>(reviewPath(id), { method: "PUT", body: input });

export interface ReviewedGig {
  gig: Gig;
  session: ReviewSession | null;
  summary: SetSummary | null;
}

export interface ReviewOverview {
  gigs: ReviewedGig[];
  patterns: SetPatterns;
  insights: Insight[];
}

export const fetchReviewOverview = () => call<ReviewOverview>("/api/review");

/** The gig's latest Perform-mode set from this browser's outbox, or null when the browser has none. */
export function localSetLog(gigId: string, storage: Pick<Storage, "getItem"> = localStorage): SetLog | null {
  const entries = Object.values(readOutbox(storage))
    .filter((entry) => entry.create?.gig_id === gigId && entry.create.mode !== "chill")
    .sort((a, b) => b.create!.started_at.localeCompare(a.create!.started_at));
  const entry = entries.find((e) => e.end) ?? entries[0];
  return entry ? readSetLog({ plan: entry.create!.plan, ended_at: entry.end?.ended_at ?? null }, entry.events) : null;
}
