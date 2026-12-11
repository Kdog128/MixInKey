/**
 * Festival Match scoring: each act on a lineup against the DJ — must-see,
 * maybe or skip, with plain-English reasons and a confidence. Pure; client
 * and server (the route runs it).
 *
 * An artist's score adds three parts:
 * 1. **Direct** — what the DJ's own data says about them
 *    (`artistAffinities`, `affinity.ts`: listening, 🔥/🧊, played sets,
 *    crowd taps, ratings, never/always lists, favorites), within ±6.
 * 2. **Similar** — Last.fm `artist.getSimilar`: each similar artist the DJ
 *    has an affinity for adds `match × affinity × 0.35`; positives add up to
 *    +1.5 (+1 when the DJ's data already speaks about the artist itself —
 *    first-hand evidence beats resemblance), negatives down to −1.
 * 3. **Sound** — the artist's Last.fm tags (first 6, catch-alls like
 *    "electronic" left out) against the taste profile's style weights
 *    (`tasteWeights`: quiz answers, learned styles, listening genres):
 *    0.75 × the sum, within −1.5 … +2. Counts only when the profile has
 *    style weights.
 *
 * An act's score is its best artist's (a b2b with one loved artist is worth
 * seeing); an "&" billing is scored as a whole and as each side, each with
 * its own affinity and Last.fm facts, and the best counts ("Kayla Strand &
 * Friends" → Kayla Strand).
 *
 * Tiers: **must-see** at ≥ `MUST_SEE_AT` (2.5: a top-8 listening artist, or
 * two good signals); **skip** at ≤ `SKIP_AT` (−1),
 * or when nothing ties the artist to the DJ (no direct or similar evidence)
 * and their known sound scores ≤ 0; **maybe** otherwise — including every
 * artist with no evidence at all, flagged `unknown` with low confidence
 * (we'd rather not tell a DJ to skip someone we know nothing about). Each
 * artist gets their own tier (`soloTier`) and an act takes its best artist's,
 * so one partner's clashing sound never makes an unknown partner a skip.
 *
 * Confidence counts evidence: 1 per kind of direct signal, 0.5 per similar
 * artist that moved the score (at most 1), 0.5 for a known sound; **high**
 * at ≥ 2.5, **medium** at ≥ 1, else **low**.
 *
 * Order: must-see and maybe by score (then evidence), skip lowest first;
 * ties keep billing order.
 *
 * Key exports: `matchLineup`, `festivalMatch`, `matchBasis`, `ActMatch`,
 * `FestivalMatch`, `MatchBasis`, `ArtistFacts`, `Tier`, `Confidence`,
 * `Reason`, `TIERS`, `TIER_COPY`, `MUST_SEE_AT`, `SKIP_AT`.
 */
import { foldText } from "@/lib/dig/text";
import { isQuizComplete, LISTENING_SOURCES, QUIZ_IDS, tasteWeights } from "@/lib/dig/taste";
import { artistAffinities, type Affinity, type FestivalTaste } from "@/lib/festival/affinity";
import { ampersandSides, type LineupAct } from "@/lib/festival/lineup";

export type Tier = "must_see" | "maybe" | "skip";
export type Confidence = "high" | "medium" | "low";

export const TIERS: readonly Tier[] = ["must_see", "maybe", "skip"];
export const TIER_COPY: Record<Tier, { label: string; empty: string }> = {
  must_see: { label: "Must-see", empty: "Nobody on this lineup is a sure thing for you yet." },
  maybe: { label: "Maybe", empty: "No maybes: every act is either for you or not." },
  skip: { label: "Skip", empty: "Nothing to skip: nobody here clashes with your taste." },
};

export const MUST_SEE_AT = 2.5;
export const SKIP_AT = -1;
const SIMILAR_WEIGHT = 0.35;
const SIMILAR_MAX = 1.5;
const SIMILAR_MAX_KNOWN = 1;
const SIMILAR_MIN = -1;
const SOUND_WEIGHT = 0.75;
const SOUND_MAX = 2;
const SOUND_MIN = -1.5;
const SOUND_TAGS = 6;
const CATCH_ALL = new Set(["electronic", "electronica", "dance", "edm", "seen live", "dj", "producer", "club"]);

