/**
 * Server side of the post-set review (Phase 6), always scoped to one
 * visitor's client_id (the routes use the service key, which bypasses RLS,
 * so every query here filters by client_id itself).
 *
 * - Which log a gig's review reads: its latest *ended* Perform-mode session,
 *   else its latest one (`pickSession`); Chill-mode sessions aren't reviewed.
 * - `gigLogs` reads those sessions and their events for many gigs in two
 *   queries and turns each into a `SetLog` (`lib/review/log.ts`).
 * - `loadGigReview` is the review page's data: the gig, the session and the
 *   built review (`lib/review/review.ts`). When the perform tables aren't in
 *   the database yet it still answers, with `log: "needs_migration"`, so the
 *   page can fall back to the log this browser kept (Perform mode's outbox).
 * - `saveGigReview` stores the rating and notes on the gig
 *   (`review_rating`, `review_notes`, `reviewed_at`; Phase 1's columns) and
 *   moves it to reviewed.
 * - `gigDigTracks` reads each gig's pool and the tracks the DJ iced in Dig
 *   (the latest reaction per track wins), for pattern recognition; empty
 *   when the Dig tables aren't there.
 * - `gigTrackLinks` reads the SoundCloud/Hypeddit pages research found for a
 *   gig's pool and bench tracks (the review's link-out icons); empty when
 *   the Dig tables aren't there or can't be read — never an error.
 *
 * Errors are `GigStoreError`s (`lib/gigs/store.ts`). Used by
 * `app/api/gigs/[id]/review` and `app/api/review`. Key exports:
 * `loadGigReview`, `saveGigReview`, `gigLogs`, `gigDigTracks`,
 * `gigTrackLinks`, `pickSession`, `GigLog`, `GigReviewView`, `ReviewSession`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingSchemaError, warnMissingSchemaOnce } from "@/lib/db-errors";
import type { Gig, ReviewGigInput } from "@/lib/gigs/model";
import { getGig, GigStoreError } from "@/lib/gigs/store";
import { EVENT_COLUMNS, SESSION_COLUMNS, type PerformSession, type StoredPerformEvent } from "@/lib/perform/model";
import { PERFORM_NEEDS_MIGRATION_MESSAGE } from "@/lib/perform/store";
import { readSetLog, type SetLog } from "@/lib/review/log";
import { buildSetReview, type SetReview } from "@/lib/review/review";
import { linkIndex, type TrackLinks } from "@/lib/track-links";

type Db = Pick<SupabaseClient, "from">;
type DbError = { code?: string; message: string };
type Row = Record<string, unknown>;

function fail(error: DbError, context: string): never {
  if (isMissingSchemaError(error)) {
    warnMissingSchemaOnce("perform", error);
    throw new GigStoreError("needs_migration", PERFORM_NEEDS_MIGRATION_MESSAGE);
  }
  console.error(`[review] ${context} failed:`, error.message);
  throw new GigStoreError("db", error.message);
}

export type ReviewSession = Pick<PerformSession, "id" | "status" | "started_at" | "ended_at">;

export interface GigLog {
  session: ReviewSession;
  log: SetLog;
  /** How many Perform-mode sessions the gig has (rehearsals included). */
  runs: number;
}

/** The session a gig's review reads, from its sessions newest first: the latest ended one, else the latest. */
export function pickSession<T extends Pick<PerformSession, "status">>(sessions: readonly T[]): T | null {
  return sessions.find((s) => s.status === "ended") ?? sessions[0] ?? null;
}

/** Each gig's reviewed log, by gig id (gigs without a Perform-mode session are left out). */
export async function gigLogs(db: Db, clientId: string, gigIds: readonly string[]): Promise<Map<string, GigLog>> {
  const logs = new Map<string, GigLog>();
  if (gigIds.length === 0) return logs;
  const { data, error } = await db
    .from("perform_sessions")
    .select(SESSION_COLUMNS)
    .eq("client_id", clientId)
    .in("gig_id", [...gigIds])
    .eq("mode", "perform")
    .order("started_at", { ascending: false });
  if (error) fail(error, "load sessions");
  const byGig = new Map<string, PerformSession[]>();
  for (const session of (data ?? []) as unknown as PerformSession[]) byGig.set(session.gig_id!, [...(byGig.get(session.gig_id!) ?? []), session]);
  const picked = new Map([...byGig].map(([gigId, sessions]) => [gigId, pickSession(sessions)!]));
  if (picked.size === 0) return logs;

  const events = await db
    .from("perform_events")
    .select(EVENT_COLUMNS)
    .eq("client_id", clientId)
    .in("session_id", [...picked.values()].map((s) => s.id))
    .order("at", { ascending: true });
  if (events.error) fail(events.error, "load events");
  const bySession = new Map<string, StoredPerformEvent[]>();
  for (const event of (events.data ?? []) as unknown as StoredPerformEvent[]) bySession.set(event.session_id, [...(bySession.get(event.session_id) ?? []), event]);

  for (const [gigId, session] of picked) {
    const { id, status, started_at, ended_at } = session;
    logs.set(gigId, { session: { id, status, started_at, ended_at }, log: readSetLog(session, bySession.get(id) ?? []), runs: byGig.get(gigId)!.length });
  }
  return logs;
}

