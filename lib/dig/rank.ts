/**
 * Dig's own preferences on top of research and the recommendation engine:
 * the order candidates are verified in (best first, so the pool fills with
 * them) and the bench's ranking. This is filtering and ordering by the DJ's
 * signals — taste, 🔥/🧊, popularity, the brief's genres — not a
 * recommendation engine (that's `lib/recs/`, reached through
 * `lib/recs-client.ts`). Pure.
 *
 * Track score (bench):
 * - styles: the sum of taste weights whose tag and the track's genre contain
 *   one another (quiz tags ±, learned styles), capped at ±2; wildcards skip
 *   negative style weights (they're meant to sit outside the usual taste);
 * - artists: learned artist scores (🔥 +, 🧊 −) × 0.6, capped at ±3;
 * - brief genres: +0.5 when a genre matches a brief chip;
 * - popularity fit: 1 − |popularity − target| / 50 (−1 … +1), when known;
 * - confidence: + 0.5 × confidence score.
 * The reason names the biggest contribution.
 *
 * Candidate order (before verification): wanted tracks first, then by
 * angle weight for the popularity value (edits lean mainstream, underground
 * leans underground, era neutral) + learned artist/style signals − 0.04 per
 * place in its search's list.
 *
 * Key exports: `RankContext`, `rankContext`, `scoreTrack`, `rankTracks`,
 * `orderCandidates`.
 */
import { DEFAULT_POPULARITY, type BriefSettings } from "@/lib/dig/brief";
import type { Candidate } from "@/lib/dig/candidates";
import { foldText } from "@/lib/dig/text";
import { splitArtistNames, tasteWeights, type LearnedSignals, type QuizAnswers } from "@/lib/dig/taste";

export interface RankContext {
  styles: Map<string, number>;
  artists: Map<string, number>;
  genres: string[];
  popularity: number;
}

export function rankContext(answers: QuizAnswers, learned: LearnedSignals, settings: BriefSettings): RankContext {
  const weights = tasteWeights(answers, learned);
  return {
    ...weights,
    genres: (settings.genres ?? []).map(foldText).filter(Boolean),
    popularity: settings.popularity ?? DEFAULT_POPULARITY,
  };
}

export interface RankableTrack {
  artist: string;
  genres: string[];
  popularity: number | null;
  is_wildcard?: boolean;
  confidence_score?: number | null;
}

const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));
const overlaps = (a: string, b: string) => a === b || a.includes(b) || b.includes(a);

function styleScore(genres: string[], ctx: RankContext, wildcard: boolean): { score: number; top: string | null } {
  let score = 0;
  let top: { tag: string; weight: number } | null = null;
  const folded = genres.map(foldText).filter(Boolean);
  for (const [tag, weight] of ctx.styles) {
    if (wildcard && weight < 0) continue;
    if (!folded.some((genre) => overlaps(genre, tag))) continue;
    score += weight;
    if (!top || Math.abs(weight) > Math.abs(top.weight)) top = { tag, weight };
  }
  return { score: clamp(score, 2), top: top?.tag ?? null };
}

function artistScore(artist: string, ctx: RankContext): { score: number; top: string | null } {
  let score = 0;
  let top: string | null = null;
  for (const name of splitArtistNames(artist)) {
    const weight = ctx.artists.get(foldText(name)) ?? 0;
    if (weight !== 0 && (top == null || Math.abs(weight) > Math.abs(ctx.artists.get(foldText(top)) ?? 0))) top = name;
    score += weight;
  }
  return { score: clamp(score * 0.6, 3), top };
}

/** A track's bench score and the one-line reason for it. */
export function scoreTrack(track: RankableTrack, ctx: RankContext): { score: number; reason: string } {
  const styles = styleScore(track.genres, ctx, track.is_wildcard === true);
  const artists = artistScore(track.artist, ctx);
  const briefMatch = track.genres.some((g) => ctx.genres.some((chip) => overlaps(foldText(g), chip))) ? 0.5 : 0;
  const popularity = track.popularity != null ? 1 - Math.abs(track.popularity - ctx.popularity) / 50 : 0;
  const confidence = (track.confidence_score ?? 0) * 0.5;

  const parts: [number, string][] = [
    [artists.score, artists.score > 0 ? `You 🔥'd ${artists.top}` : `Steering away from ${artists.top}`],
    [styles.score, styles.score > 0 ? `Leans into ${styles.top}` : `Outside your usual ${styles.top}`],
    [briefMatch, "Matches the brief's genres"],
    [popularity, popularity > 0 ? "Right popularity for this gig" : "Off the gig's popularity target"],
    [confidence, "Solid BPM/key"],
  ];
  const [, reason] = parts.reduce((best, part) => (Math.abs(part[0]) > Math.abs(best[0]) ? part : best), [0, "Fits the brief"]);
  const score = artists.score + styles.score + briefMatch + popularity + confidence;
  return { score: Math.round(score * 1000) / 1000, reason: track.is_wildcard ? `Wildcard · ${reason}` : reason };
}

/** Tracks best first with their scores (stable on ties). */
export function rankTracks<T extends RankableTrack>(tracks: readonly T[], ctx: RankContext): (T & { rank_score: number; rank_reason: string })[] {
  return tracks
    .map((track, index) => {
      const { score, reason } = scoreTrack(track, ctx);
      return { track: { ...track, rank_score: score, rank_reason: reason }, index };
    })
    .sort((a, b) => b.track.rank_score - a.track.rank_score || a.index - b.index)
    .map(({ track }) => track);
}

const ANGLE_LEAN: Record<string, number> = { edits: 1, underground: -1, era: 0, refill: 0 };

/** Research candidates in the order to verify them: wanted first, then the best fits. */
export function orderCandidates(candidates: readonly Candidate[], ctx: RankContext): Candidate[] {
  const lean = (ctx.popularity - 50) / 50;
  const placeInAngle = new Map<string, number>();
  return candidates
    .map((candidate, index) => {
      const angle = candidate.angles[0] ?? "era";
      const place = placeInAngle.get(angle) ?? 0;
      placeInAngle.set(angle, place + 1);
      const signals = artistScore(candidate.artist, ctx).score + styleScore(candidate.genre ? [candidate.genre] : [], ctx, candidate.wildcard).score;
      const score = (candidate.wanted ? 100 : 0) + ANGLE_LEAN[angle] * lean + signals - place * 0.04 + (candidate.angles.length - 1) * 0.3;
      return { candidate, score, index };
    })
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ candidate }) => candidate);
}
