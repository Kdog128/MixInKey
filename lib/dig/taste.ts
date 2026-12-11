/**
 * The taste profile: Krate's 10-question quiz (prompts, options and tags
 * exactly as in the Krate bundle, `qa/KRATE_SPEC.md` §8), the learned
 * signals that 🔥/🧊 reactions move, and what both turn into — prompt lines
 * for research and weights for ranking. Pure; client and server.
 *
 * Learned signals (`taste_profiles.learned`): `{ artists: {name: score},
 * styles: {genre: score}, notes: string[], sets: SetSignals | null,
 * listening }`. 🔥 adds 1 to the track's artists and up to three of its
 * styles, 🧊 subtracts 1; scores stay within ±5; notes are newest first, at
 * most 30. `relearn` also keeps what the cap holds back
 * (`taste_profiles.learned_overflow`), so taking reactions back in any order
 * lands where the ones still standing put the scores; `forgotten` says
 * whether a reset has cleared a reaction's learning since (each reaction
 * notes the `learned_reset_at` it was learned under), so taking it back
 * takes nothing. `sets` is the feed from the DJ's played sets (Phase 6,
 * `lib/review/feed.ts`): artist weights and plain-English lines, recomputed
 * whenever a set review is saved; reactions leave it alone, Reset clears it
 * with the rest.
 *
 * Weights: a chosen quiz answer's tags weigh +1, the other answer's tags
 * −0.5 (picking "Keep it four-on-the-floor" steers away from dubstep and
 * trap); learned style scores add on top (×0.5 per point), and so do the
 * listening genres (the strongest source per genre). Artist weights are the
 * learned 🔥/🧊 scores plus the played sets' artist weights plus a listening
 * lean (2 for a source's top 4 artists, 1.5 for the next 4, 1 for the rest;
 * the strongest source per artist), so listening history never outweighs
 * reactions (±5) or played sets (±3).
 *
 * Used by `/api/taste`, the research prompts (`prompts.ts`), ranking
 * (`rank.ts`) and the brief cache (`tasteFingerprint`). Key exports: `QUIZ`,
 * `QuizAnswers`, `quizAnswersSchema`, `LearnedSignals`, `emptyLearned`,
 * `readLearned`, `learnFromReaction`, `LearnedScores`, `Learning`, `readOverflow`,
 * `relearn`, `forgotten`, `UNLEARNED`, `ReactionRow`, `learnedUnder`, `takeBack`, `tasteFragments`, `tasteWeights`,
 * `tasteFingerprint`, `learnedView`, `isQuizComplete`, `splitArtistNames`,
 * `tasteBody`, `ListeningSource`, `LISTENING_SOURCES`, `ListeningSignals`,
 * `listeningSignals`, `applyListening`, `LASTFM_PERIODS`, `LastfmPeriod`,
 * `periodLabel`.
 */
import { z } from "zod";
import { foldText } from "@/lib/dig/text";
import type { SetSignals } from "@/lib/review/feed";

export interface QuizOption {
  label: string;
  tags: string[];
}

export interface QuizQuestion {
  id: QuizId;
  prompt: string;
  a: QuizOption;
  b: QuizOption;
}

export const QUIZ_IDS = ["q1", "q2", "q3", "q4", "q5", "q6", "q7", "q8", "q9", "q10"] as const;
export type QuizId = (typeof QUIZ_IDS)[number];

