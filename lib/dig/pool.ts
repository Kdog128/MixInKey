/**
 * What the DJ does to a pool: the four reactions exactly as Krate defines
 * them (`qa/KRATE_SPEC.md` §6), lock, promote from the bench, reorder and
 * sort. The pool-stays-at-50 and ranked-bench helpers they share with the
 * research worker are in `bench.ts`. Server only.
 *
 * Reactions (recorded in `track_reactions`, context `dig`; the latest per
 * track in the gig is what the pool shows):
 * - 🔥 `fire`: keeps the track; learned signals +1 for its artists and
 *   styles; queues a refill seeded by it ("find more like this"); the bench
 *   is re-ranked. Toast "Fire. Finding more like this for the bench."
 * - 👍 `keep`: keeps it; no curation effect; no toast.
 * - 👎 `skip`: removes it and swaps in the top of the bench at the same
 *   place; no curation effect. "Skipped. Replaced from the bench."
 * - 🧊 `ice`: removes it the same way; learned signals −1; the bench is
 *   re-ranked. "Iced. Replaced and steering away from that lane."
 * - `null`: un-react a 🔥/👍 (its effect on learned signals is undone).
 * A reaction and its learning are saved in one transaction with What's
 * Next's (`saveReactionAtomically`), so a double tap or two tabs learn once;
 * without that migration, in steps as before, one at a time per visitor on
 * a server (`inTurn`). Locked tracks can't be skipped or iced. With an empty bench, a removal
 * leaves the pool one short and says "Removed. Bench is empty, refilling
 * now."; the refill tops the pool back up to 50. Whenever the bench drops
 * below 8 a refill is queued.
 *
 * Every action returns the full `DigView` (and the toast), like Krate's
 * mutations. `importToPool` (Phase 3's Rekordbox import) appends tracks the
 * DJ brought in: into the pool up to 50, the rest onto the bench (origin
 * `import`), skipping tracks already in either and tracks without a Spotify
 * id. `setReading` (Phase 4) saves a BPM/key the DJ confirmed from their own
 * file. Key exports: `reactToTrack`, `setLocked`, `setReading`,
 * `promoteFromBench`, `reorderPool`, `importToPool`, `ImportTrack`,
 * `ConfirmedReading`, `ActionResult`, `learnedUnder` (also read by the
 * graveyard's thaw).
 */
import { candidateKey } from "@/lib/dig/candidates";
import { TOASTS, type Toast } from "@/lib/dig/copy";
import { BENCH_MIN, POOL_SIZE, toPoolTrack, trackLine, type DigView, type PoolTrack, type Reaction } from "@/lib/dig/model";
import type { Track } from "@/lib/track";
import { check, moveToBench, moveToPool, rankBench, renumber } from "@/lib/dig/bench";
import { queueRefill } from "@/lib/dig/refill";
import { sortPool, type PoolSort } from "@/lib/dig/sort";
import {
  benchRows,
  DigError,
  fail,
  gigReactions,
  inTurn,
  loadDigView,
  loadGig,
  poolRows,
  readLearnedProfile,
  saveReactionAtomically,
  updateLearned,
  type Db,
  type GigReactions,
} from "@/lib/dig/store";
import { forgotten, relearn, type Learning } from "@/lib/dig/taste";

type Row = Record<string, unknown>;

export interface ActionResult {
  dig: DigView;
  toast: Toast | null;
  /** The bench track that took a removed track's place. */
  replacement?: PoolTrack;
  /** The pool track moved to the bench to keep the pool at 50. */
  demoted?: PoolTrack;
  /** A refill run this action queued; the route kicks its first step. */
  refill_run_id?: string;
}

async function poolRow(db: Db, clientId: string, gigId: string, trackId: string): Promise<Row> {
  const row = (await poolRows(db, clientId, gigId)).find((r) => r.id === trackId);
  if (!row) throw new DigError("not_found", "That track isn't in this gig's pool any more");
  return row;
}

