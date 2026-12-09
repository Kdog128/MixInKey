import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listGigs } from "@/app/api/gigs/route";
import { PATCH as patchGig } from "@/app/api/gigs/[id]/route";
import { DELETE as unshare, GET as getLink, POST as share } from "@/app/api/gigs/[id]/share/route";
import { GET as readShared } from "@/app/api/share/[token]/route";
import { POST as createSession } from "@/app/api/perform/sessions/route";
import { PATCH as patchSession } from "@/app/api/perform/sessions/[id]/route";
import { POST as logEvents } from "@/app/api/perform/sessions/[id]/events/route";
import { resetMockDb } from "@/lib/mock/db/store";
import { GigStoreError } from "@/lib/gigs/store";
import { SHARE_GONE_MESSAGE, type ShareView } from "@/lib/review/share";
import { readShare } from "@/lib/review/share-store";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const SESSION = "a6100000-0000-4000-8000-000000000001";
const eventId = (n: number) => `e6100000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function request(path: string, { clientId, method = "GET", body }: { clientId?: string; method?: string; body?: unknown } = {}) {
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers: { ...(clientId && { "x-client-id": clientId }), "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const tokenParams = (token: string) => ({ params: Promise.resolve({ token }) });

const snap = (name: string, bpm: number, camelot: string) => ({ spotify_id: `sp-${name}`, name, artist: `${name} Artist`, image: null, bpm, camelot_label: camelot, duration_ms: 300_000 });
const PLAN = [snap("One", 122, "8A"), snap("Two", 124, "8A")];

async function gigNamed(clientId: string, name: string): Promise<string> {
  const { gigs } = await (await listGigs(request("/api/gigs", { clientId }))).json();
  return gigs.find((g: { name: string }) => g.name === name).id;
}

/** One, a guest's request (with the guest's name in the log), then Two; ends the set. */
async function playSet(clientId: string, gigId: string) {
  await createSession(request("/api/perform/sessions", { clientId, method: "POST", body: { id: SESSION, gig_id: gigId, started_at: "2026-12-09T22:00:00.000Z", plan: PLAN } }));
  const at = (minute: number) => `2026-12-09T22:${String(minute).padStart(2, "0")}:00.000Z`;
  const request_id = "c6100000-0000-4000-8000-000000000001";
  const events = [
    { id: eventId(1), type: "session_started", at: at(0) },
    { id: eventId(2), type: "track_started", at: at(0), position: 0, spotify_id: "sp-One", track: PLAN[0] },
    { id: eventId(3), type: "request_accepted", at: at(3), position: 1, spotify_id: "sp-Ask", track: snap("Ask", 123, "8A"), payload: { request_id, guest: "Priya at the bar", score: 77 } },
    { id: eventId(4), type: "track_started", at: at(5), position: 1, spotify_id: "sp-Ask", track: snap("Ask", 123, "8A"), payload: { request_id } },
    { id: eventId(5), type: "crowd_reaction", at: at(6), position: 1, source: "crowd", payload: { counts: { fire: 4, ice: 0, hands: 2 } } },
    { id: eventId(6), type: "track_started", at: at(10), position: 2, spotify_id: "sp-Two", track: PLAN[1] },
    { id: eventId(7), type: "session_ended", at: at(15) },
  ];
  await logEvents(request(`/api/perform/sessions/${SESSION}/events`, { clientId, method: "POST", body: { events } }), params(SESSION));
  await patchSession(request(`/api/perform/sessions/${SESSION}`, { clientId, method: "PATCH", body: { status: "ended", ended_at: at(15) } }), params(SESSION));
}

async function link(clientId: string, gigId: string, scope: string, method = "POST", body?: unknown) {
  const handler = method === "POST" ? share : method === "DELETE" ? unshare : getLink;
  return handler(request(`/api/gigs/${gigId}/share?scope=${scope}`, { clientId, method, body }), params(gigId));
}

async function open(token: string): Promise<{ status: number; body: ShareView & { error?: string } }> {
  const res = await readShared(request(`/api/share/${token}`), tokenParams(token));
  return { status: res.status, body: await res.json() };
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

describe("/api/gigs/[id]/share and /api/share/[token] (MOCK_APIS=1)", () => {
  it("a tracklist link: the played set with timestamps, BPM/key and the mix, nothing private; rotate and turn off", async () => {
    const gigId = await gigNamed(A, "Blue Light Friday");
    await playSet(A, gigId);
    expect(await (await link(A, gigId, "tracklist", "GET")).json()).toEqual({ scope: "tracklist", token: null, path: null });
    const patched = await patchGig(request(`/api/gigs/${gigId}`, { clientId: A, method: "PATCH", body: { mix_url: "https://m.soundcloud.com/dj-kyn/blue-light-friday?si=1" } }), params(gigId));
    expect((await patched.json()).gig.mix_url).toBe("https://soundcloud.com/dj-kyn/blue-light-friday");

    const first = await (await link(A, gigId, "tracklist")).json();
    expect(first).toMatchObject({ scope: "tracklist", path: `/t/${first.token}` });
    expect((await (await link(A, gigId, "tracklist")).json()).token).toBe(first.token);
    expect((await (await link(A, gigId, "tracklist", "GET")).json()).token).toBe(first.token);

    const { status, body } = await open(first.token);
    expect(status).toBe(200);
    if (body.kind !== "tracklist") throw new Error(`expected a tracklist, got ${body.kind}`);
    const { tracklist } = body;
    expect(tracklist.gig.name).toBe("Blue Light Friday");
    expect(tracklist.tracks.map((t) => [t.timestamp, t.title, t.bpm, t.camelot, t.source])).toEqual([
      ["0:00", "One", 122, "8A", "plan"],
      ["5:00", "Ask", 123, "8A", "request"],
      ["10:00", "Two", 124, "8A", "plan"],
    ]);
    expect(tracklist.tracks[1].transition?.label).toBe("Smooth Mix");
    expect(tracklist.set).toMatchObject({ length: "15:00", live: false });
    expect(tracklist.mix).toMatchObject({ provider: "soundcloud", url: "https://soundcloud.com/dj-kyn/blue-light-friday" });
    const text = JSON.stringify(body);
    for (const secret of ["client_id", A, gigId, SESSION, "Priya", "c6100000", "fire", "brief", "venue"]) expect(text).not.toContain(secret);

    const rotated = await (await link(A, gigId, "tracklist", "POST", { rotate: true })).json();
    expect(rotated.token).not.toBe(first.token);
    expect(await open(first.token)).toEqual({ status: 404, body: { error: SHARE_GONE_MESSAGE, code: "not_found" } });
    expect((await open(rotated.token)).status).toBe(200);

    expect((await link(A, gigId, "tracklist", "DELETE")).status).toBe(200);
    expect((await open(rotated.token)).body.error).toBe(SHARE_GONE_MESSAGE);
    expect(await (await link(A, gigId, "tracklist", "GET")).json()).toEqual({ scope: "tracklist", token: null, path: null });
  });

  it("a pool link opens the pool (no brief), never the tracklist; a tracklist link never opens the pool", async () => {
    const gigId = await gigNamed(A, "Blue Light Friday");
    await playSet(A, gigId);
    const pool = await (await link(A, gigId, "pool")).json();
    expect(pool.path).toBe(`/s/${pool.token}`);
    const { status, body } = await open(pool.token);
    expect(status).toBe(200);
    if (body.kind !== "pool") throw new Error(`expected a pool, got ${body.kind}`);
    expect(body.pool.gig.name).toBe("Blue Light Friday");
    expect(body.pool.tracks.length).toBeGreaterThan(0);
    expect(body.pool.tracks[0]).toMatchObject({ number: 1 });
    expect(JSON.stringify(body)).not.toMatch(/client_id|brief|venue|"Ask"|"Priya/);

    const tracklist = await (await link(A, gigId, "tracklist")).json();
    expect((await open(tracklist.token)).body.kind).toBe("tracklist");
    await link(A, gigId, "pool", "DELETE");
    expect((await open(pool.token)).status).toBe(404);
    expect((await open(tracklist.token)).status).toBe(200);
  });

  it("each link opens exactly its own gig; another visitor can't make, read or turn off a link for it", async () => {
    const gigId = await gigNamed(A, "Blue Light Friday");
    await playSet(A, gigId);
    const other = await gigNamed(A, "Sunset Terrace");
    const mine = await (await link(A, gigId, "tracklist")).json();
    const otherLink = await (await link(A, other, "tracklist")).json();
    expect((await open(mine.token)).body).toMatchObject({ tracklist: { gig: { name: "Blue Light Friday" } } });
    const sunset = (await open(otherLink.token)).body;
    expect(sunset).toMatchObject({ kind: "tracklist", tracklist: { gig: { name: "Sunset Terrace" } } });
    expect(sunset.kind === "tracklist" && sunset.tracklist.tracks.map((t) => t.title)).not.toContain("Ask");

    for (const method of ["GET", "POST", "DELETE"]) expect((await link(B, gigId, "tracklist", method)).status).toBe(404);
    expect((await open(mine.token)).status).toBe(200);
    expect((await link(A, gigId, "everything")).status).toBe(400);
    expect((await link(A, "nope", "pool")).status).toBe(404);
    expect((await share(request(`/api/gigs/${gigId}/share?scope=pool`, { method: "POST" }), params(gigId))).status).toBe(404);
    expect((await open("short")).status).toBe(404);
    expect((await open("x".repeat(30))).status).toBe(404);
  });

  it("a gig that hasn't been played yet shares an empty tracklist", async () => {
    const gigId = await gigNamed(A, "Blue Light Friday");
    const { token } = await (await link(A, gigId, "tracklist")).json();
    expect((await open(token)).body).toMatchObject({ kind: "tracklist", tracklist: { set: null, tracks: [] } });
  });

  it("the mix link must be a SoundCloud or Mixcloud https link; empty clears it", async () => {
    const gigId = await gigNamed(A, "Blue Light Friday");
    const patch = (mix_url: string) => patchGig(request(`/api/gigs/${gigId}`, { clientId: A, method: "PATCH", body: { mix_url } }), params(gigId));
    const bad = await patch("https://example.com/my-mix");
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toMatch(/SoundCloud.*Mixcloud/);
    expect((await (await patch("https://www.mixcloud.com/djkyn/blue-light/")).json()).gig.mix_url).toBe("https://www.mixcloud.com/djkyn/blue-light/");
    expect((await (await patch("")).json()).gig.mix_url).toBeNull();
  });
});

describe("readShare before the database update", () => {
  const missing = { data: null, error: { code: "PGRST202", message: "Could not find the function public.shared_tracklist in the schema cache" } };
  const db = (sharedGig: unknown) => ({ rpc: vi.fn(async (fn: string) => (fn === "shared_tracklist" ? missing : { data: sharedGig, error: null })), from: vi.fn() });

  it("pool links still work without shared_tracklist; a tracklist link says the database needs the update", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const pool = { scope: "pool", gig: { name: "Loft", gig_date: null, status: "digging" }, pool: [] };
    expect(await readShare(db(pool) as never, "t".repeat(22))).toMatchObject({ kind: "pool", pool: { gig: { name: "Loft" } } });
    await expect(readShare(db({ ...pool, scope: "tracklist" }) as never, "t".repeat(22))).rejects.toMatchObject({ code: "needs_migration" } satisfies Partial<GigStoreError>);
    expect(await readShare(db(null) as never, "t".repeat(22))).toBeNull();
  });
});
