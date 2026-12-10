/**
 * Changes to a visitor's Dig 🔥/🧊 reactions that keep the learned artist and
 * style scores in step with them. Server only.
 *
 * The scores are what the visitor's Dig 🔥/🧊 since the last Reset add up to,
 * in order (`learnFromReaction`, capped at ±5). A change — reacting to a pool
 * track, thawing a track's 🧊s — is planned with reads only: the rows to
 * remove and the one to add, and the scores they touch replayed from the
 * reactions there will be afterwards (plus the newest note, for a 🔥/🧊). It
 * is applied by `change_dig_reactions` (20261209160000, as replaced by
 * 20261209180000) in one transaction
 * under the taste profile's row lock, which first checks the plan isn't
 * stale: the profile wasn't Reset, the 🔥/🧊 it replayed are exactly the
 * ones still there (none added, none removed by another change), and the
 * rows it replaces (`scope`) are all ones it removes. A stale plan
 * is refused (40001) and planned again, so concurrent reactions, thaws and
 * Resets never overwrite each other's scores, and a failure changes nothing.
 * Before that migration: the rows, then `patchLearned`, request by request.
 *
 * Used by `reactToTrack` (`lib/dig/pool.ts`) and `thawTrack`
 * (`lib/graveyard/archive-store.ts`). Key exports: `changeDigReactions`,
 * `DigReactionChange`.
 */
import { isMissingSchemaError, warnMissingSchemaOnce } from "@/lib/db-errors";
import { fail, getTaste, patchLearned, type Db } from "@/lib/dig/store";
import { emptyLearned, learnFromReaction, MAX_NOTES, reactionNote, type LearnedSignals } from "@/lib/dig/taste";

type Row = Record<string, unknown>;

/**
 * One change: Dig reaction rows to delete (with `id`, `reaction`, `title`,
 * `artist`, `track`), a Dig reaction row to add, and the rows it replaces
 * (`scope`: a track's reactions of these kinds, in one gig or any). Every
 * row matching the scope must be in `remove` when the change applies, so a
 * reaction another request added after `remove` was read makes it plan
 * again instead of standing next to this one.
 */
export interface DigReactionChange {
  remove: Row[];
  add: Row | null;
  scope: { spotify_id: string; reactions: string[]; gig_id?: string };
}

/** Plans that went stale are planned again this many times in all. */
const ATTEMPTS = 5;

const scored = (row: Row) => row.reaction === "fire" || row.reaction === "ice";

const reactedTrack = (row: Row) => ({
  artist: String(row.artist),
  title: String(row.title),
  genres: Array.isArray((row.track as Row | null)?.genres) ? ((row.track as Row).genres as string[]) : [],
});

const learn = (acc: LearnedSignals, row: Row) => learnFromReaction(acc, reactedTrack(row), row.reaction === "fire" ? "fire" : "ice");

async function plan(db: Db, clientId: string, change: DigReactionChange) {
  const { learned } = await getTaste(db, clientId);
  let query = db.from("track_reactions").select("id, title, artist, track, reaction, created_at").eq("client_id", clientId).eq("context", "dig").in("reaction", ["fire", "ice"]);
  if (learned.reset_at) query = query.gt("created_at", learned.reset_at);
  const { data, error } = await query.order("created_at", { ascending: true });
  if (error) fail(error, "save the reaction");
  const replayable = (data ?? []) as Row[];
  const removing = new Set(change.remove.map((row) => String(row.id)));
  const added = change.add && scored(change.add) ? [change.add] : [];

  // Every artist and style any of these reactions touches, collected one by one: summed, a 🔥 swapped for a 🧊 would cancel out
  // and leave the old 🔥's score in place.
  const touched = new Map<"artists" | "styles", Set<string>>([["artists", new Set()], ["styles", new Set()]]);
  for (const row of [...change.remove.filter(scored), ...added]) {
    const one = learn(emptyLearned(), row);
    for (const kind of ["artists", "styles"] as const) for (const key of Object.keys(one[kind])) touched.get(kind)!.add(key);
  }
  const replayed = [...replayable.filter((row) => !removing.has(String(row.id))), ...added].reduce(learn, emptyLearned());
  const scores = (kind: "artists" | "styles") => Object.fromEntries([...touched.get(kind)!].map((key) => [key, replayed[kind][key] ?? 0]));
  return {
    removeIds: [...removing],
    resetAt: learned.reset_at ?? null,
    snapshot: replayable.map((row) => String(row.id)),
    scores: { artists: scores("artists"), styles: scores("styles") },
    // A new 🔥/🧊 leads the "what MixInKey learned" notes (put first in the transaction, against the stored notes).
    note: added.length ? reactionNote(reactedTrack(added[0]), added[0].reaction === "fire" ? "fire" : "ice") : null,
  };
}

/**
 * Applies the change `pick` reads (again on every attempt; null: nothing to
 * do) and answers how many rows it removed, or null when there was nothing.
 */
export async function changeDigReactions(db: Db, clientId: string, pick: () => Promise<DigReactionChange | null>): Promise<{ removed: number } | null> {
  for (let attempt = 1; ; attempt++) {
    const change = await pick();
    if (!change || (change.remove.length === 0 && !change.add)) return null;
    const planned = await plan(db, clientId, change);
    const { error } = await db.rpc("change_dig_reactions", {
      p_client_id: clientId,
      p_remove_ids: planned.removeIds,
      p_add: change.add,
      p_reset_at: planned.resetAt,
      p_snapshot: planned.snapshot,
      p_scores: planned.scores,
      p_note: planned.note,
      p_max_notes: MAX_NOTES,
      p_scope: change.scope,
    });
    if (!error) return { removed: planned.removeIds.length };
    if (error.code === "40001" && attempt < ATTEMPTS) continue;
    if (!isMissingSchemaError(error)) fail(error, "save the reaction");

    // Before the migration: the rows, then the scores.
    warnMissingSchemaOnce("dig", error);
    if (planned.removeIds.length > 0) {
      const { error: deleteError } = await db.from("track_reactions").delete().eq("client_id", clientId).in("id", planned.removeIds);
      if (deleteError) fail(deleteError, "save the reaction");
    }
    if (change.add) {
      const { error: insertError } = await db.from("track_reactions").insert({ ...change.add, client_id: clientId, context: "dig" });
      if (insertError) fail(insertError, "save the reaction");
    }
    await patchLearned(db, clientId, { scores: planned.scores, ...(planned.note && { note: planned.note }) });
    return { removed: planned.removeIds.length };
  }
}
