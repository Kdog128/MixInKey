/**
 * The taste profile: Krate's 10-question quiz (prompts, options and tags
 * exactly as in the Krate bundle, `qa/KRATE_SPEC.md` §8), the learned
 * signals that 🔥/🧊 reactions move, and what both turn into — prompt lines
 * for research and weights for ranking. Pure; client and server.
 *
 * Learned signals (`taste_profiles.learned`): `{ artists: {name: score},
 * styles: {genre: score}, notes: string[], sets: SetSignals | null }`. 🔥
 * adds 1 to the track's artists and up to three of its styles, 🧊 subtracts
 * 1; scores stay within ±5; notes are newest first, at most 30. `sets` is
 * the feed from the DJ's played sets (Phase 6, `lib/review/feed.ts`):
 * artist weights and plain-English lines, recomputed whenever a set review
 * is saved; reactions leave it alone, Reset clears it with the rest.
 *
 * Weights: a chosen quiz answer's tags weigh +1, the other answer's tags
 * −0.5 (picking "Keep it four-on-the-floor" steers away from dubstep and
 * trap); learned style scores add on top (×0.5 per point). Artist weights
 * are the learned 🔥/🧊 scores plus the played sets' artist weights.
 *
 * Used by `/api/taste`, the research prompts (`prompts.ts`), ranking
 * (`rank.ts`) and the brief cache (`tasteFingerprint`). Key exports: `QUIZ`,
 * `QuizAnswers`, `quizAnswersSchema`, `LearnedSignals`, `emptyLearned`,
 * `readLearned`, `learnFromReaction`, `tasteFragments`, `tasteWeights`,
 * `tasteFingerprint`, `learnedView`, `isQuizComplete`, `splitArtistNames`,
 * `tasteBody`.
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

export interface LearnedSignals {
  artists: Record<string, number>;
  styles: Record<string, number>;
  notes: string[];
  /** What the DJ's played sets taught (`lib/review/feed.ts`); null until 2 sets are reviewed, or after Reset. */
  sets: SetSignals | null;
}

export const emptyLearned = (): LearnedSignals => ({ artists: {}, styles: {}, notes: [], sets: null });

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

/** Stored learned signals, tolerating missing or malformed parts. */
export function readLearned(value: unknown): LearnedSignals {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return {
    artists: scores(raw.artists),
    styles: scores(raw.styles),
    notes: Array.isArray(raw.notes) ? raw.notes.filter((n): n is string => typeof n === "string").slice(0, MAX_NOTES) : [],
    sets: readSets(raw.sets),
  };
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
  const next: LearnedSignals = { artists: { ...learned.artists }, styles: { ...learned.styles }, notes: [...learned.notes], sets: learned.sets };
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

export interface LearnedEntry {
  name: string;
  score: number;
}

const topSetArtists = (sets: SetSignals, limit: number): LearnedEntry[] =>
  Object.entries(sets.artists)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]) || b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([name, score]) => ({ name, score }));

/** The Taste page lists: top 12 leaning in / steering away, artists then styles, and what the played sets taught. */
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
  const artists = new Map(Object.entries(learned.artists));
  for (const [name, score] of Object.entries(learned.sets?.artists ?? {})) artists.set(name, (artists.get(name) ?? 0) + score);
  return { styles, artists };
}

/** Stable text that changes whenever the answers or learned scores do (part of the brief cache key). */
export function tasteFingerprint(answers: QuizAnswers, learned: LearnedSignals): string {
  const sorted = (map: Record<string, number>) => Object.entries(map).sort(([a], [b]) => a.localeCompare(b));
  const sets = learned.sets ? [sorted(learned.sets.artists), learned.sets.lines] : null;
  return JSON.stringify([QUIZ_IDS.map((id) => answers[id] ?? "-").join(""), sorted(learned.artists), sorted(learned.styles), ...(sets ? [sets] : [])]);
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
