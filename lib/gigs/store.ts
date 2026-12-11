/**
 * Server-side gig data access, always scoped to one visitor's client_id
 * (the routes use the service key, which bypasses RLS, so every query here
 * filters by client_id itself).
 *
 * A gig's sets are saved setlists whose `gig_id` points at it. Linking a set
 * to a gig that is still digging moves it to planned. A `prep` patch is
 * merged into the stored value and written only if the gig hasn't changed
 * since it was read (else re-read and re-merged), so concurrent Prep saves
 * don't drop each other's keys.
 *
 * Errors are `GigStoreError`s: `needs_migration` when the gig tables aren't
 * in the database yet (logged once), `not_found`, or `db`.
 *
 * Used by `app/api/gigs/**` through `lib/gigs/http.ts`. Key exports:
 * `listGigs`, `getGig`, `createGig`, `updateGig`, `deleteGig`,
 * `GigStoreError`, `NEEDS_MIGRATION_MESSAGE`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingSchemaError, warnMissingSchemaOnce } from "@/lib/db-errors";
import { mergePrep } from "@/lib/prep/model";
import {
  GIG_COLUMNS,
  toGig,
  type CreateGigInput,
  type Gig,
  type GigSet,
  type UpdateGigInput,
} from "@/lib/gigs/model";

type Db = Pick<SupabaseClient, "from">;
type DbError = { code?: string; message: string };

export const NEEDS_MIGRATION_MESSAGE =
  "Gigs need a database update that hasn't been applied to this site yet. Everything else keeps working.";

export class GigStoreError extends Error {
  constructor(
    readonly code: "needs_migration" | "not_found" | "db",
    message: string
  ) {
    super(message);
  }
}

function fail(error: DbError, context: string): never {
  if (isMissingSchemaError(error)) {
    warnMissingSchemaOnce("gigs", error);
    throw new GigStoreError("needs_migration", NEEDS_MIGRATION_MESSAGE);
  }
  console.error(`[gigs] ${context} failed:`, error.message);
  throw new GigStoreError("db", error.message);
}

const notFound = (what = "Gig") => new GigStoreError("not_found", `${what} not found`);

async function setsByGig(db: Db, clientId: string, gigIds: string[]): Promise<Map<string, GigSet[]>> {
  const byGig = new Map<string, GigSet[]>();
  if (gigIds.length === 0) return byGig;
  const { data, error } = await db
    .from("setlists")
    .select("id, name, created_at, gig_id, setlist_tracks(count)")
    .eq("client_id", clientId)
    .in("gig_id", gigIds)
    .order("created_at", { ascending: false });
  if (error) fail(error, "load sets");
  for (const row of (data ?? []) as Record<string, unknown>[]) {
    const count = (row.setlist_tracks as { count: number }[] | null)?.[0]?.count ?? 0;
    const gigId = String(row.gig_id);
    byGig.set(gigId, [
      ...(byGig.get(gigId) ?? []),
      { id: String(row.id), name: String(row.name), created_at: String(row.created_at), track_count: count },
    ]);
  }
  return byGig;
}

async function gigRow(db: Db, clientId: string, id: string): Promise<Record<string, unknown>> {
  const { data, error } = await db
    .from("gigs")
    .select(GIG_COLUMNS)
    .eq("id", id)
    .eq("client_id", clientId)
    .maybeSingle();
  if (error) fail(error, "load");
  if (!data) throw notFound();
  return data as Record<string, unknown>;
}

export async function listGigs(db: Db, clientId: string): Promise<Gig[]> {
  const { data, error } = await db
    .from("gigs")
    .select(GIG_COLUMNS)
    .eq("client_id", clientId)
    .order("created_at", { ascending: false });
  if (error) fail(error, "list");
  const rows = (data ?? []) as Record<string, unknown>[];
  const sets = await setsByGig(db, clientId, rows.map((row) => String(row.id)));
  return rows.map((row) => toGig(row, sets.get(String(row.id))));
}

export async function getGig(db: Db, clientId: string, id: string): Promise<Gig> {
  const row = await gigRow(db, clientId, id);
  const sets = await setsByGig(db, clientId, [id]);
  return toGig(row, sets.get(id));
}

export async function createGig(db: Db, clientId: string, input: CreateGigInput): Promise<Gig> {
  const { data, error } = await db
    .from("gigs")
    .insert({ ...input, client_id: clientId })
    .select(GIG_COLUMNS)
    .single();
  if (error) fail(error, "create");
  return toGig(data as Record<string, unknown>);
}

async function setGigOfSet(db: Db, clientId: string, setId: string, gigId: string | null, onlyFromGig?: string) {
  let query = db.from("setlists").update({ gig_id: gigId }).eq("id", setId).eq("client_id", clientId);
  if (onlyFromGig) query = query.eq("gig_id", onlyFromGig);
  const { data, error } = await query.select("id");
  if (error) fail(error, "link set");
  if (!data?.length) throw notFound("Saved set");
}

/** Throws not_found unless `setId` is the visitor's saved set (and on gig `onGig`, when given). */
async function checkSet(db: Db, clientId: string, setId: string, onGig?: string) {
  let query = db.from("setlists").select("id").eq("id", setId).eq("client_id", clientId);
  if (onGig) query = query.eq("gig_id", onGig);
  const { data, error } = await query.maybeSingle();
  if (error) fail(error, "load set");
  if (!data) throw notFound("Saved set");
}

