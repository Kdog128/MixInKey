/**
 * Personal ranking from the DJ's 🔥/🧊, on the reaction model Dig shares with
 * Krate (`lib/dig/taste.ts`): the learned artist and style scores in
 * `taste_profiles.learned` (🔥 +1, 🧊 −1, within ±5) and the reactions
 * themselves in `track_reactions` (the latest per song wins), plus the
 * browser's 🔥/🧊 from the Set Planner and What's Next (`lib/set-feedback.ts`).
 * A 🔥 in What's Next teaches Dig and the Taste page too, and the other way round.
 * `recordReaction` saves a reaction and its learning in one transaction
 * (`recs_record_reaction`), so a double tap is learned from once, and keeps
 * what the ±5 cap holds back (`taste_profiles.recs_overflow`), so taking
 * reactions back in any order leaves exactly what the rest teach.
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

/** Reactions read per request, newest first: Supabase's default cap on rows per request. */
const REACTION_PAGE = 1000;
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

type ReactionRow = { id: unknown; spotify_id: string | null; title: string; artist: string; reaction: PersonalReaction };

/**
 * Every 🔥/🧊 row of the visitor's, in every context (Dig's too), newest
 * first, a page at a time: a song's first row is its reaction, so however
 * many newer ones there are, an old 🧊 still counts.
 */
async function latestReactions(db: Db, clientId: string): Promise<ReactionRow[]> {
  const rows: ReactionRow[] = [];
  for (;;) {
    const page = await db
      .from("track_reactions")
      .select("id, spotify_id, title, artist, reaction")
      .eq("client_id", clientId)
      .in("reaction", ["fire", "ice"])
      .order("created_at", { ascending: false })
      .order("id")
      .range(rows.length, rows.length + REACTION_PAGE - 1);
    if (page.error) throw new Error(`load reactions: ${page.error.message}`);
    const data = (page.data ?? []) as ReactionRow[];
    rows.push(...data);
    if (data.length < REACTION_PAGE) return rows;
  }
}

/** Whether the song `row` reacts to has a newer, different 🔥/🧊 since, on another release or in Dig. */
async function superseded(db: Db, clientId: string, row: { id: unknown; title: string; artist: string; reaction: PersonalReaction }): Promise<boolean> {
  const song = trackKey(row.title, row.artist);
  const latest = (await latestReactions(db, clientId)).find((r) => trackKey(r.title, r.artist) === song);
  return latest != null && latest.id !== row.id && latest.reaction !== row.reaction;
}

/** Learned artist and style scores, or what the ±`MAX_SCORE` cap held back from them (`taste_profiles.recs_overflow`). */
type Scores = Pick<LearnedSignals, "artists" | "styles">;

/** ±1 per artist and style that 🔥/🧊 on `track` teaches (`undo`: takes back), as Dig's `learnFromReaction` picks them. */
const teaching = (track: ReactedTrack, reaction: PersonalReaction, undo = false): Scores => learnFromReaction(emptyLearned(), track, reaction, { undo });

/**
 * `learned` moved by `changes` with nothing lost to the cap: each score's
 * uncapped total (score + overflow + changes) is clamped to ±`MAX_SCORE`, and
 * what the clamp held back is kept as overflow. So undoing reactions in any
 * order, past either cap, lands exactly where the reactions left standing put it.
 */
function shift(learned: LearnedSignals, overflow: Scores, changes: Scores[]): { learned: LearnedSignals; overflow: Scores } {
  const next = { learned: { ...learned }, overflow: { artists: {}, styles: {} } as Scores };
  for (const kind of ["artists", "styles"] as const) {
    const totals: Record<string, number> = {};
    for (const map of [learned[kind], overflow[kind], ...changes.map((c) => c[kind])]) {
      for (const [key, value] of Object.entries(map)) totals[key] = (totals[key] ?? 0) + value;
    }
    const scores: Record<string, number> = {};
    const held: Record<string, number> = {};
    for (const [key, total] of Object.entries(totals)) {
      const score = Math.max(-MAX_SCORE, Math.min(MAX_SCORE, total));
      if (score !== 0) scores[key] = score;
      if (score !== total) held[key] = total - score;
    }
    next.learned[kind] = scores;
    next.overflow[kind] = held;
  }
  return next;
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
  const signals: PersonalSignals = { artists: taste.learned.artists, styles: taste.learned.styles, songs: {}, ids: { ...local }, played };
  for (const row of rows) {
    // Newest first: the first reaction seen for a song is its latest; older ones (any release) are superseded.
    const song = trackKey(row.title, row.artist);
    if (song in signals.songs) continue;
    signals.songs[song] = row.reaction;
    if (row.spotify_id && !(row.spotify_id in local)) signals.ids[row.spotify_id] ??= row.reaction;
  }
  return signals;
}