export const QUIZ: readonly QuizQuestion[] = [
  { id: "q1", prompt: "Peak-time weapon of choice?", a: { label: "Big-room EDM drops", tags: ["big room", "festival EDM", "2010s EDM"] }, b: { label: "Groovy tech house", tags: ["tech house", "groove", "underground"] } },
  { id: "q2", prompt: "Throwback era you reach for first?", a: { label: "2010s festival EDM", tags: ["2010s", "EDM throwbacks", "electro house"] }, b: { label: "90s / 2000s house & garage", tags: ["90s house", "2000s", "UK garage", "classic house"] } },
  { id: "q3", prompt: "Vocals in your sets?", a: { label: "Vocal anthems", tags: ["vocal anthems", "singalong hooks"] }, b: { label: "Instrumental tools", tags: ["instrumental", "DJ tools", "dub mixes"] } },
  { id: "q4", prompt: "Hip-hop / R&B edits?", a: { label: "Love them", tags: ["hip-hop edits", "R&B edits", "open format"] }, b: { label: "Rarely", tags: ["electronic only"] } },
  { id: "q5", prompt: "Disco, funk and nu-disco?", a: { label: "Yes, always", tags: ["disco", "nu-disco", "funk", "disco house"] }, b: { label: "Not my lane", tags: ["no disco"] } },
  { id: "q6", prompt: "Home tempo?", a: { label: "120 - 126 house", tags: ["house tempo", "120-126 BPM"] }, b: { label: "126 - 132+ big room / tech", tags: ["high tempo", "126-132 BPM"] } },
  { id: "q7", prompt: "Bass music moments (dubstep, trap, DnB)?", a: { label: "Bring the drops", tags: ["dubstep", "trap", "drum and bass", "bass music"] }, b: { label: "Keep it four-on-the-floor", tags: ["four-on-the-floor only"] } },
  { id: "q8", prompt: "Latin, reggaeton and afro house?", a: { label: "Yes", tags: ["latin house", "reggaeton", "afro house"] }, b: { label: "Rarely", tags: ["no latin"] } },
  { id: "q9", prompt: "Pop remixes and Top 40 bootlegs?", a: { label: "Crowd-pleasers, yes", tags: ["pop remixes", "bootlegs", "crowd-pleasers"] }, b: { label: "Keep it underground", tags: ["underground", "no pop"] } },
  { id: "q10", prompt: "How do you build a night?", a: { label: "Slow burn, long arc", tags: ["long arc", "warm-up to peak"] }, b: { label: "Bangers from minute one", tags: ["high energy start", "peak-time only"] } },
];

export const quizAnswersSchema = z.partialRecord(z.enum(QUIZ_IDS), z.enum(["a", "b"]));
export type QuizAnswers = z.infer<typeof quizAnswersSchema>;

export const LISTENING_SOURCES = ["spotify", "lastfm"] as const;
export type ListeningSource = (typeof LISTENING_SOURCES)[number];

/** One listening source's top artists and genres, as last synced. */
export interface ListeningSignals {
  /** "Spotify top artists · last 6 months", "Last.fm · djkyn · last 12 months". */
  label: string;
  username: string | null;
  /** Last.fm `period` (`7day` … `overall`) or Spotify `time_range` (`short_term` …). */
  period: string;
  /** Display names, most listened first, at most `MAX_LISTENING_ARTISTS`. */
  artists: string[];
  /** Folded genre → weight in (0, `MAX_LISTENING_GENRE`]. */
  genres: Record<string, number>;
  updated_at: string;
}

export interface LearnedSignals {
  artists: Record<string, number>;
  styles: Record<string, number>;
  notes: string[];
  /** What the DJ's played sets taught (`lib/review/feed.ts`); null until 2 sets are reviewed, or after Reset. */
  sets: SetSignals | null;
  /** Top artists and genres from the DJ's listening history, per connected source. */
  listening: Partial<Record<ListeningSource, ListeningSignals>>;
}

export const emptyLearned = (): LearnedSignals => ({ artists: {}, styles: {}, notes: [], sets: null, listening: {} });

/** Learned scores stay within ± this. */
const MAX_SCORE = 5;
const MAX_NOTES = 30;
const STYLES_PER_REACTION = 3;

export function isQuizComplete(answers: QuizAnswers): boolean {
  return QUIZ_IDS.every((id) => answers[id] === "a" || answers[id] === "b");
}

/** Stored answers, keeping only valid ones. */
export function readAnswers(value: unknown): QuizAnswers {
  if (!value || typeof value !== "object") return {};
  const out: QuizAnswers = {};
  for (const id of QUIZ_IDS) {
    const answer = (value as Record<string, unknown>)[id];
    if (answer === "a" || answer === "b") out[id] = answer;
  }
  return out;
}

const scores = (value: unknown): Record<string, number> =>
  value && typeof value === "object"
    ? Object.fromEntries(
        Object.entries(value).filter((entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1]))
      )
    : {};

const MAX_SET_LINES = 6;

function readSets(value: unknown): SetSignals | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.set_count !== "number" || !Number.isFinite(raw.set_count)) return null;
  return {
    set_count: raw.set_count,
    artists: Object.fromEntries(Object.entries(scores(raw.artists)).map(([name, score]) => [name, Math.max(-MAX_SCORE, Math.min(MAX_SCORE, score))])),
    lines: Array.isArray(raw.lines) ? raw.lines.filter((l): l is string => typeof l === "string").slice(0, MAX_SET_LINES) : [],
    updated_at: typeof raw.updated_at === "string" ? raw.updated_at : "",
  };
}

