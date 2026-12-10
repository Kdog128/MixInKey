import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as viewRoute, POST as submitRoute } from "@/app/api/guest/[token]/route";
import { POST as reactRoute } from "@/app/api/guest/[token]/react/route";
import { POST as createGig } from "@/app/api/gigs/route";
import { POST as importRoute } from "@/app/api/gigs/[id]/pool/import/route";
import { DELETE as closePartyRoute, GET as partyRoute, POST as openPartyRoute } from "@/app/api/gigs/[id]/party/route";
import { POST as moderateRoute } from "@/app/api/gigs/[id]/party/[requestId]/route";
import { GET as readCrowd } from "@/app/api/perform/crowd/[token]/route";
import { POST as createSession } from "@/app/api/perform/sessions/route";
import { GET as sessionRoute, PATCH as patchSession } from "@/app/api/perform/sessions/[id]/route";
import { POST as mintCrowd } from "@/app/api/perform/sessions/[id]/crowd-token/route";
import { DELETE as closeRoute, GET as queueRoute, POST as openRoute, PUT as nowRoute } from "@/app/api/perform/sessions/[id]/requests/route";
import { PATCH as decideRoute } from "@/app/api/perform/sessions/[id]/requests/[requestId]/route";
import { fetchTrackAudioAnalysis } from "@/lib/audio-analysis";
import { loadDigView, type Db } from "@/lib/dig/store";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { resetUsage } from "@/lib/recs/ai/usage";
import { PROFANITY_MESSAGE } from "@/lib/requests/profanity";
import { REQUESTS_NEEDS_MIGRATION_MESSAGE } from "@/lib/requests/store";

vi.mock("@/lib/audio-analysis", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/audio-analysis")>()),
  fetchTrackAudioAnalysis: vi.fn(async () => ({
    bpm: 124,
    musicalKey: "A minor",
    camelot: { number: 8, letter: "A", label: "8A", musicalKey: "Am" },
    source: null,
    popularity: null,
    genres: [],
  })),
}));

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const SESSION = "a5000000-0000-4000-8000-0000000000d1";
const OTHER_SESSION = "a5000000-0000-4000-8000-0000000000d2";

type GuestHeaders = Record<string, string>;

