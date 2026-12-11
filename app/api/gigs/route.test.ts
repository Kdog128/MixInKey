import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listRoute, POST as createRoute } from "@/app/api/gigs/route";
import { DELETE as deleteRoute, GET as getRoute, PATCH as patchRoute } from "@/app/api/gigs/[id]/route";
import { resetMockDb } from "@/lib/mock/db/store";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

function request(path: string, { clientId, method = "GET", body }: { clientId?: string; method?: string; body?: unknown } = {}) {
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers: { ...(clientId && { "x-client-id": clientId }), "content-type": "application/json" },
    ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("MOCK_NOW", "2026-12-09T21:30:00.000Z");
  resetMockDb();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetMockDb();
});

describe("/api/gigs (MOCK_APIS=1)", () => {
  it("GET lists the visitor's gigs, and nothing without a client id", async () => {
    const res = await listRoute(request("/api/gigs", { clientId: A }));
    expect(res.status).toBe(200);
    const { gigs } = await res.json();
    // The demo seed: two upcoming gigs, five past nights (lib/mock/db/seed-review.ts) and venue memory's reviewed Thursday (seed-venues.ts).
    expect(gigs.map((g: { name: string }) => g.name).sort()).toEqual([
      "Blue Light Friday",
      "Cellar Sessions",
      "Garage Nation Warm-up",
      "Halloween Warehouse",
      "Loft Party",
      "Question Mark Tavern Thursday",
      "Rooftop Day Party",
      "Sunset Terrace",
    ]);

    expect(await (await listRoute(request("/api/gigs"))).json()).toEqual({ gigs: [] });
  });

  it("GET carries each gig's Dig summary (pool size, research running, the pool's first cover)", async () => {
    const { gigs } = await (await listRoute(request("/api/gigs", { clientId: A }))).json();
    const rooftop = gigs.find((g: { name: string }) => g.name === "Rooftop Day Party");
    expect(rooftop.dig).toEqual({ pool_count: 0, researching: false, cover: null });
    const friday = gigs.find((g: { name: string }) => g.name === "Blue Light Friday");
    expect(friday.dig).toMatchObject({ pool_count: 50, researching: false, cover: expect.stringMatching(/^\/api\/mock\/artwork\//) });
  });

  it("POST validates with Zod and creates a gig", async () => {
    const bad = await createRoute(request("/api/gigs", { clientId: A, method: "POST", body: { name: "" } }));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toBe("name: Give the gig a name");

    const notJson = await createRoute(request("/api/gigs", { clientId: A, method: "POST", body: "{" }));
    expect(notJson.status).toBe(400);

    const noClient = await createRoute(request("/api/gigs", { method: "POST", body: { name: "x" } }));
    expect(noClient.status).toBe(400);

    const res = await createRoute(
      request("/api/gigs", { clientId: A, method: "POST", body: { name: "Warehouse", gig_date: "2027-01-15" } })
    );
    expect(res.status).toBe(201);
    expect((await res.json()).gig).toMatchObject({ name: "Warehouse", gig_date: "2027-01-15", status: "digging" });
  });

  it("GET/PATCH/DELETE one gig, 404 for other visitors and non-uuid ids", async () => {
    const created = await (
      await createRoute(request("/api/gigs", { clientId: A, method: "POST", body: { name: "Warehouse" } }))
    ).json();
    const id = created.gig.id as string;

    expect((await getRoute(request(`/api/gigs/${id}`, { clientId: A }), params(id))).status).toBe(200);
    expect((await getRoute(request(`/api/gigs/${id}`, { clientId: B }), params(id))).status).toBe(404);
    expect((await getRoute(request("/api/gigs/not-a-uuid", { clientId: A }), params("not-a-uuid"))).status).toBe(404);

    const badPatch = await patchRoute(request(`/api/gigs/${id}`, { clientId: A, method: "PATCH", body: { status: "draft" } }), params(id));
    expect(badPatch.status).toBe(400);

    const patched = await patchRoute(
      request(`/api/gigs/${id}`, { clientId: A, method: "PATCH", body: { start_time: "23:00", peak_time: "01:30" } }),
      params(id)
    );
    expect((await patched.json()).gig).toMatchObject({ start_time: "23:00", peak_time: "01:30" });

    expect((await deleteRoute(request(`/api/gigs/${id}`, { clientId: B, method: "DELETE" }), params(id))).status).toBe(404);
    const deleted = await deleteRoute(request(`/api/gigs/${id}`, { clientId: A, method: "DELETE" }), params(id));
    expect(await deleted.json()).toEqual({ deleted: true, id, name: "Warehouse" });
  });

  it("answers 503 needs_migration when the gig tables are missing", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const schema = await import("@/lib/mock/db/schema");
    const tables = schema.MOCK_TABLES as Record<string, unknown>;
    const saved = tables.gigs;
    delete tables.gigs;
    try {
      const res = await listRoute(request("/api/gigs", { clientId: A }));
      expect(res.status).toBe(503);
      expect(await res.json()).toMatchObject({ code: "needs_migration" });
    } finally {
      tables.gigs = saved;
    }
  });
});
