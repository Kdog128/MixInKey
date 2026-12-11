/**
 * Research candidates: the JSON schema Perplexity fills for each search, the
 * Zod parser that reads its answer, and dedupe across the three searches.
 * Pure; server-side in practice.
 *
 * A candidate is what the web says about a track before MixInKey checks it:
 * artist, title, mix/version, label, year, BPM and key as a source page
 * states them, the pages, one line on why it fits, a rough energy (1–10)
 * and whether it's a wildcard. `readings` keeps one web BPM/key reading per
 * search that found it, so confidence can count agreeing pages.
 *
 * Dedupe key: primary artist + title + version, folded (accents, case,
 * punctuation, "feat." credits), with generic versions (Original, Extended,
 * Radio Edit, Club Mix, Main Mix, Album Version) treated as the same record.
 * Duplicates merge: sources and readings are combined, the first non-empty
 * field wins, and the track keeps every angle that found it.
 *
 * Sources are trimmed (4 per search, 6 merged) but a SoundCloud or Hypeddit
 * page always survives the trim, normalized to https (`lib/track-links.ts`):
 * those become the track's link-out icons.
 *
 * Key exports: `RESEARCH_ANGLES`, `ResearchAngle`, `Candidate`,
 * `CANDIDATES_JSON_SCHEMA`, `parseCandidates`, `candidateKey`,
 * `dedupeCandidates`.
 */
import { z } from "zod";
import { parseMusicalKeyString } from "@/lib/camelot";
import { foldText } from "@/lib/dig/text";
import { keepLinkOuts, linkOut } from "@/lib/track-links";

/** The three searches of a dig. A bench refill's fallback search is the fourth angle, `refill`. */
export const RESEARCH_ANGLES = ["edits", "underground", "era"] as const;
export type ResearchAngle = (typeof RESEARCH_ANGLES)[number] | "refill";

export interface WebSource {
  label: string;
  url: string;
}

export interface WebReading {
  angle: ResearchAngle;
  /** The page label the reading came from, e.g. "Beatport". */
  label: string;
  bpm: number | null;
  /** Camelot label. */
  camelot: string | null;
}

export interface Candidate {
  artist: string;
  title: string;
  mix: string | null;
  label: string | null;
  year: number | null;
  genre: string | null;
  /** 1–10, the research's estimate (providers' energy wins later). */
  energy: number | null;
  why: string;
  wildcard: boolean;
  sources: WebSource[];
  readings: WebReading[];
  angles: ResearchAngle[];
  /** From the brief's "tracks I already want". */
  wanted?: boolean;
  /** Known Spotify id (wanted tracks picked in search). */
  spotify_id?: string | null;
}

/** JSON schema for `response_format` (Perplexity structured output). */
export const CANDIDATES_JSON_SCHEMA = {
  type: "object",
  properties: {
    tracks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          artist: { type: "string", description: "Main artist credit, as on Beatport or Spotify" },
          title: { type: "string", description: "Track title without the version" },
          mix: { type: "string", description: "Version, e.g. 'Extended Mix', 'A-Trak Remix', 'House Edit'" },
          label: { type: "string", description: "Record label" },
          year: { type: "integer", description: "Release year of this version" },
          bpm: { type: "number", description: "BPM exactly as a cited page states it" },
          key: { type: "string", description: "Key as a cited page states it, Camelot (8A) or musical (A minor)" },
          genre: { type: "string" },
          energy: { type: "integer", description: "Energy 1 (warm-up) to 10 (peak)" },
          why_it_fits: { type: "string", description: "One line on why it fits this brief" },
          wildcard: { type: "boolean", description: "Deliberately outside the DJ's usual taste, still fits the brief" },
          sources: {
            type: "array",
            items: {
              type: "object",
              properties: { label: { type: "string" }, url: { type: "string" } },
              required: ["label", "url"],
            },
          },
        },
        required: ["artist", "title", "why_it_fits", "wildcard"],
      },
    },
    notes: { type: "string", description: "Short research notes for the DJ" },
  },
  required: ["tracks"],
} as const;

const text = (max: number) =>
  z
    .string()
    .transform((value) => value.trim().slice(0, max))
    .nullish()
    .catch(null);

const candidateSchema = z.object({
  artist: z.string().trim().min(1).max(200),
  title: z.string().trim().min(1).max(200),
  mix: text(120),
  label: text(120),
  year: z.number().int().min(1950).max(2100).nullish().catch(null),
  bpm: z.number().min(40).max(250).nullish().catch(null),
  key: text(30),
  genre: text(60),
  energy: z.number().min(1).max(10).nullish().catch(null),
  why_it_fits: text(300),
  wildcard: z.boolean().nullish().catch(false),
  sources: z
    .array(z.object({ label: z.string().trim().min(1).max(60), url: z.url({ protocol: /^https?$/ }) }).nullable().catch(null))
    .nullish()
    .catch(null),
});

