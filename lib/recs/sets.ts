/**
 * DJ-set co-occurrence — "played next to it in real sets", the strongest
 * What's Next signal.
 *
 * - `rankSetCooccurrence` scores tracks played around the seed in public
 *   tracklists: right after it counts most, right before it next, anywhere
 *   else in the set a little; each set is weighted by how recent and how
 *   notable it is.
 * - `parseTracklistText` / `extractTracklist` turn a pasted tracklist or a
 *   1001Tracklists / YouTube / SoundCloud / MixesDB page into an ordered list.
 * - `songKeys` gives the lookup keys a set is stored under (`set-store.ts`).
 */
import { cleanTitle, foldText, straightenQuotes } from "@/lib/recs/normalize";

export interface SetTrack {
  title: string;
  artist: string;
}

export interface DjSet {
  /** Source tracklist; every card from this set links back to it. */
  url: string;
  title: string;
  dj: string | null;
  /** When the set was played or published (YYYY-MM-DD). */
  date: string | null;
  /** 1 = flagship event, festival, radio show or label showcase; 0.3 = unknown upload. */
  notability: number;
  origin: "research" | "pasted";
  /** In play order. */
  tracks: SetTrack[];
}

export interface SetNeighbour extends SetTrack {
  score: number;
  /** 0–1, for blending with other signals. */
  strength: number;
  /** Sets where it was played directly after / before the seed. */
  after: number;
  before: number;
  /** Sets it shares with the seed, strongest first, with where it sat relative to the seed. */
  sets: Array<Pick<DjSet, "title" | "url" | "dj" | "date"> & { relation: "after" | "before" | "same" }>;
}

const ARTIST_SPLIT = /\s*(?:,|&|\+|\band\b|\bx\b|\bvs\.?|\bfeat\.?|\bft\.?|\bfeaturing\b|\bwith\b|\bw\/)\s*/i;

/** Lookup keys for a song: each title part (mashups split on " / ") × each credited artist. */
export function songKeys(title: string, artist: string): string[] {
  const titles = straightenQuotes(title)
    .split(/\s+\/\s+/)
    .map((part) => foldText(cleanTitle(part, { dropRemix: true })))
    .filter(Boolean);
  const artists = straightenQuotes(artist)
    .split(ARTIST_SPLIT)
    .map(foldText)
    .filter((a) => a && a !== "id");
  return [...new Set(titles.flatMap((t) => artists.map((a) => `${t}::${a}`)))];
}

export function sameSong(a: SetTrack, b: SetTrack): boolean {
  const keys = new Set(songKeys(a.title, a.artist));
  return songKeys(b.title, b.artist).some((key) => keys.has(key));
}

const DAY_MS = 86_400_000;
const AFTER = 3;
const BEFORE = 1.5;
const NEAR = 0.6;
const FAR = 0.25;

function setWeight(set: DjSet, now: number): number {
  const played = set.date ? Date.parse(set.date) : Number.NaN;
  const recency = Number.isFinite(played) ? Math.max(0.3, Math.exp(-Math.max(0, now - played) / DAY_MS / 540)) : 0.5;
  return recency * (0.5 + 0.5 * Math.min(1, Math.max(0, set.notability))) * (set.origin === "pasted" ? 0.9 : 1);
}

export function rankSetCooccurrence(sets: DjSet[], seeds: SetTrack[], now = Date.now()): SetNeighbour[] {
  const isSeed = (t: SetTrack) => seeds.some((s) => sameSong(s, t));
  const byKey = new Map<string, SetNeighbour & { weights: number[] }>();

  for (const set of [...new Map(sets.map((s) => [s.url, s])).values()]) {
    const anchors = set.tracks.flatMap((t, i) => (isSeed(t) ? [i] : []));
    if (anchors.length === 0) continue;
    const weight = setWeight(set, now);
    const seen = new Set<string>();

    set.tracks.forEach((track, i) => {
      if (anchors.includes(i) || /^id$/i.test(track.title.trim())) return;
      const key = songKeys(track.title, track.artist)[0];
      if (!key || seen.has(key)) return;
      seen.add(key);
      const after = anchors.includes(i - 1);
      const before = anchors.includes(i + 1);
      const distance = Math.min(...anchors.map((a) => Math.abs(a - i)));
      const points = after ? AFTER : before ? BEFORE : distance <= 5 ? NEAR : FAR;

      const entry = byKey.get(key) ?? { ...track, score: 0, strength: 0, after: 0, before: 0, sets: [], weights: [] };
      entry.score += points * weight;
      if (after) entry.after++;
      if (before) entry.before++;
      entry.sets.push({ title: set.title, url: set.url, dj: set.dj, date: set.date, relation: after ? "after" : before ? "before" : "same" });
      entry.weights.push(points * weight);
      byKey.set(key, entry);
    });
  }

  return [...byKey.values()]
    .map(({ weights, ...n }) => ({
      ...n,
      strength: 1 - Math.exp(-n.score / 3),
      sets: n.sets.map((s, i) => ({ s, w: weights[i] })).sort((a, b) => b.w - a.w).map(({ s }) => s),
    }))
    .sort((a, b) => b.score - a.score);
}

