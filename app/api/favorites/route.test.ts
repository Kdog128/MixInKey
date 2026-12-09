import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listRoute, PUT as putRoute } from "@/app/api/favorites/route";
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
const put = (body: unknown) => putRoute(request("/api/favorites", { method: "PUT", body }));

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

describe("PUT /api/favorites input validation (Zod)", () => {
  it("stores rows of any age leniently: legacy key field, wrong-typed fields emptied, rows without an id dropped, duplicates once", async () => {
    const res = await put({
      tracks: [
        { spotify_id: " sp-1 ", name: "One", artist: "A", bpm: 124, key: "A minor", camelot: "8A", image: " https://i/1.jpg ", saved_at: "2026-12-01T00:00:00Z" },
        { spotify_id: "sp-2", name: 7, artist: null, bpm: "fast", musical_key: "C major", image: "" },
        { spotify_id: "sp-1", name: "Duplicate" },
        { name: "No id" },
        "junk",
        null,
      ],
    });
    expect(await res.json()).toEqual({ ok: true, count: 2 });
    const { tracks } = await (await listRoute(request("/api/favorites"))).json();
    expect(tracks).toEqual(
      expect.arrayContaining([
        { spotify_id: "sp-1", name: "One", artist: "A", bpm: 124, key: "A minor", camelot: "8A", image: "https://i/1.jpg", saved_at: "2026-12-01T00:00:00Z" },
        expect.objectContaining({ spotify_id: "sp-2", name: "", artist: "", bpm: null, key: "C major", camelot: null, image: null }),
      ])
    );
  });

  it("an empty list still clears the favorites (removing the last one)", async () => {
    await put({ tracks: [{ spotify_id: "sp-1" }] });
    expect(await (await put({ tracks: [] })).json()).toEqual({ ok: true, count: 0 });
    expect(await rows("favorites")).toEqual([]);
  });

  it.each([
    ["not JSON", "{oops"],
    ["no tracks field", {}],
    ["tracks not a list", { tracks: { spotify_id: "sp-9" } }],
    ["tracks null", { tracks: null }],
    ["more than 5000 rows", { tracks: Array.from({ length: 5001 }, (_, i) => ({ spotify_id: `sp-${i}` })) }],
  ])("answers 400 for %s and keeps the stored favorites (it used to wipe them)", async (_label, body) => {
    await put({ tracks: [{ spotify_id: "sp-1", name: "Keep me" }] });
    const res = await put(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: expect.any(String) });
    expect((await rows("favorites")).map((row) => row.name)).toEqual(["Keep me"]);
  });

  it("still takes the visitor id from the legacy body field", async () => {
    const res = await putRoute(request("/api/favorites", { method: "PUT", clientId: null, body: { tracks: [{ spotify_id: "sp-1" }], client_id: A } }));
    expect(await res.json()).toEqual({ ok: true, count: 1 });
    expect(await rows("favorites")).toHaveLength(1);
  });
});