export const MAX_LISTENING_ARTISTS = 12;
export const MAX_LISTENING_GENRES = 12;
export const MAX_LISTENING_GENRE = 2;
const GENRE_PER_ARTIST = 0.5;
/** Tags nearly every dance artist carries; they'd top every listening chart and steer nothing. */
const GENERIC_GENRES = new Set(["electronic", "electronica", "dance", "seen live"]);

const strings = (value: unknown, limit: number): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.trim() !== "").slice(0, limit) : [];

function readListening(value: unknown): LearnedSignals["listening"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: LearnedSignals["listening"] = {};
  for (const source of LISTENING_SOURCES) {
    const raw = (value as Record<string, unknown>)[source];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const entry = raw as Record<string, unknown>;
    const artists = strings(entry.artists, MAX_LISTENING_ARTISTS);
    const genres = Object.fromEntries(Object.entries(scores(entry.genres)).filter(([, w]) => w > 0).map(([g, w]) => [g, Math.min(MAX_LISTENING_GENRE, w)]));
    if (artists.length === 0 && Object.keys(genres).length === 0) continue;
    out[source] = {
      label: typeof entry.label === "string" ? entry.label : source,
      username: typeof entry.username === "string" ? entry.username : null,
      period: typeof entry.period === "string" ? entry.period : "",
      artists,
      genres,
      updated_at: typeof entry.updated_at === "string" ? entry.updated_at : "",
    };
  }
  return out;
}

/** Stored learned signals, tolerating missing or malformed parts. */
export function readLearned(value: unknown): LearnedSignals {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return {
    artists: scores(raw.artists),
    styles: scores(raw.styles),
    notes: Array.isArray(raw.notes) ? raw.notes.filter((n): n is string => typeof n === "string").slice(0, MAX_NOTES) : [],
    sets: readSets(raw.sets),
    listening: readListening(raw.listening),
  };
}

/** Last.fm `user.getTopArtists` periods, shortest first. */
export const LASTFM_PERIODS = ["7day", "1month", "3month", "6month", "12month", "overall"] as const;
export type LastfmPeriod = (typeof LASTFM_PERIODS)[number];

const PERIODS: Record<string, string> = {
  "7day": "last 7 days",
  "1month": "last month",
  "3month": "last 3 months",
  "6month": "last 6 months",
  "12month": "last 12 months",
  overall: "all time",
  short_term: "last 4 weeks",
  medium_term: "last 6 months",
  long_term: "last year",
};

/** "last 12 months" for `12month`, "last 4 weeks" for Spotify's `short_term`; unknown periods as given. */
export const periodLabel = (period: string) => PERIODS[period] ?? period;

export interface ListeningArtist {
  name: string;
  genres: string[];
}

/**
 * A source's signals from its top artists (most listened first): the first
 * 12 distinct names, and each genre weighted 0.5 per artist carrying it (at
 * most 2; the 12 strongest kept).
 */
