import { NextRequest } from "next/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as reactRoute } from "@/app/api/gigs/[id]/pool/[trackId]/react/route";
import { POST as lockRoute } from "@/app/api/gigs/[id]/pool/[trackId]/lock/route";
import { POST as readingRoute } from "@/app/api/gigs/[id]/pool/[trackId]/reading/route";
import { POST as promoteRoute } from "@/app/api/gigs/[id]/bench/[trackId]/promote/route";
import { POST as orderRoute } from "@/app/api/gigs/[id]/order/route";
import { reactToTrack } from "@/lib/dig/pool";
import { seedDugGig } from "@/lib/dig/pool.fixture";
import { stepRun } from "@/lib/dig/research";
import { getTaste, loadDigView, resetLearned, saveTaste, type Db } from "@/lib/dig/store";
import type { DigView } from "@/lib/dig/model";
import { emptyLearned } from "@/lib/dig/taste";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { installMockMode } from "@/lib/mock/install";
import { runInBackground } from "@/lib/dig/schedule";
import { getRecommendations } from "@/lib/recs-client";
import { MOCK_TRACKS } from "@/lib/mock/catalog";
import { recordReaction } from "@/lib/recs/personal";

vi.mock("@/lib/dig/schedule", () => ({ runInBackground: vi.fn(), requestNextStep: vi.fn(), digRunScope: (id: string) => `dig-run:${id}` }));
// The recommendation engine is another agent's (lib/recs/); since Kdog128/MixInKey#9 its
// quality bar returns nothing for this catalog in mock mode. Stub its adapter per test so
// these tests cover the refill's own logic, not the engine's picks.
vi.mock("@/lib/recs-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/recs-client")>();
  return { ...actual, getRecommendations: vi.fn(actual.getRecommendations) };
});

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const db = createMockSupabaseClient() as unknown as Db;

