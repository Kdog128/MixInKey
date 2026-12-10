/**
 * Server-side mashup idea access (Phase 16), always scoped to one visitor's
 * client_id (the routes use the service key, which bypasses RLS).
 *
 * An idea is saved to a gig, a saved set, or both; both must be the
 * visitor's. A gig shows the ideas saved to it and to the sets linked to it.
 *
 * Errors are `GigStoreError`s (`lib/gigs/store.ts`): `needs_migration` when
 * `mashup_ideas` isn't in the database yet (logged once; the finder keeps
 * working), `not_found`, or `db`.
 *
 * Used by `app/api/mashup-ideas/**`. Key exports: `listIdeas`, `saveIdea`,
 * `deleteIdea`, `IDEAS_NEEDS_MIGRATION_MESSAGE`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingSchemaError, warnMissingSchemaOnce } from "@/lib/db-errors";
import { GigStoreError } from "@/lib/gigs/store";
import { IDEA_COLUMNS, toIdea, type MashupIdea, type SaveIdeaInput } from "@/lib/mashups/model";

type Db = Pick<SupabaseClient, "from">;
type DbError = { code?: string; message: string };
type Row = Record<string, unknown>;

export const IDEAS_NEEDS_MIGRATION_MESSAGE =
  "Saving mashup ideas needs a database update that hasn't been applied to this site yet. The finder still works.";

function fail(error: DbError, context: string): never {
  if (isMissingSchemaError(error)) {
    warnMissingSchemaOnce("mashup_ideas", error);
    throw new GigStoreError("needs_migration", IDEAS_NEEDS_MIGRATION_MESSAGE);
  }
  console.error(`[mashup-ideas] ${context} failed:`, error.message);
  throw new GigStoreError("db", error.message);
}

async function names(db: Db, clientId: string, table: "gigs" | "setlists", ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await db.from(table).select("id, name").eq("client_id", clientId).in("id", [...new Set(ids)]);
  if (error) fail(error, `load ${table}`);
  return new Map(((data ?? []) as Row[]).map((r) => [String(r.id), String(r.name)]));
}

async function withNames(db: Db, clientId: string, rows: Row[]): Promise<MashupIdea[]> {
  const ids = (column: string) => rows.flatMap((r) => (r[column] ? [String(r[column])] : []));
  const [gigs, sets] = await Promise.all([names(db, clientId, "gigs", ids("gig_id")), names(db, clientId, "setlists", ids("setlist_id"))]);
  return rows.map((row) => toIdea(row, { gigs, sets }));
}

/** The visitor's ideas, newest first; for a gig, the ones saved to it or to its linked sets. */
export async function listIdeas(db: Db, clientId: string, { gigId }: { gigId?: string } = {}): Promise<MashupIdea[]> {
  const ideas = () => db.from("mashup_ideas").select(IDEA_COLUMNS).eq("client_id", clientId);
  let rows: Row[];
  if (!gigId) {
    const { data, error } = await ideas().order("created_at", { ascending: false });
    if (error) fail(error, "list");
    rows = (data ?? []) as Row[];
  } else {
    const { data: sets, error: setError } = await db.from("setlists").select("id").eq("client_id", clientId).eq("gig_id", gigId);
    if (setError) fail(setError, "load the gig's sets");
    const setIds = ((sets ?? []) as Row[]).map((s) => String(s.id));
    const [byGig, bySet] = await Promise.all([
      ideas().eq("gig_id", gigId),
      setIds.length ? ideas().in("setlist_id", setIds) : Promise.resolve({ data: [], error: null }),
    ]);
    if (byGig.error) fail(byGig.error, "list the gig's ideas");
    if (bySet.error) fail(bySet.error, "list the set's ideas");
    rows = [...new Map([...(byGig.data ?? []), ...(bySet.data ?? [])].map((r) => [String((r as Row).id), r as Row])).values()].sort((a, b) =>
      String(b.created_at).localeCompare(String(a.created_at))
    );
  }
  return withNames(db, clientId, rows);
}

async function owns(db: Db, clientId: string, table: "gigs" | "setlists", id: string): Promise<void> {
  const { data, error } = await db.from(table).select("id").eq("id", id).eq("client_id", clientId).maybeSingle();
  if (error) fail(error, `check ${table}`);
  if (!data) throw new GigStoreError("not_found", table === "gigs" ? "Gig not found" : "Set not found");
}

export async function saveIdea(db: Db, clientId: string, input: SaveIdeaInput): Promise<MashupIdea> {
  if (input.gig_id) await owns(db, clientId, "gigs", input.gig_id);
  if (input.setlist_id) await owns(db, clientId, "setlists", input.setlist_id);
  const { data, error } = await db
    .from("mashup_ideas")
    .insert({
      client_id: clientId,
      gig_id: input.gig_id ?? null,
      setlist_id: input.setlist_id ?? null,
      instrumental: input.instrumental,
      vocal: input.vocal,
      key_shift: input.key_shift,
      note: input.note,
    })
    .select(IDEA_COLUMNS)
    .single();
  if (error) fail(error, "save");
  return (await withNames(db, clientId, [data as Row]))[0];
}

export async function deleteIdea(db: Db, clientId: string, id: string): Promise<void> {
  const { data, error } = await db.from("mashup_ideas").delete().eq("id", id).eq("client_id", clientId).select("id");
  if (error) fail(error, "delete");
  if (!data?.length) throw new GigStoreError("not_found", "Idea not found");
}
