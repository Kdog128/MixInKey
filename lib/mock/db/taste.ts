/**
 * Mock mode's emulation of `update_taste_learned`
 * (`supabase/migrations/20261209100000_taste_learned_patch.sql`): replaces
 * the given top-level keys of the visitor's `learned` and sets (0: removes)
 * the given artist / style scores, leaving everything else as stored;
 * creates the profile with its defaults when there's none. Answers the new
 * `learned`.
 *
 * Used by `lib/mock/db/client.ts` (`RPC`). Key export: `updateTasteLearned`.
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
