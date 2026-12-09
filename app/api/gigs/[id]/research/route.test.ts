import { NextRequest } from "next/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as researchRoute } from "@/app/api/gigs/[id]/research/route";
import { GET as gigRoute } from "@/app/api/gigs/[id]/route";
import { GET as runRoute } from "@/app/api/dig/runs/[id]/route";
import { POST as tickRoute } from "@/app/api/dig/runs/[id]/tick/route";
import { GET as statusRoute } from "@/app/api/dig/status/route";
import { GET as tasteGet, PUT as tastePut } from "@/app/api/taste/route";
import { POST as tasteReset } from "@/app/api/taste/reset/route";
import { requestNextStep, runInBackground } from "@/lib/dig/schedule";
import { QUIZ } from "@/lib/dig/taste";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { installMockMode } from "@/lib/mock/install";

vi.mock("@/lib/dig/schedule", () => ({ runInBackground: vi.fn(), requestNextStep: vi.fn(), digRunScope: (id: string) => `dig-run:${id}` }));

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const db = createMockSupabaseClient();

const request = (path: string, { method = "GET", body, clientId = A }: { method?: string; body?: unknown; clientId?: string | null } = {}) =>
  new NextRequest(`http://localhost${path}`, {
    method,
    headers: { ...(clientId && { "x-client-id": clientId }), "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

/** Runs every background task the routes scheduled (and those they schedule), like `after()` would. */
async function drainBackground() {
  for (let i = 0; i < 60; i++) {
    const calls = vi.mocked(runInBackground).mock.calls.splice(0);
    const next = vi.mocked(requestNextStep).mock.calls.splice(0);
    if (calls.length === 0 && next.length === 0) return;
    for (const [task] of calls) await task();
    for (const [, runId, clientId] of next) await tickRoute(request(`/api/dig/runs/${runId}/tick`, { method: "POST", clientId }), params(runId));
  }
}

async function newGig(brief = "Warehouse after-hours, deep and tech house, a little UK garage near the end.", clientId = A) {
  const { data } = await db.from("gigs").insert({ client_id: clientId, name: "Warehouse", brief }).select("id").single();
  return String((data as { id: string }).id);
}

beforeAll(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubGlobal("fetch", () => Promise.reject(new Error("real network used in a test")));
  installMockMode();
});

beforeEach(() => {
  vi.stubEnv("MOCK_LATENCY", "0");
  vi.stubEnv("MOCK_SEED", "cache");
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("PERPLEXITY_API_KEY", "mock-perplexity-key");
  vi.stubEnv("DIG_DAILY_CAP_PER_VISITOR", "");
  vi.stubEnv("DIG_DAILY_CAP_GLOBAL", "");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  resetMockDb();
  vi.mocked(runInBackground).mockClear();
  vi.mocked(requestNextStep).mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});

describe("POST /api/gigs/[id]/research + polling (MOCK_APIS=1)", () => {
  it("starts a dig, steps it in the background, and GET /api/gigs/[id] shows the pool filling", async () => {
    const id = await newGig();
    const res = await researchRoute(request(`/api/gigs/${id}/research`, { method: "POST" }), params(id));
    expect(res.status).toBe(201);
    const started = await res.json();
    expect(started).toMatchObject({ cached: false, run: { kind: "dig", status: "queued", active: true }, dig: { pool: [], poll: true } });
    expect(runInBackground).toHaveBeenCalledTimes(1);

    // Starting again returns the active run.
    const again = await researchRoute(request(`/api/gigs/${id}/research`, { method: "POST" }), params(id));
    expect(again.status).toBe(200);
    expect((await again.json()).run.id).toBe(started.run.id);

    await drainBackground();
    const gig = await (await gigRoute(request(`/api/gigs/${id}`), params(id))).json();
    expect(gig.gig.name).toBe("Warehouse");
    expect(gig.dig).toMatchObject({ run: { status: "succeeded", stage: "Pool ready" }, poll: false, counts: { pool: 50, target: 50 } });
    expect(gig.dig.bench.length).toBeGreaterThan(0);

    const run = await (await runRoute(request(`/api/dig/runs/${started.run.id}`), params(started.run.id))).json();
    expect(run.run).toMatchObject({ id: started.run.id, status: "succeeded", progress: { done: expect.any(Number), total: expect.any(Number) } });
    expect(run.run.log.length).toBeGreaterThan(50);
    expect((await runRoute(request(`/api/dig/runs/${started.run.id}`, { clientId: B }), params(started.run.id))).status).toBe(404);

    // Re-dig keeps locked/🔥 tracks.
    const keep = gig.dig.pool[0];
    await db.from("gig_pool_tracks").update({ locked: true }).eq("id", keep.id);
    const redig = await (await researchRoute(request(`/api/gigs/${id}/research`, { method: "POST" }), params(id))).json();
    expect(redig.run.kind).toBe("redig");
    expect(redig.dig.pool).toHaveLength(50); // the old pool stays visible while the web search runs
    await drainBackground();
    const after = await (await gigRoute(request(`/api/gigs/${id}`), params(id))).json();
    expect(after.dig.run).toMatchObject({ kind: "redig", status: "succeeded" });
    expect(after.dig.pool).toHaveLength(50);
    expect(after.dig.pool.find((t: { id: string }) => t.id === keep.id)).toMatchObject({ locked: true });
    expect(after.dig.run.log[0].message).toBe("Re-dig queued. Keeping 1 locked/🔥 track.");
  }, 60_000);

  it("polling resumes a stalled run (no worker holds it)", async () => {
    const id = await newGig();
    await researchRoute(request(`/api/gigs/${id}/research`, { method: "POST" }), params(id));
    vi.mocked(runInBackground).mockClear(); // the first step's chain is lost (tab closed, function killed)
    const poll = await (await gigRoute(request(`/api/gigs/${id}`), params(id))).json();
    expect(poll.dig.run.status).toBe("queued");
    expect(runInBackground).toHaveBeenCalledTimes(1);
    await drainBackground();
    const done = await (await gigRoute(request(`/api/gigs/${id}`), params(id))).json();
    expect(done.dig.run.status).toBe("succeeded");
    expect(runInBackground).toHaveBeenCalledTimes(0);
  }, 60_000);

  it("tick: 202 for an active run, 200 for a finished one, 404 for another visitor", async () => {
    const id = await newGig();
    const { run } = await (await researchRoute(request(`/api/gigs/${id}/research`, { method: "POST" }), params(id))).json();
    const tick = await tickRoute(request(`/api/dig/runs/${run.id}/tick`, { method: "POST" }), params(run.id));
    expect(tick.status).toBe(202);
    expect((await tickRoute(request(`/api/dig/runs/${run.id}/tick`, { method: "POST", clientId: B }), params(run.id))).status).toBe(404);
    await drainBackground();
    const finished = await tickRoute(request(`/api/dig/runs/${run.id}/tick`, { method: "POST" }), params(run.id));
    expect(finished.status).toBe(200);
    expect(await finished.json()).toEqual({ accepted: false, status: "succeeded" });
  }, 60_000);

  it("paused: no key → 503 no_key, caps → 429; status reports why", async () => {
    const id = await newGig();
    vi.stubEnv("PERPLEXITY_API_KEY", "");
    const noKey = await researchRoute(request(`/api/gigs/${id}/research`, { method: "POST" }), params(id));
    expect(noKey.status).toBe(503);
    expect(await noKey.json()).toMatchObject({ code: "no_key", paused: true, error: expect.stringMatching(/^Research is paused/) });
    const status = await (await statusRoute(request("/api/dig/status"))).json();
    expect(status).toMatchObject({ ai: false, paused: true, code: "no_key", reason: expect.stringMatching(/^Research is paused/) });

    vi.stubEnv("PERPLEXITY_API_KEY", "mock-perplexity-key");
    vi.stubEnv("DIG_DAILY_CAP_PER_VISITOR", "1");
    const first = await researchRoute(request(`/api/gigs/${id}/research`, { method: "POST" }), params(id));
    expect(first.status).toBe(201);
    await drainBackground();
    expect(await (await statusRoute(request("/api/dig/status"))).json()).toMatchObject({
      ai: true,
      paused: true,
      code: "cap_visitor",
      remaining: { visitor: 0, global: 99 },
      limits: { visitor: 1, global: 100 },
      model: "sonar-pro",
    });
    const other = await newGig("A totally different brief: wedding, disco and soulful house.");
    const capped = await researchRoute(request(`/api/gigs/${other}/research`, { method: "POST" }), params(other));
    expect(capped.status).toBe(429);
    expect(await capped.json()).toMatchObject({ code: "cap_visitor", paused: true });
    expect(await (await statusRoute(request("/api/dig/status", { clientId: B }))).json()).toMatchObject({ paused: false, remaining: { visitor: 1 } });
  }, 60_000);

  it("404 for unknown gigs and visitors without an id", async () => {
    const id = await newGig();
    expect((await researchRoute(request(`/api/gigs/${id}/research`, { method: "POST", clientId: B }), params(id))).status).toBe(404);
    expect((await researchRoute(request(`/api/gigs/${id}/research`, { method: "POST", clientId: null }), params(id))).status).toBe(404);
    expect((await researchRoute(request("/api/gigs/nope/research", { method: "POST" }), params("nope"))).status).toBe(404);
  });
});

describe("/api/taste", () => {
  it("GET → defaults, PUT answers, reset learned", async () => {
    const empty = await (await tasteGet(request("/api/taste"))).json();
    expect(empty).toMatchObject({ answers: {}, complete: false, learned: { artists: {}, styles: {}, notes: [] } });
    expect(empty.quiz).toHaveLength(10);

    const partial = await tastePut(request("/api/taste", { method: "PUT", body: { answers: { q1: "b" } } }));
    expect(await partial.json()).toMatchObject({ answers: { q1: "b" }, complete: false, toast: null });

    const all = Object.fromEntries(QUIZ.map((q) => [q.id, "a"]));
    const done = await (await tastePut(request("/api/taste", { method: "PUT", body: { answers: all } }))).json();
    expect(done).toMatchObject({ complete: true, quiz_completed_at: expect.any(String), toast: { title: "Saved. Every new dig is tuned to you." } });

    expect((await tastePut(request("/api/taste", { method: "PUT", body: { answers: { q1: "c" } } }))).status).toBe(400);
    expect((await tastePut(request("/api/taste", { method: "PUT", body: { answers: {} }, clientId: null }))).status).toBe(400);

    await db.from("taste_profiles").update({ learned: { artists: { x: 2 }, styles: { house: 1 }, notes: ["n"] } }).eq("client_id", A);
    const reset = await (await tasteReset(request("/api/taste/reset", { method: "POST" }))).json();
    expect(reset).toMatchObject({ answers: all, learned: { artists: {}, styles: {}, notes: [] }, toast: { title: "Learned signals cleared" } });
  });
});
