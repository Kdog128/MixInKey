/**
 * Mock mode's emulation of `patch_taste_learned`
 * (`supabase/migrations/20261209180000_taste_learned_merge.sql`):
 * replaces the given top-level keys of the visitor's `learned` (`p_set`) and
 * sets the given entries of object-valued keys (`p_merge`; null removes
 * one), leaving everything else as stored; creates the profile with its
 * defaults when there's none, and moves `updated_at` on like the trigger.
 * Answers the new `learned`.
 *
 * Used by `lib/mock/db/client.ts` (`RPC`). Key export: `patchTasteLearned`.
 */
import { RpcError } from "@/lib/mock/db/claim";
import { MOCK_TABLES, materializeRow, touchedAt, type Row } from "@/lib/mock/db/schema";
import { markDirty, mockDb } from "@/lib/mock/db/store";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

export function patchTasteLearned({ p_client_id, p_set = {}, p_merge = {} }: Row): Record<string, unknown> {
  const clientId = typeof p_client_id === "string" ? p_client_id : "";
  if (!UUID_RE.test(clientId)) throw new RpcError("22023", "patch_taste_learned: a visitor id (uuid) is required");
  if (!isObject(p_set) || !isObject(p_merge)) throw new RpcError("22023", "patch_taste_learned: set and merge must be JSON objects");
  for (const [key, entries] of Object.entries(p_merge)) {
    if (!isObject(entries)) throw new RpcError("22023", `patch_taste_learned: merge.${key} must be an object`);
  }

  const db = mockDb();
  const rows = db.tables.taste_profiles;
  const index = rows.findIndex((row) => row.client_id === clientId);
  const current = index >= 0 ? rows[index] : materializeRow(MOCK_TABLES.taste_profiles, { client_id: clientId });
  const learned: Record<string, unknown> = { ...(isObject(current.learned) ? current.learned : {}), ...p_set };
  for (const [key, entries] of Object.entries(p_merge as Record<string, Record<string, unknown>>)) {
    const map: Record<string, unknown> = { ...(isObject(learned[key]) ? learned[key] : {}) };
    for (const [name, value] of Object.entries(entries)) {
      if (value === null) delete map[name];
      else map[name] = value;
    }
    learned[key] = map;
  }
  const next = { ...current, learned, updated_at: index >= 0 ? touchedAt(current.updated_at) : current.updated_at };
  db.tables = { ...db.tables, taste_profiles: index >= 0 ? rows.map((row, i) => (i === index ? next : row)) : [...rows, next] };
  markDirty();
  return learned;
}