/** Times a prep save re-reads and re-merges after another save changed the gig first. */
const PREP_RETRIES = 5;

export async function updateGig(db: Db, clientId: string, id: string, patch: UpdateGigInput): Promise<Gig> {
  const { link_set_id, unlink_set_id, prep, ...rest } = patch;
  let current = await gigRow(db, clientId, id);
  const fields: Record<string, unknown> = { ...rest };

  // Linking one set and unlinking another: check both first, so a bad id leaves neither changed.
  if (link_set_id && unlink_set_id) await Promise.all([checkSet(db, clientId, link_set_id), checkSet(db, clientId, unlink_set_id, id)]);
  if (link_set_id) {
    await setGigOfSet(db, clientId, link_set_id, id);
    if (!fields.status && current.status === "digging") fields.status = "planned";
  }
  if (unlink_set_id) await setGigOfSet(db, clientId, unlink_set_id, null, id);

  if (prep) {
    // `prep` is one jsonb value the checklist, the library match and the export dialog all save into:
    // merge into the copy just read and write only if nobody saved in between, else read again.
    for (let attempt = 0; ; attempt++) {
      const { data, error } = await db
        .from("gigs")
        .update({ ...fields, prep: mergePrep(current.prep, prep) })
        .eq("id", id)
        .eq("client_id", clientId)
        .eq("updated_at", current.updated_at)
        .select("id");
      if (error) fail(error, "update");
      if (data?.length) break;
      if (attempt === PREP_RETRIES) throw new GigStoreError("db", "The gig kept changing while saving. Try again.");
      current = await gigRow(db, clientId, id);
    }
  } else if (Object.keys(fields).length > 0) {
    const { error } = await db.from("gigs").update(fields).eq("id", id).eq("client_id", clientId);
    if (error) fail(error, "update");
  }
  return getGig(db, clientId, id);
}

export async function deleteGig(db: Db, clientId: string, id: string): Promise<{ id: string; name: string }> {
  // Its research runs stay (gig_id set null) so the spend caps still count them; stop the unfinished ones first.
  const { error: cancelError } = await db
    .from("research_runs")
    .update({ status: "cancelled", finished_at: new Date().toISOString(), lease_owner: null, lease_expires_at: null, stage: "Gig deleted" })
    .eq("gig_id", id)
    .eq("client_id", clientId)
    .in("status", ["queued", "running"]);
  // Without Dig's tables (its migration not applied) there's nothing to stop.
  if (cancelError && !isMissingSchemaError(cancelError)) fail(cancelError, "delete");
  const { data, error } = await db
    .from("gigs")
    .delete()
    .eq("id", id)
    .eq("client_id", clientId)
    .select("id, name");
  if (error) fail(error, "delete");
  const row = (data as { id: string; name: string }[] | null)?.[0];
  if (!row) throw notFound();
  return row;
}
