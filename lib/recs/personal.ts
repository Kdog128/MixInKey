/**
 * Personal ranking from the DJ's 🔥/🧊, on the reaction model Dig shares with
 * Krate (`lib/dig/taste.ts`): the learned artist and style scores in
 * `taste_profiles.learned` (🔥 +1, 🧊 −1, within ±5) and the reactions
 * themselves in `track_reactions` (the latest per song wins), plus the
 * browser's 🔥/🧊 from the Set Planner and What's Next (`lib/set-feedback.ts`).
 * A 🔥 in What's Next teaches Dig and the Taste page too, and the other way round.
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
 * Used by `next-track.ts` (grading), the next-track route
 * (`loadPersonalSignals`) and `app/api/recommendations/react` (`recordReaction`).
 */
import { getTaste, saveTaste, type Db } from "@/lib/dig/store";
import { learnFromReaction, splitArtistNames, type LearnedSignals } from "@/lib/dig/taste";
import { foldText } from "@/lib/dig/text";
import { trackKey } from "@/lib/recs/normalize";

export type PersonalReaction = "fire" | "ice";

export interface PersonalSignals {
  /** Folded artist name → learned score (−5…5). */
  artists: Record<string, number>;
  /** Folded genre → learned score (−5…5). */
  styles: Record<string, number>;
  /** `trackKey` → the latest 🔥/🧊 on that song. */
  songs: Record<string, PersonalReaction>;
  /** Spotify id → 🔥/🧊 (the browser's record, which has no titles). */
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
    db
      .from("track_reactions")
      .select("spotify_id, title, artist, reaction")
      .eq("client_id", clientId)
      .in("reaction", ["fire", "ice"])
      .order("created_at", { ascending: false })
      .limit(REACTION_LIMIT),
  ]);
  if (rows.error) throw new Error(`load reactions: ${rows.error.message}`);
  const signals: PersonalSignals = { artists: taste.learned.artists, styles: taste.learned.styles, songs: {}, ids: { ...local }, played };
  for (const row of (rows.data ?? []) as Array<{ spotify_id: string | null; title: string; artist: string; reaction: PersonalReaction }>) {
    // Newest first: the first reaction seen for a song is its latest.
    signals.songs[trackKey(row.title, row.artist)] ??= row.reaction;
    if (row.spotify_id && !(row.spotify_id in local)) signals.ids[row.spotify_id] ??= row.reaction;
  }
  return signals;
}

/**
 * 🔥/🧊 on a recommended track, or `null` to take it back, as Dig records
 * one: a `track_reactions` row (context `recs`) and the learned artist and
 * style scores. A changed reaction undoes the old one's learning first.
 */
export async function recordReaction(
  db: Db,
  clientId: string,
  track: { spotify_id: string; name: string; artist: string; genres: string[] },
  reaction: PersonalReaction | null
): Promise<LearnedSignals> {
  const standing = await db
    .from("track_reactions")
    .select("reaction")
    .eq("client_id", clientId)
    .eq("context", CONTEXT)
    .eq("spotify_id", track.spotify_id)
    .in("reaction", ["fire", "ice"])
    .order("created_at", { ascending: false })
    .limit(1);
  if (standing.error) throw new Error(`load reaction: ${standing.error.message}`);
  const current = ((standing.data ?? [])[0] as { reaction: PersonalReaction } | undefined)?.reaction ?? null;
  const taste = await getTaste(db, clientId);
  if (current === reaction) return taste.learned;

  const learning = { title: track.name, artist: track.artist, genres: track.genres };
  let learned = taste.learned;
  if (current) {
    learned = learnFromReaction(learned, learning, current, { undo: true });
    const removed = await db
      .from("track_reactions")
      .delete()
      .eq("client_id", clientId)
      .eq("context", CONTEXT)
      .eq("spotify_id", track.spotify_id)
      .in("reaction", ["fire", "ice"]);
    if (removed.error) throw new Error(`undo reaction: ${removed.error.message}`);
  }
  if (reaction) {
    learned = learnFromReaction(learned, learning, reaction);
    const saved = await db.from("track_reactions").insert({
      client_id: clientId,
      context: CONTEXT,
      reaction,
      spotify_id: track.spotify_id,
      track_key: trackKey(track.name, track.artist),
      title: track.name,
      artist: track.artist,
      track: { spotify_id: track.spotify_id, title: track.name, artist: track.artist, genres: track.genres },
    });
    if (saved.error) throw new Error(`save reaction: ${saved.error.message}`);
  }
  return (await saveTaste(db, clientId, { learned })).learned;
}
