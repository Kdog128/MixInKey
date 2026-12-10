/**
 * Web research behind the "Played in sets" and "Beatport chart" sources.
 *
 * Each lookup is one short Claude run (`ai/research.ts`) limited to a few
 * public sites, a couple of searches and a few page reads, counted against
 * `RECS_RESEARCH_DAILY_CAP`, and cached: DJ-set searches for 14 days (7 when
 * nothing was found), Beatport charts for 14 days, releases for 30. Callers
 * run these in the background (`after()`), so a slow lookup never holds a
 * response; results show up from the next request on.
 */
import { z } from "zod";
import { aiConfig, createClaudeClient } from "@/lib/recs/ai/config";
import { runResearch } from "@/lib/recs/ai/research";
import { takeDailyRun } from "@/lib/recs/ai/usage";
import type { BeatportChart, BeatportRelease } from "@/lib/recs/beatport";
import { cleanTitle, foldText, primaryArtist, trackKey } from "@/lib/recs/normalize";
import { cachedResearch, peekResearch } from "@/lib/recs/scan-cache";
import { saveSets } from "@/lib/recs/set-store";
import { songKeys, type DjSet, type SetTrack } from "@/lib/recs/sets";

const DAY_MS = 86_400_000;
const SET_SITES = ["1001tracklists.com", "mixesdb.com", "youtube.com", "soundcloud.com"];
const BEATPORT = ["beatport.com"];

const track = z.object({ title: z.string().min(1).max(200), artist: z.string().min(1).max(200) });
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().describe("YYYY-MM-DD, or null if unknown");

const setsReport = z.object({
  sets: z
    .array(
      z.object({
        url: z.string().url().describe("The tracklist page you read"),
        title: z.string().min(1).max(200).describe('Set or event name, e.g. "Defected Ibiza 2026"'),
        dj: z.string().max(120).nullable(),
        date,
        notability: z.number().min(0).max(1),
        tracks: z.array(track).min(2).max(13).describe("The track itself and up to 6 tracks either side, in play order"),
      })
    )
    .max(5),
});

const release = z.object({
  url: z.string().url(),
  title: z.string().min(1).max(200).describe("Track title without the mix name"),
  mix: z.string().max(120).nullable().describe('"Extended Mix", "Original Mix", "X Remix"…'),
  artists: z.array(z.string().min(1).max(120)).min(1).max(8),
  label: z.string().max(120).nullable(),
  bpm: z.number().positive().max(300).nullable(),
  key: z.string().max(20).nullable().describe('As Beatport shows it, e.g. "A Minor"'),
  release_date: date,
});

const chartsReport = z.object({
  release: release.nullable().describe("The track's own Beatport release, if found"),
  charts: z
    .array(
      z.object({
        url: z.string().url(),
        name: z.string().min(1).max(200),
        curator: z.string().max(120).nullable().describe("The DJ who made it; null for Beatport genre charts"),
        genre: z.string().max(80).nullable(),
        date,
        tracks: z.array(track.extend({ mix: z.string().max(120).nullable().optional() })).min(2).max(20),
      })
    )
    .max(4),
});

const releasesReport = z.object({
  releases: z.array(release.extend({ query: track })).max(6),
});

/** One paid lookup, if research is on, a provider is configured and today's cap allows it. */
async function research<T extends z.ZodType>(spec: Parameters<typeof runResearch<T>>[2]) {
  const config = aiConfig();
  const client = createClaudeClient(config);
  if (!config.researchEnabled || !client) return null;
  if (!(await takeDailyRun("research", config.researchDailyCap, { paid: true }))) {
    console.warn("[recs/research] Daily research cap reached, or no shared usage counter on this deployment");
    return null;
  }
  const result = await runResearch(client, config, spec);
  console.log("[recs/research] Done:", { tool: spec.reportDescription.slice(0, 30), tokens: result.tokens, error: result.error });
  return result.report;
}

const setKey = (title: string, artist: string) => `sets:v1:${songKeys(title, artist)[0] ?? trackKey(title, artist)}`;

/** True once the song's DJ-set search has run within its cache window. */
export async function setsResearched(title: string, artist: string): Promise<boolean> {
  return (await peekResearch<number>(setKey(title, artist))) != null;
}

