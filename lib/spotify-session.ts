/**
 * The visitor's Spotify connection, kept in one sealed httpOnly cookie
 * (`mik_spotify`: tokens, the Spotify user's id and name). The tokens never
 * reach the browser's JavaScript, client bundles or logs, and nothing is
 * stored server-side — so there's no table to migrate, and knowing someone's
 * `client_id` (which isn't a secret) never unlocks their Spotify. Server
 * only (route handlers: refreshing rewrites the cookie).
 *
 * Sign-in is authorization code + PKCE (`lib/spotify-oauth.ts`): the
 * verifier, state and return path wait in a second sealed cookie scoped to
 * `/api/auth` for 10 minutes. The session cookie lives 180 days (Spotify's
 * refresh tokens expire 6 months after the first authorization); the access
 * token inside is refreshed a minute before it runs out. Concurrent refreshes
 * on one server instance share one request; one refused across instances
 * never clears the cookie (see `userAccess`).
 *
 * Used by the auth routes, `lib/spotify-user.ts` and the recs engine's What's
 * Next (`getUserAccessToken`). Key exports: `beginLogin`, `completeLogin`,
 * `readSpotifySession`, `getUserAccessToken`, `clearSpotifySession`,
 * `spotifyStatus`, `SpotifySession`, `SpotifyStatus`, `LoginOutcome`.
 */
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { providerFetch } from "@/lib/http/backoff";
import { seal, unseal } from "@/lib/sealed-cookie";
import {
  authorizeUrl,
  createPkce,
  exchangeCode,
  missingScopes,
  needsRefresh,
  refreshTokens,
  safeReturnTo,
  spotifyOAuthConfig,
  SpotifyAuthError,
  type SpotifyOAuthConfig,
  type SpotifyTokens,
} from "@/lib/spotify-oauth";

const SESSION_COOKIE = "mik_spotify";
const LOGIN_COOKIE = "mik_spotify_login";
/** The pre-PKCE flow's plain cookies, cleared on connect and disconnect. */
const LEGACY_COOKIES = ["spotify_access_token", "spotify_refresh_token", "spotify_token_expires_at", "spotify_oauth_state"];
const SESSION_MAX_AGE = 180 * 24 * 60 * 60;
const LOGIN_MAX_AGE = 600;

export interface SpotifyUser {
  id: string;
  name: string;
}

export interface SpotifySession {
  tokens: SpotifyTokens;
  user: SpotifyUser;
  connected_at: string;
}

interface PendingLogin {
  state: string;
  verifier: string;
  redirect_uri: string;
  return_to: string;
}

const cookieOptions = (maxAge: number, path = "/") => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path,
  maxAge,
});

async function writeSession(session: SpotifySession, config: SpotifyOAuthConfig) {
  (await cookies()).set(SESSION_COOKIE, seal(session, config.secret), cookieOptions(SESSION_MAX_AGE));
}

/** Starts sign-in: remembers the PKCE verifier, state and return path, and answers the URL to send the browser to. */
export async function beginLogin(config: SpotifyOAuthConfig, origin: string, returnTo: string | null): Promise<string> {
  const { verifier, challenge, state } = createPkce();
  const redirectUri = config.redirectUri ?? `${origin}/api/auth/callback/spotify`;
  const pending: PendingLogin = { state, verifier, redirect_uri: redirectUri, return_to: safeReturnTo(returnTo) };
  (await cookies()).set(LOGIN_COOKIE, seal(pending, config.secret), cookieOptions(LOGIN_MAX_AGE, "/api/auth"));
  return authorizeUrl(config, { origin, redirectUri, challenge, state });
}

export type LoginOutcome = { returnTo: string } & ({ ok: true } | { ok: false; reason: "denied" | "state" | "not_allowlisted" | "failed" });

/** Finishes sign-in on the callback: checks state, swaps the code (with the verifier) for tokens, reads `/me`, saves the session. */
export async function completeLogin(config: SpotifyOAuthConfig, params: URLSearchParams): Promise<LoginOutcome> {
  const store = await cookies();
  const pending = unseal<PendingLogin>(store.get(LOGIN_COOKIE)?.value, config.secret);
  store.set(LOGIN_COOKIE, "", cookieOptions(0, "/api/auth"));
  const returnTo = pending?.return_to ?? "/settings";
  if (params.get("error")) return { ok: false, returnTo, reason: "denied" };
  const code = params.get("code");
  if (!pending || !code || params.get("state") !== pending.state) return { ok: false, returnTo, reason: "state" };
  try {
    const tokens = await exchangeCode({ code, verifier: pending.verifier, clientId: config.clientId, redirectUri: pending.redirect_uri });
    const res = await providerFetch("spotify", "https://api.spotify.com/v1/me", { headers: { Authorization: `Bearer ${tokens.access_token}` }, cache: "no-store" });
    // Personal tier: a signed-in account that isn't the owner or allow-listed gets 403 from the Web API.
    if (res.status === 403) return { ok: false, returnTo, reason: "not_allowlisted" };
    if (!res.ok) throw new Error(`Spotify /me failed (${res.status})`);
    const me = (await res.json()) as { id?: string; display_name?: string | null };
    for (const name of LEGACY_COOKIES) store.delete(name);
    await writeSession({ tokens, user: { id: me.id ?? "", name: me.display_name || me.id || "Spotify" }, connected_at: new Date().toISOString() }, config);
    return { ok: true, returnTo };
  } catch (err) {
    console.warn("[spotify] Sign-in failed:", err instanceof Error ? err.message : String(err));
    return { ok: false, returnTo, reason: "failed" };
  }
}

