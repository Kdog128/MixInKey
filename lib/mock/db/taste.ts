/**
 * Mock mode's emulation of `update_taste_learned`
 * (`supabase/migrations/20261209100000_taste_learned_patch.sql`): replaces
 * the given top-level keys of the visitor's `learned` and sets (0: removes)
 * the given artist / style scores, leaving everything else as stored;
 * creates the profile with its defaults when there's none. Answers the new
 * `learned`.
 *
 * `thawTrackRpc` emulates `thaw_track` (`20261209160000_thaw_track.sql`):
 * refuses a stale plan (40001: the profile was Reset, the Dig 🔥/🧊 since it
 * aren't exactly the snapshot the plan replayed, or the 🧊 rows aren't all
 * there), else deletes the 🧊 rows and sets the scores, all or nothing.
 *
 * Used by `lib/mock/db/client.ts` (`RPC`). Key exports: `updateTasteLearned`,
 * `thawTrackRpc`.
 */
import { RpcError } from "@/lib/mock/db/claim";
import { MOCK_TABLES, materializeRow, type Row } from "@/lib/mock/db/schema";
import { markDirty, mockDb } from "@/lib/mock/db/store";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

export function updateTasteLearned({ p_client_id, p_set = {}, p_scores = {} }: Row): Record<string, unknown> {
  const clientId = typeof p_client_id === "string" ? p_client_id : "";
  if (!UUID_RE.test(clientId)) throw new RpcError("22023", "update_taste_learned: a visitor id (uuid) is required");
  if (!isObject(p_set) || !isObject(p_scores)) throw new RpcError("22023", "update_taste_learned: set and scores must be JSON objects");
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
  const next = { ...current, learned, updated_at: new Date().toISOString() };
  db.tables = { ...db.tables, taste_profiles: index >= 0 ? rows.map((row, i) => (i === index ? next : row)) : [...rows, next] };
  markDirty();
  return learned;
}

export function thawTrackRpc({ p_client_id, p_reaction_ids, p_reset_at, p_snapshot, p_scores = {} }: Row): number {
  const clientId = typeof p_client_id === "string" ? p_client_id : "";
  if (!UUID_RE.test(clientId)) throw new RpcError("22023", "thaw_track: a visitor id (uuid) is required");
  const ids = new Set(Array.isArray(p_reaction_ids) ? p_reaction_ids.map(String) : []);
  if (ids.size === 0 || !Array.isArray(p_snapshot)) throw new RpcError("22023", "thaw_track: the reactions to thaw and the ones the scores were replayed from are required");
  const snapshot = new Set(p_snapshot.map(String));

  const db = mockDb();
  const before = db.tables;
  try {
    const profile = db.tables.taste_profiles.find((row) => row.client_id === clientId);
    const learned = isObject(profile?.learned) ? profile.learned : {};
    if ((typeof learned.reset_at === "string" ? learned.reset_at : "") !== (typeof p_reset_at === "string" ? p_reset_at : "")) {
      throw new RpcError("40001", "thaw_track: the taste profile was reset meanwhile");
    }
    const mine = (row: Row) => row.client_id === clientId && row.context === "dig";
    const resetAt = typeof p_reset_at === "string" ? Date.parse(p_reset_at) : null;
    const replayable = db.tables.track_reactions.filter(
      (row) => mine(row) && (row.reaction === "fire" || row.reaction === "ice") && (resetAt == null || Date.parse(String(row.created_at)) > resetAt)
    );
    if (replayable.length !== snapshot.size || replayable.some((row) => !snapshot.has(String(row.id)))) {
      throw new RpcError("40001", "thaw_track: the reactions changed meanwhile");
    }
    const doomed = (row: Row) => mine(row) && row.reaction === "ice" && ids.has(String(row.id));
    const count = db.tables.track_reactions.filter(doomed).length;
    if (count !== ids.size) throw new RpcError("40001", "thaw_track: the track's reactions changed meanwhile");
    db.tables = { ...db.tables, track_reactions: db.tables.track_reactions.filter((row) => !doomed(row)) };
    updateTasteLearned({ p_client_id: clientId, p_set: {}, p_scores });
    markDirty();
    return count;
  } catch (err) {
    db.tables = before;
    markDirty();
    throw err;
  }
}