function request(path: string, { clientId, method = "GET", body, headers }: { clientId?: string; method?: string; body?: unknown; headers?: GuestHeaders } = {}) {
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers: { ...headers, ...(clientId && { "x-client-id": clientId }), "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
}

const params = <T extends Record<string, string>>(p: T) => ({ params: Promise.resolve(p) });

/** Status, body and headers of a route's answer. */
async function read(response: Response | Promise<Response>) {
  const res = await response;
  return { status: res.status, body: await res.json(), headers: res.headers };
}

let devices = 0;
/** A guest's phone: its own device id (the in-memory limits are per device), on the venue's shared IP unless given. */
const guest = (ip = "203.0.113.7"): GuestHeaders => ({ "x-guest-device": `device-${String(++devices).padStart(4, "0")}aaaa`, "x-forwarded-for": ip });

const NOW = { spotify_id: "sp-now", name: "Tension Wire", artist: "Two Step Theory", image: null, bpm: 130, camelot_label: "4A", duration_ms: 300_000 };
const track = (id: string, name: string, artist = "Two Step Theory") => ({ id, name, artist, album: "Night Moves", image: null, duration_ms: 240_000 });
const REQUESTED = track("sp-req-1", "Midnight Drive");

// The DJ (owner routes).
const start = (id = SESSION) => createSession(request("/api/perform/sessions", { clientId: A, method: "POST", body: { id, started_at: "2026-12-09T21:30:00.000Z", plan: [NOW] } }));
const sessionPath = (id: string) => `/api/perform/sessions/${id}/requests`;
const open = (clientId = A, body?: unknown, id = SESSION) => openRoute(request(sessionPath(id), { clientId, method: "POST", body }), params({ id }));
const close = (clientId = A) => closeRoute(request(sessionPath(SESSION), { clientId, method: "DELETE" }), params({ id: SESSION }));
const publish = (now: unknown, clientId = A) => nowRoute(request(sessionPath(SESSION), { clientId, method: "PUT", body: { now } }), params({ id: SESSION }));
const queue = (clientId = A, id = SESSION) => queueRoute(request(sessionPath(id), { clientId }), params({ id }));
const decide = (requestId: string, body: unknown, { clientId = A, id = SESSION } = {}) =>
  decideRoute(request(`${sessionPath(id)}/${requestId}`, { clientId, method: "PATCH", body }), params({ id, requestId }));
const openRequests = async () => (await read(open())).body.token as string;

// Guests (public routes).
const view = (token: string, who: GuestHeaders) => viewRoute(request(`/api/guest/${token}`, { headers: who }), params({ token }));
const submit = (token: string, who: GuestHeaders, body: unknown) => submitRoute(request(`/api/guest/${token}`, { method: "POST", headers: who, body }), params({ token }));
const react = (token: string, who: GuestHeaders, counts: unknown, position?: number | null) =>
  reactRoute(request(`/api/guest/${token}/react`, { method: "POST", headers: who, body: { counts, ...(position !== undefined && { position }) } }), params({ token }));

/** Runs `body` with `table` missing from the mock database, as before its migration. */
async function withoutTable(table: string, body: () => Promise<void>) {
  const tables = (await import("@/lib/mock/db/schema")).MOCK_TABLES as Record<string, unknown>;
  const saved = tables[table];
  delete tables[table];
  try {
    await body();
  } finally {
    tables[table] = saved;
  }
}

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("MOCK_NOW", "2026-12-09T21:30:00.000Z");
  vi.stubGlobal("fetch", () => Promise.reject(new Error("real network used in a test")));
  resetMockDb();
  resetUsage();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetMockDb();
});