async function withRefill(db: Db, clientId: string, gigId: string, seeds: string[], reason: string): Promise<string | undefined> {
  const run = await queueRefill(db, clientId, gigId, seeds, reason);
  return run?.id;
}

/** The reactions that stand in a gig: 🔥 and 👍. */
const STANDING: readonly string[] = ["fire", "keep"];
/** Tries at a reaction change before giving up on a visitor whose reactions or taste keep changing underneath. */
const SAVE_ATTEMPTS = 5;

/** The `learned_reset_at` a reaction row was learned under (`track.taste_reset_at`). */
export const learnedUnder = (row: Row | undefined) => {
  const at = (row?.track as { taste_reset_at?: unknown } | null | undefined)?.taste_reset_at;
  return typeof at === "string" ? at : null;
};

/**
 * Saves 🔥/👍/👎/🧊 (or `null`) on a pool track and its learning: undo a
 * standing 🔥 (unless a reset has cleared it since), then apply 🔥/🧊, into
 * the taste What's Next learns into too. Worked out from one read of the
 * track's reactions in the gig and the taste, saved in one transaction, and
 * worked out again if either changed meanwhile; without the migration, saved
 * in steps as before. Returns the gig's reactions before the change and what
 * stood, or null when `reaction` already stands.
 */
async function saveReaction(
  db: Db,
  clientId: string,
  gigId: string,
  pool: Row,
  reaction: Reaction | null
): Promise<{ reactions: GigReactions; current: Reaction | null } | null> {
  const spotifyId = String(pool.spotify_id);
  const track = { artist: String(pool.artist), title: String(pool.title), genres: (pool.genres as string[]) ?? [] };
  for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt++) {
    const [reactions, rows, taste] = await Promise.all([
      gigReactions(db, clientId, gigId),
      // This track's reactions in one read: the latest is what stands, and the standing ones are what the change replaces.
      db
        .from("track_reactions")
        .select("id, reaction, track")
        .eq("client_id", clientId)
        .eq("gig_id", gigId)
        .eq("context", "dig")
        .eq("spotify_id", spotifyId)
        .order("created_at", { ascending: true }),
      db.from("taste_profiles").select("*").eq("client_id", clientId).maybeSingle(),
    ]);
    if (rows.error) fail(rows.error, "load reaction");
    if (taste.error) fail(taste.error, "load taste");
    const mine = (rows.data ?? []) as Row[];
    const latest = mine.at(-1);
    const current = latest && STANDING.includes(String(latest.reaction)) ? (latest.reaction as Reaction) : null;
    if (reaction === current) return null;

    const curated = current === "fire" || reaction === "fire" || reaction === "ice";
    const learn = (profile: ReturnType<typeof readLearnedProfile>): Learning =>
      relearn(profile, {
        undo: current === "fire" && !forgotten(learnedUnder(latest), profile.resetAt) ? { track, reaction: "fire" } : null,
        apply: reaction === "fire" || reaction === "ice" ? { track, reaction } : null,
      });
    const newRow = (resetAt: string | null) => ({
      reaction,
      track_key: candidateKey({ artist: track.artist, title: track.title, mix: (pool.mix as string | null) ?? null }),
      title: track.title,
      artist: track.artist,
      track: { ...toPoolTrack(pool), taste_reset_at: resetAt },
    });
    const profile = readLearnedProfile(taste.data as Row | null);
    const saved = await saveReactionAtomically(db, clientId, {
      context: "dig",
      gigId,
      spotifyId,
      kinds: STANDING,
      standing: mine.filter((r) => STANDING.includes(String(r.reaction))).map((r) => r.id),
      row: reaction ? newRow(profile.resetAt) : null,
      learning: curated ? learn(profile) : null,
      tasteUpdatedAt: profile.updatedAt,
    });
    if (saved) return { reactions, current };
    if (saved === false) continue;

    // No migration: the learning, then the rows, as before.
    let resetAt = profile.resetAt;
    if (curated) {
      await updateLearned(db, clientId, (latestProfile) => {
        resetAt = latestProfile.resetAt;
        return learn(latestProfile);
      });
    }
    if (current) {
      await check(
        db.from("track_reactions").delete().eq("client_id", clientId).eq("gig_id", gigId).eq("spotify_id", spotifyId).in("reaction", ["fire", "keep"]).select("id"),
        "undo reaction"
      );
    }
    if (reaction) {
      await check(
        db.from("track_reactions").insert({ client_id: clientId, gig_id: gigId, context: "dig", spotify_id: spotifyId, ...newRow(resetAt) }),
        "save reaction"
      );
    }
    return { reactions, current };
  }
  throw new Error("save reaction: it kept changing; try again");
}

