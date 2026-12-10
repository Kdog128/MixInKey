/**
 * Personal ranking from the DJ's 🔥/🧊, on the reaction model Dig shares with
 * Krate (`lib/dig/taste.ts`): the learned artist and style scores in
 * `taste_profiles.learned` (🔥 +1, 🧊 −1, within ±5) and the reactions
 * themselves in `track_reactions` (the latest per song wins), plus the
 * browser's 🔥/🧊 from the Set Planner and What's Next (`lib/set-feedback.ts`).
 * A 🔥 in What's Next teaches Dig and the Taste page too, and the other way round.
 * `recordReaction` changes one track's reaction at a time per visitor (a short
 * lease in `recs_reaction_locks`), so a double tap is learned from once, and
 * takes back exactly what a reaction changed, even past the ±5 cap.
 *
 * `personalLift` is added to a pick's score after the quality bar, so taste
 * reorders verified picks but never lets a weaker one in:
 * - a song the DJ 🔥'd: + `PERSONAL.song`; one they 🧊'd is left out;
 * - its artists' learned scores × `PERSONAL.artist`, capped at ± `PERSONAL.artistCap`;
 * - its styles' learned scores × `PERSONAL.style`, capped at ± `PERSONAL.styleCap`;
 * - in all at most ± `PERSONAL.cap`;
 * - played in one of the DJ's last `HISTORY_SETS` Perform sets: − `PERSONAL.played`,
 *   so it sinks below fresh picks without disappearing ("In your set on 5 Dec").
 * The reason names the strongest signal that lifts it ("You 🔥'd Duskline");
 * negative taste only lowers a pick, unremarked.
 *
 * Used by `next-track.ts` (grading), `engine.ts` (AI picks), the next-track route
 * (`loadPersonalSignals`) and `app/api/recommendations/react` (`recordReaction`).
 */
import { getTaste, type Db } from "@/lib/dig/store";
import { emptyLearned, learnFromReaction, MAX_SCORE, readLearned, splitArtistNames, type LearnedSignals, type ReactedTrack } from "@/lib/dig/taste";
import { foldText } from "@/lib/dig/text";
import { isMissingSchemaError, warnMissingSchemaOnce } from "@/lib/db-errors";
import { sleep } from "@/lib/recs/limiter";
import { trackKey } from "@/lib/recs/normalize";

export type PersonalReaction = "fire" | "ice";

export interface PersonalSignals {
  /** Folded artist name → learned score (−5…5). */
  artists: Record<string, number>;
  /** Folded genre → learned score (−5…5). */
  styles: Record<string, number>;
  /** `trackKey` → the latest 🔥/🧊 on that song. */
  songs: Record<string, PersonalReaction>;
  /**
   * Spotify id → 🔥/🧊: the browser's record (which has no titles), then each
   * song's latest stored reaction under the release it was made on. An older
   * reaction superseded on another release of the song has no entry here, so
   * it can't outrank the song's latest.
   */
  ids: Record<string, PersonalReaction>;
  /** Spotify id or `trackKey` → when (ISO) it was played in one of the DJ's last `HISTORY_SETS` Perform sets. */
  played: Record<string, string>;
}

export const PERSONAL = { song: 0.15, artist: 0.03, artistCap: 0.12, style: 0.01, styleCap: 0.05, cap: 0.2, played: 0.25 } as const;
/** Perform sets whose tracks are pushed down. */
export const HISTORY_SETS = 3;

/** Reactions read per visitor, newest first. */
const REACTION_LIMIT = 500;
/** `track_reactions.context` for reactions made on recommendations. */
const CONTEXT = "recs";

export const noSignals = (): PersonalSignals => ({ artists: {}, styles: {}, songs: {}, ids: {}, played: {} });

export function hasSignals(signals: PersonalSignals | null | undefined): signals is PersonalSignals {
  return Boolean(signals && Object.values(signals).some((map) => Object.keys(map).length > 0));
}

const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

