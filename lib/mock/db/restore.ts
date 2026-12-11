/**
 * Mock mode's emulation of `restore_backup_replace`
 * (`supabase/migrations/20261209090000_backup_restore_replace.sql`, venues
 * from `20261209130000_backup_restore_venues.sql`): the visitor's rows in the
 * named backed-up tables are swapped for the given rows, all or nothing, and
 * feed publications, share links and mashup ideas of gigs (and sessions and
 * sets) that come back are kept, and their venue links too when the file
 * doesn't carry venues, as the migration does. Every query runs at once
 * (`MockQuery.now`), so the whole call is one synchronous step: no other
 * request's write can land in the middle, and on failure the state before the
 * call (the tables are copy-on-write) is exactly what to put back.
 *
 * `restoreBackupMerge` emulates `restore_backup_merge`
 * (`20261209140000_backup_restore_merge.sql`) the same way: the planned rows
 * added (the taste profile upserted), all or nothing, nothing deleted.
 *
 * Used by `lib/mock/db/client.ts` (`RPC`). Key exports: `restoreBackupReplace`,
 * `restoreBackupMerge`.
 */
import { BACKUP_TABLES } from "@/lib/backup/format";
import type { MockQuery, MockResult } from "@/lib/mock/db/client";
import { RpcError } from "@/lib/mock/db/claim";
import type { Row } from "@/lib/mock/db/schema";
import { markDirty, mockDb } from "@/lib/mock/db/store";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Runs a write now; a database error aborts the restore. */
function run(query: MockQuery): void {
  const { error }: MockResult = query.now();
  if (error) throw new RpcError(error.code ?? "XX000", error.message);
}

type From = (table: string) => MockQuery;

/** The function's arguments checked as the migrations check them: the visitor id and the tables it names, in restore order. */
function readArgs(fn: string, { p_client_id, p_tables }: Row) {
  const clientId = typeof p_client_id === "string" ? p_client_id : "";
  if (!UUID_RE.test(clientId)) throw new RpcError("22023", `${fn}: a visitor id (uuid) is required`);
  if (!p_tables || typeof p_tables !== "object" || Array.isArray(p_tables)) throw new RpcError("22023", `${fn}: tables must be a JSON object`);
  const tables = p_tables as Record<string, Row[]>;
  for (const [name, rows] of Object.entries(tables)) {
    if (!(BACKUP_TABLES as readonly string[]).includes(name)) throw new RpcError("22023", `${fn}: ${name} is not a backed-up table`);
    if (!Array.isArray(rows)) throw new RpcError("22023", `${fn}: ${name} must be an array of rows`);
  }
  return { clientId, tables, named: BACKUP_TABLES.filter((name) => Object.hasOwn(tables, name)) };
}

/** Inserts the file's rows, parents first, under the visitor's id (set tracks must point at their sets); answers rows per table. */
function insertRows(fn: string, from: From, clientId: string, tables: Record<string, Row[]>, named: readonly string[], { upsertTaste = false } = {}) {
  const counts: Record<string, number> = {};
  for (const name of named) {
    const rows = tables[name];
    if (name === "setlist_tracks") {
      const mine = new Set(mockDb().tables.setlists.filter((s) => s.client_id === clientId).map((s) => s.id));
      if (rows.some((row) => !mine.has(row.setlist_id))) throw new RpcError("23503", `${fn}: a set track points at a set that is not this visitor's`);
    }
    const values = name === "setlist_tracks" ? rows : rows.map((row) => ({ ...row, client_id: clientId }));
    if (values.length > 0) run(name === "taste_profiles" && upsertTaste ? from(name).upsert(values, { onConflict: "client_id" }) : from(name).insert(values));
    counts[name] = values.length;
  }
  return counts;
}

/** Runs `restore` as one step: on any error the tables go back to how they were before it. */
function atomically<T>(restore: () => T): T {
  const db = mockDb();
  const before = db.tables;
  try {
    return restore();
  } catch (err) {
    db.tables = before;
    markDirty();
    throw err;
  }
}

export function restoreBackupMerge(from: From, args: Row): Record<string, number> {
  const { clientId, tables, named } = readArgs("restore_backup_merge", args);
  return atomically(() => insertRows("restore_backup_merge", from, clientId, tables, named, { upsertTaste: true }));
}

export function restoreBackupReplace(from: From, args: Row): Record<string, number> {
  const { clientId, tables, named } = readArgs("restore_backup_replace", args);
  const before = mockDb().tables;
  const ownSets = before.setlists.filter((s) => s.client_id === clientId).map((s) => s.id);
  const keptTokens = before.share_tokens.filter((s) => s.client_id === clientId && (s.gig_id != null || s.session_id != null));
  const keptPublications = before.gig_publications.filter((p) => p.client_id === clientId);
  const keptMashups = before.mashup_ideas.filter((m) => m.client_id === clientId);
  // A file that carries venues brings each gig's venue itself.
  const keptVenues = named.includes("venues") ? new Map() : new Map(before.gigs.filter((g) => g.client_id === clientId && g.venue_id != null).map((g) => [g.id, g.venue_id]));
  return atomically(() => {
    for (const name of [...named].reverse()) {
      if (name === "setlist_tracks") {
        if (ownSets.length > 0) run(from(name).delete().in("setlist_id", ownSets));
      } else {
        run(from(name).delete().eq("client_id", clientId));
      }
    }
    const counts = insertRows("restore_backup_replace", from, clientId, tables, named);
    const now = mockDb().tables;
    const gigBack = (id: unknown) => id == null || now.gigs.some((g) => g.id === id && g.client_id === clientId);
    const sessionBack = (id: unknown) => id == null || now.perform_sessions.some((s) => s.id === id && s.client_id === clientId);
    const tokens = keptTokens.filter((s) => gigBack(s.gig_id) && sessionBack(s.session_id) && !now.share_tokens.some((t) => t.token === s.token));
    if (tokens.length > 0) run(from("share_tokens").insert(tokens));
    if (named.includes("gigs")) {
      const publications = keptPublications.filter((p) => gigBack(p.gig_id) && !now.gig_publications.some((q) => q.gig_id === p.gig_id));
      if (publications.length > 0) run(from("gig_publications").insert(publications));
      // Mashup ideas cascade with their gig or set: put back those whose gig and set came back.
      const setBack = (id: unknown) => id == null || now.setlists.some((s) => s.id === id && s.client_id === clientId);
      const ideas = keptMashups.filter((m) => gigBack(m.gig_id) && setBack(m.setlist_id) && !now.mashup_ideas.some((n) => n.id === m.id));
      if (ideas.length > 0) run(from("mashup_ideas").insert(ideas));
      for (const [gigId, venueId] of keptVenues) {
        if (!now.gigs.some((g) => g.id === gigId && g.client_id === clientId && g.venue_id == null)) continue;
        if (!now.venues.some((v) => v.id === venueId && v.client_id === clientId)) continue;
        run(from("gigs").update({ venue_id: venueId }).eq("id", gigId));
      }
    }
    return counts;
  });
}
