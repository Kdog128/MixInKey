/**
 * Mock mode's emulation of `update_taste_learned`
 * (`supabase/migrations/20261209100000_taste_learned_patch.sql`): replaces
 * the given top-level keys of the visitor's `learned` and sets (0: removes)
 * the given artist / style scores, leaving everything else as stored;
 * creates the profile with its defaults when there's none. Answers the new
 * `learned` (20261209180000 adds `p_merge`, entries of an object-valued key, and `p_note`, put first in `notes`).
 *
 * `changeDigReactionsRpc` emulates `change_dig_reactions`
 * (`20261209160000_change_dig_reactions.sql`): refuses a stale plan (40001:
 * the profile was Reset, the Dig 🔥/🧊 since it aren't exactly the snapshot
 * the plan replayed, a row it replaces (`p_scope`) isn't among the ones it
 * removes, or the rows to remove aren't all there), else removes
 * and adds the reactions and sets the scores and notes, all or nothing.
 *
 * Used by `lib/mock/db/client.ts` (`RPC`). Key exports: `updateTasteLearned`,
 * `changeDigReactionsRpc`.
 */
import { RpcError } from "@/lib/mock/db/claim";
import type { MockQuery } from "@/lib/mock/db/client";
import { MOCK_TABLES, materializeRow, type Row } from "@/lib/mock/db/schema";
import { markDirty, mockDb } from "@/lib/mock/db/store";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

export function updateTasteLearned({ p_client_id, p_set = {}, p_scores = {}, p_merge = {}, p_note = null, p_max_notes = 30 }: Row): Record<string, unknown> {
  const clientId = typeof p_client_id === "string" ? p_client_id : "";
  if (!UUID_RE.test(clientId)) throw new RpcError("22023", "update_taste_learned: a visitor id (uuid) is required");
  if (!isObject(p_set) || !isObject(p_scores) || !isObject(p_merge)) throw new RpcError("22023", "update_taste_learned: set, scores and merge must be JSON objects");
  for (const [key, entries] of Object.entries(p_merge)) {
    if (!isObject(entries)) throw new RpcError("22023", `update_taste_learned: merge.${key} must be an object`);
  }
  for (const [kind, scores] of Object.entries(p_scores)) {
    if (kind !== "artists" && kind !== "styles") throw new RpcError("22023", `update_taste_learned: scores are for artists or styles, not ${kind}`);
    if (!isObject(scores)) throw new RpcError("22023", `update_taste_learned: scores.${kind} must be an object`);
    for (const [name, score] of Object.entries(scores)) {
      if (typeof score !== "number") throw new RpcError("22023", `update_taste_learned: scores.${kind}.${name} must be a number`);
    }
  }

  const db = mockDb();
  const rows = db.tables.taste_profiles;
  const index = rows.findIndex((row) => row.client_id === clientId);
  const current = index >= 0 ? rows[index] : materializeRow(MOCK_TABLES.taste_profiles, { client_id: clientId });
  const learned: Record<string, unknown> = { ...(isObject(current.learned) ? current.learned : {}), ...p_set };
  for (const [kind, scores] of Object.entries(p_scores as Record<string, Record<string, number>>)) {
    const map: Record<string, unknown> = { ...(isObject(learned[kind]) ? learned[kind] : {}) };
    for (const [name, score] of Object.entries(scores)) {
      if (score === 0) delete map[name];
      else map[name] = score;
    }
    learned[kind] = map;
  }
  for (const [key, entries] of Object.entries(p_merge as Record<string, Record<string, unknown>>)) {
    const map: Record<string, unknown> = { ...(isObject(learned[key]) ? learned[key] : {}) };
    for (const [name, value] of Object.entries(entries)) {
      if (value === null) delete map[name];
      else map[name] = value;
    }
    learned[key] = map;
  }
  if (typeof p_note === "string") {
    const notes = Array.isArray(learned.notes) ? learned.notes : [];
    learned.notes = [p_note, ...notes].slice(0, Math.max(1, typeof p_max_notes === "number" ? p_max_notes : 30));
  }
  const next = { ...current, learned, updated_at: new Date().toISOString() };
  db.tables = { ...db.tables, taste_profiles: index >= 0 ? rows.map((row, i) => (i === index ? next : row)) : [...rows, next] };
  markDirty();
  return learned;
}