/** The strongest of a set of named scores (by size), or null. */
function strongest(entries: Array<[string, number]>): [string, number] | null {
  return entries.filter(([, score]) => score !== 0).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0] ?? null;
}

/**
 * How much the DJ's reactions move a pick, and why; `"iced"` when they 🧊'd the song itself.
 */
export function personalLift(
  signals: PersonalSignals | null | undefined,
  track: { id: string; name: string; artist: string; genres: string[] }
): { lift: number; reason: string | null } | "iced" {
  if (!hasSignals(signals)) return { lift: 0, reason: null };
  const song = signals.ids[track.id] ?? signals.songs[trackKey(track.name, track.artist)];
  if (song === "ice") return "iced";

  const artist = strongest(splitArtistNames(track.artist).map((name) => [name, signals.artists[foldText(name)] ?? 0]));
  const style = strongest([...new Set(track.genres.map(foldText))].map((genre) => [genre, signals.styles[genre] ?? 0]));
  const artistLift = clamp((artist?.[1] ?? 0) * PERSONAL.artist, PERSONAL.artistCap);
  const styleLift = clamp((style?.[1] ?? 0) * PERSONAL.style, PERSONAL.styleCap);
  const played = signals.played[track.id] ?? signals.played[trackKey(track.name, track.artist)];
  const lift = clamp((song === "fire" ? PERSONAL.song : 0) + artistLift + styleLift, PERSONAL.cap) - (played ? PERSONAL.played : 0);

  // Only taste that lifts a pick is worth saying; a pick still shown despite a 🧊'd artist just ranks lower.
  const taste =
    song === "fire"
      ? "You 🔥'd this"
      : artistLift > 0 && artistLift >= styleLift
        ? `You 🔥'd ${artist![0]}`
        : styleLift > 0
          ? `You lean into ${style![0]}`
          : null;
  const reason = [taste, played && `In your set on ${dayOf(played)}`].filter(Boolean).join(" · ") || null;
  return { lift: Math.round(lift * 1000) / 1000, reason };
}

/** The visitor's newest 🔥/🧊 rows in every context (Dig's too), newest first: a song's first row is its reaction. */
const latestReactions = (db: Db, clientId: string) =>
  db
    .from("track_reactions")
    .select("id, spotify_id, title, artist, reaction")
    .eq("client_id", clientId)
    .in("reaction", ["fire", "ice"])
    .order("created_at", { ascending: false })
    .limit(REACTION_LIMIT);

/** Whether the song `row` reacts to has a newer, different 🔥/🧊 since, on another release or in Dig. */
async function superseded(db: Db, clientId: string, row: { id: unknown; title: string; artist: string; reaction: PersonalReaction }): Promise<boolean> {
  const recent = await latestReactions(db, clientId);
  if (recent.error) throw new Error(`load reactions: ${recent.error.message}`);
  const song = trackKey(row.title, row.artist);
  const latest = ((recent.data ?? []) as Array<{ id: unknown; title: string; artist: string; reaction: string }>).find(
    (r) => trackKey(r.title, r.artist) === song
  );
  return latest != null && latest.id !== row.id && latest.reaction !== row.reaction;
}

/** What one reaction changed in learned taste: ±1 per artist and style, less where the ±`MAX_SCORE` cap stopped it. */
type Applied = Pick<LearnedSignals, "artists" | "styles">;

function changed(from: Record<string, number>, to: Record<string, number>): Record<string, number> {
  return Object.fromEntries(
    [...new Set([...Object.keys(from), ...Object.keys(to)])].flatMap((key) => {
      const delta = (to[key] ?? 0) - (from[key] ?? 0);
      return delta ? [[key, delta]] : [];
    })
  );
}

