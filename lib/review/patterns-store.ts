/**
 * Pattern recognition on the server (Phase 6): gathers every set the visitor
 * has played (their played and reviewed gigs, each with the log its review
 * reads, its Dig pool and the tracks iced in it), runs `setPatterns`
 * (`lib/review/patterns.ts`) over them, and closes the loop into the taste
 * profile.
 *
 * - `reviewOverview` is `/review`'s data: the played/reviewed gigs (played
 *   first — they're waiting for a review — then newest) with a one-line
 *   summary of each set, the patterns and their insight cards. Gigs still
 *   list when the perform log can't be read on this site yet; they just
 *   carry no summary.
 * - `feedTaste` writes what the sets show (`setSignals`, `lib/review/feed.ts`)
 *   into `taste_profiles.learned.sets`, replacing the previous feed — so it
 *   is explicit (the Taste page lists it), always current, and cleared by
 *   the Taste page's Reset like every other learned signal. Saving a review
 *   calls it. Below the patterns' minimum sample it clears the feed.
 *
 * Used by `app/api/review` and `app/api/gigs/[id]/review`. Key exports:
 * `reviewOverview`, `feedTaste`, `playedSets`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { DigError, patchLearned } from "@/lib/dig/store";
import { listGigs, GigStoreError } from "@/lib/gigs/store";
import type { ReviewedGig, ReviewOverview } from "@/lib/review/client";
import { setSignals } from "@/lib/review/feed";
import { setPatterns, type ReviewedSet } from "@/lib/review/patterns";
import { summarizeSet } from "@/lib/review/review";
import { gigDigTracks, gigLogs, type GigLog } from "@/lib/review/store";

type Db = Pick<SupabaseClient, "from" | "rpc">;

const PLAYED = new Set(["played", "reviewed"]);

/** The visitor's played and reviewed gigs with their sets, ready for patterns. */
export async function playedSets(db: Db, clientId: string): Promise<{ gigs: ReviewedGig[]; sets: ReviewedSet[] }> {
  const gigs = (await listGigs(db, clientId))
    .filter((gig) => PLAYED.has(gig.status))
    .sort((a, b) => Number(b.status === "played") - Number(a.status === "played") || (b.gig_date ?? "").localeCompare(a.gig_date ?? "") || b.updated_at.localeCompare(a.updated_at));
  const ids = gigs.map((gig) => gig.id);
  let logs = new Map<string, GigLog>();
  try {
    logs = await gigLogs(db, clientId, ids);
  } catch (err) {
    if (!(err instanceof GigStoreError && err.code === "needs_migration")) throw err;
  }
  const dig = await gigDigTracks(db, clientId, [...logs.keys()]);
  const sets: ReviewedSet[] = gigs.flatMap((gig) => {
    const found = logs.get(gig.id);
    if (!found || found.log.played.length === 0) return [];
    const { pool, iced } = dig.get(gig.id) ?? { pool: [], iced: [] };
    return [{ gig_id: gig.id, name: gig.name, date: gig.gig_date, rating: gig.review.rating, log: found.log, pool, iced }];
  });
  return {
    gigs: gigs.map((gig) => {
      const found = logs.get(gig.id);
      return { gig, session: found?.session ?? null, summary: found ? summarizeSet(found.log) : null };
    }),
    sets,
  };
}

export async function reviewOverview(db: Db, clientId: string): Promise<ReviewOverview> {
  const { gigs, sets } = await playedSets(db, clientId);
  const patterns = setPatterns(sets);
  return { gigs, patterns, insights: patterns.insights };
}

/** Feeds what the visitor's sets show into their taste profile; true when there was enough to learn from. False (and nothing written) when the taste table isn't there yet. */
export async function feedTaste(db: Db, clientId: string, now = new Date()): Promise<boolean> {
  const { sets } = await playedSets(db, clientId);
  const signals = setSignals(setPatterns(sets), now);
  try {
    // Only learned.sets, against the stored value: a Reset or a reaction at the same moment isn't undone.
    await patchLearned(db, clientId, { set: { sets: signals } });
  } catch (err) {
    if (err instanceof DigError && err.code === "needs_migration") return false;
    throw err;
  }
  return signals != null;
}
