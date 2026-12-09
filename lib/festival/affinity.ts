/**
 * What the DJ's own data says about each artist they know — the direct
 * evidence Festival Match scores a lineup with. Pure; client and server.
 *
 * `artistAffinities` reads the taste profile, the played sets (perform logs
 * with crowd taps and review ratings), the never/always lists and favorites
 * into one entry per artist (folded name, `foldText`): a score and the
 * signals behind it, each with points and plain English. Points per signal:
 *
 * | Signal | Points |
 * | --- | --- |
 * | listening — a Spotify / Last.fm top artist (strongest source) | 3 for the top 4, 2.5 for the next 4, then 2 |
 * | reactions — `learned.artists`, 🔥 +1 / 🧊 −1 per reaction, ±5 | 0.6 × score |
 * | played — in n of the DJ's played sets | 0.5 + 0.5 × n, at most 3 |
 * | crowd — taps while their tracks played | +1 when 🔥+🙌 ≥ 6 and ≥ 3 × ❄️; −1.5 when ❄️ ≥ 3 and outweighs 🔥+🙌 |
 * | rating — the review ratings of the sets they were in | +0.5 at an average ≥ 4.5★, −0.5 at ≤ 2★ |
 * | lists — tracks on the always-play / never-play list | ±(1.5 + 0.5 per track), at most ±3 each |
 * | favorites — hearted tracks | 0.5 per track, at most 1.5 |
 * | played (summary) — `learned.sets.artists`, only when no set logs could be read | as stored (±3) |
 *
 * The score is the sum, within ±`MAX_AFFINITY` (6). Listening weighs more
 * here than in Dig's ranking (`lib/dig/taste.ts`: 2 / 1.5 / 1): the artists
 * a DJ streams most are exactly the ones worth crossing a field for. The
 * played sets are read from their logs rather than from `learned.sets` (a
 * summary of the same logs), so they don't count twice.
 *
 * Used by `match.ts`. Key exports: `artistAffinities`, `FestivalTaste`,
 * `Affinity`, `Signal`, `SignalKind`, `MAX_AFFINITY`, `listeningPoints`.
 */
import { foldText } from "@/lib/dig/text";
import { LISTENING_SOURCES, periodLabel, splitArtistNames, type LearnedSignals, type QuizAnswers } from "@/lib/dig/taste";
import type { GraveyardLists, TrackMark } from "@/lib/graveyard/model";
import type { ReviewedSet } from "@/lib/review/patterns";

export type SignalKind = "listening" | "reactions" | "played" | "crowd" | "rating" | "lists" | "favorites";

export interface Signal {
  kind: SignalKind;
  points: number;
  /** About the artist: "Your #1 Spotify artist (last 6 months)". */
  text: string;
  /** For "Similar to X (…)": "your #1 Spotify artist". */
  short: string;
}

export interface Affinity {
  /** As the DJ's data spells it. */
  name: string;
  score: number;
  /** Strongest first. */
  signals: Signal[];
}

/** Everything Festival Match reads about the DJ. */
export interface FestivalTaste {
  answers: QuizAnswers;
  learned: LearnedSignals;
  /** Played sets with their logs (`lib/review/patterns-store.ts` `playedSets`). */
  sets: ReviewedSet[];
  lists: GraveyardLists;
  favorites: { artist: string; name: string | null }[];
}

export const MAX_AFFINITY = 6;

/** Points for a listening source's top artist at `rank` (0-based): 3 for the top 4, 2.5 for the next 4, then 2. */
export const listeningPoints = (rank: number) => Math.max(2, 3 - Math.floor(rank / 4) * 0.5);

const SOURCE_NAMES = { spotify: "Spotify", lastfm: "Last.fm" } as const;
const quote = (title: string) => `“${title}”`;
const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

interface Entry {
  name: string | null;
  signals: Signal[];
}