/** `learned` without what a reaction `applied`: an exact undo, where a capped 🔥 (+0) takes nothing back. */
function unapply(learned: LearnedSignals, applied: Applied): LearnedSignals {
  const back = (scores: Record<string, number>, deltas: Record<string, number>) => {
    const next = { ...scores };
    for (const [key, delta] of Object.entries(deltas)) {
      const score = Math.max(-MAX_SCORE, Math.min(MAX_SCORE, (next[key] ?? 0) - delta));
      if (score === 0) delete next[key];
      else next[key] = score;
    }
    return next;
  };
  return { ...learned, artists: back(learned.artists, applied.artists), styles: back(learned.styles, applied.styles) };
}

const dayOf = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** Tracks started in the DJ's last `HISTORY_SETS` Perform sets: Spotify id and `trackKey` → when. None if the tables are missing. */
async function recentlyPlayed(db: Db, clientId: string): Promise<Record<string, string>> {
  const sessions = await db
    .from("perform_sessions")
    .select("id")
    .eq("client_id", clientId)
    .eq("mode", "perform")
    .order("started_at", { ascending: false })
    .limit(HISTORY_SETS);
  const ids = ((sessions.data ?? []) as Array<{ id: string }>).map((row) => row.id);
  if (sessions.error || ids.length === 0) return {};
  const events = await db
    .from("perform_events")
    .select("spotify_id, track, at")
    .eq("client_id", clientId)
    .eq("type", "track_started")
    .in("session_id", ids)
    .order("at", { ascending: false });
  const played: Record<string, string> = {};
  // `track` is Perform's snapshot (`trackSnapshotSchema`: spotify_id, name, artist, …).
  for (const event of (events.data ?? []) as Array<{ spotify_id: string | null; track: { name?: string; artist?: string } | null; at: string }>) {
    if (event.spotify_id) played[event.spotify_id] ??= event.at;
    if (event.track?.name && event.track.artist) played[trackKey(event.track.name, event.track.artist)] ??= event.at;
  }
  return played;
}

/** The visitor's learned taste, latest 🔥/🧊 per song and recent sets, plus the browser's record (`local`). */
export async function loadPersonalSignals(
  db: Db,
  clientId: string,
  local: Record<string, PersonalReaction> = {}
): Promise<PersonalSignals> {
  const [taste, played, rows] = await Promise.all([
    getTaste(db, clientId),
    recentlyPlayed(db, clientId).catch(() => ({})),
    latestReactions(db, clientId),
  ]);
  if (rows.error) throw new Error(`load reactions: ${rows.error.message}`);
  const signals: PersonalSignals = { artists: taste.learned.artists, styles: taste.learned.styles, songs: {}, ids: { ...local }, played };
  for (const row of (rows.data ?? []) as Array<{ spotify_id: string | null; title: string; artist: string; reaction: PersonalReaction }>) {
    // Newest first: the first reaction seen for a song is its latest; older ones (any release) are superseded.
    const song = trackKey(row.title, row.artist);
    if (song in signals.songs) continue;
    signals.songs[song] = row.reaction;
    if (row.spotify_id && !(row.spotify_id in local)) signals.ids[row.spotify_id] ??= row.reaction;
  }
  return signals;
}

/** Attempts at writing learned taste before giving up on a visitor whose taste keeps changing underneath. */
const LEARN_ATTEMPTS = 5;

/**
 * `change` applied to the visitor's learned taste as one compare-and-swap on
 * `updated_at`: if another write lands between the read and the write (a
 * second 🔥 in another tab), re-read and apply it again, so neither is lost.
 */
async function updateLearned(db: Db, clientId: string, change: (learned: LearnedSignals) => LearnedSignals): Promise<LearnedSignals> {
  for (let attempt = 0; attempt < LEARN_ATTEMPTS; attempt++) {
    const read = await db.from("taste_profiles").select("learned, updated_at").eq("client_id", clientId).maybeSingle();
    if (read.error) throw new Error(`load taste: ${read.error.message}`);
    const row = read.data as { learned: unknown; updated_at: string } | null;
    const learned = change(row ? readLearned(row.learned) : emptyLearned());
    const write = row
      ? await db.from("taste_profiles").update({ learned }).eq("client_id", clientId).eq("updated_at", row.updated_at).select("client_id")
      : await db.from("taste_profiles").insert({ client_id: clientId, learned }).select("client_id");
    // No row matched (or another request created it first): someone else wrote. Try again on their result.
    if (!write.error && (write.data ?? []).length > 0) return learned;
    if (write.error && write.error.code !== "23505") throw new Error(`save taste: ${write.error.message}`);
  }
  throw new Error("save taste: it kept changing; try again");
}