const post = (path: string, body: unknown, clientId = A) =>
  new NextRequest(`http://localhost${path}`, {
    method: "POST",
    headers: { "x-client-id": clientId, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const params = <T extends Record<string, string>>(p: T) => ({ params: Promise.resolve(p) });

async function react(gigId: string, trackId: string, reaction: string | null, clientId = A) {
  const res = await reactRoute(post(`/api/gigs/${gigId}/pool/${trackId}/react`, { reaction }, clientId), params({ id: gigId, trackId }));
  return { status: res.status, body: await res.json() };
}

const runRefill = async (runId: string) => {
  for (let i = 0; i < 20; i++) if ((await stepRun(db, A, runId, `w${i}`)) === "done") return;
};

beforeAll(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubGlobal("fetch", () => Promise.reject(new Error("real network used in a test")));
  installMockMode();
});

beforeEach(() => {
  vi.stubEnv("MOCK_LATENCY", "0");
  vi.stubEnv("MOCK_SEED", "cache");
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  resetMockDb();
  vi.mocked(runInBackground).mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});

describe("reactions (KRATE_SPEC §6)", () => {
  it("🔥 keeps the track, learns, re-ranks the bench and queues a refill seeded by it", async () => {
    const gigId = await seedDugGig(db, A);
    const before = await loadDigView(db, A, gigId);
    const track = before.pool[3];

    const { status, body } = await react(gigId, track.id, "fire");
    expect(status).toBe(200);
    expect(body.toast).toEqual({ title: "Fire. Finding more like this for the bench." });
    const dig = body.dig as DigView;
    expect(dig.pool).toHaveLength(50);
    expect(dig.pool[3]).toMatchObject({ id: track.id, reaction: "fire" });
    expect(dig.counts.fire).toBe(1);
    expect(dig.refilling).toBe(true);
    expect(body.refill_run_id).toEqual(expect.any(String));
    expect(runInBackground).toHaveBeenCalledTimes(1);

    const taste = await getTaste(db, A);
    expect(Object.values(taste.learned.artists)).toEqual([1]);
    expect(taste.learned.notes[0]).toMatch(/^🔥 More like /);

    // The refill takes the recommendation engine's picks first (stubbed: the engine is
    // another agent's), skipping anything already in the pool or on the bench.
    const known = new Set([...before.pool, ...before.bench].map((t) => t.spotify_id));
    const fresh = MOCK_TRACKS.filter((t) => !known.has(t.id)).slice(0, 2);
    vi.mocked(getRecommendations).mockResolvedValueOnce({
      picks: fresh.map((t) => ({
        spotify_id: t.id,
        title: t.title,
        artist: t.artists.map((a) => a.name).join(", "),
        artwork_url: null,
        bpm: t.bpm,
        camelot: t.camelot.label,
        source: "lastfm_track",
        reason: "Similar on Last.fm",
        seed: `${track.artist} — ${track.title}`,
        low_confidence: false,
      })),
      skipped: [],
      notes: [],
    } as Awaited<ReturnType<typeof getRecommendations>>);
    await runRefill(body.refill_run_id);
    const after = await loadDigView(db, A, gigId);
    expect(after.refill).toMatchObject({ kind: "refill", status: "succeeded", active: false });
    expect(after.bench.length).toBeGreaterThan(before.bench.length);
    expect(after.bench.some((t) => t.origin === "recs")).toBe(true);
    expect(after.refilling).toBe(false);
    expect(after.pool).toHaveLength(50);
  }, 20_000);

  it("👍 keeps the track with no curation effect and no toast; un-react clears it", async () => {
    const gigId = await seedDugGig(db, A);
    const track = (await loadDigView(db, A, gigId)).pool[0];
    const kept = await react(gigId, track.id, "keep");
    expect(kept.body.toast).toBeNull();
    expect(kept.body.dig.pool[0].reaction).toBe("keep");
    expect(kept.body.refill_run_id).toBeUndefined();
    expect((await getTaste(db, A)).learned).toEqual(emptyLearned());

    const undone = await react(gigId, track.id, null);
    expect(undone.body.dig.pool[0].reaction).toBeNull();
  });

  it("🔥 learns on top of a What's Next 🔥 saved while it was working, not over it", async () => {
    const gigId = await seedDugGig(db, A);
    const track = (await loadDigView(db, A, gigId)).pool[0];
    const elsewhere = { spotify_id: "whats-next-only", name: "Elsewhere", artist: "Only In Whats Next", genres: [] };
    // What's Next saves its 🔥 (in one transaction) just after Dig has read the taste.
    let raced = false;
    const racing = new Proxy(db, {
      get(target, key) {
        if (key !== "from") return Reflect.get(target, key);
        return (name: string) => {
          const query = target.from(name);
          if (name !== "taste_profiles" || raced) return query;
          const loose = query as unknown as { maybeSingle: () => PromiseLike<unknown> };
          const single = loose.maybeSingle.bind(loose);
          return Object.assign(query, {
            maybeSingle: () => {
              raced = true;
              const read = single();
              return { then: (resolve: (v: unknown) => void, reject: (e: unknown) => void) => read.then(async (r: unknown) => (await recordReaction(target, A, elsewhere, "fire"), r)).then(resolve, reject) };
            },
          });
        };
      },
    }) as Db;
    await reactToTrack(racing, A, gigId, track.id, "fire");
    expect(raced).toBe(true);
    const { artists } = (await getTaste(db, A)).learned;
    expect(artists["only in whats next"]).toBe(1);
    expect(Object.values(artists)).toEqual([1, 1]);
  });

  it("What's Next and Dig keep one uncapped total: taking back What's Next's 🔥s leaves Dig's", async () => {
    const gigId = await seedDugGig(db, A);
    const track = (await loadDigView(db, A, gigId)).pool[0];
    const artist = track.artist.split(",")[0].trim();
    const key = artist.toLowerCase();
    const picks = Array.from({ length: 5 }, (_, i) => ({ spotify_id: `wn-${i}`, name: `What's Next ${i}`, artist, genres: [] }));
    for (const pick of picks) await recordReaction(db, A, pick, "fire");
    await react(gigId, track.id, "fire"); // the 6th: held back by the cap
    expect((await getTaste(db, A)).learned.artists[key]).toBe(5);
    for (const pick of picks) await recordReaction(db, A, pick, null);
    expect((await getTaste(db, A)).learned.artists[key]).toBe(1);
    await react(gigId, track.id, null);
    expect((await getTaste(db, A)).learned.artists[key]).toBeUndefined();
  });

  it("un-🔥 of a 🔥 from before a taste reset takes nothing back", async () => {
    const gigId = await seedDugGig(db, A);
    const track = (await loadDigView(db, A, gigId)).pool[0];
    await react(gigId, track.id, "fire");
    await new Promise((resolve) => setTimeout(resolve, 2));
    await resetLearned(db, A);
    await new Promise((resolve) => setTimeout(resolve, 2));
    await react(gigId, track.id, null);
    const { artists, styles } = (await getTaste(db, A)).learned;
    expect({ artists, styles }).toEqual({ artists: {}, styles: {} });
  });

  it("a 🔥 sent twice at once is learned once, and un-🔥 then leaves nothing", async () => {
    const gigId = await seedDugGig(db, A);
    const track = (await loadDigView(db, A, gigId)).pool[0];
    await Promise.all([reactToTrack(db, A, gigId, track.id, "fire"), reactToTrack(db, A, gigId, track.id, "fire")]);
    expect(Object.values((await getTaste(db, A)).learned.artists)).toEqual([1]);
    await react(gigId, track.id, null);
    const { artists, styles } = (await getTaste(db, A)).learned;
    expect({ artists, styles }).toEqual({ artists: {}, styles: {} });
  });

  it("a 🔥 that lands from another server mid-change isn't learned again", async () => {
    const gigId = await seedDugGig(db, A);
    const track = (await loadDigView(db, A, gigId)).pool[0];
    const key = track.artist.split(",")[0].trim().toLowerCase();
    // Another server saves the same 🔥 (its row and its learning) just after this request reads the taste.
    let raced = false;
    const racing = new Proxy(db, {
      get(target, key2) {
        if (key2 !== "from") return Reflect.get(target, key2);
        return (name: string) => {
          const query = target.from(name);
          if (name !== "taste_profiles" || raced) return query;
          const loose = query as unknown as { maybeSingle: () => PromiseLike<unknown> };
          const single = loose.maybeSingle.bind(loose);
          return Object.assign(query, {
            maybeSingle: () => {
              raced = true;
              const read = single();
              return {
                then: (resolve: (v: unknown) => void, reject: (e: unknown) => void) =>
                  read
                    .then(async (r: unknown) => {
                      await target.from("track_reactions").insert({ client_id: A, gig_id: gigId, context: "dig", reaction: "fire", spotify_id: track.spotify_id, title: track.title, artist: track.artist });
                      const { learned } = await getTaste(target, A);
                      await saveTaste(target, A, { learned: { ...learned, artists: { ...learned.artists, [key]: 1 } } });
                      return r;
                    })
                    .then(resolve, reject),
              };
            },
          });
        };
      },
    }) as Db;
    await reactToTrack(racing, A, gigId, track.id, "fire");
    expect(raced).toBe(true);
    expect((await getTaste(db, A)).learned.artists[key]).toBe(1);
    const fires = await db.from("track_reactions").select("id").eq("client_id", A).eq("gig_id", gigId).eq("reaction", "fire");
    expect(fires.data).toHaveLength(1);
  });

  it("un-🔥 of a 🔥 learned before a reset takes nothing back, even one saved mid-reset", async () => {
    const gigId = await seedDugGig(db, A);
    const [first, second] = (await loadDigView(db, A, gigId)).pool;
    await react(gigId, first.id, "fire");
    // The second 🔥 is saved while the reset is under way: after it starts, before it clears the taste.
    const resetting = new Proxy(db, {
      get(target, key) {
        if (key !== "from") return Reflect.get(target, key);
        return (name: string) => {
          const query = target.from(name);
          if (name !== "taste_profiles") return query;
          const upsert = query.upsert.bind(query);
          return Object.assign(query, {
            upsert: (...args: Parameters<typeof upsert>) => {
              const pending = react(gigId, second.id, "fire").then(() => upsert(...args));
              return { then: (resolve: (v: unknown) => void, reject: (e: unknown) => void) => pending.then(resolve, reject) };
            },
          });
        };
      },
    }) as Db;
    await resetLearned(resetting, A);
    await react(gigId, first.id, null);
    await react(gigId, second.id, null);
    const { artists, styles } = (await getTaste(db, A)).learned;
    expect({ artists, styles }).toEqual({ artists: {}, styles: {} });
  });

  it("un-🔥 undoes its learned signal", async () => {
    const gigId = await seedDugGig(db, A);
    const track = (await loadDigView(db, A, gigId)).pool[0];
    await react(gigId, track.id, "fire");
    await react(gigId, track.id, null);
    expect((await getTaste(db, A)).learned.artists).toEqual({});
  });

  it("👎 removes it and swaps in the top of the bench at the same place; no curation effect", async () => {
    const gigId = await seedDugGig(db, A);
    const before = await loadDigView(db, A, gigId);
    const [removed, topBench] = [before.pool[10], before.bench[0]];
    const { body } = await react(gigId, removed.id, "skip");
    expect(body.toast).toEqual({ title: "Skipped. Replaced from the bench.", description: `${topBench.artist} — ${topBench.title}` });
    expect(body.replacement).toMatchObject({ spotify_id: topBench.spotify_id, position: 10 });
    const dig = body.dig as DigView;
    expect(dig.pool).toHaveLength(50);
    expect(dig.pool[10].spotify_id).toBe(topBench.spotify_id);
    expect(dig.pool.some((t) => t.spotify_id === removed.spotify_id)).toBe(false);
    expect(dig.bench).toHaveLength(before.bench.length - 1);
    expect((await getTaste(db, A)).learned.artists).toEqual({});
  });

  it("🧊 removes, replaces and steers away", async () => {
    const gigId = await seedDugGig(db, A);
    const before = await loadDigView(db, A, gigId);
    const { body } = await react(gigId, before.pool[0].id, "ice");
    expect(body.toast.title).toBe("Iced. Replaced and steering away from that lane.");
    expect(body.dig.pool).toHaveLength(50);
    const learned = (await getTaste(db, A)).learned;
    expect(Object.values(learned.artists).every((score) => score === -1)).toBe(true);
    expect(learned.notes[0]).toMatch(/^🧊 Less like /);
  });

  it("an empty bench: the pool drops to 49, the toast says so, and the refill tops it back to 50", async () => {
    const gigId = await seedDugGig(db, A, { benchSize: 0 });
    const before = await loadDigView(db, A, gigId);
    await react(gigId, before.pool[0].id, "fire");
    // That 🔥 queued a refill; let it run so the next removal queues its own.
    const fireRefill = (await loadDigView(db, A, gigId)).refill!;
    await runRefill(fireRefill.id);
    await db.from("gig_bench_tracks").delete().eq("gig_id", gigId);

    const removed = before.pool[5];
    const { body } = await react(gigId, removed.id, "skip");
    expect(body.toast).toEqual({ title: "Removed. Bench is empty, refilling now.", description: `${removed.artist} — ${removed.title}` });
    expect(body.dig.pool).toHaveLength(49);
    expect(body.refill_run_id).toEqual(expect.any(String));
    await runRefill(body.refill_run_id);
    expect((await loadDigView(db, A, gigId)).pool).toHaveLength(50);
  }, 20_000);

  it("locked tracks can't be skipped or iced", async () => {
    const gigId = await seedDugGig(db, A);
    const track = (await loadDigView(db, A, gigId)).pool[0];
    const locked = await lockRoute(post(`/api/gigs/${gigId}/pool/${track.id}/lock`, { locked: true }), params({ id: gigId, trackId: track.id }));
    expect((await locked.json()).dig.counts.locked).toBe(1);
    for (const reaction of ["skip", "ice"]) {
      const { status, body } = await react(gigId, track.id, reaction);
      expect(status).toBe(409);
      expect(body).toMatchObject({ code: "locked", toast: { title: "Could not apply reaction", variant: "destructive" } });
    }
    expect((await react(gigId, track.id, "fire")).status).toBe(200);
  });

  it("validates input and scopes to the visitor", async () => {
    const gigId = await seedDugGig(db, A);
    const track = (await loadDigView(db, A, gigId)).pool[0];
    expect((await react(gigId, track.id, "love")).status).toBe(400);
    expect((await react(gigId, track.id, "fire", B)).status).toBe(404);
    expect((await react(gigId, "not-a-uuid", "fire")).status).toBe(404);
    expect((await react(gigId, "33333333-3333-4333-8333-333333333333", "fire")).status).toBe(404);
  });
});

describe("bench → pool, order, sorts", () => {
  const promote = async (gigId: string, benchId: string, body: unknown = {}) => {
    const res = await promoteRoute(post(`/api/gigs/${gigId}/bench/${benchId}/promote`, body), params({ id: gigId, trackId: benchId }));
    return { status: res.status, body: await res.json() };
  };

  it("+ Pool on a full pool benches the last unlocked, un-🔥'd track: Pool stays at 50", async () => {
    const gigId = await seedDugGig(db, A);
    const before = await loadDigView(db, A, gigId);
    await react(gigId, before.pool[49].id, "fire");
    const benchTrack = before.bench[2];
    const { status, body } = await promote(gigId, benchTrack.id);
    expect(status).toBe(200);
    const demoted = before.pool[48];
    expect(body.toast).toEqual({ title: "Pool stays at 50", description: `Benched: ${demoted.artist} — ${demoted.title}` });
    expect(body.demoted.spotify_id).toBe(demoted.spotify_id);
    const dig = body.dig as DigView;
    expect(dig.pool).toHaveLength(50);
    expect(dig.pool.at(-1)?.spotify_id).toBe(benchTrack.spotify_id);
    expect(dig.bench[0]).toMatchObject({ spotify_id: demoted.spotify_id, origin: "demoted" });
  });

  it("promote at an index (a drop) inserts there and marks the pool ordered", async () => {
    const gigId = await seedDugGig(db, A, { poolSize: 10, benchSize: 3 });
    const before = await loadDigView(db, A, gigId);
    const { body } = await promote(gigId, before.bench[0].id, { index: 2 });
    expect(body.toast).toBeNull();
    expect(body.dig.pool.map((t: { spotify_id: string }) => t.spotify_id).slice(0, 4)).toEqual([
      before.pool[0].spotify_id,
      before.pool[1].spotify_id,
      before.bench[0].spotify_id,
      before.pool[2].spotify_id,
    ]);
    expect(body.dig.pool.map((t: { position: number }) => t.position)).toEqual([...Array(11).keys()]);
    expect(body.dig.pool_ordered).toBe(true);
    expect((await promote(gigId, before.pool[0].id)).status).toBe(404);
  });

  it("orders by ids or by one of the four sorts", async () => {
    const gigId = await seedDugGig(db, A, { poolSize: 8, benchSize: 0 });
    const before = await loadDigView(db, A, gigId);
    const order = async (body: unknown) => {
      const res = await orderRoute(post(`/api/gigs/${gigId}/order`, body), params({ id: gigId }));
      return { status: res.status, body: await res.json() };
    };
    const reversed = [...before.pool].reverse().map((t) => t.id);
    expect((await order({ ids: reversed })).body.dig.pool.map((t: { id: string }) => t.id)).toEqual(reversed);
    expect((await order({ ids: reversed.slice(1) })).status).toBe(404);
    expect((await order({ sort: "sideways" })).status).toBe(400);

    const bpm = (await order({ sort: "bpm" })).body.dig as DigView;
    const bpms = bpm.pool.map((t) => t.bpm!);
    expect(bpms).toEqual([...bpms].sort((a, b) => a - b));
    expect(bpm.pool_ordered).toBe(true);
    const energy = (await order({ sort: "energy" })).body.dig as DigView;
    const energies = energy.pool.map((t) => t.energy!);
    expect(energies).toEqual([...energies].sort((a, b) => a - b));
    expect((await order({ sort: "camelot" })).status).toBe(200);
  });
});

describe("a confirmed reading from the DJ's own file (Prep)", () => {
  const reading = async (gigId: string, trackId: string, body: unknown, clientId = A) => {
    const res = await readingRoute(post(`/api/gigs/${gigId}/pool/${trackId}/reading`, body, clientId), params({ id: gigId, trackId }));
    return { status: res.status, body: await res.json() };
  };

  it("replaces BPM and key, makes confidence high and adds the source once", async () => {
    const gigId = await seedDugGig(db, A);
    const track = (await loadDigView(db, A, gigId)).pool[3];
    await reading(gigId, track.id, { bpm: 123.96, musical_key: "A minor" });
    const { status, body } = await reading(gigId, track.id, { bpm: 124, musical_key: "8A" });
    expect(status).toBe(200);
    const saved = (body.dig as DigView).pool.find((t) => t.id === track.id)!;
    expect(saved).toMatchObject({ bpm: 124, camelot: "8A", musical_key: "Am", confidence: "high", note: "Your file (Essentia): 124 BPM, 8A.", needs_analysis: false });
    expect(saved.sources.filter((s) => s.label === "Your file (Essentia)")).toEqual([{ kind: "provider", label: "Your file (Essentia)", bpm: 124, camelot: "8A" }]);
  });

  it("validates the reading and scopes to the visitor", async () => {
    const gigId = await seedDugGig(db, A);
    const track = (await loadDigView(db, A, gigId)).pool[0];
    expect((await reading(gigId, track.id, { bpm: 20, musical_key: "Am" })).status).toBe(400);
    expect((await reading(gigId, track.id, { bpm: 124, musical_key: "H major" })).status).toBe(400);
    expect((await reading(gigId, track.id, { bpm: 124, musical_key: "Am" }, B)).status).toBe(404);
  });
});