/** 🔥 / 👍 / 👎 / 🧊 on a pool track, or `null` to take back a 🔥/👍. */
export async function reactToTrack(db: Db, clientId: string, gigId: string, trackId: string, reaction: Reaction | null): Promise<ActionResult> {
  await loadGig(db, clientId, gigId);
  const row = await poolRow(db, clientId, gigId, trackId);
  const spotifyId = String(row.spotify_id);
  const track = { artist: String(row.artist), title: String(row.title), genres: (row.genres as string[]) ?? [] };

  if ((reaction === "skip" || reaction === "ice") && row.locked === true) throw new DigError("locked");
  const saved = await inTurn(db, clientId, () => saveReaction(db, clientId, gigId, row, reaction));
  if (!saved) return { dig: await loadDigView(db, clientId, gigId), toast: null };
  const { reactions, current } = saved;
  const curated = current === "fire" || reaction === "fire" || reaction === "ice";

  const result: Omit<ActionResult, "dig"> = { toast: null };
  if (reaction === "fire") {
    result.toast = TOASTS.fire();
    result.refill_run_id = await withRefill(db, clientId, gigId, [spotifyId], `more like ${trackLine(track)}`);
  }

  if (reaction === "skip" || reaction === "ice") {
    await check(db.from("gig_pool_tracks").delete().eq("id", trackId).eq("client_id", clientId).select("id"), "remove from pool");
    const [top] = await benchRows(db, clientId, gigId);
    if (top) {
      const moved = await moveToPool(db, clientId, gigId, top, Number(row.position));
      result.replacement = toPoolTrack(moved);
      result.toast = reaction === "ice" ? TOASTS.iced(result.replacement) : TOASTS.skipped(result.replacement);
    } else {
      result.toast = TOASTS.benchEmpty({ artist: track.artist, title: track.title, mix: row.mix as string | null });
    }
    const benchLeft = (await benchRows(db, clientId, gigId)).length;
    if (benchLeft < BENCH_MIN) {
      const fired = [...reactions.standing].filter(([, r]) => r === "fire").map(([id]) => id);
      result.refill_run_id = await withRefill(db, clientId, gigId, fired, `the bench is down to ${benchLeft}`);
    }
  }

  if (curated) await rankBench(db, clientId, gigId);
  return { ...result, dig: await loadDigView(db, clientId, gigId) };
}

export async function setLocked(db: Db, clientId: string, gigId: string, trackId: string, locked: boolean): Promise<ActionResult> {
  await poolRow(db, clientId, gigId, trackId);
  await check(db.from("gig_pool_tracks").update({ locked }).eq("id", trackId).eq("client_id", clientId).select("id"), "lock");
  return { dig: await loadDigView(db, clientId, gigId), toast: null };
}

/** A BPM and key the DJ confirmed for a pool track, e.g. Essentia's reading of their own file (Phase 4 Prep). */
export interface ConfirmedReading {
  bpm: number;
  camelot: string;
  musical_key: string;
  /** Where it came from, shown in the sources, e.g. "Your file (Essentia)". */
  label: string;
}

