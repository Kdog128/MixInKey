/**
 * Server-side venue data access (Phase 13), always scoped to one visitor's
 * client_id (the routes use the service key, which bypasses RLS).
 *
 * - The two residencies in `SEED_VENUES` are seeded the first time a visitor
 *   lists venues (`venues.seed_key`, once each; archiving one keeps it gone).
 * - A venue's learned profile is computed on read from its reviewed gigs'
 *   perform logs and review reactions (`lib/venues/learn.ts`). It reads
 *   Phase 5's log as written: track snapshots (`name`, `camelot_label`; genres
 *   from `tracks_cache`) and crowd taps batched as `payload.counts`.
 * - Venues are archived, not deleted, so past gigs keep theirs.
 * - Independent reads run in parallel, so a venue costs at most four round
 *   trips (venue + gigs, sessions + reviews, perform events, cached genres),
 *   whatever its history.
 *
 * Errors are `GigStoreError`s (`lib/gigs/store.ts`): `needs_migration` when
 * the venue table or `gigs.venue_id` isn't in the database yet (logged once;
 * gigs keep working), `not_found`, or `db`.
 *
 * Used by `app/api/venues/**` and `app/api/gigs/[id]/venue`. Key exports:
 * `listVenues`, `listVenueSummaries`, `createVenue`, `updateVenue`,
 * `getVenueDetail`, `getGigVenue`, `setGigVenue`,
 * `VENUES_NEEDS_MIGRATION_MESSAGE`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingSchemaError, warnMissingSchemaOnce } from "@/lib/db-errors";
import { GIG_STATUSES, type GigStatus } from "@/lib/cycle";
import { GigStoreError } from "@/lib/gigs/store";
import { learnVenueProfile, type CrowdReaction, type GigLog } from "@/lib/venues/learn";
import {
  effectiveProfile,
  SEED_VENUES,
  toVenue,
  VENUE_COLUMNS,
  type CreateVenueInput,
  type GigVenue,
  type UpdateVenueInput,
  type Venue,
  type VenueDetail,
  type VenueSummary,
} from "@/lib/venues/model";

type Db = Pick<SupabaseClient, "from">;
type DbError = { code?: string; message: string };
type Row = Record<string, unknown>;

export const VENUES_NEEDS_MIGRATION_MESSAGE =
  "Venues need a database update that hasn't been applied to this site yet. Your gigs keep working.";

function fail(error: DbError, context: string): never {
  if (isMissingSchemaError(error)) {
    warnMissingSchemaOnce("venues", error);
    throw new GigStoreError("needs_migration", VENUES_NEEDS_MIGRATION_MESSAGE);
  }
  console.error(`[venues] ${context} failed:`, error.message);
  throw new GigStoreError("db", error.message);
}

const notFound = (what = "Venue") => new GigStoreError("not_found", `${what} not found`);

async function seed(db: Db, clientId: string): Promise<void> {
  const { error } = await db
    .from("venues")
    .upsert(SEED_VENUES.map((v) => ({ ...v, client_id: clientId })), { onConflict: "client_id,seed_key", ignoreDuplicates: true });
  if (error) fail(error, "seed");
}

/** The visitor's venues, residencies first, then by name. Seeds the residencies once. */
export async function listVenues(db: Db, clientId: string, { archived = false } = {}): Promise<Venue[]> {
  await seed(db, clientId);
  let query = db.from("venues").select(VENUE_COLUMNS).eq("client_id", clientId);
  if (!archived) query = query.is("archived_at", null);
  const { data, error } = await query;
  if (error) fail(error, "list");
  return ((data ?? []) as Row[])
    .map(toVenue)
    .sort((a, b) => Number(b.residency) - Number(a.residency) || a.name.localeCompare(b.name));
}

async function venueRow(db: Db, clientId: string, id: string): Promise<Row> {
  const { data, error } = await db.from("venues").select(VENUE_COLUMNS).eq("id", id).eq("client_id", clientId).maybeSingle();
  if (error) fail(error, "load");
  if (!data) throw notFound();
  return data as Row;
}

export async function createVenue(db: Db, clientId: string, input: CreateVenueInput): Promise<Venue> {
  const { data, error } = await db.from("venues").insert({ ...input, client_id: clientId }).select(VENUE_COLUMNS).single();
  if (error) fail(error, "create");
  return toVenue(data as Row);
}

export async function updateVenue(db: Db, clientId: string, id: string, patch: UpdateVenueInput): Promise<Venue> {
  const { archived, ...fields } = patch;
  const values = { ...fields, ...(archived !== undefined && { archived_at: archived ? new Date().toISOString() : null }) };
  const { data, error } = await db.from("venues").update(values).eq("id", id).eq("client_id", clientId).select(VENUE_COLUMNS);
  if (error) fail(error, "update");
  const row = (data as Row[] | null)?.[0];
  if (!row) throw notFound();
  return toVenue(row);
}

