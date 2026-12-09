import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as historyRoute } from "@/app/api/history/route";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";

const A = "11111111-1111-4111-8111-111111111111";

function request(path: string, { method = "GET", body, clientId = A }: { method?: string; body?: unknown; clientId?: string | null } = {}) {
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers: { ...(clientId && { "x-client-id": clientId }), "content-type": "application/json" },
    ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
}
const rows = async (table: string) => (await createMockSupabaseClient().from(table).select("*").eq("client_id", A)).data ?? [];

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("MOCK_SEED", "none");
  resetMockDb();
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetMockDb();
});

describe("POST /api/history input validation (Zod)", () => {
  const post = (body: unknown, clientId: string | null = A) => historyRoute(request("/api/history", { method: "POST", body, clientId }));

  it("records a comparison, score clamped and rounded, visitor id from the legacy body field too", async () => {
    expect(await (await post({ track1_spotify_id: " sp-1 ", track2_spotify_id: "sp-2", score: 104.6 })).json()).toEqual({ ok: true });
    expect(await (await post({ track1_spotify_id: "sp-3", track2_spotify_id: "sp-4", score: -3, client_id: A }, null)).json()).toEqual({ ok: true });
    expect((await rows("comparison_history")).map((row) => [row.track1_spotify_id, row.track2_spotify_id, row.score]).sort()).toEqual([
      ["sp-1", "sp-2", 100],
      ["sp-3", "sp-4", 0],
    ]);
  });

  it.each([
    ["not JSON", "{oops", /./],
    ["no first track", { track2_spotify_id: "sp-2", score: 50 }, /^track1_spotify_id: /],
    ["a blank second track", { track1_spotify_id: "sp-1", track2_spotify_id: "  ", score: 50 }, /^track2_spotify_id: /],
    ["a score that isn't a number", { track1_spotify_id: "sp-1", track2_spotify_id: "sp-2", score: "90" }, /^score: /],
    ["no score", { track1_spotify_id: "sp-1", track2_spotify_id: "sp-2" }, /^score: /],
  ])("answers 400 for %s and records nothing", async (_label, body, error) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(error);
    expect(await rows("comparison_history")).toEqual([]);
  });
});
