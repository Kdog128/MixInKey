/**
 * The graveyard on the server: gathers what `buildArchive`
 * (`lib/graveyard/archive.ts`) lays out, and the two ways back that aren't a
 * list mark — thawing a Dig 🧊 and adding a track to an upcoming gig's pool.
 * Every query is filtered by the visitor's client_id (the route uses the
 * service key).
 *
 * - `loadArchive`: played sets (`playedSets`), their pools, standing Dig
 *   🧊s across every gig (a deleted gig's too: its 🧊s still steer research,
 *   so they stay findable and thawable), the never/always lists, and the upcoming gigs
 *   (digging, planned, prepped) with what's back in their pools and
 *   benches. Before the Dig tables exist it answers what it can (no ices,
 *   pools or lists) rather than failing.
 * - `thawTrack`: deletes the track's standing Dig 🧊s (every gig) and takes
 *   them back out of the learned taste, so research stops steering away, in
 *   one transaction that a concurrent Reset or reaction can't race.
 * - `reviveToPool`: `importToPool` with "Brought back from the graveyard"
 *   (into the pool, or onto the bench when the pool is full).
 *
 * Used by `app/api/graveyard/archive`. Key exports: `loadArchive`,
 * `thawTrack`, `reviveToPool`.
 */
import { isMissingSchemaError, warnMissingSchemaOnce } from "@/lib/db-errors";
import { importToPool } from "@/lib/dig/pool";
import { changeDigReactions } from "@/lib/dig/reaction-change";
import { DigError, fail, type Db } from "@/lib/dig/store";
import { REKORDBOX_ID_PREFIX } from "@/lib/rekordbox/enrich";
import { buildArchive, type GraveTrack, type GraveyardArchive } from "@/lib/graveyard/archive";
import { loadGraveyard } from "@/lib/graveyard/store";
import { listGigs } from "@/lib/gigs/store";
import { playedSets } from "@/lib/review/patterns-store";

type Row = Record<string, unknown>;
type ArchiveDb = Db & Parameters<typeof playedSets>[0];

const UPCOMING = new Set(["digging", "planned", "prepped"]);
const TRACK_COLUMNS = "spotify_id, title, artist, mix, artwork_url, bpm, camelot, preview_url, duration_ms";

const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
const str = (value: unknown) => (typeof value === "string" && value ? value : null);

export function graveTrack(row: Row): GraveTrack {
  return {
    spotify_id: String(row.spotify_id ?? ""),
    title: String(row.title ?? ""),
    artist: String(row.artist ?? ""),
    mix: str(row.mix),
    artwork_url: str(row.artwork_url),
    bpm: num(row.bpm),
    camelot: str(row.camelot),
    preview_url: str(row.preview_url),
    duration_ms: num(row.duration_ms),
  };
}

/** Rows of a Dig table for these gigs, or all the visitor's (oldest first); none when the table isn't there yet. */
async function rowsFor(db: Db, table: string, columns: string, clientId: string, gigIds: string[] | "all", context?: string): Promise<Row[]> {
  if (gigIds.length === 0) return [];
  const mine = db.from(table).select(columns).eq("client_id", clientId);
  const query = gigIds === "all" ? mine : mine.in("gig_id", gigIds);
  const { data, error } = await (context ? query.eq("context", context) : query).order("created_at", { ascending: true });
  if (error) {
    if (isMissingSchemaError(error)) {
      warnMissingSchemaOnce("dig", error);
      return [];
    }
    fail(error, `load ${table}`);
  }
  return (data ?? []) as unknown as Row[];
}