type GigRow = {
  id: string;
  venue_id: string;
  name: string;
  gig_date: string | null;
  status: GigStatus;
  timezone: string | null;
  peak_time: string | null;
};

/** Gigs at the venue, or at any of the visitor's venues; newest first. */
async function venueGigs(db: Db, clientId: string, venueId?: string): Promise<GigRow[]> {
  let query = db.from("gigs").select("id, venue_id, name, gig_date, status, timezone, peak_time").eq("client_id", clientId);
  query = venueId ? query.eq("venue_id", venueId) : query.not("venue_id", "is", null);
  const { data, error } = await query.order("gig_date", { ascending: false });
  if (error) fail(error, "load the venue's gigs");
  return ((data ?? []) as Row[]).map((row) => ({
    id: String(row.id),
    venue_id: String(row.venue_id),
    name: String(row.name),
    gig_date: typeof row.gig_date === "string" ? row.gig_date.slice(0, 10) : null,
    status: GIG_STATUSES.includes(row.status as GigStatus) ? (row.status as GigStatus) : "digging",
    timezone: (row.timezone as string | null) || null,
    peak_time: typeof row.peak_time === "string" ? row.peak_time.slice(0, 5) : null,
  }));
}

const CROWD: Record<string, CrowdReaction> = { fire: "fire", "🔥": "fire", hands: "hands", "🙌": "hands", ice: "ice", "❄️": "ice", "❄": "ice" };
const KINDS: CrowdReaction[] = ["fire", "hands", "ice"];
const tags = (value: unknown) => (Array.isArray(value) ? value.filter((g): g is string => typeof g === "string") : null);

/**
 * Taps in a `crowd_reaction` payload: Phase 5's batch (`{ counts: { fire, ice, hands } }`)
 * or a single `{ reaction }` (a name or the emoji).
 */
function crowdTaps(at: string, payload: Row | null): GigLog["crowd"] {
  const counts = payload?.counts as Row | undefined;
  if (counts && typeof counts === "object") {
    return KINDS.flatMap((reaction) => {
      const count = typeof counts[reaction] === "number" ? Math.floor(counts[reaction] as number) : 0;
      return count > 0 ? [{ at, reaction, count }] : [];
    });
  }
  const reaction = CROWD[String(payload?.reaction ?? "")];
  return reaction ? [{ at, reaction }] : [];
}

/** Genres of played tracks from `tracks_cache` (Phase 5's track snapshots carry none). Best effort. */
async function cachedGenres(db: Db, spotifyIds: string[]): Promise<Map<string, string[]>> {
  if (spotifyIds.length === 0) return new Map();
  const { data, error } = await db.from("tracks_cache").select("spotify_id, genres").in("spotify_id", [...new Set(spotifyIds)]);
  if (error) return new Map();
  return new Map(((data ?? []) as Row[]).map((r) => [String(r.spotify_id), tags(r.genres) ?? []]));
}

/** Perform logs and review reactions of these gigs, for `learnVenueProfile`. */
async function gigLogs(db: Db, clientId: string, gigs: GigRow[]): Promise<GigLog[]> {
  if (gigs.length === 0) return [];
  const ids = gigs.map((g) => g.id);
  const [{ data: sessions, error: sessionError }, { data: reviews, error: reviewError }] = await Promise.all([
    db.from("perform_sessions").select("id, gig_id").eq("client_id", clientId).in("gig_id", ids),
    db
      .from("track_reactions")
      .select("gig_id, title, artist, reaction")
      .eq("client_id", clientId)
      .in("gig_id", ids)
      .in("context", ["review", "perform"]),
  ]);
  if (sessionError) fail(sessionError, "load perform sessions");
  if (reviewError) fail(reviewError, "load review reactions");
  const gigOfSession = new Map(((sessions ?? []) as Row[]).map((s) => [String(s.id), String(s.gig_id)]));

  const events: Row[] = [];
  if (gigOfSession.size > 0) {
    const { data, error } = await db
      .from("perform_events")
      .select("session_id, type, at, track, payload")
      .eq("client_id", clientId)
      .in("session_id", [...gigOfSession.keys()])
      .in("type", ["track_started", "crowd_reaction"]);
    if (error) fail(error, "load perform events");
    events.push(...((data ?? []) as Row[]));
  }

  // Phase 5's snapshot is { spotify_id, name, artist, image, bpm, camelot_label }; title/camelot/genres are accepted too.
  const started = events.filter((e) => e.type === "track_started" && e.track && typeof e.track === "object");
  const genres = await cachedGenres(
    db,
    started.flatMap((e) => {
      const t = e.track as Row;
      return !tags(t.genres) && typeof t.spotify_id === "string" ? [t.spotify_id] : [];
    })
  );

  return gigs.map((gig) => {
    const mine = events.filter((e) => gigOfSession.get(String(e.session_id)) === gig.id);
    return {
      gig: { id: gig.id, timezone: gig.timezone, peak_time: gig.peak_time },
      plays: started
        .filter((e) => gigOfSession.get(String(e.session_id)) === gig.id)
        .map((e) => {
          const t = e.track as Row;
          const spotifyId = typeof t.spotify_id === "string" && t.spotify_id ? t.spotify_id : null;
          return {
            at: String(e.at),
            title: String(t.title ?? t.name ?? ""),
            artist: String(t.artist ?? ""),
            spotify_id: spotifyId,
            bpm: typeof t.bpm === "number" ? t.bpm : null,
            camelot: ((t.camelot ?? t.camelot_label) as string | null) ?? null,
            genres: tags(t.genres) ?? (spotifyId ? (genres.get(spotifyId) ?? []) : []),
          };
        }),
      crowd: mine.filter((e) => e.type === "crowd_reaction").flatMap((e) => crowdTaps(String(e.at), e.payload as Row | null)),
      reviews: ((reviews ?? []) as Row[])
        .filter((r) => String(r.gig_id) === gig.id)
        .map((r) => ({ title: String(r.title), artist: String(r.artist), reaction: String(r.reaction) })),
    };
  });
}

