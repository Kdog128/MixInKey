import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as react } from "@/app/api/recommendations/react/route";
import { POST as next } from "@/app/api/recommendations/next-track/route";
import { resetMockDb } from "@/lib/mock/db/store";
import { TRACK_1, TRACK_2 } from "@/lib/recs/mock/fixtures";
import { VISITOR_ID_HEADER } from "@/lib/visitor-id";

const CLIENT = "44444444-4444-4444-8444-444444444444";
const call = (handler: (r: NextRequest) => Promise<Response>, path: string, body: unknown, clientId: string | null = CLIENT) =>
  handler(
    new NextRequest(`http://localhost/api/recommendations/${path}`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: clientId ? { [VISITOR_ID_HEADER]: clientId } : {},
    })
  );

const pair = {
  track2: { spotify_id: TRACK_2.id, camelot: TRACK_2.camelot, bpm: TRACK_2.bpm, name: TRACK_2.name, artist: TRACK_2.artists.join(", ") },
  paired_with: { spotify_id: TRACK_1.id, name: TRACK_1.name, artist: TRACK_1.artists.join(", "), album: TRACK_1.album },
};
const names = async (res: Response) => ((await res.json()).tracks as Array<{ name: string }>).map((t) => t.name);

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_SEED", "0");
  vi.stubEnv("MOCK_DB_FILE", "");
  resetMockDb();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetMockDb();
});

describe("POST /api/recommendations/react", () => {
  it("🔥 and 🧊 reorder that visitor's What's Next, and no one else's", async () => {
    const before = await names(await call(next, "next-track", pair));
    expect(before).toEqual(["Static Bloom (Extended Mix)", "Inside Out (John Summit Remix)", "Hold The Floor (Extended Mix)"]);

    const fire = await call(react, "react", { track: { spotify_id: "mock-hold-the-floor", name: "Hold The Floor", artist: "Duskline" }, reaction: "fire" });
    expect(await fire.json()).toEqual({ reaction: "fire" });
    await call(react, "react", { track: { spotify_id: "mock-late-checkout", name: "Late Checkout", artist: "Kilo Harbor" }, reaction: "ice" });

    expect(await names(await call(next, "next-track", pair))).toEqual(["Static Bloom (Extended Mix)", "Hold The Floor (Extended Mix)", "Inside Out (John Summit Remix)"]);
    expect(await names(await call(next, "next-track", pair, "55555555-5555-4555-8555-555555555555"))).toEqual(before);
  });

  it("counts the browser's 🔥/🧊 from the Set Planner without an account", async () => {
    const res = await call(next, "next-track", { ...pair, reactions: { "mock-static-bloom": "ice" } }, null);
    expect(await names(res)).not.toContain("Static Bloom (Extended Mix)");
  });

  it("needs a client id and a valid body", async () => {
    expect((await call(react, "react", { track: { spotify_id: "x", name: "X", artist: "Y" }, reaction: "fire" }, null)).status).toBe(400);
    expect((await call(react, "react", { track: { spotify_id: "x", name: "X", artist: "Y" }, reaction: "meh" })).status).toBe(400);
  });
});
