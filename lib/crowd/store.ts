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
 * - `publishCrowdState`: the DJ screen's snapshot + heartbeat, merged into
 *   the session's current settings (compare-and-swap on `updated_at`, so a
 *   concurrent write of another key, like guest requests' now playing, isn't
 *   undone).
 * - `readCrowd`: what a token may see — the snapshot, how old the DJ's last
 *   heartbeat is, whether the set ended — or null for an unknown, revoked,
 *   expired or non-crowd token. Never client ids, session ids or the plan.
 *
 * The routes use the service key, so every query here filters by the
 * caller's client_id (owner paths) or by the token's own client_id (the
 * public read). A token opens nothing else; it can't write. The token
 * plumbing is `lib/share-tokens.ts`.
 *
 * Errors are `GigStoreError`s (`needs_migration` when the tables aren't in
 * the database yet, `not_found`, `db`), mapped by `withGigsDb`.
 *
 * Used by `app/api/perform/sessions/[id]/crowd*` and
 * `app/api/perform/crowd/[token]`. Key exports: `crowdToken`,
 * `revokeCrowdTokens`, `publishCrowdState`, `readCrowd`, `isCrowdToken`,
 * `CrowdRead`, `CROWD_NEEDS_MIGRATION_MESSAGE`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseCrowdState, type CrowdState } from "@/lib/crowd/protocol";
import { isMissingSchemaError, warnMissingSchemaOnce } from "@/lib/db-errors";
import { GigStoreError } from "@/lib/gigs/store";
import { isShareToken, liveShareToken, resolveShareToken, revokeShareTokens } from "@/lib/share-tokens";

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

/** Tokens we make: base64url, 22–64 characters. Anything else is not worth a query. */
export const isCrowdToken = isShareToken;

interface SessionSettings {
  settings: Record<string, unknown> | null;
  updated_at: string;
}

async function ownSession(db: Db, clientId: string, sessionId: string): Promise<SessionSettings> {
  const { data, error } = await db.from("perform_sessions").select("id, settings, updated_at").eq("id", sessionId).eq("client_id", clientId).maybeSingle();
  if (error) fail(error, "load session");
  if (!data) throw new GigStoreError("not_found", "Session not found. Start the set first: the link needs the set saved on the server.");
  return data as SessionSettings;
}

export async function revokeCrowdTokens(db: Db, clientId: string, sessionId: string, now = new Date()): Promise<void> {
  await ownSession(db, clientId, sessionId);
  await revokeShareTokens(db, clientId, { session_id: sessionId }, "crowd", fail, now);
}

export async function crowdToken(db: Db, clientId: string, sessionId: string, { rotate = false, now = new Date() } = {}): Promise<string> {
  await ownSession(db, clientId, sessionId);
  return liveShareToken(db, clientId, { session_id: sessionId }, "crowd", fail, { rotate, now });
}

/** Tries at writing the crowd's keys before giving up on a session whose settings keep changing under it. */
const SETTINGS_ATTEMPTS = 5;

/**
 * Writes `crowd` + `crowd_at` into the session's settings, leaving every other
 * key as it is on the server. Other writers share `settings` (guest requests'
 * `requests_now`, on every track change too), so the write only lands if the
 * row is unchanged since it was read (`updated_at`, bumped by a trigger);
 * otherwise it reads again and retries.
 */
export async function publishCrowdState(db: Db, clientId: string, sessionId: string, state: CrowdState, now = new Date()): Promise<void> {
  for (let attempt = 0; attempt < SETTINGS_ATTEMPTS; attempt++) {
    const session = await ownSession(db, clientId, sessionId);
    const settings = { ...(session.settings ?? {}), crowd: state, crowd_at: now.toISOString() };
    const { data, error } = await db
      .from("perform_sessions")
      .update({ settings })
      .eq("id", sessionId)
      .eq("client_id", clientId)
      .eq("updated_at", session.updated_at)
      .select("id");
    if (error) fail(error, "publish crowd state");
    if ((data ?? []).length > 0) return;
  }
  fail({ message: "the session's settings kept changing" }, "publish crowd state");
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
  const t = await resolveShareToken(db, token, ["crowd"], fail, now);
  if (!t?.session_id) return null;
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
