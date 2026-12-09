/**
 * The crowd screen on another device, server side: read-only crowd tokens
 * for a perform session (`share_tokens`, scope `crowd`), the DJ screen's
 * latest `CrowdState` kept on the session (`perform_sessions.settings.crowd`,
 * with `crowd_at`, its heartbeat), and the public read through a token.
 *
 * - `crowdToken`: the session's live crowd token, minted when it has none
 *   (or always, revoking the old ones, with `rotate`). The session must be
 *   the caller's.
 * - `revokeCrowdTokens`: stop sharing (every live crowd token of the session).
 * - `publishCrowdState`: the DJ screen's snapshot + heartbeat.
 * - `readCrowd`: what a token may see — the snapshot, how old the DJ's last
 *   heartbeat is, whether the set ended — or null for an unknown, revoked,
 *   expired or non-crowd token. Never client ids, session ids or the plan.
 *
 * The routes use the service key, so every query here filters by the
 * caller's client_id (owner paths) or by the token's own client_id (the
 * public read). A token opens nothing else; it can't write.
 *
 * Errors are `GigStoreError`s (`needs_migration` when the tables aren't in
 * the database yet, `not_found`, `db`), mapped by `withGigsDb`.
 *
 * Used by `app/api/perform/sessions/[id]/crowd*` and
 * `app/api/perform/crowd/[token]`. Key exports: `crowdToken`,
 * `revokeCrowdTokens`, `publishCrowdState`, `readCrowd`, `isCrowdToken`,
 * `CrowdRead`, `CROWD_NEEDS_MIGRATION_MESSAGE`.
 */
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseCrowdState, type CrowdState } from "@/lib/crowd/protocol";
import { isMissingSchemaError, warnMissingSchemaOnce } from "@/lib/db-errors";
import { GigStoreError } from "@/lib/gigs/store";

type Db = Pick<SupabaseClient, "from">;
type DbError = { code?: string; message: string };

export const CROWD_NEEDS_MIGRATION_MESSAGE =
  "A crowd screen on another device needs a database update that hasn't been applied to this site yet. The crowd screen on this device works without it.";

function fail(error: DbError, context: string): never {
  if (isMissingSchemaError(error)) {
    warnMissingSchemaOnce("crowd", error);
    throw new GigStoreError("needs_migration", CROWD_NEEDS_MIGRATION_MESSAGE);
  }
  console.error(`[crowd] ${context} failed:`, error.message);
  throw new GigStoreError("db", error.message);
}

/** URL-safe, 144 random bits (the table wants at least 22 characters). */
const newToken = () => randomBytes(18).toString("base64url");

/** Tokens we make: base64url, 22–64 characters. Anything else is not worth a query. */
export const isCrowdToken = (token: string | undefined): token is string => typeof token === "string" && /^[A-Za-z0-9_-]{22,64}$/.test(token);

async function ownSession(db: Db, clientId: string, sessionId: string): Promise<{ settings: Record<string, unknown> | null }> {
  const { data, error } = await db.from("perform_sessions").select("id, settings").eq("id", sessionId).eq("client_id", clientId).maybeSingle();
  if (error) fail(error, "load session");
  if (!data) throw new GigStoreError("not_found", "Session not found. Start the set first: the link needs the set saved on the server.");
  return data as { settings: Record<string, unknown> | null };
}

function live(row: { revoked_at: string | null; expires_at: string | null }, now: Date): boolean {
  return row.revoked_at == null && (row.expires_at == null || new Date(row.expires_at) > now);
}

export async function revokeCrowdTokens(db: Db, clientId: string, sessionId: string, now = new Date()): Promise<void> {
  await ownSession(db, clientId, sessionId);
  const { error } = await db
    .from("share_tokens")
    .update({ revoked_at: now.toISOString() })
    .eq("client_id", clientId)
    .eq("session_id", sessionId)
    .eq("scope", "crowd")
    .is("revoked_at", null);
  if (error) fail(error, "revoke tokens");
}

export async function crowdToken(db: Db, clientId: string, sessionId: string, { rotate = false, now = new Date() } = {}): Promise<string> {
  await ownSession(db, clientId, sessionId);
  if (rotate) await revokeCrowdTokens(db, clientId, sessionId, now);
  else {
    const { data, error } = await db
      .from("share_tokens")
      .select("token, revoked_at, expires_at, created_at")
      .eq("client_id", clientId)
      .eq("session_id", sessionId)
      .eq("scope", "crowd")
      .order("created_at", { ascending: false });
    if (error) fail(error, "load tokens");
    const current = ((data ?? []) as { token: string; revoked_at: string | null; expires_at: string | null }[]).find((row) => live(row, now));
    if (current) return current.token;
  }
  const token = newToken();
  const { error } = await db.from("share_tokens").insert({ token, client_id: clientId, session_id: sessionId, scope: "crowd" });
  if (error) fail(error, "mint token");
  return token;
}

export async function publishCrowdState(db: Db, clientId: string, sessionId: string, state: CrowdState, now = new Date()): Promise<void> {
  const session = await ownSession(db, clientId, sessionId);
  const settings = { ...(session.settings ?? {}), crowd: state, crowd_at: now.toISOString() };
  const { error } = await db.from("perform_sessions").update({ settings }).eq("id", sessionId).eq("client_id", clientId);
  if (error) fail(error, "publish crowd state");
}

export interface CrowdRead {
  /** For the server's own bookkeeping (`screens.ts`); never sent to the crowd. */
  sessionId: string;
  state: CrowdState | null;
  /** Ms since the DJ screen last published (its heartbeat); null before it ever did. */
  ageMs: number | null;
  ended: boolean;
}

export async function readCrowd(db: Db, token: string, now = new Date()): Promise<CrowdRead | null> {
  const { data: row, error } = await db.from("share_tokens").select("client_id, session_id, scope, revoked_at, expires_at").eq("token", token).maybeSingle();
  if (error) fail(error, "read token");
  const t = row as { client_id: string; session_id: string | null; scope: string; revoked_at: string | null; expires_at: string | null } | null;
  if (!t || t.scope !== "crowd" || !t.session_id || !live(t, now)) return null;
  const { data, error: sessionError } = await db.from("perform_sessions").select("settings, status").eq("id", t.session_id).eq("client_id", t.client_id).maybeSingle();
  if (sessionError) fail(sessionError, "read session");
  if (!data) return null;
  const { settings, status } = data as { settings: { crowd?: unknown; crowd_at?: string } | null; status: string };
  const at = settings?.crowd_at ? Date.parse(settings.crowd_at) : Number.NaN;
  return {
    sessionId: t.session_id,
    state: parseCrowdState(settings?.crowd),
    ageMs: Number.isFinite(at) ? Math.max(0, now.getTime() - at) : null,
    ended: status === "ended",
  };
}