/** "Played right after it in 4 sets, including Defected Ibiza 2026" — naming a set where that happened. */
export function setReason(n: SetNeighbour): string {
  const relation = n.after ? "after" : n.before ? "before" : "same";
  const best = (n.sets.find((s) => s.relation === relation) ?? n.sets[0])?.title ?? "a set";
  if (!n.after && !n.before) {
    return n.sets.length === 1 ? `Played in the same set, ${best}` : `Played in ${n.sets.length} sets with it, including ${best}`;
  }
  const [count, verb] = n.after ? [n.after, "Played right after it"] : [n.before, "Played right before it"];
  return count === 1 ? `${verb} in ${best}` : `${verb} in ${count} sets, including ${best}`;
}

// ─── Parsing pasted tracklists and tracklist pages ───────────────────────────

const LINE_PREFIX = /^\s*(?:\[?\(?\d{1,2}(?::\d{2}){1,2}\)?\]?|\d{1,3}\s*[.)\]:-]|#\d{1,3}|[-•*▶►]+)\s*/;
const SEPARATOR = /\s+[-–—]\s+/;

/** One "Artist - Title" line, or null for headers, IDs and chatter. */
export function parseTracklistLine(raw: string): SetTrack | null {
  let line = straightenQuotes(raw).replace(/\s+/g, " ").trim();
  for (let previous = ""; previous !== line; ) {
    previous = line;
    line = line.replace(LINE_PREFIX, "").trim();
  }
  line = line.replace(/^w\/\s*/i, "").replace(/\s*\[[^\]]*\]\s*$/, "").trim();
  const parts = line.split(SEPARATOR);
  if (parts.length < 2) return null;
  const artist = parts[0].trim();
  const title = parts.slice(1).join(" - ").trim();
  if (!artist || !title || /^id$/i.test(title) || /^id$/i.test(artist) || title.length > 160) return null;
  return { artist, title };
}

export function parseTracklistText(text: string): SetTrack[] {
  return text.split(/\r?\n/).flatMap((line) => {
    const track = parseTracklistLine(line);
    return track ? [track] : [];
  });
}

/** Hosts we'll fetch a pasted tracklist URL from (public pages only). Anything else: paste the text. */
export const TRACKLIST_HOSTS = ["1001tracklists.com", "youtube.com", "youtu.be", "soundcloud.com", "mixesdb.com"];

export function isTracklistHost(url: URL): boolean {
  const host = url.hostname.replace(/^(www|m)\./, "");
  return (url.protocol === "https:" || url.protocol === "http:") && TRACKLIST_HOSTS.includes(host);
}

const decodeEntities = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));

function meta(html: string, property: string): string | null {
  const match =
    html.match(new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${property}["'][^>]*content=["']([^"']*)["']`, "i")) ??
    html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name|itemprop)=["']${property}["']`, "i"));
  return match ? decodeEntities(match[1]).trim() : null;
}

/** First JSON string value for `key` in embedded page data, unescaped. */
function jsonString(html: string, key: string): string | null {
  const match = html.match(new RegExp(`"${key}":"((?:[^"\\\\]|\\\\.)*)"`));
  if (!match) return null;
  try {
    return JSON.parse(`"${match[1]}"`) as string;
  } catch {
    return null;
  }
}

const dateIn = (text: string | null) => text?.match(/(?<!\d)(20\d{2}-\d{2}-\d{2})(?!\d)/)?.[1] ?? null;

/** Tracklist, title and date from a tracklist page's HTML. */
export function extractTracklist(url: URL, html: string): Omit<DjSet, "notability" | "origin"> {
  const host = url.hostname.replace(/^(www|m)\./, "");
  const title = meta(html, "og:title") ?? html.match(/<title>([^<]*)<\/title>/i)?.[1]?.trim() ?? url.toString();
  let tracks: SetTrack[] = [];
  let date: string | null = null;

  if (host === "1001tracklists.com") {
    // Each track row carries <meta itemprop="name" content="Artist - Title">.
    tracks = [...html.matchAll(/itemprop=["']name["'][^>]*content=["']([^"']+)["']/gi)]
      .map((m) => parseTracklistLine(decodeEntities(m[1])))
      .filter((t): t is SetTrack => t != null);
    date = dateIn(title) ?? dateIn(html.match(/datePublished["']?\s*[:=]\s*["']([^"']+)/)?.[1] ?? null);
  } else if (host === "youtube.com" || host === "youtu.be") {
    tracks = parseTracklistText(jsonString(html, "shortDescription") ?? meta(html, "og:description") ?? "");
    date = dateIn(jsonString(html, "publishDate") ?? meta(html, "datePublished"));
  } else if (host === "soundcloud.com") {
    const descriptions = [...html.matchAll(/"description":"((?:[^"\\]|\\.)*)"/g)].map((m) => {
      try {
        return JSON.parse(`"${m[1]}"`) as string;
      } catch {
        return "";
      }
    });
    tracks = parseTracklistText(descriptions.sort((a, b) => b.length - a.length)[0] ?? meta(html, "og:description") ?? "");
    date = dateIn(jsonString(html, "display_date") ?? jsonString(html, "created_at"));
  } else {
    const body = decodeEntities(html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, "").replace(/<br\s*\/?>|<\/(p|li|div|tr)>/gi, "\n").replace(/<[^>]+>/g, ""));
    tracks = parseTracklistText(body);
    date = dateIn(title);
  }

  return { url: url.toString(), title: decodeEntities(title).replace(/\s*\|\s*1001Tracklists\s*$/i, ""), dj: null, date, tracks };
}