/**
 * Replaces a pool track's BPM and key with a reading the DJ confirmed: it's
 * the file they'll play, so confidence becomes high, the reading joins the
 * sources (replacing an earlier one from the same place) and the track no
 * longer needs analysis.
 */
export async function setReading(db: Db, clientId: string, gigId: string, trackId: string, reading: ConfirmedReading): Promise<ActionResult> {
  const row = await poolRow(db, clientId, gigId, trackId);
  const { bpm, camelot, musical_key, label } = reading;
  const sources = [
    ...(Array.isArray(row.sources) ? row.sources : []).filter((s) => (s as Row | null)?.label !== label),
    { kind: "provider", label, bpm, camelot },
  ];
  const providerData = row.provider_data && typeof row.provider_data === "object" ? (row.provider_data as Row) : {};
  await check(
    db
      .from("gig_pool_tracks")
      .update({
        bpm,
        camelot,
        musical_key,
        confidence: "high",
        confidence_score: 1,
        note: `${label}: ${bpm} BPM, ${camelot}.`,
        sources,
        provider_data: { ...providerData, needs_analysis: false },
      })
      .eq("id", trackId)
      .eq("client_id", clientId)
      .select("id"),
    "reading"
  );
  return { dig: await loadDigView(db, clientId, gigId), toast: null };
}

/**
 * Moves a bench track into the pool at `index` (or the end). If that makes
 * 51, the last unlocked, un-🔥'd track goes to the top of the bench.
 */
export async function promoteFromBench(db: Db, clientId: string, gigId: string, benchId: string, index?: number): Promise<ActionResult> {
  await loadGig(db, clientId, gigId);
  const bench = (await benchRows(db, clientId, gigId)).find((row) => row.id === benchId);
  if (!bench) throw new DigError("not_found", "That track isn't on this gig's bench any more");
  const [pool, reactions] = await Promise.all([poolRows(db, clientId, gigId), gigReactions(db, clientId, gigId)]);

  let demoted: Row | undefined;
  if (pool.length >= POOL_SIZE) {
    demoted = [...pool].reverse().find((row) => row.locked !== true && reactions.standing.get(String(row.spotify_id)) !== "fire");
    if (!demoted) throw new DigError("pool_full");
    await moveToBench(db, clientId, gigId, demoted, "demoted");
  }
  const remaining = pool.filter((row) => row !== demoted);
  const at = Math.max(0, Math.min(index ?? remaining.length, remaining.length));
  const moved = await moveToPool(db, clientId, gigId, bench, at);
  await renumber(db, "gig_pool_tracks", clientId, [...remaining.slice(0, at), moved, ...remaining.slice(at)]);
  if (index != null) await check(db.from("gigs").update({ pool_ordered: true }).eq("id", gigId).eq("client_id", clientId).select("id"), "mark ordered");
  if (demoted) {
    const benchRest = await benchRows(db, clientId, gigId);
    const top = benchRest.find((row) => row.spotify_id === demoted!.spotify_id);
    await renumber(db, "gig_bench_tracks", clientId, top ? [top, ...benchRest.filter((row) => row !== top)] : benchRest);
  }
  return {
    dig: await loadDigView(db, clientId, gigId),
    toast: demoted ? TOASTS.poolStays50({ artist: String(demoted.artist), title: String(demoted.title), mix: demoted.mix as string | null }) : null,
    ...(demoted && { demoted: toPoolTrack(demoted) }),
  };
}

