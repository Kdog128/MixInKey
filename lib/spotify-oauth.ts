/**
 * Spotify sign-in, the stateless half: the feature flag and config, PKCE,
 * the authorize URL, and the token exchange and refresh (authorization code
 * + PKCE, so no client secret is sent). Server only; the cookie half is
 * `lib/spotify-session.ts`, setup steps are in `docs/SPOTIFY_SETUP.md`.
 *
 * Flag: `SPOTIFY_OAUTH=1` turns sign-in on (read at runtime on the server;
 * the browser learns it from `GET /api/me/spotify`). Mock mode has it on
 * unless `SPOTIFY_OAUTH=0`, and sends the browser to a mock consent page
 * (`/api/mock/spotify/authorize`) instead of accounts.spotify.com.
 *
 * Key exports: `SPOTIFY_SCOPES`, `spotifyOAuthConfig`, `createPkce`,
 * `challengeFor`, `authorizeUrl`, `exchangeCode`, `refreshTokens`,
 * `needsRefresh`, `missingScopes`, `requestOrigin`, `safeReturnTo`,
 * `oauthCallbackParams` (also used by the account sign-in callback),
 * `SpotifyAuthError`, `SpotifyTokens`.
 */
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { isMockMode } from "@/lib/mock/env";
import { providerFetch } from "@/lib/http/backoff";

/**
 * Recently played (search), top artists and tracks (taste, seeds), public
 * playlists (export). `playlist-read-private` is the recs engine's: What's
 * Next reads the DJ's own playlists with it.
 */
export const SPOTIFY_SCOPES = ["user-read-recently-played", "user-top-read", "playlist-modify-public", "playlist-read-private"] as const;

const TOKEN_URL = "https://accounts.spotify.com/api/token";
/** Refresh this long before the access token runs out. */
const REFRESH_MARGIN_MS = 60_000;
const MIN_SECRET = 32;

export interface SpotifyOAuthConfig {
  enabled: boolean;
  mock: boolean;
  /** Env vars still needed before sign-in works ([] when ready). */
  missing: string[];
  clientId: string;
  /** Seals the session cookie (`SPOTIFY_TOKEN_SECRET`). */
  secret: string;
  /** `SPOTIFY_REDIRECT_URI`, else null: `<origin>/api/auth/callback/spotify`. */
  redirectUri: string | null;
}

export function spotifyOAuthConfig(env: Record<string, string | undefined> = process.env): SpotifyOAuthConfig {
  const mock = isMockMode();
  const flag = env.SPOTIFY_OAUTH?.trim();
  const clientId = env.SPOTIFY_CLIENT_ID?.trim() || (mock ? "mock-client-id" : "");
  const secret = env.SPOTIFY_TOKEN_SECRET?.trim() || (mock ? "mock-mode-only-spotify-token-secret" : "");
  const missing = [
    ...(clientId ? [] : ["SPOTIFY_CLIENT_ID"]),
    ...(secret.length >= MIN_SECRET ? [] : [`SPOTIFY_TOKEN_SECRET (${MIN_SECRET}+ characters)`]),
  ];
  return { enabled: flag === "1" || (mock && flag !== "0"), mock, missing, clientId, secret, redirectUri: env.SPOTIFY_REDIRECT_URI?.trim() || null };
}

export interface Pkce {
  verifier: string;
  challenge: string;
  state: string;
}

/** S256 code challenge for a verifier (RFC 7636). */
export const challengeFor = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");

/** A fresh verifier (64 random bytes → 86 characters, within RFC 7636's 43–128), its challenge and a state. */
export function createPkce(): Pkce {
  const verifier = randomBytes(64).toString("base64url");
  return { verifier, challenge: challengeFor(verifier), state: randomBytes(16).toString("base64url") };
}

export function authorizeUrl(config: SpotifyOAuthConfig, { origin, redirectUri, challenge, state }: { origin: string; redirectUri: string; challenge: string; state: string }): string {
  const url = new URL(config.mock ? `${origin}/api/mock/spotify/authorize` : "https://accounts.spotify.com/authorize");
  url.search = new URLSearchParams({
    client_id: config.clientId,
    response_type: "code",
    redirect_uri: redirectUri,
    code_challenge_method: "S256",
    code_challenge: challenge,
    state,
    scope: SPOTIFY_SCOPES.join(" "),
  }).toString();
  return url.toString();
}

