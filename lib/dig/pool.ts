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
 * Locked tracks can't be skipped or iced. With an empty bench, a removal
 * leaves the pool one short and says "Removed. Bench is empty, refilling
 * now."; the refill tops the pool back up to 50. Whenever the bench drops
 * below 8 a refill is queued.
 *
 * Every action returns the full `DigView` (and the toast), like Krate's
 * mutations. Key exports: `reactToTrack`, `setLocked`, `promoteFromBench`,
 * `reorderPool`, `ActionResult`.
 */
import { candidateKey } from "@/lib/dig/candidates";
import { TOASTS, type Toast } from "@/lib/dig/copy";
import { BENCH_MIN, POOL_SIZE, toPoolTrack, trackLine, type DigView, type PoolTrack, type Reaction } from "@/lib/dig/model";
import { check, moveToBench, moveToPool, rankBench, renumber } from "@/lib/dig/bench";
import { queueRefill } from "@/lib/dig/research";
import { sortPool, type PoolSort } from "@/lib/dig/sort";
import { benchRows, DigError, getTaste, gigReactions, loadDigView, loadGig, poolRows, saveTaste, type Db } from "@/lib/dig/store";
import { learnFromReaction, type LearnedSignals } from "@/lib/dig/taste";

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

/** 🔥 / 👍 / 👎 / 🧊 on a pool track, or `null` to take back a 🔥/👍. */
export async function reactToTrack(db: Db, clientId: string, gigId: string, trackId: string, reaction: Reaction | null): Promise<ActionResult> {
  await loadGig(db, clientId, gigId);
  const row = await poolRow(db, clientId, gigId, trackId);
  const spotifyId = String(row.spotify_id);
  const reactions = await gigReactions(db, clientId, gigId);
  const current = reactions.standing.get(spotifyId) ?? null;
  const track = { artist: String(row.artist), title: String(row.title), genres: (row.genres as string[]) ?? [] };

  if ((reaction === "skip" || reaction === "ice") && row.locked === true) throw new DigError("locked");
  if (reaction === current) return { dig: await loadDigView(db, clientId, gigId), toast: null };

  // Learned signals: undo a standing 🔥 when it changes, then apply 🔥/🧊.
  const taste = await getTaste(db, clientId);
  let learned: LearnedSignals = taste.learned;
  if (current === "fire") learned = learnFromReaction(learned, track, "fire", { undo: true });
  if (reaction === "fire" || reaction === "ice") learned = learnFromReaction(learned, track, reaction);
  const curated = current === "fire" || reaction === "fire" || reaction === "ice";
  if (curated) await saveTaste(db, clientId, { learned });

  if (current) {
    await check(
      db.from("track_reactions").delete().eq("client_id", clientId).eq("gig_id", gigId).eq("spotify_id", spotifyId).in("reaction", ["fire", "keep"]).select("id"),
      "undo reaction"
    );
  }
  if (reaction) {
    await check(
      db.from("track_reactions").insert({
        client_id: clientId,
        gig_id: gigId,
        context: "dig",
        reaction,
        spotify_id: spotifyId,
        track_key: candidateKey({ artist: track.artist, title: track.title, mix: (row.mix as string | null) ?? null }),
        title: track.title,
        artist: track.artist,
        track: toPoolTrack(row),
      }),
      "save reaction"
    );
  }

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
