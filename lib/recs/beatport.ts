/**
 * Beatport charts and canonical releases.
 *
 * - `rankChartNeighbours`: tracks that share a Beatport chart (DJ-curated or
 *   genre) with the seed, named in the reason ("On Mara Vey's April chart").
 * - `releaseFor` / `beatportKey`: a pick's canonical Beatport release —
 *   correct mix name, label, BPM and key — replacing bad titles such as
 *   radio-stream uploads, with a Beatport link for the buy list.
 */
import { parseMusicalKeyString, type CamelotKey } from "@/lib/camelot";
import { sameSong, songIndex, songKeys, type SetTrack } from "@/lib/recs/sets";

export interface BeatportRelease {
  url: string;
  title: string;
  /** "Extended Mix", "Hot Since 82 Remix"… */
  mix: string | null;
  artists: string[];
  label: string | null;
  bpm: number | null;
  /** As Beatport writes it ("A Minor", "G♯ min") or Camelot. */
  key: string | null;
  release_date: string | null;
}

export interface BeatportChart {
  url: string;
  name: string;
  /** The DJ who made it; null for Beatport's own genre charts. */
  curator: string | null;
  genre: string | null;
  date: string | null;
  tracks: Array<SetTrack & { mix?: string | null }>;
}

export interface ChartNeighbour extends SetTrack {
  score: number;
  strength: number;
  charts: Array<Pick<BeatportChart, "name" | "url" | "curator" | "date">>;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "Mara Vey's April chart", or "the Tech House Top 100 chart". */
export function chartLabel(chart: Pick<BeatportChart, "name" | "curator" | "date">): string {
  const month = chart.date ? MONTHS[Number.parseInt(chart.date.slice(5, 7), 10) - 1] : null;
  if (chart.curator && month) return `${chart.curator}'s ${month} chart`;
  if (chart.curator) return `${chart.curator}'s chart “${chart.name}”`;
  return /chart/i.test(chart.name) ? `the ${chart.name}` : `the ${chart.name} chart`;
}

const DJ_CHART = 1;
const GENRE_CHART = 0.6;

export function rankChartNeighbours(charts: BeatportChart[], seeds: SetTrack[]): ChartNeighbour[] {
  const index = songIndex<ChartNeighbour>((into, from) => {
    for (const chart of from.charts) if (!into.charts.some((c) => c.url === chart.url)) into.charts.push(chart);
    into.score = into.charts.reduce((sum, c) => sum + (c.curator ? DJ_CHART : GENRE_CHART), 0);
  });
  for (const chart of [...new Map(charts.map((c) => [c.url, c])).values()]) {
    if (!chart.tracks.some((t) => seeds.some((s) => sameSong(s, t)))) continue;
    const weight = chart.curator ? DJ_CHART : GENRE_CHART;
    for (const track of chart.tracks) {
      if (seeds.some((s) => sameSong(s, track))) continue;
      const keys = songKeys(track.title, track.artist);
      if (keys.length === 0) continue;
      const entry = index.entry(keys, () => ({ title: track.title, artist: track.artist, score: 0, strength: 0, charts: [] }));
      // An original and its remix on one chart are one appearance.
      if (entry.charts.some((c) => c.url === chart.url)) continue;
      entry.score += weight;
      entry.charts.push({ name: chart.name, url: chart.url, curator: chart.curator, date: chart.date });
    }
  }
  return index
    .values()
    .map((n) => ({
      ...n,
      strength: 1 - Math.exp(-n.score),
      charts: n.charts.sort((a, b) => Number(Boolean(b.curator)) - Number(Boolean(a.curator))),
    }))
    .sort((a, b) => b.score - a.score);
}

/** "On Mara Vey's April chart with it" (+ how many more). */
export function chartReason(n: Pick<ChartNeighbour, "charts">): string {
  const more = n.charts.length - 1;
  return `On ${chartLabel(n.charts[0])} with it${more > 0 ? ` and ${more} more chart${more === 1 ? "" : "s"}` : ""}`;
}

/** Beatport's key notation ("G♯ min", "Bb Major", "8A") → Camelot. */
export function beatportKey(key: string | null): CamelotKey | null {
  if (!key) return null;
  return parseMusicalKeyString(key.replace(/♯/g, "#").replace(/♭/g, "b").replace(/\bmin\b/i, "minor").replace(/\bmaj\b/i, "major"));
}

/** The release in `releases` that is the same song as `track`, if any. */
export function releaseFor(track: SetTrack, releases: BeatportRelease[]): BeatportRelease | null {
  return releases.find((r) => sameSong(track, { title: r.title, artist: r.artists.join(", ") })) ?? null;
}

export const releaseTitle = (r: BeatportRelease) => (r.mix ? `${r.title} (${r.mix})` : r.title);
