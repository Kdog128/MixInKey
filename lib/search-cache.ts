/**
 * The search boxes' memory of answers, per browser tab (Phase 8: "Spotify
 * search debounce of ~800 ms plus an in-memory search cache, to stop 429s").
 *
 * The search box asks the server only `SEARCH_DEBOUNCE_MS` after the last
 * keystroke, but stays responsive: a query it has already answered shows its
 * results at once with no request (`exact`), and while a new query waits for
 * its debounce, the answer to the longest earlier query it extends is shown
 * filtered to the tracks matching every typed word (`preview` — "low t" →
 * "low tid" narrows instantly). Entries live 5 minutes, at most 60 queries.
 * The server keeps its own cache (`lib/spotify-search.ts`).
 *
 * Used by `components/track-search.tsx` and `components/guest/guest-search.tsx`.
 * Key exports: `SearchMemory`, `searchMemory`, `SEARCH_DEBOUNCE_MS`,
 * `normalizeQuery`, `matchesQuery`.
 */
import { TtlCache } from "@/lib/lru-cache";

export const SEARCH_DEBOUNCE_MS = 800;
const TTL_MS = 5 * 60_000;
const MAX_QUERIES = 60;

interface Searchable {
  name: string;
  artist: string;
  album?: string | null;
}

const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Case, accents and spacing don't make a different query. */
export const normalizeQuery = (query: string) => fold(query).trim().replace(/\s+/g, " ");

/** Whether every word of `query` appears in the track's title, artist or album. */
export function matchesQuery(track: Searchable, query: string): boolean {
  const haystack = fold(`${track.name} ${track.artist} ${track.album ?? ""}`);
  return normalizeQuery(query)
    .split(" ")
    .every((word) => haystack.includes(word));
}

export class SearchMemory<T extends Searchable> {
  private readonly cache: TtlCache<string, T[]>;

  constructor(now: () => number = Date.now) {
    this.cache = new TtlCache(MAX_QUERIES, TTL_MS, now);
  }

  remember(query: string, tracks: T[]): void {
    this.cache.set(normalizeQuery(query), tracks);
  }

  /** The remembered answer to exactly this query. */
  exact(query: string): T[] | undefined {
    return this.cache.get(normalizeQuery(query));
  }

  /** The longest remembered query `query` extends, its tracks narrowed to `query`; undefined when nothing fits. */
  preview(query: string): T[] | undefined {
    const wanted = normalizeQuery(query);
    let best: [string, T[]] | undefined;
    for (const entry of this.cache.live()) {
      const [key] = entry;
      if (key.length < wanted.length && wanted.startsWith(key) && (!best || key.length > best[0].length)) best = entry;
    }
    const narrowed = best?.[1].filter((track) => matchesQuery(track, wanted));
    return narrowed?.length ? narrowed : undefined;
  }
}

/** One memory per tab, shared by every search box. */
export const searchMemory = new SearchMemory<Searchable & { id: string }>();