/** Find public tracklists containing the song and store them. Returns how many were found. */
export async function researchDjSets(title: string, artist: string): Promise<number | null> {
  return cachedResearch("set_research", setKey(title, artist), { ttlMs: 14 * DAY_MS, emptyTtlMs: 7 * DAY_MS }, async () => {
    const report = await research({
      system:
        "You find public DJ set tracklists that include a given track. Use web_search to find tracklist pages (1001Tracklists, MixesDB, or set uploads on YouTube or SoundCloud with the tracklist in the description) and web_fetch to read at most 3 of them. Report only sets whose tracklist you read and that contain the track; never guess or fill in tracks. Rate notability from 0 to 1: 1 for flagship events, festivals, radio shows and label showcases, 0.6 for club nights, 0.3 for unknown uploads.",
      prompt: `Track: "${title}" by ${artist}. Find up to 5 DJ sets that played it, newest first, then call report.`,
      schema: setsReport,
      reportDescription: "Report the DJ sets you found that contain the track.",
      allowedDomains: SET_SITES,
      maxSearches: 2,
      maxFetches: 3,
    });
    if (!report) return null;
    const sets: DjSet[] = report.sets.map((s) => ({ ...s, origin: "research" as const }));
    await saveSets(sets);
    return sets.length;
  });
}

const chartsKey = (title: string, artist: string) => `beatport:charts:v1:${trackKey(title, artist)}`;
/**
 * A track's recording (`trackKey` with the remix credit kept), so each mix of a song has its own
 * release. For a title without a remix credit it equals `trackKey`, so earlier `v1` rows still hit.
 */
const recordingKey = (t: SetTrack) => `${foldText(cleanTitle(t.title))}::${foldText(primaryArtist(t.artist))}`;
const releaseKey = (t: SetTrack) => `beatport:release:v1:${recordingKey(t)}`;

export interface BeatportFindings {
  release: BeatportRelease | null;
  charts: BeatportChart[];
}

/** Cached Beatport charts for a song, or null if it hasn't been researched. */
export const cachedBeatportCharts = (title: string, artist: string) => peekResearch<BeatportFindings>(chartsKey(title, artist));

/** Beatport charts (DJ and genre) that include the song, plus its own release. */
export async function researchBeatportCharts(title: string, artist: string): Promise<BeatportFindings | null> {
  return cachedResearch("beatport_charts", chartsKey(title, artist), { ttlMs: 14 * DAY_MS, emptyTtlMs: 7 * DAY_MS }, async () => {
    const report = await research({
      system:
        "You look things up on Beatport. Use web_search (beatport.com only) to find Beatport charts that include the given track — DJ-curated charts and genre charts — and web_fetch to read at most 3 chart pages. Report each chart's name, curator (the DJ, or null for Beatport's genre charts), genre, date, URL and tracks, plus the track's own Beatport release (URL, title, mix name, artists, label, BPM, key, release date) if you find it. Report only what the pages say.",
      prompt: `Track: "${title}" by ${artist}. Find Beatport charts with it and its release, then call report.`,
      schema: chartsReport,
      reportDescription: "Report the Beatport charts containing the track and its release.",
      allowedDomains: BEATPORT,
      maxSearches: 2,
      maxFetches: 3,
    });
    return report ? { release: report.release, charts: report.charts } : null;
  });
}

/** Cached canonical releases for tracks, keyed by `trackKey`. */
export async function cachedBeatportReleases(tracks: SetTrack[]): Promise<Map<string, BeatportRelease>> {
  const found = await Promise.all(tracks.map((t) => peekResearch<BeatportRelease | false>(releaseKey(t))));
  return new Map(tracks.flatMap((t, i) => (found[i] ? [[trackKey(t.title, t.artist), found[i] as BeatportRelease]] : [])));
}

/** Look up the canonical Beatport release of each track (one run for all) and cache each. */
export async function researchBeatportReleases(tracks: SetTrack[]): Promise<void> {
  const missing = (await Promise.all(tracks.map(async (t) => ((await peekResearch(releaseKey(t))) == null ? [t] : [])))).flat();
  if (missing.length === 0) return;
  const report = await research({
    system:
      "You confirm tracks' canonical releases on Beatport. For each track, use web_search (beatport.com only) and web_fetch to find its Beatport track page, then report the exact title, mix name, artists, label, BPM, key and release date from that page. Prefer the original release over compilations and DJ-mix edits. Leave out tracks you can't find.",
    prompt: `Tracks:\n${missing.slice(0, 6).map((t) => `- "${t.title}" by ${primaryArtist(t.artist)}`).join("\n")}\nThen call report.`,
    schema: releasesReport,
    reportDescription: "Report the Beatport release found for each track, with the query it answers.",
    allowedDomains: BEATPORT,
    maxSearches: Math.min(6, missing.length + 1),
    maxFetches: Math.min(6, missing.length + 1),
  });
  if (!report) return;
  await Promise.all(
    missing.slice(0, 6).map((t) => {
      const hit = report.releases.find((r) => recordingKey(r.query) === recordingKey(t));
      const { query: _query, ...found } = hit ?? { query: t };
      // Cache misses too (as false) so we don't search again for a month.
      return cachedResearch("beatport_release", releaseKey(t), { ttlMs: 30 * DAY_MS }, async () => (hit ? found : false));
    })
  );
}