export interface GigReviewView {
  gig: Gig;
  session: ReviewSession | null;
  runs: number;
  review: SetReview | null;
  /** "needs_migration" when the perform log can't be read on this site yet (the page then tries this browser's log). */
  log: "ok" | "needs_migration";
  /** SoundCloud/Hypeddit pages of the gig's pool and bench tracks, by Spotify id. */
  links: Record<string, TrackLinks>;
}

export async function loadGigReview(db: Db, clientId: string, gigId: string): Promise<GigReviewView> {
  const gig = await getGig(db, clientId, gigId);
  const links = await gigTrackLinks(db, clientId, gigId);
  try {
    const found = (await gigLogs(db, clientId, [gigId])).get(gigId);
    return { gig, session: found?.session ?? null, runs: found?.runs ?? 0, review: found ? buildSetReview(found.log) : null, log: "ok", links };
  } catch (err) {
    if (err instanceof GigStoreError && err.code === "needs_migration") return { gig, session: null, runs: 0, review: null, log: "needs_migration", links };
    throw err;
  }
}

/** SoundCloud/Hypeddit pages of a gig's pool and bench tracks, by Spotify id (pool first); `{}` when they can't be read. */
export async function gigTrackLinks(db: Db, clientId: string, gigId: string): Promise<Record<string, TrackLinks>> {
  const read = (table: "gig_pool_tracks" | "gig_bench_tracks") =>
    db.from(table).select("spotify_id, sources").eq("client_id", clientId).eq("gig_id", gigId).order("position", { ascending: true });
  const [pool, bench] = await Promise.all([read("gig_pool_tracks"), read("gig_bench_tracks")]);
  const error = pool.error ?? bench.error;
  if (error) {
    // Links are an extra on the review: a missing table or a failed read never fails the page.
    if (isMissingSchemaError(error)) warnMissingSchemaOnce("dig", error);
    else console.error("[review] load track links failed:", error.message);
    return {};
  }
  return Object.fromEntries(linkIndex([...(pool.data ?? []), ...(bench.data ?? [])] as { spotify_id: string | null; sources: unknown }[]));
}

export async function saveGigReview(db: Db, clientId: string, gigId: string, input: ReviewGigInput, now = new Date()): Promise<Gig> {
  await getGig(db, clientId, gigId);
  const { error } = await db
    .from("gigs")
    .update({ review_rating: input.rating, review_notes: input.notes || null, reviewed_at: now.toISOString(), status: "reviewed" })
    .eq("id", gigId)
    .eq("client_id", clientId);
  if (error) fail(error, "save review");
  return getGig(db, clientId, gigId);
}

export interface GigDigTracks {
  pool: { spotify_id: string; title: string; artist: string }[];
  iced: string[];
}

/** Each gig's pool and the tracks iced in it, by gig id; empty when the Dig tables aren't there yet. */
export async function gigDigTracks(db: Db, clientId: string, gigIds: readonly string[]): Promise<Map<string, GigDigTracks>> {
  const out = new Map<string, GigDigTracks>(gigIds.map((id) => [id, { pool: [], iced: [] }]));
  if (gigIds.length === 0) return out;
  const [pool, reactions] = await Promise.all([
    db.from("gig_pool_tracks").select("gig_id, spotify_id, title, artist").eq("client_id", clientId).in("gig_id", [...gigIds]).order("position", { ascending: true }),
    db.from("track_reactions").select("gig_id, spotify_id, reaction, created_at").eq("client_id", clientId).in("gig_id", [...gigIds]).order("created_at", { ascending: true }),
  ]);
  const error = pool.error ?? reactions.error;
  if (error) {
    if (isMissingSchemaError(error)) {
      warnMissingSchemaOnce("dig", error);
      return out;
    }
    fail(error, "load pools");
  }
  for (const row of (pool.data ?? []) as Row[]) {
    out.get(String(row.gig_id))?.pool.push({ spotify_id: String(row.spotify_id), title: String(row.title ?? ""), artist: String(row.artist ?? "") });
  }
  const latest = new Map<string, string>();
  for (const row of (reactions.data ?? []) as Row[]) if (row.spotify_id) latest.set(`${row.gig_id}\u0000${row.spotify_id}`, String(row.reaction));
  for (const [key, reaction] of latest) {
    const [gigId, spotifyId] = key.split("\u0000");
    if (reaction === "ice") out.get(gigId)?.iced.push(spotifyId);
  }
  return out;
}
