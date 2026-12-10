/**
 * The visitor id a request may act as, with claimed ids bound to their
 * account (Phase 8). Every route that reads or writes per-visitor data calls
 * `readVisitor` instead of `readVisitorClientId`.
 *
 * The rule, while accounts are on (`ACCOUNTS`):
 * - **Unclaimed (guest) ids** work exactly as before: whoever sends the id
 *   (`x-client-id`, `?client_id=`, or the legacy body field) acts as it.
 * - **A claimed id** — one in `client_claims` (an account's canonical id, or
 *   a device id merged into it) — is accepted only when the request also
 *   carries that account's sealed `mik_account` session cookie. Anything else
 *   (no session, a stranger's session) gets a 401 `{ code:
 *   "account_required" }` and no data. The cookie is sealed with
 *   `ACCOUNT_SESSION_SECRET`, and its session is confirmed with Supabase
 *   (`checkAccountSession`: at most once a minute per access token, and again
 *   once the token expires), so a replayed cookie stops working when its
 *   session is signed out or can't be refreshed. Supabase unreachable → 503.
 * - Accounts off, the accounts migration not applied, or no database: no
 *   binding (nothing can be claimed, or nobody could sign in to use a claim).
 *
 * Cost: one indexed lookup per visitor id, cached in memory — a claim is
 * permanent, so owners are kept (bounded LRU); "not claimed" is kept for
 * `UNCLAIMED_TTL_MS` (a claim made on another server instance binds within
 * that long; one made here binds at once through `rememberClaim`). A database
 * error other than a missing table fails closed (503).
 *
 * Exceptions: `/api/account` (status) and `/api/account/claim` keep their own
 * rules (the claim function answers `taken` for another account's id). The
 * app's own server-to-server calls carry no cookie, so they prove themselves
 * instead: `workerProof(clientId, scope)` is an HMAC (keyed by
 * `ACCOUNT_SESSION_SECRET`, which exists whenever the binding is on) sent as
 * `WORKER_HEADER`, and a route that expects it passes the same `scope` (the
 * Dig worker's tick: `dig-run:<id>`).
 *
 * Server only. Key exports: `readVisitor`, `isClaimedVisitor`, `rememberClaim`, `workerProof`,
 * `WORKER_HEADER`, `ACCOUNT_REQUIRED_CODE`, `forgetClaimCache`.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { checkAccountSession } from "@/lib/account/session";
import { accountsConfig } from "@/lib/account/supabase-auth";
import { isMissingSchemaError, warnMissingSchemaOnce } from "@/lib/db-errors";
import { createSupabaseServerClient } from "@/lib/supabase";
import { readVisitorClientId } from "@/lib/visitor-id";

export const ACCOUNT_REQUIRED_CODE = "account_required";

const UNCLAIMED_TTL_MS = 15_000;
const MISSING_TTL_MS = 5 * 60_000;
const MAX_ENTRIES = 10_000;

/** Visitor id → the account that claimed it (null: not claimed until `until`). */
const owners = new Map<string, { owner: string | null; until: number }>();

function remember(clientId: string, owner: string | null, until: number) {
  owners.delete(clientId);
  owners.set(clientId, { owner, until });
  for (const key of owners.keys()) {
    if (owners.size <= MAX_ENTRIES) break;
    owners.delete(key);
  }
}

/** Binds `clientId` to `userId` on this instance right away (after a claim or merge). */
export function rememberClaim(clientId: string, userId: string): void {
  remember(clientId, userId, Infinity);
}

/** Forgets every cached owner (tests). */
export function forgetClaimCache(): void {
  owners.clear();
}

type Owner = { ok: true; owner: string | null } | { ok: false };

async function claimOwner(clientId: string, now: number): Promise<Owner> {
  const cached = owners.get(clientId);
  if (cached && cached.until > now) return { ok: true, owner: cached.owner };
  const db = createSupabaseServerClient();
  if (!db) return { ok: true, owner: null };
  const { data, error } = await db.from("client_claims").select("user_id").eq("client_id", clientId).maybeSingle();
  if (error) {
    if (!isMissingSchemaError(error)) {
      console.error("[accounts] Couldn't check a visitor id's claim:", error.message);
      return { ok: false };
    }
    warnMissingSchemaOnce("accounts", error);
    remember(clientId, null, now + MISSING_TTL_MS);
    return { ok: true, owner: null };
  }
  const owner = (data as { user_id: string } | null)?.user_id ?? null;
  remember(clientId, owner, owner ? Infinity : now + UNCLAIMED_TTL_MS);
  return { ok: true, owner };
}

/** Whether an account has claimed `clientId`: true / false, or null when it couldn't be checked. */
export async function isClaimedVisitor(clientId: string, now = Date.now()): Promise<boolean | null> {
  const owner = await claimOwner(clientId, now);
  return owner.ok ? owner.owner != null : null;
}

const NO_STORE = { "Cache-Control": "no-store" };

export const WORKER_HEADER = "x-mixinkey-worker";

const hmac = (secret: string, clientId: string, scope: string) => createHmac("sha256", secret).update(`${scope}\u0000${clientId}`).digest("base64url");

/** The proof the app's own worker sends for `clientId` on `scope`, or null while the binding is off. */
export function workerProof(clientId: string, scope: string): string | null {
  const config = accountsConfig();
  return config.enabled && config.missing.length === 0 ? hmac(config.secret, clientId, scope) : null;
}

function isWorker(request: { headers: { get(name: string): string | null } }, secret: string, clientId: string, scope: string | undefined): boolean {
  const sent = scope ? request.headers.get(WORKER_HEADER) : null;
  if (!scope || !sent) return false;
  const expected = Buffer.from(hmac(secret, clientId, scope));
  const given = Buffer.from(sent);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * The request's visitor id (as `readVisitorClientId`: header, query, then
 * `bodyClientId`), or null when it sent none — or `denied`, the response to
 * send instead, when the id belongs to an account this request isn't signed
 * in as. `workerScope`: this route also accepts the app's own worker for
 * that scope (`workerProof`).
 */
export async function readVisitor(
  request: Parameters<typeof readVisitorClientId>[0],
  bodyClientId?: unknown,
  { workerScope, now = Date.now() }: { workerScope?: string; now?: number } = {}
): Promise<{ clientId: string | null; denied: Response | null }> {
  const clientId = readVisitorClientId(request, bodyClientId);
  const config = accountsConfig();
  if (!clientId || !config.enabled || config.missing.length > 0) return { clientId, denied: null };
  if (isWorker(request, config.secret, clientId, workerScope)) return { clientId, denied: null };
  const owner = await claimOwner(clientId, now);
  if (!owner.ok) {
    return { clientId: null, denied: NextResponse.json({ error: "Couldn't check this browser's data. Try again." }, { status: 503, headers: NO_STORE }) };
  }
  if (!owner.owner) return { clientId, denied: null };
  const session = await checkAccountSession(config, now);
  if (session.status === "unreachable") {
    return { clientId: null, denied: NextResponse.json({ error: "Couldn't check your sign-in. Try again." }, { status: 503, headers: NO_STORE }) };
  }
  if (session.status === "signed_in" && session.userId === owner.owner) return { clientId, denied: null };
  return {
    clientId: null,
    denied: NextResponse.json(
      { error: "This browser's data belongs to an account. Sign in on Settings to use it, or continue as a guest.", code: ACCOUNT_REQUIRED_CODE },
      { status: 401, headers: NO_STORE }
    ),
  };
}