describe("guest requests (MOCK_APIS=1)", () => {
  it("opens one request link per session for its owner, rotates it and closes it", async () => {
    expect((await open()).status).toBe(404); // no session on the server yet
    await start();
    expect((await open(B)).status).toBe(404);
    expect((await open(A, { rotate: "yes" })).status).toBe(400);

    const first = await read(open());
    expect(first.status).toBe(200);
    const { token, path } = first.body;
    expect(token).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(path).toBe(`/request/${token}`);
    expect((await read(open())).body.token).toBe(token);

    const { token: fresh } = (await read(open(A, { rotate: true }))).body;
    expect(fresh).not.toBe(token);
    expect((await view(token, guest())).status).toBe(404);
    expect((await view(fresh, guest())).status).toBe(200);

    expect((await close(B)).status).toBe(404);
    expect((await view(fresh, guest())).status).toBe(200);
    expect((await close()).status).toBe(200);
    const gone = await read(view(fresh, guest()));
    expect(gone.status).toBe(404);
    expect(gone.body.error).toMatch(/expired or was turned off/);
  });

  it("a token opens only its own scope, and a malformed one never reaches the database", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await start();
    const { token: crowd } = (await read(mintCrowd(request(`/api/perform/sessions/${SESSION}/crowd-token`, { clientId: A, method: "POST" }), params({ id: SESSION })))).body;
    const token = await openRequests();
    expect((await view(crowd, guest())).status).toBe(404);
    expect((await submit(crowd, guest(), { track: REQUESTED })).status).toBe(404);
    expect((await react(crowd, guest(), { fire: 1 })).status).toBe(404);
    expect((await readCrowd(request(`/api/perform/crowd/${token}`), params({ token }))).status).toBe(404);

    // Without share_tokens any read answers 503, so a 404 here means no query was made.
    await withoutTable("share_tokens", async () => {
      for (const bad of ["short", "x".repeat(65), `${"x".repeat(22)}/../`, "not a token at all, really"]) {
        expect((await view(bad, guest())).status, bad).toBe(404);
        expect((await submit(bad, guest(), { track: REQUESTED })).status, bad).toBe(404);
        expect((await react(bad, guest(), { fire: 1 })).status, bad).toBe(404);
      }
      expect((await view(token, guest())).status).toBe(503);
    });
  });

  it("guests see what's playing, request a track and follow it; the DJ gets it with BPM and key", async () => {
    await start();
    const token = await openRequests();
    const sam = guest();

    const before = await read(view(token, sam));
    expect(before.headers.get("cache-control")).toBe("no-store");
    expect(before.body).toEqual({ kind: "request", title: null, gig_date: null, live: false, now: null, position: null, mine: [] });

    expect((await publish({ position: 0, track: NOW, show: true }, B)).status).toBe(404);
    expect((await publish({ position: 0, track: NOW, show: true })).status).toBe(200);
    expect((await read(view(token, sam))).body).toMatchObject({ live: true, now: { name: "Tension Wire", artist: "Two Step Theory", image: null } });
    expect((await publish({ position: 0, track: NOW, show: false })).status).toBe(200);
    expect((await read(view(token, sam))).body).toMatchObject({ live: true, now: null, position: 0 });
    // The next track: its position tells the page, named or not.
    expect((await publish({ position: 1, track: NOW, show: false })).status).toBe(200);
    expect((await read(view(token, sam))).body).toMatchObject({ live: true, now: null, position: 1 });

    const posted = await read(submit(token, sam, { track: REQUESTED, guest_name: "Sam", message: "for Ana's birthday" }));
    expect(posted.status).toBe(201);
    expect(posted.body).toEqual({ request: { id: expect.any(String), status: "pending", name: "Midnight Drive", artist: "Two Step Theory" }, duplicate: false });
    expect(JSON.stringify(posted.body)).not.toContain(A);
    expect(fetchTrackAudioAnalysis).toHaveBeenCalledWith(expect.objectContaining({ spotify_id: "sp-req-1", title: "Midnight Drive", artist: "Two Step Theory" }));
    const { id } = posted.body.request;

    const dj = await read(queue());
    expect(dj.status).toBe(200);
    expect(dj.body.pending).toHaveLength(1);
    expect(dj.body.pending[0]).toMatchObject({
      id,
      kind: "request",
      status: "pending",
      guest_name: "Sam",
      message: "for Ana's birthday",
      score: null,
      track: { spotify_id: "sp-req-1", name: "Midnight Drive", bpm: 124, original_bpm: 124, musical_key: "A minor", camelot_label: "8A", duration_ms: 240_000 },
    });
    expect(dj.body.pending[0]).not.toHaveProperty("guest_fingerprint");
    expect(dj.body.pending[0]).not.toHaveProperty("client_id");
    expect((await queue(B)).status).toBe(404);

    expect((await read(view(token, sam))).body.mine).toEqual([{ id, name: "Midnight Drive", artist: "Two Step Theory", status: "pending", created_at: expect.any(String) }]);
    expect((await read(view(token, guest()))).body.mine).toEqual([]);

    const again = await read(submit(token, guest(), { track: REQUESTED }));
    expect(again.status).toBe(200);
    expect(again.body).toEqual({ request: { id, status: "pending", name: "Midnight Drive", artist: "Two Step Theory" }, duplicate: true });
    expect((await read(queue())).body.pending).toHaveLength(1);
  });

  it("an ended set stops taking requests and reactions", async () => {
    await start();
    const token = await openRequests();
    await publish({ position: 0, track: NOW, show: true });
    await patchSession(request(`/api/perform/sessions/${SESSION}`, { clientId: A, method: "PATCH", body: { status: "ended" } }), params({ id: SESSION }));
    expect((await read(view(token, guest()))).body).toMatchObject({ live: false, now: null });
    const late = await read(submit(token, guest(), { track: REQUESTED }));
    expect(late.status).toBe(409);
    expect(late.body.error).toMatch(/ended/);
    expect((await react(token, guest(), { fire: 1 })).status).toBe(409);
    expect((await read(queue())).body.pending).toEqual([]);
  });

  it("turns strong language away, and slurs everywhere, but leaves an explicit title to the DJ", async () => {
    await start();
    const token = await openRequests();
    for (const extra of [{ guest_name: "Big Sh1t" }, { message: "play this f.u.c.k.i.n.g song" }]) {
      expect(await read(submit(token, guest(), { track: track("sp-clean", "Clean Song"), ...extra }))).toMatchObject({ status: 422, body: { error: PROFANITY_MESSAGE } });
    }
    const slur = await read(submit(token, guest(), { track: track("sp-slur", "R3tard Anthem") }));
    expect(slur.status).toBe(422);
    expect(slur.body.error).toBe("That one can't go on the list.");
    expect((await read(queue())).body.pending).toEqual([]);

    const explicit = await read(submit(token, guest(), { track: track("sp-bbhmm", "Bitch Better Have My Money", "Rihanna") }));
    expect(explicit.status).toBe(201);
    expect((await read(queue())).body.pending.map((r: { track: { spotify_id: string } }) => r.track.spotify_id)).toEqual(["sp-bbhmm"]);
  });

  it("slows a guest down with 429 and Retry-After, without blocking the next phone on the same Wi-Fi", async () => {
    await start();
    const token = await openRequests();
    const sam = guest("198.51.100.20");
    expect((await submit(token, sam, { track: track("sp-1", "One") })).status).toBe(201);

    const slow = await read(submit(token, sam, { track: track("sp-2", "Two") }));
    expect(slow.status).toBe(429);
    expect(slow.headers.get("cache-control")).toBe("no-store");
    const retryAfter = Number(slow.headers.get("retry-after"));
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(15);
    expect(slow.body.retry_after_ms).toBeGreaterThan(0);
    expect(slow.body.retry_after_ms).toBeLessThanOrEqual(15_000);
    expect(slow.body.error).toMatch(/Try again in \d+ s/);
    expect((await read(queue())).body.pending.map((r: { track: { spotify_id: string } }) => r.track.spotify_id)).toEqual(["sp-1"]);

    expect((await submit(token, guest("198.51.100.20"), { track: track("sp-2", "Two") })).status).toBe(201);
    expect((await read(queue())).body.pending).toHaveLength(2);
  });

  it("caps the paid BPM/key lookups a guest link can trigger; cached tracks still get theirs", async () => {
    vi.stubEnv("GUEST_LOOKUPS_PER_LINK_DAILY", "2");
    vi.mocked(fetchTrackAudioAnalysis).mockClear();
    await start();
    const token = await openRequests();
    // Fresh phones on fresh IPs: nothing the in-memory limits would stop.
    for (const [i, id] of ["sp-cap-1", "sp-cap-2", "sp-cap-3"].entries()) {
      expect((await submit(token, guest(`198.51.100.${30 + i}`), { track: track(id, `Song ${i}`) })).status).toBe(201);
    }
    expect(fetchTrackAudioAnalysis).toHaveBeenCalledTimes(2);
    const readings = Object.fromEntries((await read(queue())).body.pending.map((r: { track: { spotify_id: string; bpm: number | null } }) => [r.track.spotify_id, r.track.bpm]));
    expect(readings).toEqual({ "sp-cap-1": 124, "sp-cap-2": 124, "sp-cap-3": null });

    // A track already in the shared cache costs nothing, so it still gets its reading.
    const db = createMockSupabaseClient() as unknown as Db;
    await db.from("tracks_cache").insert({ spotify_id: "sp-cached", title: "Cached", artist: "Two Step Theory", bpm: 126, musical_key: "C major", camelot_label: "8B" });
    expect((await submit(token, guest("198.51.100.40"), { track: track("sp-cached", "Cached") })).status).toBe(201);
    expect(fetchTrackAudioAnalysis).toHaveBeenCalledTimes(2);
    const cached = (await read(queue())).body.pending.find((r: { track: { spotify_id: string } }) => r.track.spotify_id === "sp-cached");
    expect(cached.track).toMatchObject({ bpm: 126, musical_key: "C major", camelot_label: "8B" });
  });

  it("keeps a guest's paid lookups off on Vercel without the shared usage counter", async () => {
    vi.stubEnv("VERCEL", "1");
    vi.mocked(fetchTrackAudioAnalysis).mockClear();
    await start();
    const token = await openRequests();
    expect((await submit(token, guest(), { track: track("sp-vercel", "Vercel") })).status).toBe(201);
    expect(fetchTrackAudioAnalysis).not.toHaveBeenCalled();
    expect((await read(queue())).body.pending[0].track).toMatchObject({ spotify_id: "sp-vercel", bpm: null, musical_key: null });
  });

  it("crowd reactions count for now playing and land in the set's log", async () => {
    await start();
    const token = await openRequests();
    const [sam, ana] = [guest(), guest()];
    expect((await react(token, sam, { fire: 2, ice: 0, hands: 1 })).status).toBe(409);

    await publish({ position: 3, track: NOW, show: true });
    expect(await read(react(token, sam, { fire: 2, ice: 0, hands: 1 }))).toMatchObject({ status: 200, body: { reactions: { fire: 2, ice: 0, hands: 1 } } });
    expect((await read(react(token, ana, { fire: 1, ice: 1 }))).body).toEqual({ reactions: { fire: 3, ice: 1, hands: 1 } });
    expect((await read(queue())).body).toMatchObject({ reactions: { fire: 3, ice: 1, hands: 1 }, position: 3 });

    for (const counts of [{ fire: 0, ice: 0, hands: 0 }, { fire: 6 }, { fire: 1, love: 1 }, { fire: -1 }, { fire: 1.5 }, "lots"]) {
      expect((await react(token, guest(), counts)).status, JSON.stringify(counts)).toBe(400);
    }
    const eager = guest();
    expect((await react(token, eager, { hands: 1 })).status).toBe(200);
    const tooFast = await read(react(token, eager, { hands: 1 }));
    expect(tooFast.status).toBe(429);
    expect(tooFast.headers.get("retry-after")).toBe("1");

    const { events } = (await read(sessionRoute(request(`/api/perform/sessions/${SESSION}`, { clientId: A }), params({ id: SESSION })))).body;
    const taps = events.filter((e: { type: string }) => e.type === "crowd_reaction");
    expect(taps).toHaveLength(3);
    expect(taps[0]).toMatchObject({ source: "crowd", position: 3, spotify_id: "sp-now", track: { name: "Tension Wire" }, payload: { counts: { fire: 2, ice: 0, hands: 1 } } });
    expect(taps.map((e: { payload: { counts: unknown } }) => e.payload.counts)).toEqual([
      { fire: 2, ice: 0, hands: 1 },
      { fire: 1, ice: 1, hands: 0 },
      { fire: 0, ice: 0, hands: 1 },
    ]);

    await publish({ position: 4, track: { ...NOW, spotify_id: "sp-next", name: "Afterglow" }, show: true });
    expect((await read(queue())).body).toMatchObject({ reactions: { fire: 0, ice: 0, hands: 0 }, position: 4 });
    // A batch tapped for the last track, landing after the DJ moved on, is dropped, not counted on the new one.
    const late = await read(react(token, guest(), { fire: 2 }, 3));
    expect(late.status).toBe(409);
    expect(late.body.error).toMatch(/moved on/);
    expect((await read(queue())).body).toMatchObject({ reactions: { fire: 0, ice: 0, hands: 0 }, position: 4 });
    expect((await read(react(token, guest(), { fire: 2 }, 4))).body).toEqual({ reactions: { fire: 2, ice: 0, hands: 0 } });

    await publish(null);
    expect((await read(queue())).body).toMatchObject({ reactions: { fire: 0, ice: 0, hands: 0 }, position: null });
    expect((await read(view(token, guest()))).body).toMatchObject({ live: false, now: null });
    expect((await react(token, guest(), { fire: 1 })).status).toBe(409);
  });

  it("the DJ decides a request with its score; nobody else can, and not through another session", async () => {
    await start();
    await start(OTHER_SESSION);
    const token = await openRequests();
    const sam = guest();
    const { id } = (await read(submit(token, sam, { track: REQUESTED }))).body.request;

    expect((await decide(id, { status: "accepted", score: 88 }, { clientId: B })).status).toBe(404);
    expect((await decide(id, { status: "accepted", score: 88 }, { id: OTHER_SESSION })).status).toBe(404);
    expect((await decide("not-a-uuid", { status: "accepted" })).status).toBe(404);
    expect((await decide(id, { status: "maybe" })).status).toBe(400);
    expect((await decide(id, { status: "accepted", score: 101 })).status).toBe(400);
    expect((await read(queue())).body.pending).toHaveLength(1);

    const decided = await read(decide(id, { status: "accepted", score: 88 }));
    expect(decided.status).toBe(200);
    expect(decided.body.request).toMatchObject({ id, status: "accepted", score: 88, decided_at: expect.any(String) });
    expect((await read(queue())).body.pending).toEqual([]);
    expect((await read(view(token, sam))).body.mine[0]).toMatchObject({ id, status: "accepted" });
    expect((await read(submit(token, guest(), { track: REQUESTED }))).body).toMatchObject({ request: { id, status: "accepted" }, duplicate: true });

    // Played is final: an accept that was still on its way when the track started doesn't move it back.
    expect((await read(decide(id, { status: "played" }))).body.request).toMatchObject({ id, status: "played" });
    const late = await read(decide(id, { status: "accepted", score: 88 }));
    expect(late).toMatchObject({ status: 200, body: { request: { id, status: "played" } } });
    expect((await read(view(token, sam))).body.mine[0]).toMatchObject({ id, status: "played" });
  });

  it("party playlist: a link per gig, guest suggestions, approve into the pool (skipping what's there) or reject", async () => {
    const db = createMockSupabaseClient() as unknown as Db;
    const { gig } = (await read(createGig(request("/api/gigs", { clientId: A, method: "POST", body: { name: "Warehouse", gig_date: "2027-01-15" } })))).body;
    const gigPath = `/api/gigs/${gig.id}/party`;
    const party = (clientId = A) => read(partyRoute(request(gigPath, { clientId }), params({ id: gig.id })));
    const openParty = (clientId = A) => read(openPartyRoute(request(gigPath, { clientId, method: "POST" }), params({ id: gig.id })));
    const moderate = (requestId: string, action: string, clientId = A) =>
      read(moderateRoute(request(`${gigPath}/${requestId}`, { clientId, method: "POST", body: { action } }), params({ id: gig.id, requestId })));

    expect(await party()).toMatchObject({ status: 200, body: { token: null, path: null, suggestions: [] } });
    expect((await party(B)).status).toBe(404);
    expect((await openParty(B)).status).toBe(404);
    const { token, path } = (await openParty()).body;
    expect(path).toBe(`/party/${token}`);
    expect((await party()).body).toMatchObject({ token, path });

    const sam = guest();
    expect((await read(view(token, sam))).body).toEqual({ kind: "collab", title: "Warehouse", gig_date: "2027-01-15", live: false, now: null, position: null, mine: [] });
    const sunrise = await read(submit(token, sam, { track: track("sp-party-1", "Sunrise"), guest_name: "Sam" }));
    expect(sunrise.status).toBe(201);
    const afterglow = (await read(submit(token, guest(), { track: track("sp-party-2", "Afterglow") }))).body.request;
    const rainy = (await read(submit(token, guest(), { track: track("sp-party-3", "Rainy Day") }))).body.request;
    expect((await party()).body.suggestions.map((s: { id: string; status: string }) => [s.id, s.status])).toEqual([
      [sunrise.body.request.id, "pending"],
      [afterglow.id, "pending"],
      [rainy.id, "pending"],
    ]);

    expect((await moderate(sunrise.body.request.id, "approve", B)).status).toBe(404);
    expect((await moderate(sunrise.body.request.id, "maybe")).status).toBe(400);
    const approved = await moderate(sunrise.body.request.id, "approve");
    expect(approved.status).toBe(200);
    expect(approved.body).toMatchObject({ request: { status: "accepted" }, added: 1, benched: 0, skipped: 0 });
    let pool = (await loadDigView(db, A, gig.id)).pool;
    expect(pool).toHaveLength(1);
    expect(pool[0]).toMatchObject({ spotify_id: "sp-party-1", title: "Sunrise", bpm: 124, reason: expect.stringContaining("Sam") });
    expect((await read(view(token, sam))).body.mine[0]).toMatchObject({ name: "Sunrise", status: "accepted" });

    // The DJ already added "Afterglow" from Rekordbox: approving the suggestion adds nothing twice.
    const imported = await importRoute(
      request(`/api/gigs/${gig.id}/pool/import`, { clientId: A, method: "POST", body: { tracks: [{ spotify_id: "sp-party-2", title: "Afterglow", artist: "Two Step Theory" }], playlist: "Warm-up" } }),
      params({ id: gig.id })
    );
    expect(imported.status).toBe(200);
    expect((await moderate(afterglow.id, "approve")).body).toMatchObject({ request: { status: "accepted" }, added: 0, skipped: 1 });

    expect((await moderate(rainy.id, "reject")).body).toMatchObject({ request: { id: rainy.id, status: "dismissed" }, added: 0, skipped: 0 });
    pool = (await loadDigView(db, A, gig.id)).pool;
    expect(pool.map((t) => t.spotify_id)).toEqual(["sp-party-1", "sp-party-2"]);
    expect((await party()).body.suggestions.map((s: { status: string }) => s.status).sort()).toEqual(["accepted", "accepted", "dismissed"]);

    expect((await react(token, guest(), { fire: 1 })).status).toBe(409);

    expect((await closePartyRoute(request(gigPath, { clientId: B, method: "DELETE" }), params({ id: gig.id }))).status).toBe(404);
    expect((await closePartyRoute(request(gigPath, { clientId: A, method: "DELETE" }), params({ id: gig.id }))).status).toBe(200);
    expect((await party()).body).toMatchObject({ token: null, path: null });
    expect((await view(token, sam)).status).toBe(404);
  });

  it("a gig's set requests and its party playlist are separate lists", async () => {
    const { gig } = (await read(createGig(request("/api/gigs", { clientId: A, method: "POST", body: { name: "Warehouse" } })))).body;
    await createSession(request("/api/perform/sessions", { clientId: A, method: "POST", body: { id: SESSION, gig_id: gig.id, started_at: "2026-12-09T21:30:00.000Z" } }));
    const requests = await openRequests();
    const party = (await read(openPartyRoute(request(`/api/gigs/${gig.id}/party`, { clientId: A, method: "POST" }), params({ id: gig.id })))).body.token;

    expect((await read(view(requests, guest()))).body).toMatchObject({ kind: "request", title: "Warehouse" });
    expect((await submit(requests, guest(), { track: REQUESTED })).status).toBe(201);
    const suggested = await read(submit(party, guest(), { track: REQUESTED }));
    expect(suggested.body.duplicate).toBe(false);
    expect(suggested.status).toBe(201);
    const { suggestions } = (await read(partyRoute(request(`/api/gigs/${gig.id}/party`, { clientId: A }), params({ id: gig.id })))).body;
    expect(suggestions.map((s: { id: string; kind: string }) => [s.id, s.kind])).toEqual([[suggested.body.request.id, "collab"]]);
    expect((await read(queue())).body.pending.map((r: { kind: string }) => r.kind)).toEqual(["request"]);
  });

  it("answers 503 needs_migration when guest_requests isn't in the database", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await start();
    const token = await openRequests();
    await withoutTable("guest_requests", async () => {
      for (const res of [await queue(), await view(token, guest()), await submit(token, guest(), { track: REQUESTED })]) {
        expect(res.status).toBe(503);
        expect(await res.json()).toEqual({ code: "needs_migration", error: REQUESTS_NEEDS_MIGRATION_MESSAGE });
      }
    });
  });
});
