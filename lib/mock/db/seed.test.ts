import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockArtworkUrl } from "@/lib/mock/artwork";
import { MOCK_TRACKS } from "@/lib/mock/catalog";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { DEMO_GIG_TIMEZONE, DEMO_SEED, localDate } from "@/lib/mock/db/seed";
import { mockDb, resetMockDb } from "@/lib/mock/db/store";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const NOW = "2026-12-09T21:30:00.000Z";
const db = createMockSupabaseClient();
const byTitle = (title: string) => MOCK_TRACKS.find((t) => t.title === title)!;

beforeEach(() => {
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("MOCK_NOW", NOW);
  resetMockDb();
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetMockDb();
});

describe("MOCK_SEED=demo (default)", () => {
  it("caches every seedCached and per-visitor track with provider BPM/key and mock artwork", () => {
    const rows = mockDb().tables.tracks_cache;
    const ids = new Set(rows.map((r) => r.spotify_id));
    for (const track of MOCK_TRACKS.filter((t) => t.seedCached)) expect(ids).toContain(track.id);
    for (const title of [...DEMO_SEED.favorites, ...DEMO_SEED.setlists.flatMap((s) => s.tracks)]) {
      expect(ids).toContain(byTitle(title).id);
    }
    expect(MOCK_TRACKS.filter((t) => t.missing.size > 0).some((t) => ids.has(t.id))).toBe(false);

    const umoya = rows.find((r) => r.title === "Umoya")!;
    expect(umoya).toMatchObject({
      artist: "Amani Sol",
      bpm: 122,
      musical_key: "Am",
      camelot_label: "8A",
      source: "reccobeats",
      artwork_url: mockArtworkUrl(byTitle("Umoya").album.id, "300"),
      lookup_attempted_at: null,
    });
    expect(rows.every((r) => Date.parse(r.cached_at as string) <= Date.parse(NOW))).toBe(true);
  });

  it("seeds a new client lazily on its first per-visitor query, once", async () => {
    expect(mockDb().tables.favorites).toHaveLength(0);

    const favorites = await db
      .from("favorites")
      .select("name, camelot, image")
      .eq("client_id", A)
      .order("saved_at", { ascending: false });
    expect(favorites.data?.map((f) => f.name)).toEqual(DEMO_SEED.favorites);
    expect(favorites.data?.[0]).toMatchObject({
      camelot: "8A",
      image: mockArtworkUrl(byTitle("Umoya").album.id, "300"),
    });

    const setlists = await db
      .from("setlists")
      .select("name, setlist_tracks(count)")
      .eq("client_id", A)
      .order("created_at", { ascending: false });
    expect(setlists.data).toEqual(
      DEMO_SEED.setlists.map((s) => ({ name: s.name, setlist_tracks: [{ count: s.tracks.length }] }))
    );

    const history = await db
      .from("comparison_history")
      .select("score, compared_at")
      .eq("client_id", A)
      .order("compared_at", { ascending: false });
    expect(history.data).toHaveLength(DEMO_SEED.comparisons.length);
    expect(history.data?.[0].compared_at).toBe("2026-12-09T19:30:00.000Z");
    for (const { score } of history.data ?? []) expect(score).toBeGreaterThanOrEqual(0);
    expect(history.data?.[0].score).toBeGreaterThan(80);

    await db.from("favorites").delete().eq("client_id", A);
    expect((await db.from("favorites").select("*").eq("client_id", A)).data).toEqual([]);
    expect((await db.from("favorites").select("*").eq("client_id", B)).data).toHaveLength(
      DEMO_SEED.favorites.length
    );
  });

  it("seeds a client named only in a written row", async () => {
    await db.from("setlists").insert({ name: "Mine", client_id: B });
    const { data } = await db.from("setlists").select("name").eq("client_id", B);
    expect(data).toHaveLength(DEMO_SEED.setlists.length + 1);
  });

  it("orders the UKG set across 128–136 BPM with 8 tracks", async () => {
    const { data: setlist } = await db
      .from("setlists")
      .select("id")
      .eq("client_id", A)
      .eq("name", "UKG Peak Hour")
      .single();
    const { data: tracks } = await db
      .from("setlist_tracks")
      .select("spotify_id, position")
      .eq("setlist_id", setlist?.id)
      .order("position");
    const cache = mockDb().tables.tracks_cache;
    const bpms = (tracks ?? []).map((t) => cache.find((r) => r.spotify_id === t.spotify_id)?.bpm as number);
    expect(tracks?.map((t) => t.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(bpms).toHaveLength(8);
    expect([Math.min(...bpms), Math.max(...bpms)]).toEqual([128, 136]);
  });
});

/** Venue memory's reviewed residency night (seed-venues.ts, the phases 10–18 track). */
const VENUE_NIGHT = "Question Mark Tavern Thursday";

describe("demo gigs", () => {
  it("gives each visitor a reviewed Thursday last week, Blue Light Friday (planned, in 2 days) and Rooftop Day Party (digging, 17 days out)", async () => {
    const { data } = await db
      .from("gigs")
      .select("name, status, gig_date, start_time, end_time, peak_time, timezone, brief, brief_settings, venue_notes")
      .eq("client_id", A)
      .in("name", [VENUE_NIGHT, "Blue Light Friday", "Rooftop Day Party"])
      .order("gig_date");
    expect(data).toEqual([
      expect.objectContaining({ name: "Question Mark Tavern Thursday", status: "reviewed", gig_date: "2026-12-03", peak_time: "23:30:00" }),
      expect.objectContaining({
        name: "Blue Light Friday",
        status: "planned",
        // NOW is 2026-12-09 13:30 in San Francisco.
        gig_date: "2026-12-11",
        start_time: "22:00:00",
        end_time: "02:00:00",
        peak_time: "00:30:00",
        timezone: DEMO_GIG_TIMEZONE,
        brief_settings: { genres: ["UK garage", "house", "Afro house"], popularity: 40 },
      }),
      expect.objectContaining({
        name: "Rooftop Day Party",
        status: "digging",
        gig_date: "2026-12-26",
        start_time: "14:00:00",
        end_time: "20:00:00",
        peak_time: null,
        venue_notes: null,
      }),
    ]);
    expect(data?.[2].brief.split(". ")).toHaveLength(2);
  });

  it("links UKG Peak Hour to Blue Light Friday and leaves the other set unlinked", async () => {
    const { data: sets } = await db.from("setlists").select("name, gigs(name)").eq("client_id", A).order("name");
    expect(sets).toEqual([
      { name: "Friday Warm-up — Deep & Afro", gigs: null },
      { name: "UKG Peak Hour", gigs: { name: "Blue Light Friday" } },
    ]);
    const { data: gigs } = await db.from("gigs").select("name, setlists(name)").eq("client_id", A).order("name");
    expect(gigs).toEqual(
      ["Blue Light Friday", "Cellar Sessions", "Garage Nation Warm-up", "Halloween Warehouse", "Loft Party", VENUE_NIGHT, "Rooftop Day Party", "Sunset Terrace"].map((name) => ({
        name,
        setlists: name === "Blue Light Friday" ? [{ name: "UKG Peak Hour" }] : [],
      }))
    );
  });

  it("seeds every visitor separately, so their gigs don't share objects", async () => {
    await db.from("gigs").select("id").eq("client_id", A);
    await db.from("gigs").select("id").eq("client_id", B);
    const rows = mockDb().tables.gigs;
    expect(rows.map((r) => r.client_id).sort()).toEqual([...Array(8).fill(A), ...Array(8).fill(B)]);
    const [a, b] = rows.filter((r) => r.name === "Blue Light Friday");
    expect(a.id).not.toBe(b.id);
    expect(a.brief_settings).not.toBe(b.brief_settings);
    expect(a.brief_settings).toEqual(b.brief_settings);
  });

  it("dates gigs in the gig's time zone, not the server's", () => {
    // 05:30 UTC on Dec 10 is still Dec 9 in San Francisco.
    expect(localDate(Date.parse("2026-12-10T05:30:00Z"), DEMO_GIG_TIMEZONE)).toBe("2026-12-09");
    expect(localDate(Date.parse("2026-12-10T05:30:00Z"), "UTC")).toBe("2026-12-10");
  });
});

describe("other MOCK_SEED modes", () => {
  it("cache: tracks_cache only", async () => {
    vi.stubEnv("MOCK_SEED", "cache");
    expect(mockDb().tables.tracks_cache.length).toBeGreaterThan(50);
    expect((await db.from("favorites").select("*").eq("client_id", A)).data).toEqual([]);
    expect((await db.from("gigs").select("*").eq("client_id", A)).data).toEqual([]);
  });

  it("0: everything empty", async () => {
    vi.stubEnv("MOCK_SEED", "0");
    expect(mockDb().tables.tracks_cache).toEqual([]);
    expect((await db.from("setlists").select("*").eq("client_id", A)).data).toEqual([]);
    expect(mockDb().seededClients.has(A)).toBe(true);
  });
});

describe("demo dug pool (seed-dig.ts)", () => {
  it("gives the planned gig a finished dig: 50 in the pool, a ranked bench, 🔥, a lock and wildcards", async () => {
    const { loadDigView } = await import("@/lib/dig/store");
    const { data: gigs } = await db.from("gigs").select("id, name").eq("client_id", A);
    const id = (name: string) => (gigs as { id: string; name: string }[]).find((g) => g.name === name)!.id;
    const dig = await loadDigView(db as never, A, id("Blue Light Friday"));
    expect(dig.run).toMatchObject({ kind: "dig", status: "succeeded", stage: "Pool ready", active: false });
    expect(dig.run!.log.at(-1)?.message).toBe("Done: 50/50 in the pool, 10 on the bench, 4 rejected.");
    expect(dig.counts).toEqual({ pool: 50, bench: 10, wildcards: 3, fire: 2, locked: 1, target: 50 });
    expect(new Set(dig.pool.map((t) => t.confidence))).toEqual(new Set(["high", "medium", "low"]));
    expect(dig.pool.every((t) => t.bpm && t.camelot && t.note && t.artwork_url && t.energy != null)).toBe(true);
    expect(dig.poll).toBe(false);
    const empty = await loadDigView(db as never, A, id("Rooftop Day Party"));
    expect(empty).toMatchObject({ run: null, pool: [], bench: [] });
  });
});

describe("demo past nights (seed-review.ts)", () => {
  async function reviewedSets(clientId: string) {
    const { readSetLog } = await import("@/lib/review/log");
    const { data: gigs } = await db.from("gigs").select("id, name, gig_date, status, review_rating").eq("client_id", clientId).in("status", ["played", "reviewed"]).neq("name", VENUE_NIGHT);
    return Promise.all(
      (gigs as unknown as Record<string, never>[]).map(async (gig) => {
        const { data: sessions } = await db.from("perform_sessions").select("*").eq("client_id", clientId).eq("gig_id", gig.id);
        const session = (sessions as unknown as Record<string, never>[])[0];
        const { data: events } = await db.from("perform_events").select("*").eq("session_id", session.id).order("at");
        const { data: pool } = await db.from("gig_pool_tracks").select("spotify_id, title, artist").eq("gig_id", gig.id);
        const { data: iced } = await db.from("track_reactions").select("spotify_id").eq("gig_id", gig.id).eq("reaction", "ice");
        return {
          gig,
          session,
          set: {
            gig_id: gig.id,
            name: gig.name,
            date: gig.gig_date,
            rating: gig.review_rating,
            log: readSetLog(session, events as never),
            pool: pool as never,
            iced: (iced as { spotify_id: string }[]).map((r) => r.spotify_id),
          },
        };
      })
    );
  }

  it("gives each visitor five past gigs: four reviewed with notes, the latest played and waiting for its review", async () => {
    const { data } = await db.from("gigs").select("name, status, gig_date, review_rating, review_notes, reviewed_at").eq("client_id", A).lt("gig_date", "2026-12-09").neq("name", VENUE_NIGHT).order("gig_date");
    expect((data as Record<string, unknown>[]).map((g) => [g.name, g.status, g.gig_date, g.review_rating])).toEqual([
      ["Cellar Sessions", "reviewed", "2026-10-06", 2],
      ["Sunset Terrace", "reviewed", "2026-10-18", 5],
      ["Halloween Warehouse", "reviewed", "2026-10-31", 5],
      ["Garage Nation Warm-up", "reviewed", "2026-11-21", 3],
      ["Loft Party", "played", "2026-12-05", null],
    ]);
    expect((data as Record<string, unknown>[]).every((g) => (g.status === "reviewed") === (typeof g.review_notes === "string" && typeof g.reviewed_at === "string"))).toBe(true);
  });

  it("logs each night as Perform mode would: an ended session, its plan, and events that read back into the set", async () => {
    const nights = await reviewedSets(A);
    expect(nights).toHaveLength(5);
    for (const { session, set } of nights) {
      expect(session).toMatchObject({ mode: "perform", status: "ended", setlist_id: null });
      const plan = session.plan as unknown as unknown[];
      expect(Date.parse(session.ended_at)).toBeGreaterThan(Date.parse(session.started_at));
      expect(set.log.played.length).toBeGreaterThanOrEqual(14);
      expect(set.log.ended_at).toBe(Date.parse(session.ended_at));
      expect(set.log.played.every((p) => p.track.bpm && p.track.camelot_label && p.track.image)).toBe(true);
      // Every planned track that was played is matched to the plan.
      expect(set.log.played.filter((p) => p.source === "plan").length + set.log.skipped.length).toBeLessThanOrEqual(plan.length);
    }
    const halloween = nights.find((n) => n.gig.name === "Halloween Warehouse")!;
    expect(halloween.session.started_at).toBe("2026-11-01T05:00:00.000Z"); // 22:00 in San Francisco
    expect(halloween.set.log.swapped).toHaveLength(1);
    const loft = nights.find((n) => n.gig.name === "Loft Party")!.set.log;
    expect(loft.requests.map((r) => [r.guest, r.played])).toEqual([
      ["Priya", true],
      ["Leo", true],
    ]);
    expect(loft.skipped).toHaveLength(2);
    expect(loft.reactions.fire).toBeGreaterThan(20);
    const { data: requests } = await db.from("guest_requests").select("guest_name, status").eq("client_id", A).order("guest_name");
    expect(requests).toEqual(["Jordan", "Leo", "Maya", "Priya"].map((guest_name) => ({ guest_name, status: "played" })));
  });

  it("holds patterns worth finding: late off-plan, home keys, go-to tracks, a track iced every time, never-played pool tracks, 5-star sets peaking later", async () => {
    const { setPatterns } = await import("@/lib/review/patterns");
    const { setSignals } = await import("@/lib/review/feed");
    const patterns = setPatterns((await reviewedSets(A)).map((n) => n.set));
    const byId = new Map(patterns.insights.map((i) => [i.id, i]));
    expect(byId.get("off-plan-when")).toMatchObject({ title: "You leave the plan most in the last 20 minutes.", strength: "strong" });
    expect(byId.get("home-keys")).toMatchObject({ title: "Your home keys are 8A and 9A.", strength: "strong" });
    expect(byId.get("always-iced")).toMatchObject({ title: "“Somebody Like You Tonight” gets iced every time.", strength: "strong" });
    expect(byId.get("never-played")!.title).toBe("3 tracks keep making your pool but never get played.");
    expect(byId.get("rating-peak")).toMatchObject({ title: "Your 5-star sets peak later.", strength: "early" });
    expect(byId.get("bpm-ramp")!.title).toMatch(/^You build from \d+ to \d+ BPM/);
    expect(patterns.top_tracks.filter((t) => t.sets === 5).map((t) => t.title)).toEqual(expect.arrayContaining(["Two Step Romance (feat. Kayla Strand)", "Umoya"]));
    expect(patterns.insights.length).toBe(8);
    const signals = setSignals(patterns)!;
    expect(signals.lines).toContain("Leaves the plan most in the last 20 minutes");
    expect(signals.lines).toContain("5-star sets peak later (early read)");
  });
});
