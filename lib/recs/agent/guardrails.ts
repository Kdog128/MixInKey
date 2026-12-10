/**
 * Cost guardrails for the Claude recommendation agent: limits from env, daily
 * run caps per visitor and across the app (counted by `ai/usage.ts`, which
 * keeps paid runs off on Vercel until its table exists), and a result cache
 * per seed + context in `next_track_cache` under `agent:v1:` keys.
 */
import { aiConfig, effortOf, flag, int, type AiConfig, type Effort } from "@/lib/recs/ai/config";
import { countDailyRun } from "@/lib/recs/ai/usage";
import { isMockMode } from "@/lib/recs/mock/providers";
import { createSupabaseServerClient } from "@/lib/supabase";

export interface AgentConfig extends Omit<AiConfig, "provider"> {
  /** `mock` under `MOCK_APIS=1`: scripted Claude, no key needed. */
  provider: AiConfig["provider"] | "mock";
  enabled: boolean;
  effort: Effort;
  visitorDailyCap: number;
  globalDailyCap: number;
  maxToolCalls: number;
  maxIterations: number;
  timeoutMs: number;
  cacheTtlMs: number;
  webSearch: boolean;
}

/** Read on every call so env changes apply without a restart. */
export function agentConfig(env: NodeJS.ProcessEnv = process.env): AgentConfig {
  const ai = aiConfig(env);
  return {
    ...ai,
    provider: isMockMode() ? "mock" : ai.provider,
    enabled: flag(env.RECS_AGENT_ENABLED, true),
    effort: effortOf(env.RECS_AGENT_EFFORT, "medium"),
    visitorDailyCap: int(env.RECS_AGENT_VISITOR_DAILY_CAP, 5),
    globalDailyCap: int(env.RECS_AGENT_GLOBAL_DAILY_CAP, 100),
    maxToolCalls: int(env.RECS_AGENT_MAX_TOOL_CALLS, 20),
    maxIterations: int(env.RECS_AGENT_MAX_ITERATIONS, 10),
    timeoutMs: int(env.RECS_AGENT_TIMEOUT_MS, 45_000),
    cacheTtlMs: int(env.RECS_AGENT_CACHE_TTL_HOURS, 24) * 3_600_000,
    webSearch: flag(env.RECS_AGENT_WEB_SEARCH, true),
  };
}

export type PausedReason = "disabled" | "unavailable" | "visitor_cap" | "global_cap";

export const PAUSED_MESSAGES: Record<PausedReason, string> = {
  disabled: "AI picks are switched off.",
  unavailable: "AI picks aren’t set up on this server.",
  visitor_cap: "AI picks paused: you’ve used today’s AI picks. They’re back tomorrow.",
  global_cap: "AI picks paused for today: MixInKey hit its daily AI budget.",
};

/** Reserve one run for `visitorKey` (already hashed), or say why AI picks are paused. */
export async function reserveRun(visitorKey: string, config = agentConfig()): Promise<PausedReason | null> {
  if (!config.enabled) return "disabled";
  if (!config.provider) return "unavailable";
  const paid = config.provider !== "mock";
  // Visitor first, so a capped visitor doesn't spend the global budget.
  const visitor = await countDailyRun(`agent:visitor:${visitorKey}`, config.visitorDailyCap, { paid });
  if (visitor) return visitor === "no_shared_counter" ? "unavailable" : "visitor_cap";
  const global = await countDailyRun("agent:global", config.globalDailyCap, { paid });
  if (global) return global === "no_shared_counter" ? "unavailable" : "global_cap";
  return null;
}

const memoryCache = new Map<string, { value: unknown; expires: number }>();

export function resetAgentCache(): void {
  memoryCache.clear();
}

const db = () => (isMockMode() ? null : createSupabaseServerClient());

export async function readCachedResult<T>(key: string, ttlMs: number): Promise<T | null> {
  const hit = memoryCache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as T;
  const supabase = db();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from("next_track_cache")
      .select("result, created_at")
      .eq("cache_key", key)
      .maybeSingle();
    if (error || !data) return null;
    const age = Date.now() - Date.parse(data.created_at as string);
    return Number.isFinite(age) && age < ttlMs ? (data.result as T) : null;
  } catch {
    return null;
  }
}

export async function writeCachedResult(key: string, value: unknown, ttlMs: number): Promise<void> {
  memoryCache.set(key, { value, expires: Date.now() + ttlMs });
  const supabase = db();
  if (!supabase) return;
  try {
    const { error } = await supabase
      .from("next_track_cache")
      .upsert({ cache_key: key, result: value, created_at: new Date().toISOString() }, { onConflict: "cache_key" });
    if (error) console.warn("[recs/agent] Cache save failed:", error.message);
  } catch (err) {
    console.warn("[recs/agent] Cache save error:", err);
  }
}
