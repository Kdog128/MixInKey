/**
 * Supabase Auth (GoTrue) fixtures for accounts in mock mode, on the mock
 * project host `mixinkey-mock.supabase.co` (`MOCK_AUTH_URL`) — the real
 * project is never contacted. Endpoints the app calls, in GoTrue's shapes:
 *
 * - `POST /auth/v1/otp?redirect_to=` — "sends" a magic link (PKCE: needs a
 *   `code_challenge`); the browser gets the link from the sign-in route and
 *   `app/api/mock/account/verify` plays the email click.
 * - `POST /auth/v1/token?grant_type=pkce` — a code `mock.<challenge>.<identity>`
 *   and the `code_verifier` whose S256 matches the challenge → a session.
 * - `POST /auth/v1/token?grant_type=refresh_token`.
 * - `GET /auth/v1/user` — the user behind an access token (HMAC-signed,
 *   expires after an hour; anything else answers 401 `bad_jwt`).
 * - `POST /auth/v1/logout` — revokes that session: its access token stops
 *   working at `/user` (403 `session_not_found`) and its refresh token is
 *   refused, as GoTrue does. Revoked session ids live on `globalThis`.
 *
 * Users are deterministic: the same email is the same user id on every
 * browser, so a second device signs in to the same account.
 *
 * Key exports: `supabaseAuth`, `mockAuthCode`, `mockUserId`.
 */
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { json, type MockProvider, type MockRequest } from "@/lib/mock/http";

const HOST = "mixinkey-mock.supabase.co";
const SIGNING_KEY = "mixinkey-mock-auth-signing-key";
const EXPIRES_IN = 3600;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const b64 = (value: string) => Buffer.from(value).toString("base64url");
const unb64 = (value: string) => Buffer.from(value, "base64url").toString("utf8");
const sign = (payload: string) => createHmac("sha256", SIGNING_KEY).update(payload).digest("base64url");

/** Session ids signed out (`/logout`), shared by every route module like the mock DB. */
const revoked: Set<string> = ((globalThis as { __mixinkeyMockRevokedSessions?: Set<string> }).__mixinkeyMockRevokedSessions ??= new Set());

/** A stable uuid (v4 layout) for an email. */
export function mockUserId(email: string): string {
  const hex = createHash("sha256").update(`mixinkey-mock-user:${email.toLowerCase()}`).digest("hex");
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** The code a magic link or provider hands back: it carries the PKCE challenge and who signed in. */
export const mockAuthCode = (challenge: string, email: string) => `mock.${challenge}.${b64(email.toLowerCase())}`;

const authError = (status: number, error_code: string, msg: string) => json({ code: status, error_code, msg }, status);

function user(email: string) {
  return {
    id: mockUserId(email),
    aud: "authenticated",
    role: "authenticated",
    email,
    email_confirmed_at: "2026-12-01T00:00:00Z",
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {},
    created_at: "2026-12-01T00:00:00Z",
  };
}

function session(email: string, sid: string = randomUUID()) {
  const now = Math.floor(Date.now() / 1000);
  const payload = b64(JSON.stringify({ sub: mockUserId(email), email, sid, exp: now + EXPIRES_IN }));
  const refresh = b64(JSON.stringify({ email, sid }));
  return {
    access_token: `mock-access.${payload}.${sign(payload)}`,
    token_type: "bearer",
    expires_in: EXPIRES_IN,
    expires_at: now + EXPIRES_IN,
    refresh_token: `mock-refresh.${refresh}.${sign(refresh)}`,
    user: user(email),
  };
}

const accessClaims = (token: string) => {
  const payload = verified(token, "mock-access");
  return payload ? (JSON.parse(unb64(payload)) as { email: string; sid: string; exp: number }) : null;
};

function verified(token: string, prefix: string): string | null {
  const [head, payload, signature] = token.split(".");
  if (head !== prefix || !payload || !signature) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given) ? payload : null;
}

function body(req: MockRequest): Record<string, unknown> {
  try {
    return JSON.parse(req.body ?? "{}") as Record<string, unknown>;
  } catch {
    return {};
  }
}

function handle(req: MockRequest): Response {
  const path = req.url.pathname;
  if (!req.headers.get("apikey")) return json({ message: "No API key found in request" }, 401);

  if (req.method === "POST" && path === "/auth/v1/otp") {
    const { email, code_challenge } = body(req);
    if (typeof email !== "string" || !EMAIL_RE.test(email)) return authError(400, "validation_failed", "Unable to validate email address: invalid format");
    if (typeof code_challenge !== "string" || !code_challenge) return authError(400, "validation_failed", "PKCE flow requires code_challenge");
    return json({});
  }

  if (req.method === "POST" && path === "/auth/v1/token") {
    const grant = req.url.searchParams.get("grant_type");
    const input = body(req);
    if (grant === "pkce") {
      const [prefix, challenge, identity] = String(input.auth_code ?? "").split(".");
      if (prefix !== "mock" || !challenge || !identity) return authError(404, "flow_state_not_found", "invalid flow state, no valid flow state found");
      const verifier = String(input.code_verifier ?? "");
      if (createHash("sha256").update(verifier).digest("base64url") !== challenge) {
        return authError(400, "bad_code_verifier", "code challenge does not match previously saved code verifier");
      }
      return json(session(unb64(identity)));
    }
    if (grant === "refresh_token") {
      const payload = verified(String(input.refresh_token ?? ""), "mock-refresh");
      const refresh = payload ? (JSON.parse(unb64(payload)) as { email: string; sid: string }) : null;
      return refresh && !revoked.has(refresh.sid)
        ? json(session(refresh.email, refresh.sid))
        : authError(400, "refresh_token_not_found", "Invalid Refresh Token: Refresh Token Not Found");
    }
    return authError(400, "validation_failed", "unsupported_grant_type");
  }

  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (req.method === "GET" && path === "/auth/v1/user") {
    const claims = accessClaims(bearer);
    if (!claims) return authError(401, "bad_jwt", "invalid JWT: unable to parse or verify signature, token is malformed");
    if (claims.exp * 1000 < Date.now()) return authError(401, "bad_jwt", "invalid JWT: unable to parse or verify signature, token has invalid claims: token is expired");
    if (revoked.has(claims.sid)) return authError(403, "session_not_found", "Session from session_id claim in JWT does not exist");
    return json(user(claims.email));
  }

  if (req.method === "POST" && path === "/auth/v1/logout") {
    const claims = accessClaims(bearer);
    if (claims) revoked.add(claims.sid);
    return new Response(null, { status: 204 });
  }

  return authError(404, "not_found", "Not found");
}

export const supabaseAuth: MockProvider = {
  name: "supabase-auth",
  hosts: [HOST],
  latencyMs: 90,
  failure: 503,
  handle,
  error: (status) => authError(status, "unexpected_failure", "Service temporarily unavailable"),
};
