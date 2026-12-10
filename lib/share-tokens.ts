/**
 * Read-only share tokens (`share_tokens`, Phase 1), server side: the live
 * token of a session or gig for one scope (minted on first ask, or fresh with
 * the old ones revoked on `rotate`), turning a scope off, and resolving a
 * token a stranger presents.
 *
 * Scopes used so far: `crowd` (a crowd screen on another device, per perform
 * session), `requests` (the guest request page, per perform or Chill
 * session), `collab` (the party playlist, per gig). A token opens only its own
 * scope; every caller checks `scope` on what `resolveShareToken` returns.
 *
 * The routes use the service key, so owner paths filter by the caller's
 * client_id (callers check the session or gig is theirs first) and public
 * paths by the token alone. Errors go through the caller's `fail` (each
 * feature has its own "needs the database update" message).
 *
 * Used by `lib/crowd/store.ts` and `lib/requests/store.ts`. Key exports:
 * `liveShareToken`, `currentShareToken`, `revokeShareTokens`,
 * `resolveShareToken`, `isShareToken`, `ShareScope`, `ShareOwner`,
 * `ResolvedShareToken`, `DbFail`.
 */
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

type Db = Pick<SupabaseClient, "from">;
export type DbFail = (error: { code?: string; message: string }, context: string) => never;

export type ShareScope = "crowd" | "requests" | "collab";
export type ShareOwner = { session_id: string } | { gig_id: string };

export interface ResolvedShareToken {
  client_id: string;
  scope: string;
  session_id: string | null;
  gig_id: string | null;
}

/** URL-safe, 144 random bits (the table wants at least 22 characters). */
const newToken = () => randomBytes(18).toString("base64url");

/** Tokens we make: base64url, 22–64 characters. Anything else is not worth a query. */
export const isShareToken = (token: string | undefined): token is string => typeof token === "string" && /^[A-Za-z0-9_-]{22,64}$/.test(token);

const ownerColumn = (owner: ShareOwner): ["session_id" | "gig_id", string] => ("session_id" in owner ? ["session_id", owner.session_id] : ["gig_id", owner.gig_id]);

const isLive = (row: { revoked_at: string | null; expires_at: string | null }, now: Date) => row.revoked_at == null && (row.expires_at == null || new Date(row.expires_at) > now);

export async function revokeShareTokens(db: Db, clientId: string, owner: ShareOwner, scope: ShareScope, fail: DbFail, now = new Date()): Promise<void> {
  const [column, id] = ownerColumn(owner);
  const { error } = await db.from("share_tokens").update({ revoked_at: now.toISOString() }).eq("client_id", clientId).eq(column, id).eq("scope", scope).is("revoked_at", null);
  if (error) fail(error, "revoke tokens");
}

/** The live token for `owner` + `scope`, or null when there is none. */
export async function currentShareToken(db: Db, clientId: string, owner: ShareOwner, scope: ShareScope, fail: DbFail, now = new Date()): Promise<string | null> {
  const [column, id] = ownerColumn(owner);
  const { data, error } = await db
    .from("share_tokens")
    .select("token, revoked_at, expires_at, created_at")
    .eq("client_id", clientId)
    .eq(column, id)
    .eq("scope", scope)
    .order("created_at", { ascending: false });
  if (error) fail(error, "load tokens");
  return ((data ?? []) as { token: string; revoked_at: string | null; expires_at: string | null }[]).find((row) => isLive(row, now))?.token ?? null;
}

/** Mints for a rotation whose token a rotation alongside revoked, before giving up. */
const ROTATE_ATTEMPTS = 3;

/**
 * The live token (minted when there is none), or a fresh one with the old ones
 * revoked when `rotate`; rotations that overlap all end on the newest token.
 * The caller checks ownership.
 */
export async function liveShareToken(
  db: Db,
  clientId: string,
  owner: ShareOwner,
  scope: ShareScope,
  fail: DbFail,
  { rotate = false, now = new Date() }: { rotate?: boolean; now?: Date } = {}
): Promise<string> {
  if (!rotate) return (await currentShareToken(db, clientId, owner, scope, fail, now)) ?? mint(db, clientId, owner, scope, fail);
  await revokeShareTokens(db, clientId, owner, scope, fail, now);
  // A rotation alongside can revoke this token before it's read back: mint again (its own token then competes as the newest).
  for (let attempt = 1; ; attempt++) {
    await mint(db, clientId, owner, scope, fail);
    const winner = await newestWins(db, clientId, owner, scope, fail, now);
    if (winner) return winner;
    if (attempt === ROTATE_ATTEMPTS) fail({ message: "Overlapping rotations kept revoking the new link" }, "rotate token");
  }
}

async function mint(db: Db, clientId: string, owner: ShareOwner, scope: ShareScope, fail: DbFail): Promise<string> {
  const token = newToken();
  const { error } = await db.from("share_tokens").insert({ token, client_id: clientId, scope, ...Object.fromEntries([ownerColumn(owner)]) });
  if (error) fail(error, "mint token");
  return token;
}

/**
 * After a rotation mints: a rotation running alongside could have minted its
 * token after this one's revoke. Keeps the newest live token (ties go to the
 * higher token, so every caller picks the same one), revokes the rest and
 * returns it; null when none is live (the alongside rotation revoked this
 * one's token and hasn't minted yet).
 */
async function newestWins(db: Db, clientId: string, owner: ShareOwner, scope: ShareScope, fail: DbFail, now: Date): Promise<string | null> {
  const [column, id] = ownerColumn(owner);
  const { data, error } = await db
    .from("share_tokens")
    .select("token, revoked_at, expires_at")
    .eq("client_id", clientId)
    .eq(column, id)
    .eq("scope", scope)
    .is("revoked_at", null)
    .order("created_at", { ascending: false })
    .order("token", { ascending: false });
  if (error) fail(error, "load tokens");
  const [winner = null, ...rest] = ((data ?? []) as { token: string; revoked_at: string | null; expires_at: string | null }[]).filter((row) => isLive(row, now)).map((row) => row.token);
  if (rest.length > 0) {
    const { error: revokeError } = await db.from("share_tokens").update({ revoked_at: now.toISOString() }).in("token", rest).is("revoked_at", null);
    if (revokeError) fail(revokeError, "revoke tokens");
  }
  return winner;
}

/** A live token of one of `scopes`, or null for an unknown, revoked, expired or other-scope token. */
export async function resolveShareToken(db: Db, token: string, scopes: readonly ShareScope[], fail: DbFail, now = new Date()): Promise<ResolvedShareToken | null> {
  const { data, error } = await db.from("share_tokens").select("client_id, session_id, gig_id, scope, revoked_at, expires_at").eq("token", token).maybeSingle();
  if (error) fail(error, "read token");
  const row = data as (ResolvedShareToken & { revoked_at: string | null; expires_at: string | null }) | null;
  if (!row || !(scopes as readonly string[]).includes(row.scope) || !isLive(row, now)) return null;
  return { client_id: row.client_id, scope: row.scope, session_id: row.session_id, gig_id: row.gig_id };
}
