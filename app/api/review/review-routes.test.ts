import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listGigs } from "@/app/api/gigs/route";
import { GET as getReview, PUT as putReview } from "@/app/api/gigs/[id]/review/route";
import { GET as getOverview } from "@/app/api/review/route";
import { POST as createSession } from "@/app/api/perform/sessions/route";
import { PATCH as patchSession } from "@/app/api/perform/sessions/[id]/route";
import { POST as logEvents } from "@/app/api/perform/sessions/[id]/events/route";
import { POST as resetTaste } from "@/app/api/taste/reset/route";
import { GET as readTaste } from "@/app/api/taste/route";
import { resetMockDb } from "@/lib/mock/db/store";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const SESSION = "a6000000-0000-4000-8000-000000000001";
const eventId = (n: number) => `e6000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function request(path: string, { clientId, method = "GET", body }: { clientId?: string; method?: string; body?: unknown } = {}) {
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers: { ...(clientId && { "x-client-id": clientId }), "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });

const snap = (name: string, bpm: number, camelot: string) => ({ spotify_id: `sp-${name}`, name, artist: `${name} Artist`, image: null, bpm, camelot_label: camelot, duration_ms: 300_000 });
const PLAN = [snap("One", 122, "8A"), snap("Two", 124, "8A"), snap("Three", 126, "9A")];

async function blueLight(clientId: string): Promise<string> {
  const { gigs } = await (await listGigs(request("/api/gigs", { clientId }))).json();
  return gigs.find((g: { name: string }) => g.name === "Blue Light Friday").id;
}

/** Plays One, an off-plan pick, then Two, with crowd taps on the pick, and ends the set. */
async function playSet(clientId: string, gigId: string) {
  await createSession(request("/api/perform/sessions", { clientId, method: "POST", body: { id: SESSION, gig_id: gigId, started_at: "2026-12-09T22:00:00.000Z", plan: PLAN } }));
  const at = (minute: number) => `2026-12-09T22:${String(minute).padStart(2, "0")}:00.000Z`;
  const events = [
    { id: eventId(1), type: "session_started", at: at(0) },
    { id: eventId(2), type: "track_started", at: at(0), position: 0, spotify_id: "sp-One", track: PLAN[0] },
    { id: eventId(3), type: "off_plan", at: at(3), position: 1, spotify_id: "sp-Pick", track: snap("Pick", 125, "9A"), payload: { off_plan: "bench" } },
    { id: eventId(4), type: "track_started", at: at(5), position: 1, spotify_id: "sp-Pick", track: snap("Pick", 125, "9A"), payload: { off_plan: "bench" } },
    { id: eventId(5), type: "crowd_reaction", at: at(6), position: 1, source: "crowd", payload: { counts: { fire: 4, ice: 0, hands: 2 } } },
    { id: eventId(6), type: "track_started", at: at(10), position: 2, spotify_id: "sp-Two", track: PLAN[1] },
    { id: eventId(7), type: "session_ended", at: at(15) },
  ];
  await logEvents(request(`/api/perform/sessions/${SESSION}/events`, { clientId, method: "POST", body: { events } }), params(SESSION));
  await patchSession(request(`/api/perform/sessions/${SESSION}`, { clientId, method: "PATCH", body: { status: "ended", ended_at: at(15) } }), params(SESSION));
}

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

describe("/api/gigs/[id]/review and /api/review (MOCK_APIS=1)", () => {
  it("reviews a played set from its log", async () => {
    const gigId = await blueLight(A);
    await playSet(A, gigId);
    const res = await getReview(request(`/api/gigs/${gigId}/review`, { clientId: A }), params(gigId));
    expect(res.status).toBe(200);
    const { gig, session, review, log, runs } = await res.json();
    expect(gig).toMatchObject({ id: gigId, status: "played", review: { rating: null, notes: "", reviewed_at: null } });
    expect(session).toMatchObject({ id: SESSION, status: "ended" });
    expect({ log, runs }).toEqual({ log: "ok", runs: 1 });
    expect(review.played.map((p: { track: { name: string }; source: string }) => [p.track.name, p.source])).toEqual([
      ["One", "plan"],
      ["Pick", "off_plan"],
      ["Two", "plan"],
    ]);
    expect(review.planned.map((s: { fate: string }) => s.fate)).toEqual(["played", "played", "unplayed"]);
    expect(review.transitions.map((t: { kind: string }) => t.kind)).toEqual(["off_plan", "reordered"]);
    expect(review.reactions.top[0]).toMatchObject({ from: 0, to: 1, response: 6 });
    expect(review.length).toEqual({ planned_ms: 900_000, played_ms: 900_000 });
  });

  it("answers an empty review for a gig that was never performed", async () => {
    const gigId = await blueLight(A);
    const body = await (await getReview(request(`/api/gigs/${gigId}/review`, { clientId: A }), params(gigId))).json();
    expect(body).toMatchObject({ session: null, review: null, runs: 0, log: "ok" });
  });

  it("carries the SoundCloud/Hypeddit pages research found for the gig's tracks, by Spotify id", async () => {
    const gigId = await blueLight(A);
    const { links } = await (await getReview(request(`/api/gigs/${gigId}/review`, { clientId: A }), params(gigId))).json();
    const pages = Object.values(links as Record<string, Record<string, string>>);
    expect(pages.length).toBeGreaterThan(3);
    expect(pages.some((page) => page.soundcloud) && pages.some((page) => page.hypeddit)).toBe(true);
    for (const page of pages) {
      for (const url of Object.values(page)) expect(url).toMatch(/^https:\/\/(soundcloud\.com|hypeddit\.com)\/[^/]+\/[^/]+$/);
    }
  });

  it("answers the review without links when the Dig tables aren't there", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const gigId = await blueLight(A);
    const schema = await import("@/lib/mock/db/schema");
    const tables = schema.MOCK_TABLES as Record<string, unknown>;
    const saved = tables.gig_bench_tracks;
    delete tables.gig_bench_tracks;
    try {
      const res = await getReview(request(`/api/gigs/${gigId}/review`, { clientId: A }), params(gigId));
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ gig: { id: gigId }, log: "ok", links: {} });
    } finally {
      tables.gig_bench_tracks = saved;
    }
  });

  it("saves a rating and notes, moves the gig to reviewed and lists it on /review", async () => {
    const gigId = await blueLight(A);
    await playSet(A, gigId);
    expect((await putReview(request(`/api/gigs/${gigId}/review`, { clientId: A, method: "PUT", body: { rating: 6 } }), params(gigId))).status).toBe(400);
    const res = await putReview(request(`/api/gigs/${gigId}/review`, { clientId: A, method: "PUT", body: { rating: 4, notes: "  Peak landed late.  " } }), params(gigId));
    expect(res.status).toBe(200);
    const { gig, learned } = await res.json();
    expect(gig).toMatchObject({ status: "reviewed", review: { rating: 4, notes: "Peak landed late." } });
    expect(gig.review.reviewed_at).toEqual(expect.any(String));
    expect(typeof learned).toBe("boolean");

    const overview = await (await getOverview(request("/api/review", { clientId: A }))).json();
    const item = overview.gigs.find((g: { gig: { id: string } }) => g.gig.id === gigId);
    expect(item).toMatchObject({ gig: { status: "reviewed", review: { rating: 4 } }, summary: { played: 3, planned: 3, off_plan: 1, requests: 0, taps: 6 } });
    expect(overview.patterns.set_count).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(overview.insights)).toBe(true);
  });

  it("feeds what the visitor's sets show into the taste profile; Reset clears it", async () => {
    const gigId = await blueLight(A);
    await playSet(A, gigId);
    const { learned } = await (await putReview(request(`/api/gigs/${gigId}/review`, { clientId: A, method: "PUT", body: { rating: 5 } }), params(gigId))).json();
    expect(learned).toBe(true);
    const taste = await (await readTaste(request("/api/taste", { clientId: A }))).json();
    expect(taste.learned.sets).toMatchObject({ set_count: expect.any(Number), lines: expect.any(Array) });
    expect(taste.learned.sets.set_count).toBeGreaterThanOrEqual(2);
    const reset = await (await resetTaste(request("/api/taste/reset", { clientId: A, method: "POST" }))).json();
    expect(reset.learned.sets).toBeNull();
  });

  it("keeps reviews per visitor", async () => {
    const gigId = await blueLight(A);
    await playSet(A, gigId);
    expect((await getReview(request(`/api/gigs/${gigId}/review`, { clientId: B }), params(gigId))).status).toBe(404);
    expect((await putReview(request(`/api/gigs/${gigId}/review`, { clientId: B, method: "PUT", body: { rating: 5 } }), params(gigId))).status).toBe(404);
    const overview = await (await getOverview(request("/api/review", { clientId: B }))).json();
    expect(overview.gigs.map((g: { gig: { id: string } }) => g.gig.id)).not.toContain(gigId);
    expect((await getOverview(request("/api/review"))).status).toBe(400);
    expect((await getReview(request("/api/gigs/nope/review", { clientId: A }), params("nope"))).status).toBe(404);
  });

  it("still answers without the perform tables: the review says so, /review lists gigs without summaries", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const gigId = await blueLight(A);
    const schema = await import("@/lib/mock/db/schema");
    const tables = schema.MOCK_TABLES as Record<string, unknown>;
    const saved = tables.perform_sessions;
    delete tables.perform_sessions;
    try {
      const res = await getReview(request(`/api/gigs/${gigId}/review`, { clientId: A }), params(gigId));
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ gig: { id: gigId }, review: null, log: "needs_migration" });
      const overview = await (await getOverview(request("/api/review", { clientId: A }))).json();
      expect(overview.gigs.length).toBeGreaterThan(0);
      expect(overview.gigs.every((g: { summary: unknown }) => g.summary === null)).toBe(true);
      expect(overview.insights).toEqual([]);
    } finally {
      tables.perform_sessions = saved;
    }
  });
});
