/**
 * Claude access for the recommendation engine (web research now, the agent
 * later): which provider, which model, and the cost limits, all from env.
 *
 * Claude is called through the official Anthropic SDK, either directly
 * (`ANTHROPIC_API_KEY`) or through the Vercel AI Gateway's
 * Anthropic-compatible endpoint (`AI_GATEWAY_API_KEY`). `RECS_AI_PROVIDER`
 * forces one; otherwise the gateway wins when its key is set. With no key,
 * every AI feature reports itself unavailable instead of failing.
 */
import Anthropic from "@anthropic-ai/sdk";

export type AiProvider = "anthropic" | "gateway";
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface AiConfig {
  provider: AiProvider | null;
  /** `RECS_AI_MODEL`; the gateway names models `anthropic/…`. */
  model: string;
  /** Web research runs at `RECS_RESEARCH_EFFORT` (default low). */
  researchEffort: Effort;
  researchEnabled: boolean;
  /** Research lookups per day across all visitors (`RECS_RESEARCH_DAILY_CAP`, default 60). */
  researchDailyCap: number;
  researchTimeoutMs: number;
  /** Server-side refusal fallbacks; Anthropic API only (`RECS_AI_FALLBACKS`). */
  fallbacks: boolean;
}

const EFFORTS = new Set<Effort>(["low", "medium", "high", "xhigh", "max"]);

export const int = (value: string | undefined, fallback: number) => {
  const n = Number.parseInt(value ?? "", 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

export const flag = (value: string | undefined, fallback: boolean) =>
  value == null || value === "" ? fallback : !/^(0|false|off|no)$/i.test(value);

export const effortOf = (value: string | undefined, fallback: Effort): Effort => {
  const effort = value?.trim().toLowerCase() as Effort | undefined;
  return effort && EFFORTS.has(effort) ? effort : fallback;
};

function resolveProvider(env: NodeJS.ProcessEnv): AiProvider | null {
  const requested = env.RECS_AI_PROVIDER?.trim().toLowerCase();
  const gateway = Boolean(env.AI_GATEWAY_API_KEY?.trim());
  const anthropic = Boolean(env.ANTHROPIC_API_KEY?.trim());
  if (requested === "gateway") return gateway ? "gateway" : null;
  if (requested === "anthropic") return anthropic ? "anthropic" : null;
  return gateway ? "gateway" : anthropic ? "anthropic" : null;
}

/** Read on every call so env changes apply without a restart. */
export function aiConfig(env: NodeJS.ProcessEnv = process.env): AiConfig {
  const provider = resolveProvider(env);
  return {
    provider,
    model: env.RECS_AI_MODEL?.trim() || (provider === "gateway" ? "anthropic/claude-opus-5.5" : "claude-opus-5-5"),
    researchEffort: effortOf(env.RECS_RESEARCH_EFFORT, "low"),
    researchEnabled: flag(env.RECS_RESEARCH_ENABLED, true),
    researchDailyCap: int(env.RECS_RESEARCH_DAILY_CAP, 60),
    researchTimeoutMs: int(env.RECS_RESEARCH_TIMEOUT_MS, 50_000),
    fallbacks: flag(env.RECS_AI_FALLBACKS, true),
  };
}

export function createClaudeClient(config: Pick<AiConfig, "provider">): Anthropic | null {
  switch (config.provider) {
    case "gateway":
      return new Anthropic({ apiKey: process.env.AI_GATEWAY_API_KEY, authToken: null, baseURL: "https://ai-gateway.vercel.sh" });
    case "anthropic":
      return new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, authToken: null, baseURL: "https://api.anthropic.com" });
    default:
      return null;
  }
}

/** Request fields for refusal fallbacks, when the provider takes them. */
export function fallbackParams(config: Pick<AiConfig, "provider" | "fallbacks">) {
  return config.provider === "anthropic" && config.fallbacks
    ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
    : {};
}