/** Attempts at saving a reaction before giving up on a visitor whose reactions or taste keep changing underneath. */
const SAVE_ATTEMPTS = 5;

type StandingRow = {
  id: unknown;
  reaction: PersonalReaction;
  title: string;
  artist: string;
  track: { genres?: unknown } | null;
} & Record<string, unknown>;

/** One reaction change, worked out from what was read: what it replaces, adds and makes the learned taste. */
interface Change {
  /** The track's standing recs rows, which the change replaces. */
  standing: StandingRow[];
  /** The new row, or null to take it back. */
  row: Row | null;
  /** The learned taste after it, or null to leave the taste alone. */
  learned: LearnedSignals | null;
  /** What the cap holds back after it (saved with `learned`). */
  overflow: Scores;
  /** Whether `taste_profiles` has `recs_overflow` (the migration): without it, the overflow isn't kept. */
  keepsOverflow: boolean;
  /** `taste_profiles.updated_at` the change was worked out from (null: no profile yet). */
  tasteUpdatedAt: string | null;
}
type Row = Record<string, unknown>;

/**
 * What 🔥/🧊 (or `null`) on `track` changes, or just the current taste when
 * it changes nothing. A changed reaction undoes the old one's learning first,
 * with the artist and genres it was learned from (the row's snapshot), and
 * both move the uncapped totals (`shift`), so undoing is exact in any order
 * even past the ±5 cap. The reaction a release already has changes
 * nothing, unless another release of the song (or Dig) reacted differently
 * since: then the release's row moves to the front, so the song goes by the
 * latest tap, learning nothing new.
 */
async function planReaction(
  db: Db,
  clientId: string,
  track: { spotify_id: string; name: string; artist: string; genres: string[] },
  reaction: PersonalReaction | null
): Promise<Change | LearnedSignals> {
  const [standing, taste] = await Promise.all([
    db
      .from("track_reactions")
      .select("*")
      .eq("client_id", clientId)
      .eq("context", CONTEXT)
      .eq("spotify_id", track.spotify_id)
      .in("reaction", ["fire", "ice"])
      .order("created_at", { ascending: false }),
    // `*`: `recs_overflow` is there once the migration is.
    db.from("taste_profiles").select("*").eq("client_id", clientId).maybeSingle(),
  ]);
  if (standing.error) throw new Error(`load reaction: ${standing.error.message}`);
  if (taste.error) throw new Error(`load taste: ${taste.error.message}`);
  const before = (standing.data ?? []) as StandingRow[];
  const profile = taste.data as { learned: unknown; updated_at: string; recs_overflow?: unknown } | null;
  const learned = profile ? readLearned(profile.learned) : emptyLearned();
  const { artists, styles } = readLearned(profile?.recs_overflow);
  const overflow: Scores = { artists, styles };
  const keepsOverflow = profile != null && "recs_overflow" in profile;
  const tasteUpdatedAt = profile?.updated_at ?? null;
  const row = before[0];
  const current = row?.reaction ?? null;

  if (current === reaction) {
    if (!current || !(await superseded(db, clientId, row))) return learned;
    const { id: _id, created_at: _createdAt, ...again } = row;
    return { standing: before, row: again, learned: null, overflow, keepsOverflow, tasteUpdatedAt };
  }

  // Undo what was learned then: today's request may carry other genres.
  const learnt: ReactedTrack | null = row
    ? {
        title: row.title,
        artist: row.artist,
        genres: Array.isArray(row.track?.genres) ? row.track.genres.filter((g): g is string => typeof g === "string") : track.genres,
      }
    : null;
  const learning: ReactedTrack = { title: track.name, artist: track.artist, genres: track.genres };
  const next = shift(learned, overflow, [
    ...(current && learnt ? [teaching(learnt, current, true)] : []),
    ...(reaction ? [teaching(learning, reaction)] : []),
  ]);
  // A new reaction adds its note, as Dig's does.
  const notes = reaction ? learnFromReaction(learned, learning, reaction).notes : learned.notes;
  const after = { learned: { ...next.learned, notes }, overflow: next.overflow, keepsOverflow, tasteUpdatedAt };
  if (!reaction) return { standing: before, row: null, ...after };
  return {
    standing: before,
    row: {
      client_id: clientId,
      context: CONTEXT,
      reaction,
      spotify_id: track.spotify_id,
      track_key: trackKey(track.name, track.artist),
      title: track.name,
      artist: track.artist,
      track: { spotify_id: track.spotify_id, title: track.name, artist: track.artist, genres: track.genres },
    },
    ...after,
  };
}

/**
 * Saves `change` in one transaction (`recs_record_reaction`): the old rows
 * out, the new one in and the learned taste, all or nothing, and only if
 * the rows and taste it was worked out from are still current. False when
 * they aren't (another tab, a double tap, a Dig 🔥), so the caller works it
 * out again; null when the function isn't in the database yet.
 */
