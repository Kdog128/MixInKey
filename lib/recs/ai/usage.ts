/**
 * Daily run caps for paid AI calls, counted in `recs_ai_usage` through the
 * `recs_ai_take_run` function (migration
 * `supabase/migrations/20261209030000_recs_research.sql`) so a cap holds
 * across serverless instances. Without the table, or in mock mode, runs are
 * counted per instance in memory — except paid runs on Vercel, which stay off
 * until the shared counter exists, because per-instance counts would multiply
 * the cap by the number of instances.
 *
 * Key exports: `tryDailyRun` (counts a run, or says why it was refused),
 * `takeDailyRun` (the same as a yes/no), `hashKey`, `resetUsage`.
 */
import { createHash } from "node:crypto";
import { isMockMode } from "@/lib/recs/mock/providers";
import { createSupabaseServerClient } from "@/lib/supabase";

const memory = new Map<string, number>();
let tableMissing = false;

/** Why a run was refused: its cap is reached, or it's paid and there's no shared counter to count it on. */
export type RunRefusal = "cap" | "no_counter";

export const hashKey = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 32);

export function resetUsage(): void {
  memory.clear();
  tableMissing = false;
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Count one run against `scope` if it's under `cap` today; null means it was
 * counted. A `paid` run on a multi-instance deployment (Vercel) needs the
 * shared counter and is refused without it. The reason is per call, so
 * overlapping requests can't read each other's.
 */
export async function tryDailyRun(scope: string, cap: number, { paid = false } = {}): Promise<RunRefusal | null> {
  if (cap <= 0) return "cap";
  const supabase = tableMissing || isMockMode() ? null : createSupabaseServerClient();
  if (supabase) {
    const { data, error } = await supabase.rpc("recs_ai_take_run", { p_scope: scope, p_cap: cap });
    if (!error) return data === true ? null : "cap";
    tableMissing = /does not exist|schema cache|could not find/i.test(error.message);
    console.warn("[recs/ai] Usage counter unavailable:", error.message);
  }
  if (paid && process.env.VERCEL) return "no_counter";
  const key = `${today()}:${scope}`;
  const runs = memory.get(key) ?? 0;
  if (runs >= cap) return "cap";
  memory.set(key, runs + 1);
  return null;
}

/** `tryDailyRun` as a yes/no: true if the run was counted. */
export async function takeDailyRun(scope: string, cap: number, options: { paid?: boolean } = {}): Promise<boolean> {
  return (await tryDailyRun(scope, cap, options)) === null;
}
