/**
 * The research prompts: three searches from different angles for a dig, and
 * one small "more like these" search for a bench refill the recommendation
 * engine couldn't serve. Pure.
 *
 * Angles:
 * - `edits`: Beatport edits, remixes and bootlegs of well-known tracks that
 *   fit (mainstream originals reworked for the floor).
 * - `underground`: label cuts that fit, not chart hits.
 * - `era`: throwbacks and classics for the brief's decades, shaped by the
 *   taste profile, plus current edits of them.
 *
 * The popularity value (0 underground … 100 mainstream) shapes both the
 * wording and how many tracks each angle asks for: at 0 the underground
 * search asks for 35 of 75 and edits for 15; at 100 the other way round.
 * The prompt carries the brief, its settings, the taste profile's lines
 * (quiz answers + learned 🔥/🧊 signals), tracks the DJ wants (must
 * include), and tracks not to suggest (kept, iced, skipped).
 *
 * Every user prompt starts with `Angle: <angle>` and ends with `Return N
 * tracks`; the mock Perplexity provider reads both.
 *
 * Key exports: `buildSearches`, `buildRefillSearch`, `angleCounts`,
 * `ResearchSearch`, `ResearchInput`, `DIG_CANDIDATES`.
 */
import { DEFAULT_POPULARITY, popularityLabel, type BriefSettings } from "@/lib/dig/brief";
import { RESEARCH_ANGLES, type ResearchAngle } from "@/lib/dig/candidates";

/** Candidates a dig asks for across its three searches (pool 50 + bench + rejects). */
export const DIG_CANDIDATES = 75;
const MAX_LISTED = 40;

export interface ResearchInput {
  brief: string;
  settings: BriefSettings;
  /** `tasteFragments()` lines. */
  taste: string[];
  /** "Artist — Title" lines not to suggest again. */
  avoid: string[];
  total?: number;
}

export interface ResearchSearch {
  angle: ResearchAngle;
  label: string;
  count: number;
  system: string;
  user: string;
}

const ANGLE_LABELS: Record<ResearchAngle, string> = {
  edits: "Edits and remixes of well-known tracks",
  underground: "Underground picks that fit",
  era: "Era and throwback picks",
  refill: "More like the DJ's 🔥 tracks",
};

const ANGLE_BRIEFS: Record<ResearchAngle, string> = {
  edits:
    "Find Beatport-style edits, remixes, bootlegs and extended versions of well-known tracks (chart hits, classics, mainstream originals) that a DJ could play for this brief. Prefer club versions over radio edits.",
  underground:
    "Find underground tracks that fit the brief: strong label releases from Beatport, Traxsource and Bandcamp, not chart hits. Favour records a selector would be proud to play.",
  era: "Find throwback and era-defining tracks for this brief, shaped by the DJ's taste profile and the decades setting, plus current edits of them that work in a modern set.",
  refill: "Find more tracks in the same lane as the DJ's favourite picks below, for the same brief.",
};

const SYSTEM = [
  "You are a crate digger researching tracks for a working DJ's gig.",
  "Only suggest real, released tracks that can be found on Spotify and Beatport. Never invent tracks, artists or versions.",
  "Give BPM and key exactly as a page you cite states them (Beatport, Traxsource, Tunebat, SongBPM, Juno, Discogs). If no page states them, leave them out rather than guessing.",
  "Cite the pages you used in `sources` (label + URL).",
  "When the track has an official SoundCloud or Hypeddit page (the artist's or label's upload or free download), add it to `sources` too.",
  "Mark about one in ten picks as `wildcard`: deliberately outside the DJ's usual taste, but still right for the brief.",
  "Rate energy from 1 (warm-up) to 10 (peak).",
  "Answer with JSON only, matching the schema.",
].join(" ");

