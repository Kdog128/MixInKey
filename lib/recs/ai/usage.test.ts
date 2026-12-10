import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agentConfig, reserveRun } from "@/lib/recs/agent/guardrails";
import { resetUsage, takeDailyRun, tryDailyRun } from "@/lib/recs/ai/usage";

// A shared counter whose answers arrive out of order: the visitor's (at its cap) after another call's failure.
const { rpc } = vi.hoisted(() => ({
  rpc: async (_name: string, { p_scope }: { p_scope: string }) => {
    if (p_scope === "research") return { data: null, error: { message: "connection reset" } };
    await new Promise((r) => setTimeout(r, 20));
    return { data: false, error: null };
  },
}));
vi.mock("@/lib/supabase", () => ({ createSupabaseServerClient: () => ({ rpc }) }));

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "");
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("ANTHROPIC_API_KEY", "test");
  resetUsage();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("daily run caps", () => {
  it("says why each run was refused, and takeDailyRun answers yes/no", async () => {
    expect(await tryDailyRun("agent:visitor:a", 5, { paid: true })).toBe("cap");
    expect(await tryDailyRun("research", 5, { paid: true })).toBe("no_counter");
    expect(await tryDailyRun("anything", 0)).toBe("cap");
    expect(await takeDailyRun("agent:visitor:a", 5, { paid: true })).toBe(false);
  });

  it("reports a capped visitor as capped even when an overlapping call loses the counter", async () => {
    const [paused] = await Promise.all([reserveRun("a", agentConfig()), tryDailyRun("research", 5, { paid: true })]);
    expect(paused).toBe("visitor_cap");
  });
});