/** New pool order from the DJ's drag (`ids`: every pool row id) or one of the four sorts. */
export async function reorderPool(db: Db, clientId: string, gigId: string, order: { ids: string[] } | { sort: PoolSort }): Promise<ActionResult> {
  await loadGig(db, clientId, gigId);
  const pool = await poolRows(db, clientId, gigId);
  let ordered: Row[];
  if ("ids" in order) {
    const byId = new Map(pool.map((row) => [String(row.id), row]));
    if (order.ids.length !== pool.length || new Set(order.ids).size !== pool.length || order.ids.some((id) => !byId.has(id))) {
      throw new DigError("not_found", "The order must list every track in the pool exactly once");
    }
    ordered = order.ids.map((id) => byId.get(id)!);
  } else {
    const tracks = pool.map((row) => ({ row, ...toPoolTrack(row) }));
    ordered = sortPool(tracks, order.sort).map((t) => t.row);
  }
  await renumber(db, "gig_pool_tracks", clientId, ordered);
  if (!("sort" in order && order.sort === "current")) {
    await check(db.from("gigs").update({ pool_ordered: true }).eq("id", gigId).eq("client_id", clientId).select("id"), "mark ordered");
  }
  return { dig: await loadDigView(db, clientId, gigId), toast: null };
}

/** A track the DJ imports (Rekordbox): the shared track fields a pool row keeps. */
export type ImportTrack = Pick<Track, "spotify_id" | "title" | "artist" | "album" | "mix" | "bpm" | "musical_key" | "camelot" | "genres" | "artwork_url" | "preview_url" | "duration_ms" | "popularity" | "release_date" | "isrc" | "sources">;

/**
 * Appends imported tracks: into the pool until it holds 50, the rest onto the
 * bench (origin `import`, after the ranked tracks). Tracks already in the
 * pool or on the bench, repeats and tracks without a Spotify id are skipped.
 * `reason` is each row's "why it's here" line (e.g. the playlist's name).
 */
export async function importToPool(
  db: Db,
  clientId: string,
  gigId: string,
  tracks: readonly ImportTrack[],
  reason: string
): Promise<ActionResult & { added: number; benched: number; skipped: number }> {
  await loadGig(db, clientId, gigId);
  const [pool, bench] = await Promise.all([poolRows(db, clientId, gigId), benchRows(db, clientId, gigId)]);
  const seen = new Set([...pool, ...bench].map((row) => String(row.spotify_id)));
  const fresh = tracks.filter((t) => t.spotify_id && !t.spotify_id.startsWith("rekordbox:") && !seen.has(t.spotify_id) && seen.add(t.spotify_id));
  const room = Math.max(0, POOL_SIZE - pool.length);
  const row = (t: ImportTrack, position: number) => ({
    client_id: clientId,
    gig_id: gigId,
    position,
    spotify_id: t.spotify_id,
    isrc: t.isrc,
    title: t.title,
    artist: t.artist,
    mix: t.mix,
    album: t.album || null,
    bpm: t.bpm,
    musical_key: t.musical_key,
    camelot: t.camelot,
    genres: t.genres,
    year: t.release_date ? Number(t.release_date.slice(0, 4)) || null : null,
    release_date: t.release_date,
    duration_ms: t.duration_ms,
    popularity: t.popularity,
    artwork_url: t.artwork_url,
    preview_url: t.preview_url,
    preview_provider: t.preview_url ? "spotify" : null,
    sources: t.sources,
    reason,
  });
  const nextPool = pool.reduce((max, r) => Math.max(max, Number(r.position) + 1), 0);
  const nextBench = bench.reduce((max, r) => Math.max(max, Number(r.position) + 1), 0);
  const toPool = fresh.slice(0, room).map((t, i) => row(t, nextPool + i));
  const toBench = fresh.slice(room).map((t, i) => ({ ...row(t, nextBench + i), origin: "import", rank_score: null, rank_reason: reason }));
  if (toPool.length > 0) await check(db.from("gig_pool_tracks").insert(toPool).select("id"), "import to pool");
  if (toBench.length > 0) await check(db.from("gig_bench_tracks").insert(toBench).select("id"), "import to bench");
  return {
    dig: await loadDigView(db, clientId, gigId),
    toast: null,
    added: toPool.length,
    benched: toBench.length,
    skipped: tracks.length - fresh.length,
  };
}