/** How many candidates each angle asks for; popularity moves weight between edits and underground. */
export function angleCounts(total: number, popularity = DEFAULT_POPULARITY): Record<(typeof RESEARCH_ANGLES)[number], number> {
  const p = Math.min(100, Math.max(0, popularity)) / 100;
  const third = total / 3;
  const swing = total * (4 / 15) * (p - 0.5);
  const edits = Math.round(third + swing);
  const underground = Math.round(third - swing);
  return { edits, underground, era: total - edits - underground };
}

function popularityLine(popularity: number): string {
  if (popularity <= 33) return `Popularity ${popularity}/100 (${popularityLabel(popularity)}): favour lesser-known artists and labels; avoid chart hits unless they are edits.`;
  if (popularity >= 67) return `Popularity ${popularity}/100 (${popularityLabel(popularity)}): favour tracks a crowd recognises; well-known originals and their edits are welcome.`;
  return `Popularity ${popularity}/100 (${popularityLabel(popularity)}): mix recognisable tracks with deeper cuts.`;
}

function settingsLines(settings: BriefSettings): string[] {
  const lines: string[] = [];
  if (settings.theme && settings.theme !== "No theme") lines.push(`Theme: ${settings.theme}`);
  if (settings.crowdType) lines.push(`Crowd: ${settings.crowdType}`);
  if (settings.ageMin != null || settings.ageMax != null) lines.push(`Ages: ${settings.ageMin ?? 18}–${settings.ageMax ?? 60}`);
  if (settings.decadeMin != null || settings.decadeMax != null) lines.push(`Decades: ${settings.decadeMin ?? 1970}s to ${settings.decadeMax ?? 2020}s`);
  if (settings.energyMin != null || settings.energyMax != null) lines.push(`Energy range: ${settings.energyMin ?? 1} to ${settings.energyMax ?? 10} out of 10`);
  if (settings.genres?.length) lines.push(`Genres/styles: ${settings.genres.join(", ")}`);
  return lines;
}

const bullets = (items: string[]) => items.slice(0, MAX_LISTED).map((item) => `- ${item}`).join("\n");

function userPrompt(angle: ResearchAngle, count: number, input: ResearchInput, extra: string[] = []): string {
  const popularity = input.settings.popularity ?? DEFAULT_POPULARITY;
  const wanted = (input.settings.wanted ?? []).map((t) => `${t.artist} — ${t.title}${t.mix ? ` (${t.mix})` : ""}`);
  const sections = [
    `Angle: ${angle} — ${ANGLE_LABELS[angle]}`,
    ANGLE_BRIEFS[angle],
    ...extra,
    `The brief, in the DJ's words:\n${input.brief.trim()}`,
    settingsLines(input.settings).join("\n"),
    popularityLine(popularity),
    input.taste.length > 0 ? `The DJ's taste profile:\n${bullets(input.taste)}` : "",
    wanted.length > 0 && angle !== "refill" ? `Tracks the DJ already wants (include them, or good edits of them):\n${bullets(wanted)}` : "",
    input.avoid.length > 0 ? `Don't suggest these again:\n${bullets(input.avoid)}` : "",
    `Return ${count} tracks.`,
  ];
  return sections.filter(Boolean).join("\n\n");
}

/** The three searches of a dig. */
export function buildSearches(input: ResearchInput): ResearchSearch[] {
  const counts = angleCounts(input.total ?? DIG_CANDIDATES, input.settings.popularity ?? DEFAULT_POPULARITY);
  return RESEARCH_ANGLES.map((angle) => ({
    angle,
    label: ANGLE_LABELS[angle],
    count: counts[angle],
    system: SYSTEM,
    user: userPrompt(angle, counts[angle], input),
  }));
}

/** One small search for the bench: more like `seeds` ("Artist — Title"), for the same brief. */
export function buildRefillSearch(input: ResearchInput & { seeds: string[]; count?: number }): ResearchSearch {
  const count = input.count ?? 12;
  const seeds = input.seeds.length > 0 ? [`The DJ's 🔥 tracks:\n${bullets(input.seeds)}`] : [];
  return { angle: "refill", label: ANGLE_LABELS.refill, count, system: SYSTEM, user: userPrompt("refill", count, input, seeds) };
}
