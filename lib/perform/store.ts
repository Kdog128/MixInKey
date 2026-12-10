/**
 * Server-side perform log: `perform_sessions` and `perform_events`, always
 * scoped to one visitor's client_id (the routes use the service key, which
 * bypasses RLS, so every query here filters by client_id itself).
 *
 * A session may name a gig and a saved set; both must be the caller's (RLS
 * checks the gig but can't check the set — `setlists` predates RLS — so
 * this does both). Session and event ids are made in the browser, and writes
 * are idempotent on them: Perform mode queues the log locally and retries
 * uploads, so the same session or event may arrive twice.
 *
 * Ending a session that names a gig moves the gig to played (Phase 6),
 * unless it's already played or reviewed.
 *
 * Errors are `GigStoreError`s (`lib/gigs/store.ts`, mapped to HTTP by
 * `withGigsDb`): `needs_migration` when the perform tables aren't in the
 * database yet (logged once), `not_found`, or `db`.
 *
 * Used by `app/api/perform/**`. Key exports: `createSession`,
 * `listSessions`, `getSession`, `updateSession`, `appendEvents`,
 * `PERFORM_NEEDS_MIGRATION_MESSAGE`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingSchemaError, warnMissingSchemaOnce } from "@/lib/db-errors";
import { GigStoreError } from "@/lib/gigs/store";
import {
  EVENT_COLUMNS,
  SESSION_COLUMNS,
  type CreateSessionInput,
  type PerformEventInput,
  type PerformSession,
  type PerformSessionSummary,
  type StoredPerformEvent,
  type UpdateSessionInput,
} from "@/lib/perform/model";

type Db = Pick<SupabaseClient, "from">;
type DbError = { code?: string; message: string };

export const PERFORM_NEEDS_MIGRATION_MESSAGE =
  "The perform log needs a database update that hasn't been applied to this site yet. Perform mode keeps the log in this browser until it is.";

function fail(error: DbError, context: string): never {
  if (isMissingSchemaError(error)) {
    warnMissingSchemaOnce("perform", error);
    throw new GigStoreError("needs_migration", PERFORM_NEEDS_MIGRATION_MESSAGE);
  }
  console.error(`[perform] ${context} failed:`, error.message);
  throw new GigStoreError("db", error.message);
}

const notFound = (what: string) => new GigStoreError("not_found", `${what} not found`);

async function owns(db: Db, clientId: string, table: "gigs", id: string): Promise<boolean> {
  const { data, error } = await db.from(table).select("id").eq("id", id).eq("client_id", clientId).maybeSingle();
  if (error) fail(error, `check ${table}`);
  return data != null;
}

async function findSession(db: Db, clientId: string, id: string): Promise<PerformSession | null> {
  const { data, error } = await db.from("perform_sessions").select(SESSION_COLUMNS).eq("id", id).eq("client_id", clientId).maybeSingle();
  if (error) fail(error, "load session");
  return data as unknown as PerformSession | null;
}

async function sessionRow(db: Db, clientId: string, id: string): Promise<PerformSession> {
  const session = await findSession(db, clientId, id);
  if (!session) throw notFound("Session");
  return session;
}

/** A saved set's id as a new session may keep it: the caller's set, null once it's deleted, `not_found` for someone else's. */
async function sessionSet(db: Db, clientId: string, setlistId: string | null | undefined): Promise<string | null> {
  if (!setlistId) return null;
  const { data, error } = await db.from("setlists").select("client_id").eq("id", setlistId).maybeSingle();
  if (error) fail(error, "check setlists");
  if (!data) return null;
  if ((data as { client_id: string | null }).client_id !== clientId) throw notFound("Set");
  return setlistId;
}

/**
 * Creates the caller's session, idempotently: the outbox resends a create it
 * never heard back about, and the retry gets the session as it is, whatever
 * happened to its set since. A set deleted before the session got here is
 * left off (as the database does when a set is deleted later); another
 * visitor's gig or set is `not_found`.
 */
export async function createSession(db: Db, clientId: string, input: CreateSessionInput): Promise<PerformSession> {
  const existing = await findSession(db, clientId, input.id);
  if (existing) return existing;
  if (input.gig_id && !(await owns(db, clientId, "gigs", input.gig_id))) throw notFound("Gig");
  const setlist_id = await sessionSet(db, clientId, input.setlist_id);
  const { error } = await db
    .from("perform_sessions")
    .upsert({ ...input, setlist_id, client_id: clientId, status: "live" }, { onConflict: "id", ignoreDuplicates: true });
  if (error) fail(error, "create session");
  // An id taken by another visitor isn't found.
  return sessionRow(db, clientId, input.id);
}

export async function listSessions(db: Db, clientId: string, { gigId = null, limit = 50 }: { gigId?: string | null; limit?: number } = {}): Promise<PerformSessionSummary[]> {
  let query = db
    .from("perform_sessions")
    .select(`${SESSION_COLUMNS}, perform_events(count)`)
    .eq("client_id", clientId)
    .order("started_at", { ascending: false })
    .limit(limit);
  if (gigId) query = query.eq("gig_id", gigId);
  const { data, error } = await query;
  if (error) fail(error, "list sessions");
  return ((data ?? []) as unknown as (PerformSession & { perform_events: { count: number }[] | null })[]).map(
    ({ plan, settings: _settings, perform_events, ...session }) => ({
      ...session,
      plan_length: Array.isArray(plan) ? plan.length : 0,
      event_count: perform_events?.[0]?.count ?? 0,
    })
  );
}

export async function getSession(db: Db, clientId: string, id: string): Promise<{ session: PerformSession; events: StoredPerformEvent[] }> {
  const session = await sessionRow(db, clientId, id);
  const { data, error } = await db
    .from("perform_events")
    .select(EVENT_COLUMNS)
    .eq("session_id", id)
    .eq("client_id", clientId)
    .order("at", { ascending: true });
  if (error) fail(error, "load events");
  return { session, events: (data ?? []) as unknown as StoredPerformEvent[] };
}

/** Gig statuses a finished set moves on to played. */
const BEFORE_PLAYED = ["digging", "planned", "prepped"];

export async function updateSession(db: Db, clientId: string, id: string, input: UpdateSessionInput): Promise<PerformSession> {
  const session = await sessionRow(db, clientId, id);
  const ended_at = input.status === "ended" ? (input.ended_at ?? new Date().toISOString()) : null;
  const { error } = await db.from("perform_sessions").update({ status: input.status, ended_at }).eq("id", id).eq("client_id", clientId);
  if (error) fail(error, "update session");
  if (input.status === "ended" && session.gig_id && session.mode === "perform") {
    const played = await db.from("gigs").update({ status: "played" }).eq("id", session.gig_id).eq("client_id", clientId).in("status", BEFORE_PLAYED);
    if (played.error) fail(played.error, "mark gig played");
  }
  return sessionRow(db, clientId, id);
}

/** Logs `events` for the caller's session; an event already logged (same id) is left as it was. Returns how many were accepted. */
export async function appendEvents(db: Db, clientId: string, sessionId: string, events: PerformEventInput[]): Promise<number> {
  await sessionRow(db, clientId, sessionId);
  const rows = events.map((event) => ({ ...event, client_id: clientId, session_id: sessionId }));
  const { error } = await db.from("perform_events").upsert(rows, { onConflict: "id", ignoreDuplicates: true });
  if (error) fail(error, "log events");
  return rows.length;
}
