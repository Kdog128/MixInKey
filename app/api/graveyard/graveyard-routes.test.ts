import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getArchive, POST as bringBack } from "@/app/api/graveyard/archive/route";
import { GET as getLists, PUT as putMark } from "@/app/api/graveyard/route";
import { DELETE as deleteGig } from "@/app/api/gigs/[id]/route";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { mockDb, resetMockDb } from "@/lib/mock/db/store";
import type { GraveyardArchive } from "@/lib/graveyard/archive";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

function request(path: string, { clientId, method = "GET", body }: { clientId?: string; method?: string; body?: unknown } = {}) {
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers: { ...(clientId && { "x-client-id": clientId }), "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
}

const archive = async (clientId = A): Promise<GraveyardArchive> => (await getArchive(request("/api/graveyard/archive", { clientId }))).json();

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.spyOn(console, "info").mockImplementation(() => {});
  resetMockDb();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetMockDb();
});

describe("/api/graveyard/archive", () => {
  it("lays out the demo's iced, skipped and never-played tracks, with the upcoming gigs to bring them back into", async () => {
    const { graves, lists, targets } = await archive();
    const reasons = new Set(graves.map((g) => g.reason));
    expect(reasons).toEqual(new Set(["iced", "skipped", "never_played"]));
    const iced = graves.find((g) => g.reason === "iced");
    expect(iced?.track.title).toBe("Somebody Like You Tonight");
    expect(iced?.track.artwork_url).toBeTruthy();
    expect(lists).toEqual({ never: [], always: [] });
    expect(targets.length).toBeGreaterThan(0);
    expect(targets.map((t) => t.name)).not.toContain("Halloween Warehouse");
  });

  it("marking a buried track always-play brings it back; never-play moves it to the list", async () => {
    const [first, second] = (await archive()).graves.filter((g) => g.reason === "never_played");
    const mark = (track: unknown, list: string | null) => putMark(request("/api/graveyard", { clientId: A, method: "PUT", body: { track, list, context: "graveyard" } }));
    expect((await mark(first.track, "always")).status).toBe(200);
    expect((await mark(second.track, "never")).status).toBe(200);
    const after = await archive();
    expect(after.graves.map((g) => g.track.spotify_id)).not.toContain(first.track.spotify_id);
    expect(after.graves.map((g) => g.track.spotify_id)).not.toContain(second.track.spotify_id);
    expect(after.lists.always.map((m) => m.title)).toEqual([first.track.title]);
    expect(after.lists.never.map((m) => m.title)).toEqual([second.track.title]);
    expect((await (await getLists(request("/api/graveyard", { clientId: A }))).json()).always[0].track.artwork_url).toBe(first.track.artwork_url);
    expect((await archive(B)).lists.always).toEqual([]);
  });

  it("thaws a Dig ice and adds a track to an upcoming gig's pool", async () => {
    const before = await archive();
    const iced = before.graves.find((g) => g.reason === "iced")!;
    const thaw = await bringBack(request("/api/graveyard/archive", { clientId: A, method: "POST", body: { action: "thaw", spotify_id: iced.track.spotify_id } }));
    const thawed = await thaw.json();
    expect(thawed.thawed).toBe(1);
    expect(thawed.archive.graves.find((g: { reason: string; track: { spotify_id: string } }) => g.reason === "iced" && g.track.spotify_id === iced.track.spotify_id)).toBeUndefined();

    const skipped = before.graves.find((g) => g.reason === "skipped")!;
    const target = before.targets[0];
    const res = await bringBack(request("/api/graveyard/archive", { clientId: A, method: "POST", body: { action: "pool", gig_id: target.id, track: skipped.track } }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.added + body.benched).toBe(1);
    const risen = body.archive.graves.find((g: { track: { spotify_id: string } }) => g.track.spotify_id === skipped.track.spotify_id);
    expect(risen.back_in).toContain(target.id);
  });

  it("a deleted gig's Dig ices stay in the graveyard (they still steer research) and can be thawed", async () => {
    const iced = (await archive()).graves.find((g) => g.reason === "iced")!;
    const gig = mockDb().tables.track_reactions.find((r) => r.client_id === A && r.reaction === "ice" && r.spotify_id === iced.track.spotify_id)!.gig_id as string;
    expect((await deleteGig(request(`/api/gigs/${gig}`, { clientId: A, method: "DELETE" }), { params: Promise.resolve({ id: gig }) })).status).toBe(200);
    const after = (await archive()).graves.find((g) => g.reason === "iced" && g.track.spotify_id === iced.track.spotify_id);
    expect(after?.gigs).toContain("A deleted gig");
    const thaw = await bringBack(request("/api/graveyard/archive", { clientId: A, method: "POST", body: { action: "thaw", spotify_id: iced.track.spotify_id } }));
    expect(thaw.status).toBe(200);
    expect((await archive()).graves.some((g) => g.reason === "iced" && g.track.spotify_id === iced.track.spotify_id)).toBe(false);
  });

  it("each deleted gig's ice counts on its own: not hidden by another deleted gig's later reaction, not merged into one", async () => {
    const reaction = (reaction: string, at: string) => ({
      client_id: A,
      gig_id: null,
      context: "dig",
      reaction,
      spotify_id: "sp-orphan",
      title: "Orphan",
      artist: "Lost Artist",
      track: {},
      created_at: at,
    });
    await archive();
    await createMockSupabaseClient()
      .from("track_reactions")
      .insert([reaction("ice", "2026-11-01T00:00:00Z"), reaction("ice", "2026-11-02T00:00:00Z"), reaction("fire", "2026-11-03T00:00:00Z")]);
    const grave = (await archive()).graves.find((g) => g.track.spotify_id === "sp-orphan");
    expect(grave).toMatchObject({ reason: "iced", count: 2, gigs: ["A deleted gig"] });
  });

  it("lists every 🧊 a gig still holds: a later 🔥 doesn't hide one, and two aren't merged into one", async () => {
    // The track was iced, brought back, iced again and then 🔥'd in one gig: both 🧊s still count until thawed.
    await archive(); // seeds the demo gigs
    const gig = mockDb().tables.gigs.find((g) => g.client_id === A)!.id as string;
    const reaction = (reaction: string, at: string) => ({ client_id: A, gig_id: gig, context: "dig", reaction, spotify_id: "sp-again", title: "Again", artist: "Repeat Artist", track: {}, created_at: at });
    await createMockSupabaseClient()
      .from("track_reactions")
      .insert([reaction("ice", "2026-11-01T00:00:00Z"), reaction("ice", "2026-11-02T00:00:00Z"), reaction("fire", "2026-11-03T00:00:00Z")]);
    const grave = (await archive()).graves.find((g) => g.track.spotify_id === "sp-again");
    expect(grave).toMatchObject({ reason: "iced", count: 2 });
    const thaw = await bringBack(request("/api/graveyard/archive", { clientId: A, method: "POST", body: { action: "thaw", spotify_id: "sp-again" } }));
    expect((await thaw.json()).thawed).toBe(2);
  });

  it("says a track with no Spotify match can't join a pool, instead of 'already in'", async () => {
    const target = (await archive()).targets[0];
    const track = { spotify_id: "rekordbox:42", title: "Unreleased Dubplate", artist: "Nobody Knows" };
    const res = await bringBack(request("/api/graveyard/archive", { clientId: A, method: "POST", body: { action: "pool", gig_id: target.id, track } }));
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: "no_spotify_match", error: expect.stringContaining("no Spotify match") });
  });

  it("scopes to the visitor and validates", async () => {
    const { graves, targets } = await archive();
    const other = await bringBack(request("/api/graveyard/archive", { clientId: B, method: "POST", body: { action: "pool", gig_id: targets[0].id, track: graves[0].track } }));
    expect(other.status).toBe(404);
    expect((await getArchive(request("/api/graveyard/archive"))).status).toBe(400);
    expect((await bringBack(request("/api/graveyard/archive", { clientId: A, method: "POST", body: { action: "bury" } }))).status).toBe(400);
  });
});