/** A venue, its gigs, what its reviewed gigs taught, and the profile briefs and recommendations use. */
export async function getVenueDetail(db: Db, clientId: string, id: string): Promise<VenueDetail> {
  const [row, gigs] = await Promise.all([venueRow(db, clientId, id), venueGigs(db, clientId, id)]);
  const venue = toVenue(row);
  const profile = learnVenueProfile(await gigLogs(db, clientId, gigs.filter((g) => g.status === "reviewed")));
  return {
    venue,
    learned: profile,
    profile: effectiveProfile(venue.profile, profile),
    gigs: gigs.map(({ id, name, gig_date, status }) => ({ id, name, gig_date, status })),
  };
}

/**
 * The venue list with what each room has seen: its gig count, its last gig
 * (the latest before `today`, `YYYY-MM-DD`: the visitor's date, UTC by
 * default) and next one (the soonest from today on, so tonight's gig is next,
 * as in the gig list), and its profile's peak tempo and top three genres,
 * when known.
 */
export async function listVenueSummaries(
  db: Db,
  clientId: string,
  { archived = false, today = new Date().toISOString().slice(0, 10) } = {}
): Promise<VenueSummary[]> {
  const [venues, gigs] = await Promise.all([listVenues(db, clientId, { archived }), venueGigs(db, clientId)]);
  const logs = await gigLogs(db, clientId, gigs.filter((g) => g.status === "reviewed"));
  return venues.map((venue) => {
    const mine = gigs.filter((g) => g.venue_id === venue.id);
    const profile = effectiveProfile(venue.profile, learnVenueProfile(logs.filter((log) => mine.some((g) => g.id === log.gig.id))));
    return {
      ...venue,
      stats: {
        gigs: mine.length,
        last_gig_date: mine.find((g) => g.gig_date && g.gig_date < today)?.gig_date ?? null,
        next_gig_date: mine.findLast((g) => g.gig_date && g.gig_date >= today)?.gig_date ?? null,
        peak_bpm: profile.peak_bpm,
        genres: profile.genres.slice(0, 3),
      },
    };
  });
}

async function gigVenueId(db: Db, clientId: string, gigId: string): Promise<string | null> {
  const { data, error } = await db.from("gigs").select("id, venue_id").eq("id", gigId).eq("client_id", clientId).maybeSingle();
  if (error) fail(error, "load gig");
  if (!data) throw notFound("Gig");
  return ((data as Row).venue_id as string | null) ?? null;
}

/** The gig's venue with its profile, and the venues to pick from. */
export async function getGigVenue(db: Db, clientId: string, gigId: string): Promise<GigVenue> {
  const [venueId, venues] = await Promise.all([gigVenueId(db, clientId, gigId), listVenues(db, clientId)]);
  if (!venueId) return { venue: null, profile: null, learned_from: 0, venues };
  const detail = await getVenueDetail(db, clientId, venueId);
  return {
    venue: detail.venue,
    profile: detail.profile,
    learned_from: detail.learned.gigs,
    venues: venues.some((v) => v.id === venueId) ? venues : [...venues, detail.venue],
  };
}

/** Sets (or clears) the gig's venue. */
export async function setGigVenue(db: Db, clientId: string, gigId: string, venueId: string | null): Promise<GigVenue> {
  await gigVenueId(db, clientId, gigId);
  if (venueId) await venueRow(db, clientId, venueId);
  const { error } = await db.from("gigs").update({ venue_id: venueId }).eq("id", gigId).eq("client_id", clientId);
  if (error) fail(error, "set venue");
  return getGigVenue(db, clientId, gigId);
}
