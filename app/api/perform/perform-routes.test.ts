import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listGigs } from "@/app/api/gigs/route";
import { GET as getGig, PATCH as patchGig } from "@/app/api/gigs/[id]/route";
import { GET as listSessions, POST as createSession } from "@/app/api/perform/sessions/route";
import { GET as getSession, PATCH as patchSession } from "@/app/api/perform/sessions/[id]/route";
import { POST as logEvents } from "@/app/api/perform/sessions/[id]/events/route";
import { GET as listSetlists } from "@/app/api/setlists/route";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const SESSION = "a5000000-0000-4000-8000-000000000001";
const OTHER_SESSION = "a5000000-0000-4000-8000-000000000002";
const eventId = (n: number) => `e5000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function request(path: string, { clientId, method = "GET", body }: { clientId?: string; method?: string; body?: unknown } = {}) {
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers: { ...(clientId && { "x-client-id": clientId }), "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function demo(clientId: string) {
  const { gigs } = await (await listGigs(request("/api/gigs", { clientId }))).json();
  const gig = gigs.find((g: { name: string }) => g.name === "Blue Light Friday");
  const { setlists } = await (await listSetlists(request("/api/setlists", { clientId }))).json();
  return { gigId: gig.id as string, setId: gig.sets[0].id as string, otherSet: setlists.find((s: { id: string }) => s.id !== gig.sets[0].id).id as string };
}

const track = { spotify_id: "sp1", name: "Tension Wire", artist: "Two Step Theory", image: null, bpm: 130, camelot_label: "4A", duration_ms: 300_000 };

const start = (clientId: string, body: Record<string, unknown>) =>
  createSession(request("/api/perform/sessions", { clientId, method: "POST", body: { id: SESSION, started_at: "2026-12-09T21:30:00.000Z", plan: [track], ...body } }));

const log = (clientId: string, events: Record<string, unknown>[], session = SESSION) =>
  logEvents(request(`/api/perform/sessions/${session}/events`, { clientId, method: "POST", body: { events } }), params(session));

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

describe("/api/perform (MOCK_APIS=1)", () => {
  it("starts a session for the caller's gig and set; a retry answers the same session", async () => {
    const { gigId, setId } = await demo(A);
    const res = await start(A, { gig_id: gigId, setlist_id: setId });
    expect(res.status).toBe(201);
    const { session } = await res.json();
    expect(session).toMatchObject({ id: SESSION, gig_id: gigId, setlist_id: setId, mode: "perform", status: "live", plan: [track], ended_at: null });
    expect(session).not.toHaveProperty("client_id");

    const again = await start(A, { gig_id: gigId, setlist_id: setId, plan: [] });
    expect(again.status).toBe(201);
    expect((await again.json()).session.plan).toEqual([track]);
  });

  it("still logs a session whose saved set was deleted before or after it reached the server", async () => {
    const { gigId, setId, otherSet } = await demo(A);
    const db = createMockSupabaseClient();
    expect((await start(A, { gig_id: gigId, setlist_id: setId })).status).toBe(201);
    // The DJ deletes the set while the outbox is still retrying the create (it never heard back).
    await db.from("setlists").delete().eq("id", setId);
    const retried = await start(A, { gig_id: gigId, setlist_id: setId });
    expect(retried.status).toBe(201);
    expect((await retried.json()).session).toMatchObject({ id: SESSION, gig_id: gigId, status: "live" });

    // Offline the whole time: the set was gone before the first create arrived.
    await db.from("setlists").delete().eq("id", otherSet);
    const late = await createSession(request("/api/perform/sessions", { clientId: A, method: "POST", body: { id: OTHER_SESSION, started_at: "2026-12-09T21:30:00.000Z", plan: [track], setlist_id: otherSet } }));
    expect(late.status).toBe(201);
    expect((await late.json()).session).toMatchObject({ id: OTHER_SESSION, setlist_id: null });
  });

  it("refuses another visitor's gig or set, and a session id another visitor holds", async () => {
    const { gigId, setId } = await demo(A);
    await demo(B);
    expect((await start(B, { gig_id: gigId })).status).toBe(404);
    const set = await start(B, { setlist_id: setId });
    expect(set.status).toBe(404);
    expect(await set.json()).toMatchObject({ error: "Set not found" });

    expect((await start(A, { gig_id: gigId })).status).toBe(201);
    expect((await start(B, {})).status).toBe(404);
  });

  it("validates with Zod and needs a visitor id", async () => {
    expect((await createSession(request("/api/perform/sessions", { method: "POST", body: {} }))).status).toBe(400);
    const bad = await createSession(request("/api/perform/sessions", { clientId: A, method: "POST", body: { id: "nope", started_at: "2026-12-09T21:30:00Z" } }));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toMatch(/^id: /);
    expect((await start(A, { mode: "party" })).status).toBe(400);
  });

  it("logs events idempotently and reads them back in time order", async () => {
    await start(A, {});
    const events = [
      { id: eventId(2), type: "track_started", at: "2026-12-09T21:36:00.000Z", position: 1, from_position: 0, spotify_id: "sp2" },
      { id: eventId(1), type: "session_started", at: "2026-12-09T21:30:00.000Z", payload: { tracks: 8 } },
      { id: eventId(3), type: "track_loaded", at: "2026-12-09T21:34:00.000Z", deck: 2, source: "controller", confidence: 0.6, position: 1, track },
    ];
    const res = await log(A, events);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ saved: 3 });
    // A retried batch changes nothing.
    await log(A, [{ ...events[0], position: 7 }]);

    const read = await (await getSession(request(`/api/perform/sessions/${SESSION}`, { clientId: A }), params(SESSION))).json();
    expect(read.session.id).toBe(SESSION);
    expect(read.events.map((e: { type: string }) => e.type)).toEqual(["session_started", "track_loaded", "track_started"]);
    expect(read.events[2]).toMatchObject({ position: 1, from_position: 0, source: "manual", session_id: SESSION });
    expect(read.events[1]).toMatchObject({ deck: 2, source: "controller", confidence: 0.6, track });
    expect(read.events[0]).not.toHaveProperty("client_id");
  });

  it("keeps sessions per visitor: no reading, logging or ending someone else's", async () => {
    await start(A, {});
    expect((await log(B, [{ id: eventId(1), type: "skipped", at: "2026-12-09T21:30:00Z" }])).status).toBe(404);
    expect((await getSession(request(`/api/perform/sessions/${SESSION}`, { clientId: B }), params(SESSION))).status).toBe(404);
    const end = patchSession(request(`/api/perform/sessions/${SESSION}`, { clientId: B, method: "PATCH", body: { status: "ended" } }), params(SESSION));
    expect((await end).status).toBe(404);
    // B sees only its own (the demo seed's past nights), never A's.
    const { sessions } = await (await listSessions(request("/api/perform/sessions", { clientId: B }))).json();
    expect(sessions.map((s: { id: string }) => s.id)).not.toContain(SESSION);
    expect((await getSession(request("/api/perform/sessions/nope", { clientId: A }), params("nope"))).status).toBe(404);
  });

  it("ends a session and lists the visitor's sessions with their size", async () => {
    const { gigId } = await demo(A);
    await start(A, { gig_id: gigId });
    await log(A, [{ id: eventId(1), type: "session_started", at: "2026-12-09T21:30:00Z" }]);
    const res = await patchSession(request(`/api/perform/sessions/${SESSION}`, { clientId: A, method: "PATCH", body: { status: "ended", ended_at: "2026-12-09T23:00:00.000Z" } }), params(SESSION));
    expect((await res.json()).session).toMatchObject({ status: "ended", ended_at: "2026-12-09T23:00:00.000Z" });
    const gigNow = async () => (await (await getGig(request(`/api/gigs/${gigId}`, { clientId: A }), params(gigId))).json()).gig.status;
    expect(await gigNow()).toBe("played");

    const { sessions } = await (await listSessions(request(`/api/perform/sessions?gig=${gigId}`, { clientId: A }))).json();
    expect(sessions).toEqual([expect.objectContaining({ id: SESSION, status: "ended", plan_length: 1, event_count: 1 })]);
    expect(sessions[0]).not.toHaveProperty("plan");
    expect((await listSessions(request("/api/perform/sessions?gig=x", { clientId: A }))).status).toBe(400);
  });

  it("moves the gig to played when its set ends, but never back from reviewed", async () => {
    const { gigId } = await demo(A);
    const status = async () => (await (await getGig(request(`/api/gigs/${gigId}`, { clientId: A }), params(gigId))).json()).gig.status;
    await start(A, { gig_id: gigId });
    await patchSession(request(`/api/perform/sessions/${SESSION}`, { clientId: A, method: "PATCH", body: { status: "paused" } }), params(SESSION));
    expect(await status()).toBe("planned");
    await patchGig(request(`/api/gigs/${gigId}`, { clientId: A, method: "PATCH", body: { status: "reviewed" } }), params(gigId));
    await patchSession(request(`/api/perform/sessions/${SESSION}`, { clientId: A, method: "PATCH", body: { status: "ended" } }), params(SESSION));
    expect(await status()).toBe("reviewed");
  });

  it("answers 503 needs_migration when the perform tables are missing", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const schema = await import("@/lib/mock/db/schema");
    const tables = schema.MOCK_TABLES as Record<string, unknown>;
    const saved = tables.perform_sessions;
    delete tables.perform_sessions;
    try {
      const res = await start(A, {});
      expect(res.status).toBe(503);
      expect(await res.json()).toMatchObject({ code: "needs_migration", error: expect.stringMatching(/keeps the log in this browser/) });
    } finally {
      tables.perform_sessions = saved;
    }
  });
});