/** A reaction lease's length: far longer than a change takes, short enough that a dead request's lease frees soon. */
const LEASE_MS = 5_000;
/** Tries for a held lease, `LEASE_RETRY_MS` apart: a little longer than a lease, so a dead holder's is taken over. */
const LEASE_ATTEMPTS = 60;
const LEASE_RETRY_MS = 100;

/**
 * A lease on one visitor's reaction to one track (`recs_reaction_locks`), so
 * two changes sent at once run one after the other: the second sees the
 * first's reaction instead of learning from the same 🔥 again. Returns its
 * release. Without the table (migration not applied), changes run as before.
 */
async function leaseReaction(db: Db, clientId: string, spotifyId: string): Promise<() => Promise<void>> {
  const leases = () => db.from("recs_reaction_locks");
  const token = crypto.randomUUID();
  for (let attempt = 0; attempt < LEASE_ATTEMPTS; attempt++) {
    const expires_at = new Date(Date.now() + LEASE_MS).toISOString();
    const taken = await leases().insert({ client_id: clientId, spotify_id: spotifyId, token, expires_at });
    if (!taken.error) {
      return async () => {
        const released = await leases().delete().eq("client_id", clientId).eq("spotify_id", spotifyId).eq("token", token);
        if (released.error) console.warn("[recs/personal] Couldn't release a reaction lease; it expires on its own:", released.error.message);
      };
    }
    if (isMissingSchemaError(taken.error)) {
      warnMissingSchemaOnce("recs/personal", taken.error);
      return async () => {};
    }
    if (taken.error.code !== "23505") throw new Error(`lease reaction: ${taken.error.message}`);
    // Held: take it over if its holder died, else wait for it.
    const stale = await leases().delete().eq("client_id", clientId).eq("spotify_id", spotifyId).lt("expires_at", new Date().toISOString());
    if (stale.error) throw new Error(`lease reaction: ${stale.error.message}`);
    await sleep(LEASE_RETRY_MS);
  }
  throw new Error("lease reaction: another change to this reaction is still saving; try again");
}

/**
 * 🔥/🧊 on a recommended track, or `null` to take it back, as Dig records
 * one: a `track_reactions` row (context `recs`) and the learned artist and
 * style scores. A changed reaction undoes the old one's learning first:
 * exactly what it changed (`track.applied` on its row, so 🔥s past the ±5
 * cap take nothing back), or for older rows, a −1 per artist and genre it was
 * learned from (the row's snapshot). Sending the reaction a release already
 * has learns nothing, but if another release of the song (or Dig) reacted
 * differently since, the release's row moves to the front, so the song goes
 * by the latest tap.
 *
 * The rows are written first, then the learning. If either fails, the rows go
 * back exactly as they were, so the reaction and its learning are saved
 * together or not at all, and a retry applies both again. Changes to one
 * track run one at a time (`leaseReaction`), so each is learned once.
 */
export async function recordReaction(
  db: Db,
  clientId: string,
  track: { spotify_id: string; name: string; artist: string; genres: string[] },
  reaction: PersonalReaction | null
): Promise<LearnedSignals> {
  const release = await leaseReaction(db, clientId, track.spotify_id);
  try {
    return await changeReaction(db, clientId, track, reaction);
  } finally {
    await release();
  }
}