/** What Last.fm says about an artist; absent from the map = not looked up. */
export interface ArtistFacts {
  genres: string[];
  similar: { name: string; match?: number }[];
}

export interface Reason {
  text: string;
  tone: "plus" | "minus" | "info";
}

export interface ActMatch extends LineupAct {
  tier: Tier;
  score: number;
  confidence: Confidence;
  /** Evidence points behind the confidence. */
  evidence: number;
  /** Nothing ties the act to the DJ, and nothing is known about their sound. */
  unknown: boolean;
  reasons: Reason[];
  /** Up to three Last.fm tags. */
  genres: string[];
}

export type FestivalMatch = Record<Tier, ActMatch[]>;

export interface MatchOptions {
  /** Whether Last.fm was asked at all (no key → every act's facts are missing). */
  lastfm: boolean;
}

interface ArtistScore {
  name: string;
  score: number;
  evidence: number;
  personal: boolean;
  soundKnown: boolean;
  sound: number;
  reasons: Reason[];
  genres: string[];
}

const round = (n: number) => Math.round(n * 10) / 10;

/** One artist's tier on their own: by score, or a skip when nothing ties them to the DJ and their known sound doesn't fit. */
const soloTier = (a: ArtistScore): Tier =>
  round(a.score) >= MUST_SEE_AT ? "must_see" : round(a.score) <= SKIP_AT || (!a.personal && a.soundKnown && a.sound <= 0) ? "skip" : "maybe";
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const tone = (points: number): Reason["tone"] => (points > 0 ? "plus" : points < 0 ? "minus" : "info");

const hasFacts = (fact: ArtistFacts | undefined): fact is ArtistFacts => !!fact && (fact.genres.length > 0 || fact.similar.length > 0);

/**
 * An artist's score. An "&" billing ("Kayla Strand & Friends") is scored as
 * the whole billing and as each side, each with its own affinity and its own
 * Last.fm facts, and the best of them counts — never one side's affinity with
 * another side's sound. Nothing known about any of them → the whole billing's
 * "no data" answer.
 */
function scoreArtist(artist: string, affinities: Map<string, Affinity>, styles: Map<string, number>, facts: Map<string, ArtistFacts>, options: MatchOptions): ArtistScore {
  const key = foldText(artist);
  const candidates = [
    { key, prefix: "" },
    ...ampersandSides(artist)
      .filter((side) => foldText(side) !== key)
      .map((side) => ({ key: foldText(side), prefix: `${side}: ` })),
  ];
  const known = candidates.filter((c) => affinities.has(c.key) || hasFacts(facts.get(c.key)));
  if (known.length === 0) return scoreOne(artist, key, "", affinities, styles, facts, options);
  // Stable sort: on a tie the whole billing (first) wins.
  return known.map((c) => scoreOne(artist, c.key, c.prefix, affinities, styles, facts, options)).sort((a, b) => b.score - a.score)[0];
}