/** The sealed session as stored (no refresh), or null: flag off, not set up, not connected, or a cookie that doesn't unseal. */
export async function readSpotifySession(config = spotifyOAuthConfig()): Promise<SpotifySession | null> {
  if (!config.enabled || config.missing.length > 0) return null;
  const session = unseal<SpotifySession>((await cookies()).get(SESSION_COOKIE)?.value, config.secret);
  return session?.tokens?.access_token && session.tokens.refresh_token ? session : null;
}

const refreshing = new Map<string, Promise<SpotifyTokens>>();

function sharedRefresh(tokens: SpotifyTokens, clientId: string): Promise<SpotifyTokens> {
  const key = createHash("sha256").update(tokens.refresh_token).digest("hex");
  let pending = refreshing.get(key);
  if (!pending) {
    pending = refreshTokens(tokens, clientId);
    refreshing.set(key, pending);
    const forget = () => setTimeout(() => refreshing.delete(key), 30_000);
    pending.then(forget, forget);
  }
  return pending;
}

type Access = { status: "ok"; token: string } | { status: "none" | "rejected" | "unreachable" };

/**
 * The session's access token, refreshed (and the cookie rewritten) when it's
 * within a minute of expiring. A refresh token Spotify rejects answers
 * `rejected` but leaves the cookie alone: Spotify rotates refresh tokens, so
 * when two requests refresh on different server instances one of them is
 * refused, and clearing the cookie from that response could overwrite the
 * one the winner just wrote. A session that's really revoked reads as not
 * connected (`spotifyStatus`) until the DJ reconnects or disconnects.
 */
async function userAccess(config: SpotifyOAuthConfig, session: SpotifySession | null): Promise<Access> {
  if (!session) return { status: "none" };
  if (!needsRefresh(session.tokens)) return { status: "ok", token: session.tokens.access_token };
  try {
    const tokens = await sharedRefresh(session.tokens, config.clientId);
    await writeSession({ ...session, tokens }, config);
    return { status: "ok", token: tokens.access_token };
  } catch (err) {
    console.warn("[spotify] Token refresh failed:", err instanceof Error ? err.message : String(err));
    return { status: err instanceof SpotifyAuthError && err.code === "invalid_grant" ? "rejected" : "unreachable" };
  }
}

/** A live user access token (see `userAccess`), or null when not connected or the refresh failed. */
export async function getUserAccessToken(): Promise<string | null> {
  const config = spotifyOAuthConfig();
  const access = await userAccess(config, await readSpotifySession(config));
  return access.status === "ok" ? access.token : null;
}

/** Disconnect: forgets the session here (the DJ can also remove MixInKey at spotify.com/account/apps). */
export async function clearSpotifySession(): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, "", cookieOptions(0));
  for (const name of LEGACY_COOKIES) store.delete(name);
}

export interface SpotifyStatus {
  /** The `SPOTIFY_OAUTH` flag (on in mock mode). */
  enabled: boolean;
  /** Env var names still needed (never values). */
  missing: string[];
  connected: boolean;
  user: SpotifyUser | null;
  /** Scopes the connection lacks; non-empty → reconnect. */
  missing_scopes: string[];
  mock: boolean;
}

export async function spotifyStatus(): Promise<SpotifyStatus> {
  const config = spotifyOAuthConfig();
  const session = await readSpotifySession(config);
  // A refresh token Spotify rejected means it's no longer connected (the cookie stays; Connect replaces it).
  const rejected = session != null && needsRefresh(session.tokens) && (await userAccess(config, session)).status === "rejected";
  return {
    enabled: config.enabled,
    missing: config.enabled ? config.missing : [],
    connected: session != null && !rejected,
    user: session?.user ?? null,
    missing_scopes: session ? missingScopes(session.tokens.scope) : [],
    mock: config.enabled && config.mock,
  };
}
