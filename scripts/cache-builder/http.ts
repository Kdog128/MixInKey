/**
 * Paced JSON GETs for the builder's sources: each source gets a requests-per-
 * second cap (`CACHE_BUILDER_RATE_<SOURCE>`), 429/503 backoff honouring
 * `Retry-After`, and a call counter for the round log.
 */
import { fetchWithBackoff, sleep } from "@/lib/recs/limiter";

export type Source = "reccobeats" | "deezer" | "musicbrainz" | "acousticbrainz" | "lastfm" | "spotify" | "getsongbpm" | "soundnet";

const DEFAULT_RATES: Record<Source, number> = {
  reccobeats: 4,
  deezer: 8,
  musicbrainz: 1,
  acousticbrainz: 1,
  lastfm: 4,
  spotify: 1,
  getsongbpm: 2,
  soundnet: 2,
};

export const MUSICBRAINZ_USER_AGENT =
  process.env.MUSICBRAINZ_USER_AGENT ?? "MixInKey-cache-builder/1.0 (https://mixinkey.vercel.app)";

export const calls: Partial<Record<Source, number>> = {};

function rate(source: Source): number {
  const value = Number(process.env[`CACHE_BUILDER_RATE_${source.toUpperCase()}`]);
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_RATES[source];
}

const nextSlot = new Map<Source, number>();

/** Wait for this source's next free slot. */
export async function pace(source: Source): Promise<void> {
  const now = Date.now();
  const at = Math.max(now, nextSlot.get(source) ?? 0);
  nextSlot.set(source, at + 1000 / rate(source));
  if (at > now) await sleep(at - now);
}

/** Paced request; the response, or null after retries, timeouts and network errors. */
export async function request(source: Source, url: string, init: RequestInit = {}): Promise<Response | null> {
  try {
    // A fresh timeout per attempt: one shared signal would expire during a long Retry-After wait.
    const res = await fetchWithBackoff(url, init, {
      retries: 3,
      baseDelayMs: 1000,
      maxDelayMs: 30_000,
      // Every attempt, retries included, waits for its slot and is counted.
      fetcher: async (input, attempt) => {
        await pace(source);
        calls[source] = (calls[source] ?? 0) + 1;
        return fetch(input, { ...attempt, signal: AbortSignal.timeout(15_000) });
      },
    });
    return res.ok ? res : null;
  } catch {
    return null;
  }
}

/** Paced JSON GET; null on any failure. Deezer's in-body quota error waits 5 s and retries once. */
export async function getJson<T>(source: Source, url: string, init: RequestInit = {}): Promise<T | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await request(source, url, init);
    if (!res) return null;
    const data = (await res.json().catch(() => null)) as (T & { error?: { code?: number } }) | null;
    if (source === "deezer" && data?.error) {
      // 800 "no data" is an answer (not on Deezer); 4 is the quota, worth one wait; anything else failed.
      if (data.error.code === 800) return data;
      if (data.error.code !== 4) return null;
      await sleep(5000);
      continue;
    }
    return data;
  }
  return null;
}
