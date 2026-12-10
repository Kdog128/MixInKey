/**
 * Mock mode's emulation of `restore_backup_replace`
 * (`supabase/migrations/20261209090000_backup_restore_replace.sql`): the
 * visitor's rows in the named backed-up tables are swapped for the given
 * rows, all or nothing, and feed publications, share links and venue links of
 * gigs (and sessions) that come back are kept. The mock DB's tables are
 * copy-on-write, so the state before the call is the rollback point.
 *
 * Used by `lib/mock/db/client.ts` (`RPC`). Key export: `restoreBackupReplace`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { BACKUP_TABLES } from "@/lib/backup/format";
import { RpcError } from "@/lib/mock/db/claim";
import type { Row } from "@/lib/mock/db/schema";
import { markDirty, mockDb } from "@/lib/mock/db/store";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Failure = { code?: string; message: string } | null;

function check(error: Failure): void {
  if (error) throw new RpcError(error.code ?? "XX000", error.message);
}

export async function restoreBackupReplace(client: SupabaseClient, { p_client_id, p_tables }: Row): Promise<Record<string, number>> {
  const clientId = typeof p_client_id === "string" ? p_client_id : "";
  if (!UUID_RE.test(clientId)) throw new RpcError("22023", "restore_backup_replace: a visitor id (uuid) is required");
  if (!p_tables || typeof p_tables !== "object" || Array.isArray(p_tables)) throw new RpcError("22023", "restore_backup_replace: tables must be a JSON object");
  const tables = p_tables as Record<string, unknown>;
  for (const [name, rows] of Object.entries(tables)) {
    if (!(BACKUP_TABLES as readonly string[]).includes(name)) throw new RpcError("22023", `restore_backup_replace: ${name} is not a backed-up table`);
    if (!Array.isArray(rows)) throw new RpcError("22023", `restore_backup_replace: ${name} must be an array of rows`);
  }
  const named = BACKUP_TABLES.filter((name) => Object.hasOwn(tables, name));

  const db = mockDb();
  const before = db.tables;
  const ownSets = before.setlists.filter((s) => s.client_id === clientId).map((s) => s.id);
  const keptTokens = before.share_tokens.filter((s) => s.client_id === clientId && (s.gig_id != null || s.session_id != null));
  const keptPublications = before.gig_publications.filter((p) => p.client_id === clientId);
  const keptVenues = new Map(before.gigs.filter((g) => g.client_id === clientId && g.venue_id != null).map((g) => [g.id, g.venue_id]));
  const counts: Record<string, number> = {};
  try {
    for (const name of [...named].reverse()) {
      if (name === "setlist_tracks") {
        if (ownSets.length > 0) check((await client.from(name).delete().in("setlist_id", ownSets)).error);
      } else {
        check((await client.from(name).delete().eq("client_id", clientId)).error);
      }
    }
    for (const name of named) {
      const rows = tables[name] as Row[];
      if (name === "setlist_tracks") {
        const mine = new Set(mockDb().tables.setlists.filter((s) => s.client_id === clientId).map((s) => s.id));
        if (rows.some((row) => !mine.has(row.setlist_id))) {
          throw new RpcError("23503", "restore_backup_replace: a set track points at a set that is not this visitor's");
        }
      }
      const values = name === "setlist_tracks" ? rows : rows.map((row) => ({ ...row, client_id: clientId }));
      if (values.length > 0) check((await client.from(name).insert(values)).error);
      counts[name] = values.length;
    }
    const now = mockDb().tables;
    const gigBack = (id: unknown) => id == null || now.gigs.some((g) => g.id === id && g.client_id === clientId);
    const sessionBack = (id: unknown) => id == null || now.perform_sessions.some((s) => s.id === id && s.client_id === clientId);
    const tokens = keptTokens.filter((s) => gigBack(s.gig_id) && sessionBack(s.session_id) && !now.share_tokens.some((t) => t.token === s.token));
    if (tokens.length > 0) check((await client.from("share_tokens").insert(tokens)).error);
    if (named.includes("gigs")) {
      const publications = keptPublications.filter((p) => gigBack(p.gig_id) && !now.gig_publications.some((q) => q.gig_id === p.gig_id));
      if (publications.length > 0) check((await client.from("gig_publications").insert(publications)).error);
      for (const [gigId, venueId] of keptVenues) {
        if (!now.gigs.some((g) => g.id === gigId && g.client_id === clientId && g.venue_id == null)) continue;
        if (!now.venues.some((v) => v.id === venueId && v.client_id === clientId)) continue;
        check((await client.from("gigs").update({ venue_id: venueId }).eq("id", gigId)).error);
      }
    }
  } catch (err) {
    db.tables = before;
    markDirty();
    throw err;
  }
  return counts;
}