export function listeningSignals(
  source: ListeningSource,
  { artists, period, username = null }: { artists: readonly ListeningArtist[]; period: string; username?: string | null },
  now: Date = new Date()
): ListeningSignals {
  const seen = new Set<string>();
  const distinct = artists.filter((a) => {
    const key = foldText(a.name);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const counts = new Map<string, number>();
  for (const artist of distinct) {
    for (const genre of new Set(artist.genres.map(foldText))) if (genre && !GENERIC_GENRES.has(genre)) counts.set(genre, (counts.get(genre) ?? 0) + 1);
  }
  const genres = [...counts]
    .map(([genre, n]) => [genre, Math.min(MAX_LISTENING_GENRE, n * GENRE_PER_ARTIST)] as const)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_LISTENING_GENRES);
  const when = periodLabel(period);
  const label = source === "spotify" ? `Spotify top artists · ${when}` : `Last.fm${username ? ` · ${username}` : ""} · ${when}`;
  return {
    label,
    username,
    period,
    artists: distinct.slice(0, MAX_LISTENING_ARTISTS).map((a) => a.name.trim()),
    genres: Object.fromEntries(genres),
    updated_at: now.toISOString(),
  };
}

/** Learned signals with one listening source replaced (null removes it). */
export function applyListening(learned: LearnedSignals, source: ListeningSource, signals: ListeningSignals | null): LearnedSignals {
  const { [source]: _old, ...rest } = learned.listening;
  return { ...learned, listening: signals ? { ...rest, [source]: signals } : rest };
}

/** A top artist's lean: 2 for the first 4, 1.5 for the next 4, then 1. */
const listeningLean = (rank: number) => Math.max(1, 2 - Math.floor(rank / 4) * 0.5);

const listeningEntries = (learned: LearnedSignals) =>
  LISTENING_SOURCES.flatMap((source) => (learned.listening[source] ? [[source, learned.listening[source]] as const] : []));

/** Folded artist → lean and folded genre → weight, the strongest source winning. */
function listeningWeights(learned: LearnedSignals) {
  const artists = new Map<string, number>();
  const genres = new Map<string, number>();
  const keep = (map: Map<string, number>, key: string, weight: number) => {
    if (key) map.set(key, Math.max(map.get(key) ?? 0, weight));
  };
  for (const [, entry] of listeningEntries(learned)) {
    entry.artists.forEach((name, rank) => splitArtistNames(name).forEach((part) => keep(artists, foldText(part), listeningLean(rank))));
    for (const [genre, weight] of Object.entries(entry.genres)) keep(genres, genre, weight);
  }
  return { artists, genres };
}

/** "A, B feat. C" → ["A", "B", "C"]. Duo names with "&" ("Tiller & Rook") stay whole, as Spotify lists them. */
export function splitArtistNames(artist: string): string[] {
  return artist
    .split(/\s*(?:,|\bfeat\.|\bft\.|\bvs\.)\s*/i)
    .map((name) => name.trim())
    .filter(Boolean);
}

const bump = (map: Record<string, number>, key: string, delta: number) => {
  const next = Math.max(-MAX_SCORE, Math.min(MAX_SCORE, (map[key] ?? 0) + delta));
  if (next === 0) delete map[key];
  else map[key] = next;
};

export interface ReactedTrack {
  artist: string;
  title: string;
  genres: string[];
}

/**
 * Learned signals after a 🔥 (`fire`) or 🧊 (`ice`) on `track`; `undo` reverses
 * an earlier reaction (un-🔥). Other reactions don't change curation.
 */
export function learnFromReaction(
  learned: LearnedSignals,
  track: ReactedTrack,
  reaction: "fire" | "ice",
  { undo = false }: { undo?: boolean } = {}
): LearnedSignals {
  const next: LearnedSignals = { ...learned, artists: { ...learned.artists }, styles: { ...learned.styles }, notes: [...learned.notes] };
  const delta = (reaction === "fire" ? 1 : -1) * (undo ? -1 : 1);
  for (const artist of splitArtistNames(track.artist)) bump(next.artists, foldText(artist), delta);
  for (const style of [...new Set(track.genres.map(foldText))].filter(Boolean).slice(0, STYLES_PER_REACTION)) {
    bump(next.styles, style, delta);
  }
  if (!undo) {
    const styles = track.genres.slice(0, STYLES_PER_REACTION).join(", ");
    const verb = reaction === "fire" ? "🔥 More like" : "🧊 Less like";
    next.notes = [`${verb} ${track.artist} — ${track.title}${styles ? ` (${styles})` : ""}`, ...next.notes].slice(0, MAX_NOTES);
  }
  return next;
}

/** Artist and style scores: learned ones, what the cap holds back from them, or what a reaction teaches. */
export type LearnedScores = Pick<LearnedSignals, "artists" | "styles">;

/** The learned signals with what the ±5 cap holds back from each score (uncapped total − score). */
export interface Learning {
  learned: LearnedSignals;
  overflow: LearnedScores;
}

/** Stored `taste_profiles.learned_overflow`, tolerating missing or malformed parts. */
export function readOverflow(value: unknown): LearnedScores {
  const { artists, styles } = readLearned(value);
  return { artists, styles };
}

/** ±1 per artist and style a 🔥/🧊 on `track` teaches, as `learnFromReaction` picks them; `undo` takes it back. */
const teaching = (track: ReactedTrack, reaction: "fire" | "ice", undo = false): LearnedScores =>
  learnFromReaction(emptyLearned(), track, reaction, { undo });

/**
 * `state` after taking back `undo` and applying `apply` (either may be
 * null), without losing anything to the cap: each score's uncapped total
 * (score + overflow + changes) is clamped to ±5 and what the clamp holds back
 * stays as overflow. A new reaction adds its note, as `learnFromReaction`'s;
 * the rest of the signals (played sets, listening) stay as they were.
 */
export function relearn(
  state: Learning,
  { undo, apply }: { undo?: { track: ReactedTrack; reaction: "fire" | "ice" } | null; apply?: { track: ReactedTrack; reaction: "fire" | "ice" } | null }
): Learning {
  const changes = [...(undo ? [teaching(undo.track, undo.reaction, true)] : []), ...(apply ? [teaching(apply.track, apply.reaction)] : [])];
  const learned: LearnedSignals = {
    ...state.learned,
    artists: {},
    styles: {},
    notes: apply ? learnFromReaction(state.learned, apply.track, apply.reaction).notes : state.learned.notes,
  };
  const overflow: LearnedScores = { artists: {}, styles: {} };
  for (const kind of ["artists", "styles"] as const) {
    const totals: Record<string, number> = {};
    for (const scores of [state.learned[kind], state.overflow[kind], ...changes.map((c) => c[kind])]) {
      for (const [key, value] of Object.entries(scores)) totals[key] = (totals[key] ?? 0) + value;
    }
    for (const [key, total] of Object.entries(totals)) {
      const score = Math.max(-MAX_SCORE, Math.min(MAX_SCORE, total));
      if (score !== 0) learned[kind][key] = score;
      if (score !== total) overflow[kind][key] = total - score;
    }
  }
  return { learned, overflow };
}

/**
 * Whether a reset has cleared a reaction's learning since: it was learned under
 * `learnedUnder` (the profile's `learned_reset_at` then; missing for reactions
 * from before resets were noted) and the profile has been reset to `resetAt`
 * since. Equality, not time order, so no clock is involved.
 */
export function forgotten(learnedUnder: string | null | undefined, resetAt: string | null | undefined): boolean {
  const when = (at: string | null | undefined) => (at ? Date.parse(at) : null);
  return when(learnedUnder) !== when(resetAt);
}

/**
 * A reset generation no profile has (`resetLearned` stamps the moment of a
 * reset): a 🔥/🧊 noted as learned under it counts toward no profile's scores
 * (`forgotten`), so taking it back takes nothing. Set on reactions that join
 * a profile they never taught: a backup's merged into kept learning
 * (`lib/backup/plan.ts`), a device's merged into an account's (the claim).
 */
export const UNLEARNED = new Date(0).toISOString();

/** A `track_reactions` row as far as its learning goes. */
export interface ReactionRow {
  reaction?: unknown;
  artist?: unknown;
  title?: unknown;
  /** The track snapshot: `genres`, and `taste_reset_at`, the `learned_reset_at` it was learned under. */
  track?: unknown;
}

/** The `learned_reset_at` a reaction row was learned under (`track.taste_reset_at`); null for one from before that was noted. */
export function learnedUnder(row: ReactionRow | undefined): string | null {
  const at = (row?.track as { taste_reset_at?: unknown } | null | undefined)?.taste_reset_at;
  return typeof at === "string" ? at : null;
}

/** `state` with what these 🔥/🧊 rows taught taken back, each once (other reactions teach nothing). */
export function takeBack(state: Learning, rows: readonly ReactionRow[]): Learning {
  return rows.reduce<Learning>((acc, row) => {
    if (row.reaction !== "fire" && row.reaction !== "ice") return acc;
    const genres = (row.track as { genres?: unknown } | null | undefined)?.genres;
    const track = { artist: String(row.artist ?? ""), title: String(row.title ?? ""), genres: Array.isArray(genres) ? genres.map(String) : [] };
    return relearn(acc, { undo: { track, reaction: row.reaction } });
  }, state);
}

export interface LearnedEntry {
  name: string;
  score: number;
}

const topSetArtists = (sets: SetSignals, limit: number): LearnedEntry[] =>
  Object.entries(sets.artists)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]) || b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([name, score]) => ({ name, score }));

