/**
 * 429 backoff and a cooldown circuit for every outbound provider call we own.
 * Server only.
 *
 * `providerFetch(provider, input, init, options)` is `fetch` with three
 * additions:
 * - **Retry on 429** (and 503, or whatever `retryOn` says): waits for
 *   `Retry-After` (seconds or an HTTP date) when the provider sends one, else
 *   a bounded exponential backoff with jitter (`baseMs` × 2^n, half fixed and
 *   half random), then tries again — at most `attempts` calls, never waiting
 *   longer than `maxWaitMs` at once or `budgetMs` in total, so a route stays
 *   inside its own timeout. A `Retry-After` longer than either bound isn't
 *   waited out: the call gives up at once.
 * - **A cooldown circuit per provider:** when a provider still answers 429
 *   (MusicBrainz: or 503, its throttling answer) after the retries (or asks for a longer wait than we'll make), it cools
 *   down for its `Retry-After` (else `cooldownMs`), and every call to it in
 *   that time is answered locally with a synthetic 429 (`Retry-After` = the
 *   time left, `x-mixinkey-circuit: open`) without touching the network — so
 *   each caller's existing "provider failed" branch runs and we stop
 *   hammering a provider that asked us to back off. A call waiting to retry
 *   checks it again before each attempt, so it stops too when another call
 *   opened the circuit meanwhile. The circuit closes by itself when the
 *   cooldown ends.
 * - **A timeout per attempt** (`timeoutMs`), combined with the caller's own
 *   `init.signal` (which spans every attempt).
 *
 * `PROVIDER_BACKOFF` holds each provider's bounds; the names match the mock
 * providers (`MOCK_FAIL=<name>:429` exercises them; `lib/mock/fetch.ts` adds
 * a `Retry-After` to forced 429s). `providerAvailable` / `coolDown` let call
 * sites that can't see the HTTP status (Last.fm through `lib/lastfm.ts`)
 * share the circuit. `backoffClock` is the clock and RNG, swappable in tests.
 *
 * Used by every provider client (`lib/reccobeats.ts`, `lib/getsongbpm.ts`,
 * `lib/soundnet.ts`, `lib/musicbrainz.ts`, `lib/deezer.ts`,
 * `lib/lastfm-user.ts`, `lib/spotify-*.ts`, `lib/track-metadata.ts`,
 * `lib/dig/verify.ts`, `lib/dig/perplexity.ts`) and the Spotify/Deezer routes.
 *
 * Key exports: `providerFetch`, `PROVIDER_BACKOFF`, `ProviderName`,
 * `BackoffOptions`, `retryAfterMs`, `backoffDelay`, `providerAvailable`,
 * `cooldownLeft`, `coolDown`, `resetCooldowns`, `isCircuitResponse`,
 * `backoffClock`, `CIRCUIT_HEADER`.
 */

import { retryAfterMs } from "@/lib/http/retry-after";

export { retryAfterMs };

export type ProviderName =
  | "spotify"
  | "spotify-accounts"
  | "itunes"
  | "reccobeats"
  | "getsongbpm"
  | "soundnet"
  | "musicbrainz"
  | "lastfm"
  | "deezer"
  | "perplexity";

export interface BackoffOptions {
  /** Calls in total, the first included (default 3). */
  attempts?: number;
  /** First backoff without a `Retry-After`, doubled per retry (default 400 ms). */
  baseMs?: number;
  /** Longest single wait (default 2 s). */
  maxWaitMs?: number;
  /** Most waiting across all retries (default 3 s). */
  budgetMs?: number;
  /** Cooldown after a final 429 that came without `Retry-After` (default 30 s). */
  cooldownMs?: number;
  /** Which answers are retried (default 429 and 503). `attempt` counts from 0. */
  retryOn?: (status: number, attempt: number) => boolean;
  /** Which final answers open the circuit (default 429). */
  coolOn?: (status: number) => boolean;
  /** Abort each attempt after this long (default: only the caller's `init.signal`). */
  timeoutMs?: number;
}

const DEFAULTS: Required<Omit<BackoffOptions, "timeoutMs">> = {
  attempts: 3,
  baseMs: 400,
  maxWaitMs: 2000,
  budgetMs: 3000,
  cooldownMs: 30_000,
  retryOn: (status) => status === 429 || status === 503,
  coolOn: (status) => status === 429,
};

/**
 * Each provider's bounds, sized to the callers' budgets: the features route
 * answers within 11 s and races ReccoBeats, GetSongBPM and SoundNet, so
 * those retry once within 1.5 s; MusicBrainz is the last resort with an
 * 800 ms timeout and its own 1.1 s spacing (and answers 503 when it's
 * throttling), so it doesn't retry and cools down instead; Spotify's
 * `Retry-After` is often tens of seconds, which the circuit absorbs (the
 * search route falls back to iTunes at once); Perplexity keeps its old
 * two retries of up to 8 s within a 50 s research call, 5xx once.
 */
