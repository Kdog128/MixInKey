/**
 * Closes the DJ set cycle's loop: what the visitor's played sets say
 * (`setPatterns`, `lib/review/patterns.ts`) becomes part of the taste
 * profile's learned signals (`taste_profiles.learned.sets`, read by
 * `lib/dig/taste.ts`), so it shapes the next dig's research prompts
 * (`tasteFragments`) and the bench's ranking (`tasteWeights` → `rank.ts`).
 *
 * The feed is explicit and resettable: it is recomputed from all reviewed
 * sets whenever a set review is saved (replacing the previous one, never
 * accumulating), shown on the Taste page under "From your sets", and cleared
 * by the Taste page's Reset like every other learned signal.
 *
 * - Artists (the `MAX_SET_ARTISTS` (8) most played): one played in at least
 *   `GO_TO_MIN_SETS` sets leans in by 1, by `MAX_PLAY_WEIGHT` (2) once it is
 *   in 3+ sets and at least half of them; each artist of an always-iced
 *   track steers away by 1. Weights stay within ±`SET_ARTIST_LIMIT` (3), so
 *   a set feed never outweighs a run of 🔥/🧊 reactions (±5).
 * - Lines (at most `MAX_SET_LINES`): plain English for the research prompt,
 *   only from insights that passed their thresholds; an `early` insight's
 *   line says "(early read)".
 * - Nothing below `MIN_SETS` played sets: `setSignals` returns null.
 *
 * Used by the review routes (on save) and the Taste page. Key exports:
 * `setSignals`, `applySetSignals`, `SetSignals`,
 * `SET_ARTIST_LIMIT`, `MAX_SET_ARTISTS`, `MAX_PLAY_WEIGHT`, `MAX_SET_LINES`.
 */
import { splitArtistNames, type LearnedSignals } from "@/lib/dig/taste";
import { foldText } from "@/lib/dig/text";
import { favouriteMove, GO_TO_MIN_SETS, homeKeys, MIN_SETS, MOVE_WORDS, STRONG_SETS, type Insight, type SetPatterns } from "@/lib/review/patterns";

export interface SetSignals {
  set_count: number;
  /** Folded artist name → weight (most-played +, always-iced −), within ±3. */
  artists: Record<string, number>;
  /** Plain-English lines fed to research prompts (e.g. "Home keys 8A, 9A; ramps 122 → 128 BPM, peaks ~70% in"). */
  lines: string[];
  updated_at: string;
}

export const SET_ARTIST_LIMIT = 3;
export const MAX_SET_ARTISTS = 8;
export const MAX_PLAY_WEIGHT = 2;
export const MAX_SET_LINES = 6;

const quote = (title: string) => `“${title}”`;
/** An insight title as a prompt line: no full stop, capitalised ("Your 5-star sets …" → "5-star sets …"). */
const sentence = (text: string) => {
  const line = text.replace(/\.$/, "");
  return line.charAt(0).toUpperCase() + line.slice(1);
};

/** What the played sets teach the taste profile, or null below `MIN_SETS` sets. */
export function setSignals(patterns: SetPatterns, now: Date = new Date()): SetSignals | null {
  if (patterns.set_count < MIN_SETS) return null;

  const artists: Record<string, number> = {};
  const bump = (name: string, delta: number) => {
    const key = foldText(name);
    if (!key) return;
    const next = Math.max(-SET_ARTIST_LIMIT, Math.min(SET_ARTIST_LIMIT, (artists[key] ?? 0) + delta));
    if (next === 0) delete artists[key];
    else artists[key] = next;
  };
  for (const artist of patterns.top_artists.filter((a) => a.sets >= GO_TO_MIN_SETS).slice(0, MAX_SET_ARTISTS)) {
    bump(artist.name, artist.sets >= STRONG_SETS && artist.sets * 2 >= patterns.set_count ? MAX_PLAY_WEIGHT : 1);
  }
  for (const track of patterns.always_iced) for (const name of splitArtistNames(track.artist ?? "")) bump(name, -1);

  const insights = new Map(patterns.insights.map((insight) => [insight.id, insight]));
  const line = (insight: Insight | undefined, text: string) => (insight ? [`${text}${insight.strength === "early" ? " (early read)" : ""}`] : []);
  const home = homeKeys(patterns);
  const move = favouriteMove(patterns);
  const ramp = patterns.bpm_ramp;
  const most = patterns.top_artists.filter((a) => a.sets >= GO_TO_MIN_SETS).slice(0, 3);
  const cold = patterns.always_iced.filter((t) => t.title).slice(0, 3);
  const never = patterns.never_played.slice(0, 3);
  const lines = [
    ...line(insights.get("home-keys"), `Home keys ${home.map((k) => k.key).join(", ")}${move && insights.has("key-moves") ? `; most mixes go ${MOVE_WORDS[move]}` : ""}`),
    ...(ramp ? line(insights.get("bpm-ramp"), `Ramps ${ramp.start} → ${ramp.peak} BPM, peaking ~${Math.round(ramp.peak_at * 100)}% of the way in`) : []),
    ...(most.length ? line(insights.get("go-to-artist") ?? insights.get("go-to-track"), `Plays most: ${most.map((a) => a.name).join(", ")}`) : []),
    ...[...insights.values()].filter((i) => i.id.startsWith("rating-")).flatMap((i) => line(i, sentence(i.title.replace(/^Your /, "")))),
    ...line(insights.get("off-plan-when"), sentence(insights.get("off-plan-when")?.title.replace(/^You leave/, "Leaves") ?? "")),
    ...(cold.length ? line(insights.get("always-iced"), `Iced every time: ${cold.map((t) => `${quote(t.title!)} (${t.artist})`).join(", ")}`) : []),
    ...(never.length ? line(insights.get("never-played"), `In their pools but never played: ${never.map((t) => quote(t.title)).join(", ")}`) : []),
  ].slice(0, MAX_SET_LINES);

  return { set_count: patterns.set_count, artists, lines, updated_at: now.toISOString() };
}

/** Learned signals with the set feed replaced (null clears it). */
export function applySetSignals(learned: LearnedSignals, signals: SetSignals | null): LearnedSignals {
  return { ...learned, sets: signals };
}