async function changeReaction(
  db: Db,
  clientId: string,
  track: { spotify_id: string; name: string; artist: string; genres: string[] },
  reaction: PersonalReaction | null
): Promise<LearnedSignals> {
  const table = () => db.from("track_reactions");
  const standing = await table()
    .select("*")
    .eq("client_id", clientId)
    .eq("context", CONTEXT)
    .eq("spotify_id", track.spotify_id)
    .in("reaction", ["fire", "ice"])
    .order("created_at", { ascending: false });
  if (standing.error) throw new Error(`load reaction: ${standing.error.message}`);
  type Standing = { id: unknown; reaction: PersonalReaction; title: string; artist: string; track: { genres?: unknown; applied?: unknown } | null };
  const before = (standing.data ?? []) as Array<Standing & Record<string, unknown>>;
  const row = before[0];
  const current = row?.reaction ?? null;
  const refresh = current !== null && current === reaction && (await superseded(db, clientId, row));
  if (current === reaction && !refresh) return (await getTaste(db, clientId)).learned;

  const learning: ReactedTrack = { title: track.name, artist: track.artist, genres: track.genres };
  // Undo exactly what was learned then: today's request may carry other genres, and the cap may have held some back.
  const prior: Applied | null = row?.track?.applied ? readLearned(row.track.applied) : null;
  const learnt: ReactedTrack | null = row
    ? {
        title: row.title,
        artist: row.artist,
        genres: Array.isArray(row.track?.genres) ? row.track.genres.filter((g): g is string => typeof g === "string") : track.genres,
      }
    : null;
  const clear = async () => {
    const removed = await table()
      .delete()
      .eq("client_id", clientId)
      .eq("context", CONTEXT)
      .eq("spotify_id", track.spotify_id)
      .in("reaction", ["fire", "ice"]);
    if (removed.error) throw new Error(`undo reaction: ${removed.error.message}`);
  };
  try {
    if (current) await clear();
    if (refresh) {
      // The same reaction again, now the song's latest: the row moves to the front with what it learned.
      const { id: _id, created_at: _createdAt, ...again } = row;
      const saved = await table().insert(again);
      if (saved.error) throw new Error(`save reaction: ${saved.error.message}`);
      return (await getTaste(db, clientId)).learned;
    }
    const snapshot = { spotify_id: track.spotify_id, title: track.name, artist: track.artist, genres: track.genres };
    let savedId: unknown = null;
    if (reaction) {
      const saved = await table()
        .insert({
          client_id: clientId,
          context: CONTEXT,
          reaction,
          spotify_id: track.spotify_id,
          track_key: trackKey(track.name, track.artist),
          title: track.name,
          artist: track.artist,
          track: snapshot,
        })
        .select("id")
        .single();
      if (saved.error) throw new Error(`save reaction: ${saved.error.message}`);
      savedId = (saved.data as { id: unknown }).id;
    }
    const applied: { value?: Applied } = {};
    const learned = await updateLearned(db, clientId, (learned) => {
      const undone = !current ? learned : prior ? unapply(learned, prior) : learnt ? learnFromReaction(learned, learnt, current, { undo: true }) : learned;
      if (!reaction) return undone;
      const next = learnFromReaction(undone, learning, reaction);
      applied.value = { artists: changed(undone.artists, next.artists), styles: changed(undone.styles, next.styles) };
      return next;
    });
    if (savedId != null && applied.value) {
      // So undoing it takes back exactly this. If it can't be saved, an undo falls back to −1 per artist and genre.
      const noted = await table().update({ track: { ...snapshot, applied: applied.value } }).eq("id", savedId);
      if (noted.error) console.warn("[recs/personal] Couldn't note what a reaction changed:", noted.error.message);
    }
    return learned;
  } catch (err) {
    // Put the rows back as they were (same ids and times), so the stored reaction matches the learning again.
    await clear()
      .then(async () => {
        if (before.length === 0) return;
        const restored = await table().insert(before);
        if (restored.error) throw new Error(restored.error.message);
      })
      .catch((undoErr) => console.warn("[recs/personal] Couldn't restore the reaction after a failed save:", undoErr));
    throw err;
  }
}