export const PROVIDER_BACKOFF: Record<ProviderName, BackoffOptions> = {
  spotify: { attempts: 3, maxWaitMs: 2000, budgetMs: 3000 },
  "spotify-accounts": { attempts: 2, maxWaitMs: 2000, budgetMs: 2000 },
  itunes: { attempts: 2, maxWaitMs: 1500, budgetMs: 1500 },
  reccobeats: { attempts: 2, maxWaitMs: 1500, budgetMs: 1500 },
  getsongbpm: { attempts: 2, maxWaitMs: 1500, budgetMs: 1500 },
  soundnet: { attempts: 2, maxWaitMs: 1500, budgetMs: 1500 },
  musicbrainz: { attempts: 1, cooldownMs: 10_000, coolOn: (status) => status === 429 || status === 503 },
  lastfm: { attempts: 3, maxWaitMs: 2000, budgetMs: 3000 },
  deezer: { attempts: 3, maxWaitMs: 1500, budgetMs: 2500 },
  perplexity: {
    attempts: 3,
    baseMs: 1000,
    maxWaitMs: 8000,
    budgetMs: 16_000,
    cooldownMs: 60_000,
    retryOn: (status, attempt) => status === 429 || (status >= 500 && attempt < 1),
  },
};

export const CIRCUIT_HEADER = "x-mixinkey-circuit";

export interface BackoffClock {
  now(): number;
  sleep(ms: number, signal?: AbortSignal | null): Promise<void>;
  /** 0 ≤ n < 1. */
  random(): number;
}

function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal!.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** The clock and RNG the backoff uses; tests replace its methods. */
export const backoffClock: BackoffClock = { now: () => Date.now(), sleep, random: Math.random };

/** Wait before retry `attempt` (0 = the first retry) without a `Retry-After`: half of baseMs×2^n fixed, half random. */
export function backoffDelay(attempt: number, baseMs: number, random = backoffClock.random()): number {
  const exp = baseMs * 2 ** attempt;
  return Math.round(exp / 2 + (exp / 2) * random);
}

const cooldowns = new Map<ProviderName, number>();

/** How long `provider` is still cooling down, in ms (0 = available). */
export function cooldownLeft(provider: ProviderName, now = backoffClock.now()): number {
  const until = cooldowns.get(provider);
  if (until == null) return 0;
  if (until <= now) {
    cooldowns.delete(provider);
    return 0;
  }
  return until - now;
}

export const providerAvailable = (provider: ProviderName, now = backoffClock.now()) => cooldownLeft(provider, now) === 0;

/** Opens `provider`'s circuit for `ms` (keeps a longer one already open). */
export function coolDown(provider: ProviderName, ms: number, now = backoffClock.now()): void {
  const until = now + Math.max(0, ms);
  if ((cooldowns.get(provider) ?? 0) < until) cooldowns.set(provider, until);
}

/** Closes every circuit (tests). */
export function resetCooldowns(): void {
  cooldowns.clear();
}

/** Whether a response came from an open circuit rather than the provider. */
export const isCircuitResponse = (res: Response) => res.headers.get(CIRCUIT_HEADER) === "open";

function circuitResponse(provider: ProviderName, leftMs: number): Response {
  return new Response(JSON.stringify({ error: `${provider} is cooling down after a 429` }), {
    status: 429,
    statusText: "Too Many Requests",
    headers: { "content-type": "application/json", "retry-after": String(Math.max(1, Math.ceil(leftMs / 1000))), [CIRCUIT_HEADER]: "open" },
  });
}

const warned = new Map<ProviderName, number>();

function logCooldown(provider: ProviderName, ms: number, now: number) {
  // One line per cooldown, not one per skipped call.
  if ((warned.get(provider) ?? 0) > now) return;
  warned.set(provider, now + ms);
  console.warn(`[backoff] ${provider} answered 429; cooling down for ${Math.ceil(ms / 1000)} s`);
}

/**
 * `fetch` with 429 retries and `provider`'s cooldown circuit (see the module
 * doc). Network errors and aborts propagate like `fetch`'s; the last answer
 * is returned whatever its status.
 */
export async function providerFetch(
  provider: ProviderName,
  input: string | URL,
  init: RequestInit = {},
  options: BackoffOptions = {}
): Promise<Response> {
  const { attempts, baseMs, maxWaitMs, budgetMs, cooldownMs, retryOn, coolOn, timeoutMs } = { ...DEFAULTS, ...PROVIDER_BACKOFF[provider], ...options };
  let waited = 0;
  for (let attempt = 0; ; attempt++) {
    // Before every request: another call may have opened the circuit while this one waited to retry.
    const left = cooldownLeft(provider);
    if (left > 0) return circuitResponse(provider, left);
    const signal = timeoutMs ? (init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs)) : init.signal;
    const res = await fetch(input, { ...init, signal });
    if (!retryOn(res.status, attempt) && !coolOn(res.status)) return res;

    const now = backoffClock.now();
    const asked = retryAfterMs(res.headers.get("retry-after"), now);
    const wait = asked ?? backoffDelay(attempt, baseMs);
    const last = !retryOn(res.status, attempt) || attempt + 1 >= attempts || wait > maxWaitMs || waited + wait > budgetMs;
    if (last) {
      if (coolOn(res.status)) {
        const ms = asked ?? cooldownMs;
        coolDown(provider, ms, now);
        logCooldown(provider, ms, now);
      }
      return res;
    }
    await res.body?.cancel().catch(() => undefined);
    await backoffClock.sleep(wait, init.signal);
    waited += wait;
  }
}