export function changeDigReactionsRpc(
  from: (table: string) => MockQuery,
  { p_client_id, p_remove_ids, p_add = null, p_reset_at, p_snapshot, p_scores = {}, p_note = null, p_max_notes = 30, p_scope = null }: Row
): { removed: number; added_id: string | null } {
  const fn = "change_dig_reactions";
  const clientId = typeof p_client_id === "string" ? p_client_id : "";
  if (!UUID_RE.test(clientId)) throw new RpcError("22023", `${fn}: a visitor id (uuid) is required`);
  if (!Array.isArray(p_remove_ids) || !Array.isArray(p_snapshot) || (p_remove_ids.length === 0 && p_add == null)) {
    throw new RpcError("22023", `${fn}: a change and the reactions its scores were replayed from are required`);
  }
  const add = p_add == null ? null : isObject(p_add) && (p_add.context ?? "dig") === "dig" ? p_add : null;
  if (p_add != null && !add) throw new RpcError("22023", `${fn}: the reaction to add must be a Dig reaction`);
  const db = mockDb();
  if (typeof add?.gig_id === "string" && !db.tables.gigs.some((g) => g.id === add.gig_id && g.client_id === clientId)) {
    throw new RpcError("23503", `${fn}: the gig is not this visitor's`);
  }
  const removing = new Set(p_remove_ids.map(String));
  const snapshot = new Set(p_snapshot.map(String));

  const before = db.tables;
  try {
    const profile = db.tables.taste_profiles.find((row) => row.client_id === clientId);
    const learned = isObject(profile?.learned) ? profile.learned : {};
    if ((typeof learned.reset_at === "string" ? learned.reset_at : "") !== (typeof p_reset_at === "string" ? p_reset_at : "")) {
      throw new RpcError("40001", `${fn}: the taste profile was reset meanwhile`);
    }
    const mine = (row: Row) => row.client_id === clientId && row.context === "dig";
    const resetAt = typeof p_reset_at === "string" ? Date.parse(p_reset_at) : null;
    const replayable = db.tables.track_reactions.filter(
      (row) => mine(row) && (row.reaction === "fire" || row.reaction === "ice") && (resetAt == null || Date.parse(String(row.created_at)) > resetAt)
    );
    if (replayable.length !== snapshot.size || replayable.some((row) => !snapshot.has(String(row.id)))) {
      throw new RpcError("40001", `${fn}: the reactions changed meanwhile`);
    }
    const scope = isObject(p_scope) ? p_scope : null;
    const reactions = Array.isArray(scope?.reactions) ? scope.reactions.map(String) : [];
    const inScope = (row: Row) =>
      scope != null && row.spotify_id === scope.spotify_id && reactions.includes(String(row.reaction)) && (typeof scope.gig_id !== "string" || row.gig_id === scope.gig_id);
    if (db.tables.track_reactions.some((row) => mine(row) && inScope(row) && !removing.has(String(row.id)))) {
      throw new RpcError("40001", `${fn}: the track's reactions changed meanwhile`);
    }
    const doomed = (row: Row) => mine(row) && removing.has(String(row.id));
    const removed = db.tables.track_reactions.filter(doomed).length;
    if (removed !== removing.size) throw new RpcError("40001", `${fn}: the reactions to remove changed meanwhile`);
    db.tables = { ...db.tables, track_reactions: db.tables.track_reactions.filter((row) => !doomed(row)) };
    let addedId: string | null = null;
    if (add) {
      const { id: _id, created_at: _at, ...values } = add;
      const { data, error } = from("track_reactions").insert({ ...values, client_id: clientId, context: "dig" }).select("id").single().now();
      if (error) throw new RpcError(error.code, error.message);
      addedId = String((data as Row).id);
    }
    updateTasteLearned({ p_client_id: clientId, p_scores, p_note, p_max_notes });
    markDirty();
    return { removed, added_id: addedId };
  } catch (err) {
    db.tables = before;
    markDirty();
    throw err;
  }
}
