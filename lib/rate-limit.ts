/**
 * Rate limits for the API routes, in server memory.
 *
 * `RateLimiter` is a pure sliding-window limiter (time is passed in): each key
 * may take at most `limit` hits in any `windowMs`. `take` checks every rule
 * first and only records the hit when all of them allow it, so a refused
 * attempt doesn't use up anyone's allowance; `RateLimiter.takeAll` combines
 * limiters with different rules (a guest, a shared IP, a room) the same way.
 * Memory is bounded: past `maxKeys` the least recently used keys are dropped.
 *
 * `limitRoute(request, name)` is what a route that costs money calls first:
 * it answers a 429 (`{ error, code: "rate_limited", retry_after_ms }`, with
 * `Retry-After` in seconds) when the caller's IP — salted and hashed, never
 * kept raw — or the whole server instance is over the named policy in
 * `ROUTE_LIMITS`, else null. An optional `key` (an email address, a token)
 * gets its own bucket on top. Limits live per server instance (best effort on
 * Vercel); the durable caps (Dig research, Festival lookups, guest requests)
 * stay in the database. In mock mode only, `RATE_LIMIT_SCALE=<n>` multiplies
 * every limit so long e2e runs from one IP don't trip them.
 *
 * Used by the guest routes (`lib/requests/store.ts`), backups
 * (`lib/backup/http.ts`) and every provider-backed route.
 *
 * Key exports: `RateLimiter`, `RateRule`, `RateDecision`, `ROUTE_LIMITS`,
 * `RouteLimitName`, `limitRoute`, `tooManyRequests`, `requestIp`,
 * `resetRouteLimits`.
 */
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { isMockMode } from "@/lib/mock/env";

export interface RateRule {
  limit: number;
  windowMs: number;
}

export type RateDecision = { ok: true } | { ok: false; retryAfterMs: number };

export class RateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly span: number;

  constructor(
    private readonly rules: readonly RateRule[],
    private readonly maxKeys = 10_000
  ) {
    this.span = Math.max(...rules.map((rule) => rule.windowMs));
  }

  /** Whether one more hit on each of `keys` fits every rule; records nothing. */
  check(keys: readonly string[], now: number): RateDecision {
    let retryAfterMs = 0;
    for (const key of keys) {
      const recent = this.recent(key, now);
      for (const { limit, windowMs } of this.rules) {
        const inWindow = recent.filter((at) => at > now - windowMs);
        if (inWindow.length >= limit) retryAfterMs = Math.max(retryAfterMs, inWindow[inWindow.length - limit] + windowMs - now);
      }
    }
    return retryAfterMs > 0 ? { ok: false, retryAfterMs } : { ok: true };
  }

  /** Records one hit on each of `keys`. */
  record(keys: readonly string[], now: number): void {
    for (const key of keys) {
      const recent = this.recent(key, now);
      // Re-inserted, so the map's order is least recently used first.
      this.hits.delete(key);
      this.hits.set(key, [...recent, now]);
    }
    this.trim();
  }

  /** `check`, then `record` when it allows. */
  take(keys: readonly string[], now: number): RateDecision {
    const decision = this.check(keys, now);
    if (decision.ok) this.record(keys, now);
    return decision;
  }

  /** Several limiters as one: checks all, records on all only when every one allows. */
  static takeAll(entries: readonly [RateLimiter, readonly string[]][], now: number): RateDecision {
    const refused = entries.map(([limiter, keys]) => limiter.check(keys, now)).filter((d): d is Extract<RateDecision, { ok: false }> => !d.ok);
    if (refused.length > 0) return { ok: false, retryAfterMs: Math.max(...refused.map((d) => d.retryAfterMs)) };
    for (const [limiter, keys] of entries) limiter.record(keys, now);
    return { ok: true };
  }

  private recent(key: string, now: number): number[] {
    return (this.hits.get(key) ?? []).filter((at) => at > now - this.span);
  }

  /** Past `maxKeys`, the least recently used keys go (they are first in the map). */
  private trim() {
    for (const key of this.hits.keys()) {
      if (this.hits.size <= this.maxKeys) break;
      this.hits.delete(key);
    }
  }
}

// ─── Route policies ─────────────────────────────────────────────────────────

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

export interface RoutePolicy {
  /** Per caller IP. */
  ip: readonly RateRule[];
  /** Per server instance, everyone together (caps the spend on our keys). */
  global?: readonly RateRule[];
  /** Per `key` passed by the route (an email address, a share token). */
  key?: readonly RateRule[];
  /** What the 429 says. */
  message: string;
}

/**
 * Every rate-limited route's policy. Sized so a DJ working normally never
 * sees them (a 50-track pool analyses in batches; typeahead is debounced) and
 * a script hammering our provider keys does.
 */