/** One candidate (the whole billing or one side), with its own affinity and facts; reasons about it carry `prefix`. */
function scoreOne(
  artist: string,
  key: string,
  prefix: string,
  affinities: Map<string, Affinity>,
  styles: Map<string, number>,
  facts: Map<string, ArtistFacts>,
  options: MatchOptions
): ArtistScore {
  const direct = affinities.get(key);
  const fact = facts.get(key);

  const reasons: Reason[] = (direct?.signals ?? []).map((s) => ({ text: prefix + s.text, tone: tone(s.points) }));
  let evidence = new Set(direct?.signals.map((s) => s.kind)).size;

  // Similar artists the DJ knows.
  const similar = (fact?.similar ?? [])
    .map((s) => ({ affinity: affinities.get(foldText(s.name)), match: s.match ?? 0.5, key: foldText(s.name) }))
    .filter((s): s is { affinity: Affinity; match: number; key: string } => !!s.affinity && s.affinity.score !== 0 && s.key !== key)
    .map((s) => ({ ...s, points: clamp(s.match, 0, 1) * s.affinity.score * SIMILAR_WEIGHT }))
    .filter((s) => Math.abs(s.points) >= 0.05)
    .sort((a, b) => Math.abs(b.points) - Math.abs(a.points));
  const up = similar.filter((s) => s.points > 0);
  const down = similar.filter((s) => s.points < 0);
  const similarPoints = Math.min(direct ? SIMILAR_MAX_KNOWN : SIMILAR_MAX, up.reduce((sum, s) => sum + s.points, 0)) + Math.max(SIMILAR_MIN, down.reduce((sum, s) => sum + s.points, 0));
  const like = (list: typeof similar) => list.map((s) => `${s.affinity.name} (${s.affinity.signals[0]?.short ?? "in your taste"})`);
  if (up.length) reasons.push({ text: `${prefix}Similar to ${like(up.slice(0, 2)).join(" and ")}`, tone: "plus" });
  if (down.length) reasons.push({ text: `${prefix}Similar to ${like(down.slice(0, 1)).join("")}`, tone: "minus" });
  evidence += Math.min(1, 0.5 * similar.filter((s) => Math.abs(s.points) >= 0.2).length);

  // Their sound against the taste profile.
  const spelled = new Map((fact?.genres ?? []).map((genre) => [foldText(genre), genre.trim()] as const).reverse());
  const tags = [...spelled.keys()].reverse().filter((tag) => tag && !CATCH_ALL.has(tag)).slice(0, SOUND_TAGS);
  const genres = tags.slice(0, 3).map((tag) => spelled.get(tag)!);
  const named = (list: string[]) => list.slice(0, 3).map((tag) => spelled.get(tag)).join(", ");
  const soundKnown = tags.length > 0 && styles.size > 0;
  let sound = 0;
  if (soundKnown) {
    const weighted = tags.map((tag) => ({ tag, weight: styles.get(tag) ?? 0 }));
    sound = clamp(SOUND_WEIGHT * weighted.reduce((sum, t) => sum + t.weight, 0), SOUND_MIN, SOUND_MAX);
    const fits = weighted.filter((t) => t.weight > 0).sort((a, b) => b.weight - a.weight).map((t) => t.tag);
    const clashes = weighted.filter((t) => t.weight < 0).sort((a, b) => a.weight - b.weight).map((t) => t.tag);
    if (sound > 0) reasons.push({ text: `${prefix}Their sound fits your taste: ${named(fits)}`, tone: "plus" });
    else if (sound < 0) reasons.push({ text: `${prefix}Their sound is outside your lanes: ${named(clashes)}`, tone: "minus" });
    evidence += 0.5;
  }

  const personal = !!direct || up.length + down.length > 0;
  // A neutral sound only matters when nothing else ties the artist to the DJ (it's then why they're a skip).
  if (soundKnown && sound === 0 && !personal) reasons.push({ text: `${prefix}Their sound (${named(tags)}) isn't in your taste profile`, tone: "info" });
  if (!personal && !soundKnown) {
    if (tags.length > 0) reasons.push({ text: `Last.fm tags them ${named(tags)}. Take the taste quiz to match on sound.`, tone: "info" });
    else if (!options.lastfm) reasons.push({ text: "No data on them yet: they're not in your history or lists.", tone: "info" });
    else if (!fact) reasons.push({ text: "No data on them yet: they're not in your history, and this lineup was too long to look them all up on Last.fm.", tone: "info" });
    else reasons.push({ text: "No data on them yet: they're not in your history, and Last.fm doesn't know them.", tone: "info" });
  }

  return {
    name: artist,
    score: (direct?.score ?? 0) + similarPoints + sound,
    evidence,
    personal,
    soundKnown,
    sound,
    reasons,
    genres,
  };
}

