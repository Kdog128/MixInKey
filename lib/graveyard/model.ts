/**
 * The DJ's two standing track lists (brief Phase 6 items 3 + 7): **never
 * play again** and **always play**. Pure; client and server.
 *
 * A mark is a `track_reactions` row with reaction `never` or `always`, no
 * gig (the lists are visitor-wide) and the context it was made in (`pool`,
 * `bench`, `set`, `perform`, `review`, `graveyard`; never `dig`, so Dig's
 * per-gig 🔥/🧊 reading is untouched). A track has at most one mark: setting
 * one replaces the other, clearing deletes it (`lib/graveyard/store.ts`).
 * Tracks are matched by Spotify id, else by Dig's dedupe key
 * (`candidateKey`: primary artist | title | version).
 *
 * Effects, all through `GraveyardIndex`:
 * - research: `graveyardFragments` adds prompt lines, and never-play tracks
 *   join the run's "don't suggest" lists (`lib/dig/research.ts`); the run's
 *   log says so (`graveyardNote`);
 * - bench ranking: `lib/dig/rank.ts` sinks never-play tracks and lifts
 *   always-play tracks and their artists;
 * - recommendations: `lib/recs-client.ts` drops never-play picks and puts
 *   always-play ones (and their artists) first.
 *
 * Key exports: `TrackList`, `TrackMark`, `GraveyardLists`, `MarkableTrack`,
 * `emptyGraveyard`, `markKey`, `readMarks`, `markOf`, `graveyardIndex`,
 * `GraveyardIndex`, `graveyardFragments`, `graveyardFingerprint`,
 * `graveyardNote`, `LIST_COPY`.
 */
import { candidateKey } from "@/lib/dig/candidates";
import { foldText } from "@/lib/dig/text";
import { splitArtistNames } from "@/lib/dig/taste";

export type TrackList = "never" | "always";
export const TRACK_LISTS: readonly TrackList[] = ["always", "never"];

/** Where a mark was made (`track_reactions.context`). */
export type MarkContext = "pool" | "bench" | "set" | "perform" | "review" | "graveyard";

export interface MarkableTrack {
  spotify_id?: string | null;
  title: string;
  artist: string;
  mix?: string | null;
}

export interface TrackMark {
  list: TrackList;
  spotify_id: string | null;
  track_key: string;
  title: string;
  artist: string;
  context: string;
  created_at: string;
  /** The track as it was when marked (artwork, BPM, key…), for the graveyard page. */
  track: Record<string, unknown>;
}

export interface GraveyardLists {
  never: TrackMark[];
  always: TrackMark[];
}

export const emptyGraveyard = (): GraveyardLists => ({ never: [], always: [] });

export const LIST_COPY: Record<TrackList, { label: string; short: string; added: string; removed: string }> = {
  never: { label: "Never play again", short: "Never", added: "On your never-play list. Digs and recommendations leave it out.", removed: "Off your never-play list." },
  always: { label: "Always play", short: "Always", added: "On your always-play list. Digs and the bench lean toward it.", removed: "Off your always-play list." },
};

export const markKey = (track: MarkableTrack): string => candidateKey({ artist: track.artist, title: track.title, mix: track.mix ?? null });

/** The lists from `track_reactions` rows (oldest first): the latest never/always per track wins, newest first. */
export function readMarks(rows: readonly Record<string, unknown>[]): GraveyardLists {
  const latest = new Map<string, TrackMark>();
  for (const row of rows) {
    if (row.reaction !== "never" && row.reaction !== "always") continue;
    const title = String(row.title ?? "");
    const artist = String(row.artist ?? "");
    const spotifyId = typeof row.spotify_id === "string" && row.spotify_id ? row.spotify_id : null;
    const trackKey = typeof row.track_key === "string" && row.track_key ? row.track_key : markKey({ title, artist });
    const mark: TrackMark = {
      list: row.reaction,
      spotify_id: spotifyId,
      track_key: trackKey,
      title,
      artist,
      context: String(row.context ?? ""),
      created_at: String(row.created_at ?? ""),
      track: row.track && typeof row.track === "object" ? (row.track as Record<string, unknown>) : {},
    };
    // A newer mark replaces every older one for the same track, matched by Spotify id or by track key.
    for (const [key, existing] of latest) {
      if ((spotifyId && existing.spotify_id === spotifyId) || existing.track_key === trackKey) latest.delete(key);
    }
    latest.set(spotifyId ?? trackKey, mark);
  }
  const marks = [...latest.values()].reverse();
  return { never: marks.filter((m) => m.list === "never"), always: marks.filter((m) => m.list === "always") };
}