export const ROUTE_LIMITS = {
  /** `GET /api/spotify/search` (Spotify, our app token) — typeahead, guest search, Rekordbox import. */
  search: {
    ip: [
      { limit: 30, windowMs: 10 * SECOND },
      { limit: 600, windowMs: 10 * MINUTE },
    ],
    global: [{ limit: 3000, windowMs: MINUTE }],
    message: "Too many searches. Try again in a moment.",
  },
  /** `POST /api/spotify/features` + `/api/tracks/analysis` (ReccoBeats, GetSongBPM, SoundNet/RapidAPI, MusicBrainz, Last.fm). */
  features: {
    ip: [
      { limit: 60, windowMs: MINUTE },
      { limit: 1500, windowMs: HOUR },
    ],
    global: [{ limit: 2000, windowMs: MINUTE }],
    message: "Too many track lookups. Try again in a moment.",
  },
  /** `POST /api/tracks/metadata` (Spotify + Last.fm for Compatibility and favorites). */
  metadata: {
    ip: [{ limit: 60, windowMs: MINUTE }],
    global: [{ limit: 2000, windowMs: MINUTE }],
    message: "Too many track lookups. Try again in a moment.",
  },
  /** `POST /api/deezer/preview` (signed preview URLs: players, waveforms, Essentia). */
  preview: {
    ip: [{ limit: 120, windowMs: MINUTE }],
    global: [{ limit: 3000, windowMs: MINUTE }],
    message: "Too many previews. Try again in a moment.",
  },
  /** `POST /api/gigs/[id]/research` (Perplexity, on top of the daily caps). */
  research: {
    ip: [{ limit: 10, windowMs: 10 * MINUTE }],
    message: "Too many research runs started. Try again in a few minutes.",
  },
  /** `POST /api/festival/match` (Perplexity for a festival page, Last.fm for every act). */
  festival: {
    ip: [{ limit: 12, windowMs: 10 * MINUTE }],
    message: "Too many lineups matched. Try again in a few minutes.",
  },
  /** `POST /api/plan/candidates` (the recs engine: Last.fm, Spotify, ReccoBeats…). */
  candidates: {
    ip: [{ limit: 30, windowMs: MINUTE }],
    message: "Too many suggestions asked for. Try again in a moment.",
  },
  /** `POST /api/taste/listening` (Last.fm or Spotify top artists). */
  listening: {
    ip: [{ limit: 10, windowMs: 10 * MINUTE }],
    message: "Too many listening syncs. Try again in a few minutes.",
  },
  /** `POST /api/me/spotify/playlist` (creates playlists on the DJ's Spotify). */
  playlist: {
    ip: [{ limit: 10, windowMs: 10 * MINUTE }],
    message: "Too many playlists sent. Try again in a few minutes.",
  },
  /** `POST /api/auth/account` (Supabase sends an email). Keyed per address too. */
  signInEmail: {
    ip: [{ limit: 6, windowMs: 10 * MINUTE }],
    key: [{ limit: 3, windowMs: 10 * MINUTE }],
    message: "Too many sign-in emails. Check your inbox, or try again in a few minutes.",
  },
  /** `POST/DELETE /api/backup/token` (making, rotating or turning off the backup link). */
  backupToken: {
    ip: [{ limit: 20, windowMs: 10 * MINUTE }],
    message: "Too many backup link changes. Try again in a few minutes.",
  },
  /** `POST /api/account/key` (a browser registering its claim key; once per visitor id). */
  claimKey: {
    ip: [{ limit: 30, windowMs: 10 * MINUTE }],
    global: [{ limit: 3000, windowMs: MINUTE }],
    message: "Too many requests from this network. Try again in a few minutes.",
  },
} as const satisfies Record<string, RoutePolicy>;

export type RouteLimitName = keyof typeof ROUTE_LIMITS;

/** The caller's IP as Vercel reports it (it overwrites `x-forwarded-for`), or "local". */
export function requestIp(request: { headers: { get(name: string): string | null } }): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip")?.trim() || "local";
}

const hashKey = (...parts: string[]) => createHash("sha256").update(["mixinkey-rate", ...parts].join("\u0000")).digest("base64url").slice(0, 24);

function scale(): number {
  if (!isMockMode()) return 1;
  const value = Number.parseFloat(process.env.RATE_LIMIT_SCALE ?? "");
  return Number.isFinite(value) && value >= 1 ? value : 1;
}

const scaled = (rules: readonly RateRule[], by: number) => rules.map(({ limit, windowMs }) => ({ limit: Math.ceil(limit * by), windowMs }));

interface PolicyLimiters {
  scale: number;
  ip: RateLimiter;
  global: RateLimiter | null;
  key: RateLimiter | null;
}

const limiters = new Map<RouteLimitName, PolicyLimiters>();

function limitersFor(name: RouteLimitName): PolicyLimiters {
  const by = scale();
  const existing = limiters.get(name);
  if (existing?.scale === by) return existing;
  const policy: RoutePolicy = ROUTE_LIMITS[name];
  const made = {
    scale: by,
    ip: new RateLimiter(scaled(policy.ip, by)),
    global: policy.global ? new RateLimiter(scaled(policy.global, by)) : null,
    key: policy.key ? new RateLimiter(scaled(policy.key, by)) : null,
  };
  limiters.set(name, made);
  return made;
}

/** The 429 every limited route answers. */
export function tooManyRequests(message: string, retryAfterMs: number): Response {
  return NextResponse.json(
    { error: message, code: "rate_limited", retry_after_ms: retryAfterMs },
    { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": String(Math.max(1, Math.ceil(retryAfterMs / 1000))) } }
  );
}

/**
 * Counts one call to the route `name` for this caller (and `key`, when the
 * policy has a per-key rule) and answers the 429 to send when it's over the
 * policy, else null. A refusal costs nothing.
 */
export function limitRoute(
  request: { headers: { get(name: string): string | null } },
  name: RouteLimitName,
  options: { key?: string; now?: number } = {}
): Response | null {
  const { ip, global, key } = limitersFor(name);
  const entries: [RateLimiter, string[]][] = [[ip, [hashKey(name, "ip", requestIp(request))]]];
  if (global) entries.push([global, [name]]);
  if (key && options.key) entries.push([key, [hashKey(name, "key", options.key.toLowerCase())]]);
  const decision = RateLimiter.takeAll(entries, options.now ?? Date.now());
  return decision.ok ? null : tooManyRequests(ROUTE_LIMITS[name].message, decision.retryAfterMs);
}

/** Forgets every route's hits (tests). */
export function resetRouteLimits(): void {
  limiters.clear();
}
