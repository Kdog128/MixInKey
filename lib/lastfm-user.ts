/**
 * Last.fm listening history for personalization: `user.getTopArtists` for a
 * username the DJ enters in Settings, plus Last.fm genres (artist tags, via
 * `fetchLastFmArtistGenres` in `lib/lastfm.ts`) for the top few artists.
 * Server only; the taste profile turns the result into listening signals
 * (`listeningSignals` in `lib/dig/taste.ts`, route `/api/taste/listening`).
 *
 * Never throws: the result is `{ ok: true, username, period, artists }` or
 * `{ ok: false, error, message }` with `error` one of `no_key` (no
 * `LASTFM_API_KEY`, or Last.fm rejected it), `not_found` (no such user —
 * Last.fm error 6) or `failed` (network, rate limit, private profile …).
 * Messages are ready to show.
 *
 * Periods (`7day` … `overall`) are `LASTFM_PERIODS` in `lib/dig/taste.ts`
 * (client-safe). 429s back off and cool Last.fm down (`providerFetch`,
 * `lib/http/backoff.ts`; Last.fm's error 29 in a 200 counts too), and while
 * it cools down the genre lookups are skipped. Key exports: `parseTopArtists`, `fetchLastfmTopArtists`,
 * `LastfmTopArtist`, `LastfmTopArtistsResult`.
 */
import type { LastfmPeriod } from "@/lib/dig/taste";
import { coolDown, providerAvailable, providerFetch } from "@/lib/http/backoff";
import { errorText } from "@/lib/http/redact";
import { fetchLastFmArtistGenres } from "@/lib/lastfm";

const API_BASE = "https://ws.audioscrobbler.com/2.0/";
const REQUEST_TIMEOUT_MS = 8000;
const TOP_LIMIT = 12;
const GENRE_ARTISTS = 8;

export interface LastfmTopArtist {
  name: string;
  playcount: number;
  rank: number;
  /** Last.fm tags for the first `GENRE_ARTISTS`; empty for the rest. */
  genres: string[];
}

export type LastfmTopArtistsResult =
  | { ok: true; username: string; period: LastfmPeriod; artists: LastfmTopArtist[] }
  | { ok: false; error: "no_key" | "not_found" | "failed"; message: string };

const list = <T>(value: T | T[] | undefined): T[] => (value == null ? [] : Array.isArray(value) ? value : [value]);
const int = (value: unknown) => {
  const n = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(n) ? n : 0;
};

/** `user.getTopArtists` JSON → the user (as Last.fm spells it) and the artists by rank; tolerant of one-or-many and string numbers. */
export function parseTopArtists(json: unknown): { user: string | null; artists: Omit<LastfmTopArtist, "genres">[] } {
  const top = (json as { topartists?: { artist?: unknown; "@attr"?: { user?: unknown } } } | null)?.topartists;
  const artists = list(top?.artist as Record<string, unknown> | Record<string, unknown>[] | undefined)
    .flatMap((item, i) => {
      const name = typeof item?.name === "string" ? item.name.trim() : "";
      if (!name) return [];
      const rank = int((item["@attr"] as { rank?: unknown } | undefined)?.rank) || i + 1;
      return [{ name, playcount: int(item.playcount), rank }];
    })
    .sort((a, b) => a.rank - b.rank);
  const user = top?.["@attr"]?.user;
  return { user: typeof user === "string" && user ? user : null, artists };
}

function failure(code: number | null, status: number, username: string): LastfmTopArtistsResult & { ok: false } {
  if (code === 6) return { ok: false, error: "not_found", message: `There’s no Last.fm user called “${username}”.` };
  if (code === 10 || code === 26) return { ok: false, error: "no_key", message: "Last.fm turned down this server’s API key." };
  if (code === 17) return { ok: false, error: "failed", message: `${username}’s Last.fm listening is private.` };
  if (code === 29 || status === 429) return { ok: false, error: "failed", message: "Last.fm is rate-limiting requests. Try again in a minute." };
  return { ok: false, error: "failed", message: `Last.fm didn’t answer (${code ? `error ${code}` : status}). Try again later.` };
}

/** The user's top artists for `period` (at most 12), the first 8 with Last.fm genres. */
export async function fetchLastfmTopArtists(username: string, period: LastfmPeriod): Promise<LastfmTopArtistsResult> {
  const apiKey = process.env.LASTFM_API_KEY?.trim();
  if (!apiKey) return { ok: false, error: "no_key", message: "Last.fm isn’t set up on this server yet (no API key), so usernames can’t be looked up." };

  const query = new URLSearchParams({ method: "user.gettopartists", user: username, period, limit: String(TOP_LIMIT), api_key: apiKey, format: "json" });
  let json: unknown;
  let status: number;
  try {
    const res = await providerFetch("lastfm", `${API_BASE}?${query}`, { headers: { Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    status = res.status;
    json = await res.json().catch(() => null);
  } catch (err) {
    console.warn("[lastfm] user.gettopartists failed:", errorText(err));
    return { ok: false, error: "failed", message: "Couldn’t reach Last.fm. Try again later." };
  }
  const code = (json as { error?: unknown } | null)?.error;
  if (code === 29 && status < 400) coolDown("lastfm", 30_000);
  if (typeof code === "number" || status >= 400 || !json) {
    console.warn("[lastfm] user.gettopartists error:", { status, code });
    return failure(typeof code === "number" ? code : null, status, username);
  }

  const { user, artists } = parseTopArtists(json);
  const top = artists.slice(0, TOP_LIMIT);
  const genres = await Promise.all(top.slice(0, GENRE_ARTISTS).map((a) => (providerAvailable("lastfm") ? fetchLastFmArtistGenres(a.name).catch(() => []) : [])));
  return { ok: true, username: user ?? username, period, artists: top.map((a, i) => ({ ...a, genres: genres[i] ?? [] })) };
}