export interface GraveyardIndex {
  never: { ids: Set<string>; keys: Set<string> };
  always: { ids: Set<string>; keys: Set<string>; artists: Map<string, string> };
  /** The track's list, or null. */
  listOf(track: MarkableTrack): TrackList | null;
  /** An always-play artist of the track (as the DJ's list spells it), or null. */
  alwaysArtist(artist: string): string | null;
}

/** Lookup sets for ranking and filtering. */
export function graveyardIndex(lists: GraveyardLists): GraveyardIndex {
  const ids = (marks: TrackMark[]) => new Set(marks.flatMap((m) => (m.spotify_id ? [m.spotify_id] : [])));
  const keys = (marks: TrackMark[]) => new Set(marks.map((m) => m.track_key));
  const artists = new Map<string, string>();
  for (const mark of lists.always) for (const name of splitArtistNames(mark.artist)) artists.set(foldText(name), name);
  const index: GraveyardIndex = {
    never: { ids: ids(lists.never), keys: keys(lists.never) },
    always: { ids: ids(lists.always), keys: keys(lists.always), artists },
    listOf(track) {
      const id = track.spotify_id ?? "";
      const key = markKey(track);
      if (index.never.ids.has(id) || index.never.keys.has(key)) return "never";
      if (index.always.ids.has(id) || index.always.keys.has(key)) return "always";
      return null;
    },
    alwaysArtist(artist) {
      for (const name of splitArtistNames(artist)) {
        const listed = artists.get(foldText(name));
        if (listed) return listed;
      }
      return null;
    },
  };
  return index;
}

/** The mark on `track` in `lists`, or null. */
export const markOf = (track: MarkableTrack, lists: GraveyardLists): TrackList | null => graveyardIndex(lists).listOf(track);

const MAX_PROMPT_TRACKS = 25;
const line = (mark: TrackMark) => `${mark.artist} — ${mark.title}`;

/** Research prompt lines for the two lists (none when both are empty). */
export function graveyardFragments(lists: GraveyardLists): string[] {
  const lines: string[] = [];
  if (lists.always.length > 0) {
    lines.push(`Always-play staples (they play these every time; find tracks that sit beside them, not the tracks themselves): ${lists.always.slice(0, MAX_PROMPT_TRACKS).map(line).join("; ")}`);
  }
  if (lists.never.length > 0) {
    lines.push(`Never play again (never suggest these or other versions of them): ${lists.never.slice(0, MAX_PROMPT_TRACKS).map(line).join("; ")}`);
  }
  return lines;
}

/** Stable text that changes with the lists (part of the brief cache key); empty when both are. */
export function graveyardFingerprint(lists: GraveyardLists): string {
  if (lists.never.length + lists.always.length === 0) return "";
  const keys = (marks: TrackMark[]) => marks.map((m) => m.spotify_id ?? m.track_key).sort();
  return JSON.stringify({ never: keys(lists.never), always: keys(lists.always) });
}

const MAX_NOTE_TRACKS = 3;
const named = (marks: TrackMark[]) =>
  marks.slice(0, MAX_NOTE_TRACKS).map(line).join(", ") + (marks.length > MAX_NOTE_TRACKS ? ` and ${marks.length - MAX_NOTE_TRACKS} more` : "");

/** The research log's line about the lists ("Your lists: leaving out …; leaning toward …."), or null when both are empty. */
export function graveyardNote(lists: GraveyardLists): string | null {
  const parts = [lists.never.length > 0 ? `leaving out ${named(lists.never)}` : null, lists.always.length > 0 ? `leaning toward ${named(lists.always)}` : null].filter(Boolean);
  return parts.length > 0 ? `Your lists: ${parts.join("; ")}.` : null;
}
