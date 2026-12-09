/**
 * Accounts, the stateless server half: the `ACCOUNTS` flag and config, and
 * the Supabase Auth (GoTrue) REST calls the sign-in needs — an email magic
 * link or an OAuth provider, both with PKCE, the code and refresh-token
 * exchanges, reading the user behind an access token (that is how routes
 * verify the JWT: Supabase checks signature, expiry and session) and
 * sign-out. Plain `fetch`, no client library: the session lives in our own
 * sealed cookie (`lib/account/session.ts`), never in the browser's storage.
 * Server only. Setup steps: `docs/ACCOUNTS_SETUP.md`.
 *
 * Flag: `ACCOUNTS=1` turns accounts on (read at runtime). Mock mode has them
 * on unless `ACCOUNTS=0`, and talks to a mock Supabase Auth host
 * (`lib/mock/providers/supabase-auth.ts`) — never the real project.
 *
 * Key exports: `accountsConfig`, `AccountsConfig`, `MOCK_AUTH_URL`,
 * `sendMagicLink`, `providerAuthorizeUrl`, `exchangeAuthCode`,
 * `refreshAuthSession`, `getAuthUser`, `signOutAuth`, `AuthTokens`,
 * `AuthUser`, `AuthError`.
 */
import { isMockMode } from "@/lib/mock/env";

/** Mock mode's Supabase Auth host (answered by the fetch interceptor). */
export const MOCK_AUTH_URL = "https://mixinkey-mock.supabase.co";
const MIN_SECRET = 32;
const PROVIDER_RE = /^[a-z][a-z0-9_]{1,31}$/;

export interface AccountsConfig {
  enabled: boolean;
  mock: boolean;
  /** Env vars still needed before sign-in works ([] when ready). */
  missing: string[];
  /** Supabase project URL (mock host in mock mode). */
  url: string;
  /** The public anon / publishable key GoTrue wants as `apikey`. */
  anonKey: string;
  /** Seals the session cookie (`ACCOUNT_SESSION_SECRET`). */
  secret: string;
  /** OAuth providers to offer next to the email link (`ACCOUNT_OAUTH_PROVIDERS`, e.g. `google,github`). */
  providers: string[];
}

export function accountsConfig(env: Record<string, string | undefined> = process.env): AccountsConfig {
  const mock = isMockMode();
  const flag = env.ACCOUNTS?.trim();
  const url = mock ? MOCK_AUTH_URL : (env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, "") ?? "");
  const anonKey = mock ? "mock-anon-key" : (env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? "");
  const secret = env.ACCOUNT_SESSION_SECRET?.trim() || (mock ? "mock-mode-only-account-session-secret" : "");
  const providers = (env.ACCOUNT_OAUTH_PROVIDERS ?? (mock ? "google" : ""))
    .split(",")
    .map((p) => p.trim().toLowerCase())
    .filter((p) => PROVIDER_RE.test(p));
  const missing = [
    ...(url ? [] : ["NEXT_PUBLIC_SUPABASE_URL"]),
    ...(anonKey ? [] : ["NEXT_PUBLIC_SUPABASE_ANON_KEY"]),
    ...(mock || env.SUPABASE_SECRET_KEY?.trim() ? [] : ["SUPABASE_SECRET_KEY"]),
    ...(secret.length >= MIN_SECRET ? [] : [`ACCOUNT_SESSION_SECRET (${MIN_SECRET}+ characters)`]),
  ];
  return { enabled: flag === "1" || (mock && flag !== "0"), mock, missing, url, anonKey, secret, providers: [...new Set(providers)] };
}

export interface AuthUser {
  id: string;
  email: string | null;
}

export interface AuthTokens {
  access_token: string;
  refresh_token: string;
  /** Epoch ms. */
  expires_at: number;
}

export class AuthError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string
  ) {
    super(message);
    this.name = "AuthError";
  }
}

const headers = (config: AccountsConfig, token?: string): HeadersInit => ({
  apikey: config.anonKey,
  "content-type": "application/json",
  ...(token ? { authorization: `Bearer ${token}` } : {}),
});

async function call<T>(config: AccountsConfig, path: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  const res = await fetch(`${config.url}/auth/v1${path}`, { ...init, headers: headers(config, init.token), cache: "no-store" });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error_code?: string; error?: string; msg?: string; error_description?: string; message?: string };
    throw new AuthError(body.msg ?? body.error_description ?? body.message ?? `Supabase Auth ${path} failed (${res.status})`, res.status, body.error_code ?? body.error);
  }
  return (res.status === 204 ? null : await res.json()) as T;
}

/** Emails a magic link (creating the user on first sign-in) that lands on `redirectTo?code=…`. */
export async function sendMagicLink(config: AccountsConfig, { email, redirectTo, challenge }: { email: string; redirectTo: string; challenge: string }): Promise<void> {
  await call(config, `/otp?redirect_to=${encodeURIComponent(redirectTo)}`, {
    method: "POST",
    body: JSON.stringify({ email, create_user: true, code_challenge: challenge, code_challenge_method: "s256" }),
  });
}

/** Where to send the browser for an OAuth provider; it comes back to `redirectTo?code=…`. */
export function providerAuthorizeUrl(config: AccountsConfig, { provider, redirectTo, challenge }: { provider: string; redirectTo: string; challenge: string }): string {
  const url = new URL(`${config.url}/auth/v1/authorize`);
  url.search = new URLSearchParams({ provider, redirect_to: redirectTo, code_challenge: challenge, code_challenge_method: "s256" }).toString();
  return url.toString();
}

interface TokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  expires_at?: number;
  user: { id: string; email?: string | null };
}

const toSession = (body: TokenResponse, now: number) => ({
  tokens: {
    access_token: body.access_token,
    refresh_token: body.refresh_token,
    expires_at: body.expires_at ? body.expires_at * 1000 : now + body.expires_in * 1000,
  } satisfies AuthTokens,
  user: { id: body.user.id, email: body.user.email ?? null } satisfies AuthUser,
});

/** Swaps the callback's code (PKCE: with the verifier) for a session. */
export async function exchangeAuthCode(config: AccountsConfig, { code, verifier }: { code: string; verifier: string }, now = Date.now()) {
  const body = await call<TokenResponse>(config, "/token?grant_type=pkce", { method: "POST", body: JSON.stringify({ auth_code: code, code_verifier: verifier }) });
  return toSession(body, now);
}

export async function refreshAuthSession(config: AccountsConfig, refreshToken: string, now = Date.now()) {
  const body = await call<TokenResponse>(config, "/token?grant_type=refresh_token", { method: "POST", body: JSON.stringify({ refresh_token: refreshToken }) });
  return toSession(body, now);
}

/** The user behind an access token, or null when Supabase rejects it (expired, revoked, forged). */
export async function getAuthUser(config: AccountsConfig, accessToken: string): Promise<AuthUser | null> {
  try {
    const user = await call<{ id: string; email?: string | null }>(config, "/user", { token: accessToken });
    return { id: user.id, email: user.email ?? null };
  } catch (err) {
    if (err instanceof AuthError && (err.status === 401 || err.status === 403)) return null;
    throw err;
  }
}

/** Ends the session at Supabase (this device only); failures are ignored, the cookie goes anyway. */
export async function signOutAuth(config: AccountsConfig, accessToken: string): Promise<void> {
  await call(config, "/logout?scope=local", { method: "POST", token: accessToken }).catch(() => undefined);
}