const topGenres = (genres: Record<string, number>, limit: number): LearnedEntry[] =>
  Object.entries(genres)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([name, score]) => ({ name, score }));

/** The Taste page lists: top 12 leaning in / steering away, artists then styles, what the played sets taught, and each listening source. */
export function learnedView(learned: LearnedSignals, limit = 12) {
  const top = (map: Record<string, number>, sign: 1 | -1): LearnedEntry[] =>
    Object.entries(map)
      .filter(([, score]) => score * sign > 0)
      .sort((a, b) => b[1] * sign - a[1] * sign || a[0].localeCompare(b[0]))
      .slice(0, limit)
      .map(([name, score]) => ({ name, score }));
  return {
    leaningIn: { artists: top(learned.artists, 1), styles: top(learned.styles, 1) },
    steeringAway: { artists: top(learned.artists, -1), styles: top(learned.styles, -1) },
    notes: learned.notes.slice(0, 6),
    sets: learned.sets && { set_count: learned.sets.set_count, lines: learned.sets.lines, artists: topSetArtists(learned.sets, limit), updated_at: learned.sets.updated_at },
    listening: listeningEntries(learned).map(([source, entry]) => ({
      source,
      label: entry.label,
      username: entry.username,
      period: entry.period,
      artists: entry.artists,
      genres: topGenres(entry.genres, 8),
      updated_at: entry.updated_at,
    })),
  };
}

