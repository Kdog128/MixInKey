/**
 * The taste profile: Krate's 10-question quiz (prompts, options and tags
 * exactly as in the Krate bundle, `qa/KRATE_SPEC.md` §8), the learned
 * signals that 🔥/🧊 reactions move, and what both turn into — prompt lines
 * for research and weights for ranking. Pure; client and server.
 *
 * Learned signals (`taste_profiles.learned`): `{ artists: {name: score},
 * styles: {genre: score}, notes: string[] }`. 🔥 adds 1 to the track's
 * artists and up to three of its styles, 🧊 subtracts 1; scores stay within
 * ±5; notes are newest first, at most 30. `relearn` also keeps what the cap
 * holds back (`taste_profiles.learned_overflow`), so taking reactions back in
 * any order lands where the ones still standing put the scores; `forgotten`
 * says whether a reset has cleared a reaction's learning since (each reaction
 * notes the `learned_reset_at` it was learned under), so taking it back takes
 * nothing.
 *
 * Weights: a chosen quiz answer's tags weigh +1, the other answer's tags
 * −0.5 (picking "Keep it four-on-the-floor" steers away from dubstep and
 * trap); learned style scores add on top (×0.5 per point).
 *
 * Used by `/api/taste`, the research prompts (`prompts.ts`), ranking
 * (`rank.ts`) and the brief cache (`tasteFingerprint`). Key exports: `QUIZ`,
 * `QuizAnswers`, `quizAnswersSchema`, `LearnedSignals`, `emptyLearned`,
 * `readLearned`, `learnFromReaction`, `LearnedScores`, `Learning`, `readOverflow`,
 * `relearn`, `forgotten`, `tasteFragments`, `tasteWeights`,
 * `tasteFingerprint`, `learnedView`, `isQuizComplete`, `splitArtistNames`,
 * `tasteBody`.
 */
import { z } from "zod";
import { foldText } from "@/lib/dig/text";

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
}

export const emptyLearned = (): LearnedSignals => ({ artists: {}, styles: {}, notes: [] });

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

/** Stored learned signals, tolerating missing or malformed parts. */
export function readLearned(value: unknown): LearnedSignals {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return {
    artists: scores(raw.artists),
    styles: scores(raw.styles),
    notes: Array.isArray(raw.notes) ? raw.notes.filter((n): n is string => typeof n === "string").slice(0, MAX_NOTES) : [],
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
  const next: LearnedSignals = { artists: { ...learned.artists }, styles: { ...learned.styles }, notes: [...learned.notes] };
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
 * stays as overflow. A new reaction adds its note, as `learnFromReaction`'s.
 */
export function relearn(
  state: Learning,
  { undo, apply }: { undo?: { track: ReactedTrack; reaction: "fire" | "ice" } | null; apply?: { track: ReactedTrack; reaction: "fire" | "ice" } | null }
): Learning {
  const changes = [...(undo ? [teaching(undo.track, undo.reaction, true)] : []), ...(apply ? [teaching(apply.track, apply.reaction)] : [])];
  const learned: LearnedSignals = {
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

export interface LearnedEntry {
  name: string;
  score: number;
}

/** The Taste page lists: top 12 leaning in / steering away, artists then styles. */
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
  return { styles, artists: new Map(Object.entries(learned.artists)) };
}

/** Stable text that changes whenever the answers or learned scores do (part of the brief cache key). */
export function tasteFingerprint(answers: QuizAnswers, learned: LearnedSignals): string {
  const sorted = (map: Record<string, number>) => Object.entries(map).sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify([QUIZ_IDS.map((id) => answers[id] ?? "-").join(""), sorted(learned.artists), sorted(learned.styles)]);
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