/** One entry per artist the DJ's data mentions, keyed by folded name. */
export function artistAffinities(taste: FestivalTaste): Map<string, Affinity> {
  const entries = new Map<string, Entry>();
  const entry = (artist: string, display = true) => {
    const key = foldText(artist);
    if (!key) return null;
    const found = entries.get(key) ?? { name: null, signals: [] };
    if (display && !found.name) found.name = artist.trim();
    entries.set(key, found);
    return found;
  };
  const add = (artist: string, signal: Signal, display = true) => entry(artist, display)?.signals.push(signal);

  // Listening: the strongest source per artist.
  const listening = new Map<string, { name: string; points: number; signal: Signal }>();
  for (const source of LISTENING_SOURCES) {
    const top = taste.learned.listening[source];
    top?.artists.forEach((name, rank) => {
      for (const part of splitArtistNames(name)) {
        const points = listeningPoints(rank);
        const key = foldText(part);
        if (!key || (listening.get(key)?.points ?? 0) >= points) continue;
        const when = top.period ? ` (${periodLabel(top.period)})` : "";
        const label = `#${rank + 1} ${SOURCE_NAMES[source]} artist`;
        listening.set(key, { name: part, points, signal: { kind: "listening", points, text: `Your ${label}${when}`, short: `your ${label}` } });
      }
    });
  }
  for (const { name, signal } of listening.values()) add(name, signal);

  // Played sets: tracks, sets, crowd taps and ratings per artist.
  const played = taste.sets.filter((set) => set.log.played.length > 0);
  const history = new Map<string, { name: string; tracks: Set<string>; sets: Map<string, ReviewedSet>; up: number; down: number }>();
  for (const set of played) {
    for (const play of set.log.played) {
      for (const name of splitArtistNames(play.track.artist ?? "")) {
        const key = foldText(name);
        if (!key) continue;
        const row = history.get(key) ?? { name, tracks: new Set(), sets: new Map(), up: 0, down: 0 };
        row.tracks.add(play.track.spotify_id || play.track.name);
        row.sets.set(set.gig_id, set);
        row.up += play.reactions.fire + play.reactions.hands;
        row.down += play.reactions.ice;
        history.set(key, row);
      }
    }
  }
  const total = played.length;
  for (const { name, tracks, sets, up, down } of history.values()) {
    const n = sets.size;
    const k = tracks.size;
    const where = n === total ? (total === 1 ? "in your set" : `in all ${total} of your sets`) : `in ${n} of your ${total} sets`;
    add(name, {
      kind: "played",
      points: Math.min(3, 0.5 + 0.5 * n),
      text: `You've played ${k === 1 ? "one of their tracks" : `${k} of their tracks`} ${where}`,
      short: `played in ${n} of your sets`,
    });
    if (up >= 6 && up >= 3 * down) add(name, { kind: "crowd", points: 1, text: `Your crowds loved them: ${up} 🔥/🙌 to ${down} ❄️`, short: "your crowds loved them" });
    else if (down >= 3 && down > up) add(name, { kind: "crowd", points: -1.5, text: `Your crowds iced them: ${down} ❄️ to ${up} 🔥/🙌`, short: "your crowds iced them" });
    const rated = [...sets.values()].filter((set) => set.rating != null).sort((a, b) => b.rating! - a.rating!);
    if (rated.length > 0) {
      const average = rated.reduce((sum, set) => sum + set.rating!, 0) / rated.length;
      if (average >= 4.5) add(name, { kind: "rating", points: 0.5, text: `Played in your ${rated[0].rating}-star set ${quote(rated[0].name)}`, short: "in your 5-star sets" });
      else if (average <= 2) {
        const worst = rated.at(-1)!;
        add(name, { kind: "rating", points: -0.5, text: `Played in your ${worst.rating}-star set ${quote(worst.name)}`, short: "in your low-rated sets" });
      }
    }
  }

  // The sets feed, only when there were no logs to read.
  if (total === 0) {
    for (const [key, weight] of Object.entries(taste.learned.sets?.artists ?? {})) {
      if (weight === 0) continue;
      add(key, weight > 0
        ? { kind: "played", points: weight, text: "A regular in your reviewed sets", short: "a regular in your sets" }
        : { kind: "played", points: weight, text: "Their tracks keep getting iced in your sets", short: "iced in your sets" }, false);
    }
  }

  // 🔥 / 🧊 in Dig (folded names already).
  for (const [key, score] of Object.entries(taste.learned.artists)) {
    if (score === 0) continue;
    const times = Math.abs(score) > 1 ? ` (${Math.abs(score)}×)` : "";
    add(key, score > 0
      ? { kind: "reactions", points: 0.6 * score, text: `You've 🔥'd their tracks in Dig${times}`, short: "you 🔥 their tracks" }
      : { kind: "reactions", points: 0.6 * score, text: `You've 🧊'd their tracks in Dig${times}`, short: "you 🧊 their tracks" }, false);
  }

  // Never / always lists.
  const byArtist = (marks: TrackMark[]) => {
    const out = new Map<string, { name: string; titles: string[] }>();
    for (const mark of marks) {
      for (const name of splitArtistNames(mark.artist)) {
        const key = foldText(name);
        const row = out.get(key) ?? { name, titles: [] };
        row.titles.push(mark.title);
        out.set(key, row);
      }
    }
    return out.values();
  };
  for (const { name, titles } of byArtist(taste.lists.always)) {
    const text = titles.length === 1 ? `${quote(titles[0])} is on your always-play list` : `${titles.length} of their tracks are on your always-play list`;
    add(name, { kind: "lists", points: Math.min(3, 1.5 + 0.5 * titles.length), text, short: "on your always-play list" });
  }
  for (const { name, titles } of byArtist(taste.lists.never)) {
    const text = titles.length === 1 ? `${quote(titles[0])} is on your never-play list` : `${titles.length} of their tracks are on your never-play list`;
    add(name, { kind: "lists", points: -Math.min(3, 1.5 + 0.5 * titles.length), text, short: "on your never-play list" });
  }

  // Favorites.
  const favorites = new Map<string, { name: string; titles: string[] }>();
  for (const favorite of taste.favorites) {
    for (const name of splitArtistNames(favorite.artist)) {
      const key = foldText(name);
      if (!key) continue;
      const row = favorites.get(key) ?? { name, titles: [] };
      row.titles.push(favorite.name ?? "");
      favorites.set(key, row);
    }
  }
  for (const { name, titles } of favorites.values()) {
    const text = titles.length === 1 && titles[0] ? `${quote(titles[0])} is in your favorites` : `${titles.length} of their ${plural(titles.length, "track")} ${plural(titles.length, "is", "are")} in your favorites`;
    add(name, { kind: "favorites", points: Math.min(1.5, 0.5 * titles.length), text, short: "in your favorites" });
  }

  const out = new Map<string, Affinity>();
  for (const [key, { name, signals }] of entries) {
    const score = Math.max(-MAX_AFFINITY, Math.min(MAX_AFFINITY, signals.reduce((sum, s) => sum + s.points, 0)));
    signals.sort((a, b) => Math.abs(b.points) - Math.abs(a.points));
    out.set(key, { name: name ?? titleFromKey(key), score: Math.round(score * 100) / 100, signals });
  }
  return out;
}

/** A display name for an artist known only by its folded key ("kayla strand" → "Kayla Strand"). */
const titleFromKey = (key: string) => key.replace(/(^|\s)(\p{L})/gu, (_, space: string, letter: string) => space + letter.toUpperCase());