async function saveAtomically(db: Db, clientId: string, spotifyId: string, change: Change): Promise<boolean | null> {
  const saved = await db.rpc("recs_record_reaction", {
    p_client_id: clientId,
    p_spotify_id: spotifyId,
    p_standing: change.standing.map((r) => r.id),
    p_row: change.row,
    p_learned: change.learned,
    p_overflow: change.overflow,
    p_taste_updated_at: change.tasteUpdatedAt,
  });
  if (!saved.error) return saved.data === true;
  if (!isMissingSchemaError(saved.error)) throw new Error(`save reaction: ${saved.error.message}`);
  warnMissingSchemaOnce("recs/personal", saved.error);
  return null;
}

/**
 * `change` as separate writes, for a database without the migration: the
 * old rows out (by id, so never a newer request's), the new row in, then the
 * taste as a compare-and-swap on `updated_at`. If another request already
 * took an old row out, or a write fails, or the taste moved on, the rows this
 * request took out go back exactly as they were (same ids and times; never
 * one another request removed) and it throws or returns false to try again. A request killed between the
 * writes can still leave them out of step; the migration closes that.
 */
async function saveInSteps(db: Db, clientId: string, change: Change): Promise<boolean> {
  const reactions = () => db.from("track_reactions");
  const ids = change.standing.map((r) => r.id);
  let added: unknown = null;
  let removed: StandingRow[] = [];
  const putBack = () =>
    (async () => {
      if (added != null) {
        const gone = await reactions().delete().eq("client_id", clientId).eq("id", added);
        if (gone.error) throw new Error(gone.error.message);
      }
      const restored = removed.length > 0 ? await reactions().insert(removed) : null;
      if (restored?.error) throw new Error(restored.error.message);
    })().catch((err) => console.warn("[recs/personal] Couldn't restore the reaction after a failed save:", err));

  try {
    if (ids.length > 0) {
      const gone = await reactions().delete().eq("client_id", clientId).in("id", ids).select("id");
      if (gone.error) throw new Error(`undo reaction: ${gone.error.message}`);
      const mine = new Set(((gone.data ?? []) as Array<{ id: unknown }>).map((r) => String(r.id)));
      removed = change.standing.filter((r) => mine.has(String(r.id)));
      // Another request is changing this reaction too: let it finish, then work it out again.
      if (removed.length < ids.length) {
        await putBack();
        return false;
      }
    }
    if (change.row) {
      const saved = await reactions().insert(change.row).select("id").single();
      if (saved.error) throw new Error(`save reaction: ${saved.error.message}`);
      added = (saved.data as { id: unknown }).id;
    }
    if (!change.learned) return true;
    const taste = { learned: change.learned, ...(change.keepsOverflow ? { recs_overflow: change.overflow } : {}) };
    const write = change.tasteUpdatedAt
      ? await db
          .from("taste_profiles")
          .update(taste)
          .eq("client_id", clientId)
          .eq("updated_at", change.tasteUpdatedAt)
          .select("client_id")
      : await db.from("taste_profiles").insert({ client_id: clientId, ...taste }).select("client_id");
    if (!write.error && (write.data ?? []).length > 0) return true;
    // No row matched (or another request created it first): the taste moved on.
    if (write.error && write.error.code !== "23505") throw new Error(`save taste: ${write.error.message}`);
  } catch (err) {
    await putBack();
    throw err;
  }
  await putBack();
  return false;
}

/**
 * 🔥/🧊 on a recommended track, or `null` to take it back, as Dig records
 * one: a `track_reactions` row (context `recs`) and the learned artist and
 * style scores (`planReaction`). The row and the taste (with what the ±5 cap
 * holds back, so undo is exact) are saved together in one transaction (`saveAtomically`), checked against what
 * the change was worked out from, so a double tap is learned once and a
 * request that dies half way leaves nothing. Without the migration, the same
 * change is saved in steps (`saveInSteps`). Either way, a change that lost a
 * race is worked out again from the new state.
 */
export async function recordReaction(
  db: Db,
  clientId: string,
  track: { spotify_id: string; name: string; artist: string; genres: string[] },
  reaction: PersonalReaction | null
): Promise<LearnedSignals> {
  let atomic = true;
  for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt++) {
    const change = await planReaction(db, clientId, track, reaction);
    if (!("standing" in change)) return change;
    const saved = atomic ? await saveAtomically(db, clientId, track.spotify_id, change) : null;
    if (saved === null) atomic = false;
    if (saved ?? (await saveInSteps(db, clientId, change))) return change.learned ?? (await getTaste(db, clientId)).learned;
  }
  throw new Error("save reaction: it kept changing; try again");
}
