/**
 * The signed-in account, kept in one sealed httpOnly cookie (`mik_account`:
 * Supabase access + refresh token, user id and email). The tokens never reach
 * the browser's JavaScript, and nothing is stored server-side. Server only
 * (route handlers: refreshing rewrites the cookie).
 *
 * Sign-in is PKCE either way (`lib/account/supabase-auth.ts`): an emailed
 * magic link or an OAuth provider both come back to
 * `/api/auth/callback/account?code=…`; the verifier and return path wait in a
 * second sealed cookie scoped to `/api/auth` for 15 minutes. In mock mode the
 * "email" is a link the sign-in route hands back (`mockLink`), served by
 * `app/api/mock/account/verify`.
 *
 * Routes that act for the account call `verifiedAccount()`, which refreshes
 * the access token when it's close to expiry and asks Supabase who it belongs
 * to — a revoked or forged session comes back null (and the cookie goes).
 *
 * Key exports: `beginAccountLogin`, `completeAccountLogin`, `verifiedAccount`,
 * `readAccountSession`, `clearAccountSession`, `AccountSession`,
 * `AccountLoginStart`, `AccountLoginOutcome`.
 */
import { cookies } from "next/headers";
import { seal, unseal } from "@/lib/sealed-cookie";
import { createPkce, safeReturnTo } from "@/lib/spotify-oauth";
import {
  AuthError,
  exchangeAuthCode,
  getAuthUser,
  providerAuthorizeUrl,
  refreshAuthSession,
  sendMagicLink,
  signOutAuth,
  type AccountsConfig,
  type AuthTokens,
  type AuthUser,
} from "@/lib/account/supabase-auth";
import type { AccountReturn } from "@/lib/account/model";

const SESSION_COOKIE = "mik_account";
const LOGIN_COOKIE = "mik_account_login";
const SESSION_MAX_AGE = 180 * 24 * 60 * 60;
const LOGIN_MAX_AGE = 15 * 60;
const REFRESH_MARGIN_MS = 60_000;
export const ACCOUNT_CALLBACK_PATH = "/api/auth/callback/account";

export interface AccountSession {
  tokens: AuthTokens;
  user: AuthUser;
  signed_in_at: string;
}

interface PendingLogin {
  verifier: string;
  return_to: string;
}

const cookieOptions = (maxAge: number, path = "/") => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path,
  maxAge,
});

async function writeSession(session: AccountSession, config: AccountsConfig) {
  (await cookies()).set(SESSION_COOKIE, seal(session, config.secret), cookieOptions(SESSION_MAX_AGE));
}

export type AccountLoginStart = { kind: "redirect"; url: string } | { kind: "sent"; mockLink: string | null };

/**
 * Starts sign-in: remembers the PKCE verifier and return path, then either
 * emails a magic link (`email`) or answers the provider's authorize URL.
 */
export async function beginAccountLogin(
  config: AccountsConfig,
  origin: string,
  via: { email: string } | { provider: string },
  returnTo: string | null
): Promise<AccountLoginStart> {
  const { verifier, challenge } = createPkce();
  const redirectTo = `${origin}${ACCOUNT_CALLBACK_PATH}`;
  const pending: PendingLogin = { verifier, return_to: safeReturnTo(returnTo) };
  const mockLink = (extra: Record<string, string>) =>
    `${origin}/api/mock/account/verify?${new URLSearchParams({ ...extra, challenge, redirect_to: redirectTo })}`;
  if ("provider" in via) {
    (await cookies()).set(LOGIN_COOKIE, seal(pending, config.secret), cookieOptions(LOGIN_MAX_AGE, "/api/auth"));
    return { kind: "redirect", url: config.mock ? mockLink({ provider: via.provider }) : providerAuthorizeUrl(config, { provider: via.provider, redirectTo, challenge }) };
  }
  await sendMagicLink(config, { email: via.email, redirectTo, challenge });
  (await cookies()).set(LOGIN_COOKIE, seal(pending, config.secret), cookieOptions(LOGIN_MAX_AGE, "/api/auth"));
  return { kind: "sent", mockLink: config.mock ? mockLink({ email: via.email }) : null };
}

export type AccountLoginOutcome = { returnTo: string; outcome: AccountReturn };

/** Finishes sign-in on the callback: swaps the code (with the verifier) for a session and saves it. */
export async function completeAccountLogin(config: AccountsConfig, params: URLSearchParams): Promise<AccountLoginOutcome> {
  const store = await cookies();
  const pending = unseal<PendingLogin>(store.get(LOGIN_COOKIE)?.value, config.secret);
  store.set(LOGIN_COOKIE, "", cookieOptions(0, "/api/auth"));
  const returnTo = pending?.return_to ?? "/settings";
  if (params.get("error")) return { returnTo, outcome: "denied" };
  const code = params.get("code");
  if (!pending || !code) return { returnTo, outcome: "state" };
  try {
    const { tokens, user } = await exchangeAuthCode(config, { code, verifier: pending.verifier });
    await writeSession({ tokens, user, signed_in_at: new Date().toISOString() }, config);
    return { returnTo, outcome: "signed_in" };
  } catch (err) {
    console.warn("[accounts] Sign-in failed:", err instanceof Error ? err.message : String(err));
    // A used, expired or foreign code (or a verifier that doesn't match it).
    return { returnTo, outcome: err instanceof AuthError && err.status < 500 ? "state" : "failed" };
  }
}

/** The sealed session as stored (no refresh, no check with Supabase), or null. */
export async function readAccountSession(config: AccountsConfig): Promise<AccountSession | null> {
  if (!config.enabled || config.missing.length > 0) return null;
  const session = unseal<AccountSession>((await cookies()).get(SESSION_COOKIE)?.value, config.secret);
  return session?.tokens?.access_token && session.tokens.refresh_token && session.user?.id ? session : null;
}

/**
 * The account behind this request, verified with Supabase (refreshing the
 * access token first when it's within a minute of expiring), or null: not
 * signed in, or a session Supabase no longer accepts (the cookie is cleared).
 */
export async function verifiedAccount(config: AccountsConfig): Promise<{ user: AuthUser; accessToken: string } | null> {
  let session = await readAccountSession(config);
  if (!session) return null;
  try {
    if (session.tokens.expires_at - Date.now() < REFRESH_MARGIN_MS) {
      const refreshed = await refreshAuthSession(config, session.tokens.refresh_token);
      session = { ...session, ...refreshed };
      await writeSession(session, config);
    }
    const user = await getAuthUser(config, session.tokens.access_token);
    if (user && user.id === session.user.id) return { user, accessToken: session.tokens.access_token };
  } catch (err) {
    // Supabase unreachable: not signed in for this request, but keep the cookie for a retry.
    if (!(err instanceof AuthError) || err.status >= 500) {
      console.warn("[accounts] Couldn't verify the session:", err instanceof Error ? err.message : String(err));
      return null;
    }
  }
  await clearAccountSession(config, null);
  return null;
}

/** Sign out: ends the Supabase session (best effort) and forgets the cookie. */
export async function clearAccountSession(config: AccountsConfig, accessToken: string | null): Promise<void> {
  if (accessToken) await signOutAuth(config, accessToken);
  (await cookies()).set(SESSION_COOKIE, "", cookieOptions(0));
}