function confidenceOf(evidence: number): Confidence {
  return evidence >= 2.5 ? "high" : evidence >= 1 ? "medium" : "low";
}

/** Scores every act; `affinities` from `artistAffinities`, `styles` from `tasteWeights(…).styles`. */
export function matchLineup(
  acts: readonly LineupAct[],
  affinities: Map<string, Affinity>,
  styles: Map<string, number>,
  facts: Map<string, ArtistFacts>,
  options: MatchOptions
): FestivalMatch {
  const scored = acts.map((act, index) => {
    const artists = act.artists.map((artist) => scoreArtist(artist, affinities, styles, facts, options));
    const ranked = [...artists].sort((a, b) => b.score - a.score);
    const best = ranked[0];
    const solo = artists.length === 1;
    const reasons = solo
      ? best.reasons
      : [best, ...artists.filter((a) => a !== best)].flatMap((a, i) => (i === 0 ? a.reasons.slice(0, 3) : a.reasons.slice(0, 1)).map((r) => ({ ...r, text: `${a.name}: ${r.text}` })));
    const evidence = round(Math.max(...artists.map((a) => a.evidence)));
    const score = round(best.score);
    // An act is worth what its best artist is on their own: one partner's clashing sound doesn't make an unknown partner a skip.
    const tier = TIERS.find((t) => artists.some((a) => soloTier(a) === t))!;
    const match: ActMatch = {
      ...act,
      tier,
      score,
      confidence: confidenceOf(evidence),
      evidence,
      unknown: evidence === 0,
      reasons: reasons.slice(0, 5),
      genres: [...new Set(artists.flatMap((a) => a.genres))].slice(0, 3),
    };
    return { match, index };
  });
  const order: Record<Tier, (a: (typeof scored)[number], b: (typeof scored)[number]) => number> = {
    must_see: (a, b) => b.match.score - a.match.score || b.match.evidence - a.match.evidence || a.index - b.index,
    maybe: (a, b) => b.match.score - a.match.score || b.match.evidence - a.match.evidence || a.index - b.index,
    skip: (a, b) => a.match.score - b.match.score || b.match.evidence - a.match.evidence || a.index - b.index,
  };
  return Object.fromEntries(TIERS.map((tier) => [tier, scored.filter((s) => s.match.tier === tier).sort(order[tier]).map((s) => s.match)])) as FestivalMatch;
}

/** What the match could read about the DJ, for the page's "Matched against …" line. */
export interface MatchBasis {
  /** Quiz questions answered (of 10). */
  quiz: number;
  /** Listening sources' labels ("Spotify top artists · last 6 months"). */
  listening: string[];
  /** Artists with 🔥/🧊 scores. */
  reactions: number;
  /** Played sets read. */
  sets: number;
  /** Tracks on the never/always lists. */
  lists: number;
  favorites: number;
  /** Nothing to sound-match with: the quiz isn't done and no listening is connected. */
  thin: boolean;
}

export function matchBasis(taste: FestivalTaste): MatchBasis {
  const listening = LISTENING_SOURCES.flatMap((source) => (taste.learned.listening[source] ? [taste.learned.listening[source]!.label] : []));
  return {
    quiz: QUIZ_IDS.filter((id) => taste.answers[id]).length,
    listening,
    reactions: Object.keys(taste.learned.artists).length,
    sets: taste.sets.filter((set) => set.log.played.length > 0).length,
    lists: taste.lists.never.length + taste.lists.always.length,
    favorites: taste.favorites.length,
    thin: !isQuizComplete(taste.answers) && listening.length === 0,
  };
}

/** The whole match from the DJ's data and Last.fm's facts. */
export function festivalMatch(acts: readonly LineupAct[], taste: FestivalTaste, facts: Map<string, ArtistFacts>, options: MatchOptions) {
  const { styles } = tasteWeights(taste.answers, taste.learned);
  return { match: matchLineup(acts, artistAffinities(taste), styles, facts, options), basis: matchBasis(taste) };
}