/** Prompt lines for research: the chosen answers' tags, then what reactions taught. */
export function tasteFragments(answers: QuizAnswers, learned: LearnedSignals): string[] {
  const lines = QUIZ.filter((q) => answers[q.id]).map((q) => {
    const option = q[answers[q.id]!];
    return `${q.prompt} ${option.label} (${option.tags.join(", ")})`;
  });
  const view = learnedView(learned, 8);
  const names = (entries: LearnedEntry[]) => entries.map((e) => `${e.name} (${e.score > 0 ? "+" : ""}${e.score})`).join(", ");
  const leaning = [...view.leaningIn.artists, ...view.leaningIn.styles];
  const away = [...view.steeringAway.artists, ...view.steeringAway.styles];
  if (leaning.length > 0) lines.push(`Leaning in, from their 🔥 reactions: ${names(leaning)}`);
  if (away.length > 0) lines.push(`Steering away, from their 🧊 reactions: ${names(away)}`);
  if (learned.sets?.lines.length) lines.push(`From their played sets (${learned.sets.set_count}): ${learned.sets.lines.join("; ")}`);
  for (const [, entry] of listeningEntries(learned)) {
    const genres = topGenres(entry.genres, 6).map((g) => g.name);
    lines.push(`From their listening (${entry.label}): top artists ${entry.artists.slice(0, 8).join(", ")}${genres.length ? `; genres ${genres.join(", ")}` : ""}`);
  }
  return lines;
}

export interface TasteWeights {
  /** Folded style/tag → weight. */
  styles: Map<string, number>;
  /** Folded artist name → learned score. */
  artists: Map<string, number>;
}

export function tasteWeights(answers: QuizAnswers, learned: LearnedSignals): TasteWeights {
  const styles = new Map<string, number>();
  const add = (tag: string, weight: number) => {
    const key = foldText(tag);
    if (key) styles.set(key, (styles.get(key) ?? 0) + weight);
  };
  for (const q of QUIZ) {
    const answer = answers[q.id];
    if (!answer) continue;
    q[answer].tags.forEach((tag) => add(tag, 1));
    q[answer === "a" ? "b" : "a"].tags.forEach((tag) => add(tag, -0.5));
  }
  for (const [style, score] of Object.entries(learned.styles)) add(style, score * 0.5);
  const listening = listeningWeights(learned);
  for (const [genre, weight] of listening.genres) add(genre, weight * 0.5);
  const artists = new Map(Object.entries(learned.artists));
  for (const [name, score] of [...Object.entries(learned.sets?.artists ?? {}), ...listening.artists]) artists.set(name, (artists.get(name) ?? 0) + score);
  return { styles, artists };
}

/** Stable text that changes whenever the answers or learned scores do (part of the brief cache key). */
export function tasteFingerprint(answers: QuizAnswers, learned: LearnedSignals): string {
  const sorted = (map: Record<string, number>) => Object.entries(map).sort(([a], [b]) => a.localeCompare(b));
  const sets = learned.sets ? [sorted(learned.sets.artists), learned.sets.lines] : null;
  const listening = listeningEntries(learned).map(([source, entry]) => [source, entry.artists, sorted(entry.genres)]);
  return JSON.stringify([
    QUIZ_IDS.map((id) => answers[id] ?? "-").join(""),
    sorted(learned.artists),
    sorted(learned.styles),
    ...(sets ? [sets] : []),
    ...(listening.length ? [{ listening }] : []),
  ]);
}

/** What `GET/PUT /api/taste` answer: the quiz, the answers, and what reactions taught. */
export function tasteBody(profile: { answers: QuizAnswers; learned: LearnedSignals; quiz_completed_at: string | null }) {
  return {
    quiz: QUIZ,
    answers: profile.answers,
    complete: isQuizComplete(profile.answers),
    quiz_completed_at: profile.quiz_completed_at,
    learned: profile.learned,
    view: learnedView(profile.learned),
  };
}