export interface SpotifyTokens {
  access_token: string;
  refresh_token: string;
  /** Epoch ms. */
  expires_at: number;
  scope: string;
}

export class SpotifyAuthError extends Error {
  constructor(
    readonly code: "invalid_grant" | "failed",
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

async function tokenRequest(form: Record<string, string>, previous: SpotifyTokens | null, now: number): Promise<SpotifyTokens> {
  const res = await providerFetch("spotify-accounts", TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString(),
    cache: "no-store",
  });
  const body = (await res.json().catch(() => ({}))) as TokenResponse;
  const refresh = body.refresh_token ?? previous?.refresh_token;
  if (!res.ok || !body.access_token || !refresh) {
    // Spotify's error codes only; never the request or response tokens.
    throw new SpotifyAuthError(body.error === "invalid_grant" ? "invalid_grant" : "failed", res.status, `Spotify token request failed (${res.status}${body.error ? ` ${body.error}` : ""})`);
  }
  return {
    access_token: body.access_token,
    refresh_token: refresh,
    expires_at: now + (body.expires_in ?? 3600) * 1000,
    scope: body.scope ?? previous?.scope ?? "",
  };
}

export function exchangeCode({ code, verifier, clientId, redirectUri }: { code: string; verifier: string; clientId: string; redirectUri: string }, now = Date.now()) {
  return tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: clientId, code_verifier: verifier }, null, now);
}

/** New tokens; keeps the old refresh token (and scope) when Spotify doesn't send new ones. */
export function refreshTokens(tokens: SpotifyTokens, clientId: string, now = Date.now()) {
  return tokenRequest({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId }, tokens, now);
}

export const needsRefresh = (tokens: Pick<SpotifyTokens, "expires_at">, now = Date.now()) => tokens.expires_at - now < REFRESH_MARGIN_MS;

/** Scopes this build asks for that a session's grant lacks (an older connection must reconnect). */
export const missingScopes = (granted: string) => SPOTIFY_SCOPES.filter((scope) => !granted.split(/\s+/).includes(scope));

/**
 * The origin the browser used, from Host / X-Forwarded-*: Next's `nextUrl`
 * rewrites 127.0.0.1 to localhost, which would split the cookies and break
 * Spotify's loopback redirect URI (Spotify refuses `localhost`).
 */
export function requestOrigin(request: { headers: Headers; nextUrl: URL }): string {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0] ?? request.nextUrl.protocol.replace(":", "");
  return host ? `${proto}://${host}` : request.nextUrl.origin;
}

const SAME_SITE = "https://mixinkey.invalid";

/** `value` resolved against this site, or null when it doesn't parse or lands on another origin. */
function sameSite(value: string): URL | null {
  try {
    const url = new URL(value, SAME_SITE);
    return url.origin === SAME_SITE ? url : null;
  } catch {
    return null;
  }
}

/**
 * A same-site path to come back to after sign-in; anything else → `/settings`.
 * Judged as the redirect will read it: the URL parser drops tabs and newlines
 * (`/\t/evil.example` is `//evil.example`), reads `\` as `/` and resolves
 * dot segments (`/a/..//evil.example` is `//evil.example`), so the path must
 * stay on this origin once parsed, and so must the parsed path we hand back
 * (the callbacks resolve it again). A value that doesn't parse falls back too.
 */
export function safeReturnTo(value: string | null | undefined): string {
  if (!value?.startsWith("/")) return "/settings";
  const url = sameSite(value);
  const path = url ? `${url.pathname}${url.search}${url.hash}` : null;
  return path && sameSite(path) ? path : "/settings";
}

const callbackSchema = z.object({
  code: z.string().min(1).max(2048).optional(),
  state: z.string().max(512).optional(),
  error: z.string().max(512).optional(),
});

/**
 * An OAuth callback's query checked with Zod: `code`, `state` and `error`
 * only (the rest dropped). A malformed one comes back empty, which sign-in
 * reports as `state` (start again) without sending a junk code anywhere.
 */
export function oauthCallbackParams(search: URLSearchParams): URLSearchParams {
  const parsed = callbackSchema.safeParse(Object.fromEntries(search));
  return new URLSearchParams(parsed.success ? Object.entries(parsed.data).filter((entry): entry is [string, string] => entry[1] != null) : []);
}