export async function loadArchive(db: ArchiveDb, clientId: string): Promise<GraveyardArchive> {
  const [gigs, { sets }, lists] = await Promise.all([listGigs(db, clientId), playedSets(db, clientId), loadGraveyard(db, clientId)]);
  const names = new Map(gigs.map((gig) => [gig.id, gig.name]));
  const upcoming = gigs.filter((gig) => UPCOMING.has(gig.status));
  const upcomingIds = upcoming.map((gig) => gig.id);
  const [poolRows, reactionRows, revivedPool, revivedBench] = await Promise.all([
    rowsFor(db, "gig_pool_tracks", `gig_id, ${TRACK_COLUMNS}`, clientId, sets.map((set) => set.gig_id)),
    // Every Dig reaction, a deleted gig's included (its gig_id is null, the 🧊 still counts).
    rowsFor(db, "track_reactions", "gig_id, spotify_id, reaction, title, artist, track, created_at", clientId, "all", "dig"),
    rowsFor(db, "gig_pool_tracks", "gig_id, spotify_id", clientId, upcomingIds),
    rowsFor(db, "gig_bench_tracks", "gig_id, spotify_id", clientId, upcomingIds),
  ]);

  const pools = new Map<string, GraveTrack[]>();
  for (const row of poolRows) pools.set(String(row.gig_id), [...(pools.get(String(row.gig_id)) ?? []), graveTrack(row)]);

  // The newest reaction per gig and track stands. A deleted gig's reactions (gig_id null) can't be told
  // apart by gig, and every 🧊 of theirs still counts in the taste profile, so each is kept on its own.
  const latest = new Map<string, Row>();
  for (const [index, row] of reactionRows.entries()) if (row.spotify_id) latest.set(`${row.gig_id ?? `deleted:${index}`}\u0000${row.spotify_id}`, row);
  const iced = [...latest.values()]
    .filter((row) => row.reaction === "ice")
    .map((row) => ({
      gig: (row.gig_id != null && names.get(String(row.gig_id))) || "A deleted gig",
      at: String(row.created_at),
      track: graveTrack({ ...(row.track as Row | null), spotify_id: row.spotify_id, title: row.title, artist: row.artist }),
    }));

  const revived = new Map<string, string[]>();
  for (const row of [...revivedPool, ...revivedBench]) {
    const ids = revived.get(String(row.spotify_id)) ?? [];
    if (!ids.includes(String(row.gig_id))) revived.set(String(row.spotify_id), [...ids, String(row.gig_id)]);
  }
  return buildArchive({
    sets,
    pools,
    iced,
    lists,
    revived,
    targets: upcoming.map((gig) => ({ id: gig.id, name: gig.name, gig_date: gig.gig_date })),
  });
}

/**
 * Deletes the track's Dig 🧊s and undoes what they taught the taste profile;
 * answers how many it thawed. Through `changeDigReactions`: the scores they
 * touched are replayed from the 🔥/🧊 left since the last Reset (they're
 * capped at ±5, so ten 🧊s can't be undone one by one), all in one
 * transaction that a concurrent Reset, reaction or thaw can't race.
 */
export async function thawTrack(db: Db, clientId: string, spotifyId: string): Promise<number> {
  const done = await changeDigReactions(db, clientId, async () => {
    const { data, error } = await db
      .from("track_reactions")
      .select("id, reaction, title, artist, track")
      .eq("client_id", clientId)
      .eq("context", "dig")
      .eq("reaction", "ice")
      .eq("spotify_id", spotifyId);
    if (error) fail(error, "thaw the track");
    const ices = (data ?? []) as Row[];
    return ices.length ? { remove: ices, add: null, scope: { spotify_id: spotifyId, reactions: ["ice"] } } : null;
  });
  return done?.removed ?? 0;
}

/** Adds the track to an upcoming gig's pool (or bench when the pool is full). A track with no Spotify match (`rekordbox:…`) can't join a pool. */
export async function reviveToPool(db: Db, clientId: string, gigId: string, track: GraveTrack) {
  if (track.spotify_id.startsWith(REKORDBOX_ID_PREFIX)) throw new DigError("no_spotify_match");
  const { added, benched } = await importToPool(
    db,
    clientId,
    gigId,
    [{ ...track, album: "", musical_key: null, genres: [], popularity: null, release_date: null, isrc: null, sources: [], duration_ms: track.duration_ms }],
    "Brought back from the graveyard"
  );
  return { added, benched };
}
