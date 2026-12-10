import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agentConfig, reserveRun } from "@/lib/recs/agent/guardrails";
import { resetUsage, takeDailyRun } from "@/lib/recs/ai/usage";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ createSupabaseServerClient: () => ({ rpc }) }));

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "");
  vi.stubEnv("VERCEL", "1");
  resetUsage();
  rpc.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("daily run caps on the shared counter", () => {
  it("counts runs until the counter says the cap is reached", async () => {
    rpc.mockResolvedValueOnce({ data: true, error: null }).mockResolvedValueOnce({ data: false, error: null });
    expect(await takeDailyRun("scope", 1, { paid: true })).toBe(true);
    expect(await takeDailyRun("scope", 1, { paid: true })).toBe(false);
  });

  it("tells a capped visitor it's the cap while another request finds the counter down", async () => {
    let release!: () => void;
    const slow = new Promise<void>((resolve) => (release = resolve));
    rpc.mockImplementation(async (_fn: string, { p_scope }: { p_scope: string }) => {
      if (p_scope !== "agent:visitor:capped") return { data: null, error: { message: "connect timeout" } };
      await slow;
      return { data: false, error: null };
    });
    const config = { ...agentConfig(), provider: "anthropic" as const };
    const capped = reserveRun("capped", config);
    expect(await reserveRun("other", config)).toBe("unavailable");
    release();
    expect(await capped).toBe("visitor_cap");
  });
});
