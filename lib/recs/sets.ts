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
 * - `songKeys` gives the lookup keys a set is stored under (`set-store.ts`);
 *   `songIndex` files ranking entries under all of them, so one song credited
 *   two ways is one neighbour. `isUnknownTrack` spots "ID" rows, which keep
 *   their slot in a set but are never picks.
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

/** An "ID" row: an unreleased or unknown track. It holds its slot in the set but is never a pick. */
export const isUnknownTrack = (t: SetTrack) => /^id$/i.test(t.title.trim()) || /^id$/i.test(t.artist.trim());

/**
 * Entries keyed by song: a track finds its entry under any of its `songKeys`
 * (one collaboration credited in two artist orders is one entry), and the
 * entry is then filed under all of them. When a track's keys reach entries
 * that were apart ("A", then "B", then "A & B"), `merge` folds them into one,
 * so no evidence is lost.
 */
export function songIndex<T extends object>(merge: (into: T, from: T) => void) {
  const byKey = new Map<string, T>();
  return {
    /** The entry for a song with these keys (from `create` when new); every key, and every alias of a merged entry, leads to it. */
    entry(keys: string[], create: () => T): T {
      const found = [...new Set(keys.map((k) => byKey.get(k)).filter((e): e is T => e !== undefined))];
      const entry = found[0] ?? create();
      for (const other of found.slice(1)) {
        merge(entry, other);
        for (const [k, e] of byKey) if (e === other) byKey.set(k, entry);
      }
      for (const k of keys) byKey.set(k, entry);
      return entry;
    },
    values: () => [...new Set(byKey.values())],
  };
}

/** Per set, alongside `sets`: its weight, and whether the track came right after and/or right before a seed there (both can hold). */
type Ranked = SetNeighbour & { weights: number[]; adjacent: Array<{ after: boolean; before: boolean }> };

/** `from`'s sets in `into` (a set both saw keeps its stronger weight), with the totals recounted. */
function mergeNeighbours(into: Ranked, from: Ranked): void {
  from.sets.forEach((s, i) => {
    const at = into.sets.findIndex((t) => t.url === s.url);
    if (at < 0) {
      into.sets.push(s);
      into.weights.push(from.weights[i]);
      into.adjacent.push(from.adjacent[i]);
    } else if (from.weights[i] > into.weights[at]) {
      into.sets[at] = s;
      into.weights[at] = from.weights[i];
      into.adjacent[at] = from.adjacent[i];
    }
  });
  into.score = into.weights.reduce((sum, w) => sum + w, 0);
  into.after = into.adjacent.filter((a) => a.after).length;
  into.before = into.adjacent.filter((a) => a.before).length;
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
  const index = songIndex<Ranked>(mergeNeighbours);

  for (const set of [...new Map(sets.map((s) => [s.url, s])).values()]) {
    const anchors = set.tracks.flatMap((t, i) => (isSeed(t) ? [i] : []));
    if (anchors.length === 0) continue;
    const weight = setWeight(set, now);

    set.tracks.forEach((track, i) => {
      if (anchors.includes(i) || isUnknownTrack(track)) return;
      const keys = songKeys(track.title, track.artist);
      if (keys.length === 0) return;
      const entry = index.entry(keys, () => ({ ...track, score: 0, strength: 0, after: 0, before: 0, sets: [], weights: [], adjacent: [] }));
      // A set counts once per song, at its first appearance.
      if (entry.sets.some((s) => s.url === set.url)) return;
      const after = anchors.includes(i - 1);
      const before = anchors.includes(i + 1);
      const distance = Math.min(...anchors.map((a) => Math.abs(a - i)));
      const points = after ? AFTER : before ? BEFORE : distance <= 5 ? NEAR : FAR;

      entry.score += points * weight;
      if (after) entry.after++;
      if (before) entry.before++;
      entry.sets.push({ title: set.title, url: set.url, dj: set.dj, date: set.date, relation: after ? "after" : before ? "before" : "same" });
      entry.weights.push(points * weight);
      entry.adjacent.push({ after, before });
    });
  }

  return index
    .values()
    .map(({ weights, adjacent: _adjacent, ...n }) => ({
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

/** One "Artist - Title" line (an "ID - ID" row too, so the tracks around it keep their places), or null for headers and chatter. */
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
  if (!artist || !title || title.length > 160) return null;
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
    html.match(new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${property}["'][^>]*content=(["'])((?:(?!\\1)[\\s\\S])*)\\1`, "i")) ??
    html.match(new RegExp(`<meta[^>]+content=(["'])((?:(?!\\1)[\\s\\S])*)\\1[^>]*(?:property|name|itemprop)=["']${property}["']`, "i"));
  return match ? decodeEntities(match[2]).trim() : null;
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
    tracks = [...html.matchAll(/itemprop=["']name["'][^>]*content=(["'])((?:(?!\1)[\s\S])+)\1/gi)]
      .map((m) => parseTracklistLine(decodeEntities(m[2])))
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
