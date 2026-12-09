import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listRoute, POST as createRoute } from "@/app/api/setlists/route";
import { DELETE as deleteRoute, GET as getRoute, PUT as putRoute } from "@/app/api/setlists/[id]/route";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";

const A = "11111111-1111-4111-8111-111111111111";
const SET = { name: "Friday", tracks: [{ spotify_id: "sp-1", position: 1 }, { spotify_id: "", position: 2 }, { spotify_id: "rekordbox:7", position: 3 }] };

function request(path: string, { method = "GET", body }: { method?: string; body?: unknown } = {}) {
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers: { "x-client-id": A, "content-type": "application/json" },
    ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
}
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const count = async (table: string) => (await createMockSupabaseClient().from(table).select("id")).data?.length ?? 0;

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

describe("/api/setlists input validation (Zod)", () => {
  it("saves the planner's body as before: empty and synthetic row ids included", async () => {
    const res = await createRoute(request("/api/setlists", { method: "POST", body: SET }));
    expect(res.status).toBe(200);
    const { id, name, trackCount } = await res.json();
    expect({ name, trackCount }).toEqual({ name: "Friday", trackCount: 3 });
    const updated = await putRoute(request(`/api/setlists/${id}`, { method: "PUT", body: { ...SET, name: "  Saturday  " } }), params(id));
    expect(await updated.json()).toMatchObject({ id, name: "Saturday", trackCount: 3, updated: true });
    const listed = await (await listRoute(request("/api/setlists"))).json();
    expect(listed.setlists).toEqual([expect.objectContaining({ id, name: "Saturday", track_count: 3 })]);
  });

  it.each([
    ["not JSON", "{oops", /./],
    ["no name", { tracks: SET.tracks }, /^name: /],
    ["a blank name", { ...SET, name: "   " }, /^name: Setlist name is required$/],
    ["no tracks", { name: "x", tracks: [] }, /^tracks: At least one track is required$/],
    ["tracks not a list", { name: "x", tracks: "sp-1" }, /^tracks: /],
    ["a fractional position", { name: "x", tracks: [{ spotify_id: "sp-1", position: 1.5 }] }, /^tracks\.0\.position: /],
    ["a missing position", { name: "x", tracks: [{ spotify_id: "sp-1" }] }, /^tracks\.0\.position: /],
    ["a non-string id", { name: "x", tracks: [{ spotify_id: 42, position: 1 }] }, /^tracks\.0\.spotify_id: /],
    ["too many tracks", { name: "x", tracks: Array.from({ length: 1001 }, (_, i) => ({ spotify_id: `sp-${i}`, position: i })) }, /^tracks: /],
    ["a 201-character name", { ...SET, name: "x".repeat(201) }, /^name: /],
  ])("POST and PUT answer 400 for %s and write nothing", async (_label, body, error) => {
    const created = await (await createRoute(request("/api/setlists", { method: "POST", body: SET }))).json();
    const before = { sets: await count("setlists"), rows: await count("setlist_tracks") };
    for (const res of [
      await createRoute(request("/api/setlists", { method: "POST", body })),
      await putRoute(request(`/api/setlists/${created.id}`, { method: "PUT", body }), params(created.id)),
    ]) {
      expect(res.status).toBe(400);
      expect((await res.json()).error).toMatch(error);
    }
    expect({ sets: await count("setlists"), rows: await count("setlist_tracks") }).toEqual(before);
  });

  it("a set id that isn't a uuid is not found on GET, PUT and DELETE (no database query)", async () => {
    const from = vi.spyOn(createMockSupabaseClient(), "from");
    for (const id of ["not-a-uuid", "   ", "1; drop table setlists"]) {
      for (const res of [
        await getRoute(request(`/api/setlists/${encodeURIComponent(id)}`), params(id)),
        await putRoute(request(`/api/setlists/x`, { method: "PUT", body: SET }), params(id)),
        await deleteRoute(request(`/api/setlists/x`, { method: "DELETE" }), params(id)),
      ]) {
        expect(res.status).toBe(404);
        expect(await res.json()).toEqual({ error: "Setlist not found" });
      }
    }
    // Only the claimed-id check (lib/account/visitor.ts) may run; never a setlist query.
    expect(from.mock.calls.map(([table]) => table).filter((table) => table !== "client_claims")).toEqual([]);
  });
});
