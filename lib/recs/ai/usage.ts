/**
 * Daily run caps for paid AI calls, counted in `recs_ai_usage` through the
 * `recs_ai_take_run` function (migration
 * `supabase/migrations/20261209030000_recs_research.sql`) so a cap holds
 * across serverless instances. Without the table, or in mock mode, runs are
 * counted per instance in memory.
 */
import { createHash } from "node:crypto";
import { isMockMode } from "@/lib/recs/mock/providers";
import { createSupabaseServerClient } from "@/lib/supabase";

const memory = new Map<string, number>();
let tableMissing = false;

export const hashKey = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 32);

export function resetUsage(): void {
  memory.clear();
  tableMissing = false;
}

const today = () => new Date().toISOString().slice(0, 10);

/** Count one run against `scope` if it's under `cap` today; false means the cap is reached. */
export async function takeDailyRun(scope: string, cap: number): Promise<boolean> {
  if (cap <= 0) return false;
  const supabase = tableMissing || isMockMode() ? null : createSupabaseServerClient();
  if (supabase) {
    const { data, error } = await supabase.rpc("recs_ai_take_run", { p_scope: scope, p_cap: cap });
    if (!error) return data === true;
    tableMissing = /does not exist|schema cache|could not find/i.test(error.message);
    console.warn("[recs/ai] Usage counter unavailable; counting per instance:", error.message);
  }
  const key = `${today()}:${scope}`;
  const runs = memory.get(key) ?? 0;
  if (runs >= cap) return false;
  memory.set(key, runs + 1);
  return true;
}