const responseSchema = z.object({
  tracks: z.array(z.unknown()),
  notes: text(1000),
});

/** Version credits that mean "the record itself" for a DJ pool. */
const GENERIC_MIX = /^(original|extended|radio|club|main|album|single)( (mix|edit|version))?$|^(mix|edit|version)$/;

/** Splits "Title (Extended Mix)" / "Title - A-Trak Remix" into title and version. */
function splitVersion(title: string): { title: string; mix: string | null } {
  const paren = /^(.*?)\s*[([]([^)\]]*(?:mix|edit|remix|dub|version|bootleg|rework|vip)[^)\]]*)[)\]]\s*$/i.exec(title);
  if (paren) return { title: paren[1].trim(), mix: paren[2].trim() };
  const dash = /^(.*?)\s+-\s+(.*(?:mix|edit|remix|dub|version|bootleg|rework|vip).*)$/i.exec(title);
  if (dash) return { title: dash[1].trim(), mix: dash[2].trim() };
  return { title: title.trim(), mix: null };
}

const stripFeat = (value: string) => value.replace(/\s*[([]?\b(feat\.?|ft\.?|featuring)\s[^)\]]*[)\]]?/gi, "").trim();

/** Dedupe key: primary artist | title | version (generic versions fold to ""). */
export function candidateKey(candidate: Pick<Candidate, "artist" | "title" | "mix">): string {
  const artist = foldText(stripFeat(candidate.artist).split(/,|\s+(?:x|vs\.?)\s+/i)[0] ?? "");
  const mix = foldText(candidate.mix ?? "");
  return `${artist}|${foldText(stripFeat(candidate.title))}|${GENERIC_MIX.test(mix) ? "" : mix}`;
}

function hostLabel(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    const name = host.split(".").slice(-2, -1)[0] ?? host;
    return name.charAt(0).toUpperCase() + name.slice(1);
  } catch {
    return "Web";
  }
}

/**
 * The candidates in one search's structured answer (invalid items dropped),
 * plus its research notes. Throws when the answer isn't `{ tracks: [...] }`.
 */
export function parseCandidates(data: unknown, angle: ResearchAngle): { candidates: Candidate[]; notes: string | null } {
  const response = responseSchema.parse(data);
  const candidates: Candidate[] = [];
  for (const item of response.tracks) {
    const parsed = candidateSchema.safeParse(item);
    if (!parsed.success) continue;
    const raw = parsed.data;
    const split = raw.mix ? { title: raw.title, mix: raw.mix } : splitVersion(raw.title);
    const sources = keepLinkOuts(
      (raw.sources ?? []).filter((s): s is WebSource => s != null),
      4
    ).map((s) => ({ label: s.label, url: linkOut(s.url)?.url ?? s.url }));
    const camelot = raw.key ? (parseMusicalKeyString(raw.key)?.label ?? null) : null;
    const readingLabel = sources[0] ? sources[0].label || hostLabel(sources[0].url) : "Web research";
    candidates.push({
      artist: raw.artist,
      title: split.title,
      mix: split.mix,
      label: raw.label ?? null,
      year: raw.year ?? null,
      genre: raw.genre ?? null,
      energy: raw.energy != null ? Math.round(raw.energy) : null,
      why: raw.why_it_fits ?? "",
      wildcard: raw.wildcard === true,
      sources,
      readings: raw.bpm != null || camelot ? [{ angle, label: readingLabel, bpm: raw.bpm ?? null, camelot }] : [],
      angles: [angle],
    });
  }
  return { candidates, notes: response.notes ?? null };
}

function merge(into: Candidate, from: Candidate): Candidate {
  const urls = new Set(into.sources.map((s) => s.url));
  return {
    ...into,
    mix: into.mix ?? from.mix,
    label: into.label ?? from.label,
    year: into.year ?? from.year,
    genre: into.genre ?? from.genre,
    energy: into.energy ?? from.energy,
    why: into.why || from.why,
    wildcard: into.wildcard || from.wildcard,
    sources: keepLinkOuts([...into.sources, ...from.sources.filter((s) => !urls.has(s.url))], 6),
    readings: [...into.readings, ...from.readings],
    angles: [...new Set([...into.angles, ...from.angles])],
    wanted: into.wanted || from.wanted,
    spotify_id: into.spotify_id ?? from.spotify_id,
  };
}

/**
 * One list from several searches' lists, taken round-robin (first of each
 * list, then second of each…) so no angle crowds out the others, with
 * duplicates merged into their first occurrence.
 */
export function dedupeCandidates(lists: Candidate[][]): Candidate[] {
  const byKey = new Map<string, Candidate>();
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let i = 0; i < longest; i++) {
    for (const list of lists) {
      const candidate = list[i];
      if (!candidate) continue;
      const key = candidateKey(candidate);
      const existing = byKey.get(key);
      byKey.set(key, existing ? merge(existing, candidate) : candidate);
    }
  }
  return [...byKey.values()];
}
