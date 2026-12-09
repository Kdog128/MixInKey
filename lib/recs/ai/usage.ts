/**
 * Daily run caps for paid AI calls, counted in `recs_ai_usage` through the
 * `recs_ai_take_run` function (migration
 * `supabase/migrations/20261209030000_recs_research.sql`) so a cap holds
 * across serverless instances. Without the table, or in mock mode, runs are
 * counted per instance in memory — except paid runs on Vercel, which stay off
 * until the shared counter exists, because per-instance counts would multiply
 * the cap by the number of instances.
 */
import { createHash } from "node:crypto";
import { isMockMode } from "@/lib/recs/mock/providers";
import { createSupabaseServerClient } from "@/lib/supabase";

const memory = new Map<string, number>();
let tableMissing = false;
let refusedWithoutCounter = false;

/** The last paid run was refused for want of the shared counter, not because a cap was reached. */
export const sharedCounterMissing = () => refusedWithoutCounter;

export const hashKey = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 32);

export function resetUsage(): void {
  memory.clear();
  tableMissing = false;
  refusedWithoutCounter = false;
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Count one run against `scope` if it's under `cap` today; false means the cap
 * is reached. A `paid` run on a multi-instance deployment (Vercel) needs the
 * shared counter and is refused without it.
 */
export async function takeDailyRun(scope: string, cap: number, { paid = false } = {}): Promise<boolean> {
  refusedWithoutCounter = false;
  if (cap <= 0) return false;
  const supabase = tableMissing || isMockMode() ? null : createSupabaseServerClient();
  if (supabase) {
    const { data, error } = await supabase.rpc("recs_ai_take_run", { p_scope: scope, p_cap: cap });
    if (!error) return data === true;
    tableMissing = /does not exist|schema cache|could not find/i.test(error.message);
    console.warn("[recs/ai] Usage counter unavailable:", error.message);
  }
  if (paid && process.env.VERCEL) {
    refusedWithoutCounter = true;
    return false;
  }
  const key = `${today()}:${scope}`;
  const runs = memory.get(key) ?? 0;
  if (runs >= cap) return false;
  memory.set(key, runs + 1);
  return true;
}
