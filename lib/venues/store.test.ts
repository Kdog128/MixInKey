import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GigStoreError, listGigs } from "@/lib/gigs/store";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { createVenue, getGigVenue, getVenueDetail, listVenueSummaries, listVenues, setGigVenue, updateVenue } from "@/lib/venues/store";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const db = createMockSupabaseClient();

beforeEach(() => {
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("MOCK_NOW", "2026-12-09T21:30:00.000Z");
  vi.stubEnv("MOCK_SEED", "demo");
  resetMockDb();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetMockDb();
});

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (err: unknown) => (err instanceof GigStoreError ? err.code : err)
  );
const gigId = async (clientId: string, name: string) => (await listGigs(db, clientId)).find((g) => g.name === name)!.id;
const venueId = async (clientId: string, name: string) => (await listVenues(db, clientId)).find((v) => v.name === name)!.id;

describe("residency seed", () => {
  it("seeds The Blue Light and Question Mark Tavern once, even for a visitor with no demo data", async () => {
    vi.stubEnv("MOCK_SEED", "cache");
    resetMockDb();
    const first = await listVenues(db, A);
    expect(first.map((v) => [v.name, v.residency, v.city])).toEqual([
      ["Question Mark Tavern", true, null],
      ["The Blue Light", true, null],
    ]);
    expect((await listVenues(db, A)).map((v) => v.id)).toEqual(first.map((v) => v.id));

    // Archived stays archived: the seed doesn't bring it back.
    await updateVenue(db, A, first[0].id, { archived: true });
    expect((await listVenues(db, A)).map((v) => v.name)).toEqual(["The Blue Light"]);
    expect((await listVenues(db, A, { archived: true })).find((v) => v.name === "Question Mark Tavern")?.archived).toBe(true);
  });

  it("keeps the demo's richer residencies and doesn't duplicate them", async () => {
    const venues = await listVenues(db, A);
    expect(venues.map((v) => [v.name, v.room_size])).toEqual([
      ["Question Mark Tavern", 90],
      ["The Blue Light", 150],
    ]);
  });
});

describe("venues", () => {
  it("creates and edits a venue, scoped to its visitor", async () => {
    const venue = await createVenue(db, A, { name: "Warehouse 9", city: "Oakland", room_size: 400, usual_start: "23:00:00" });
    expect(venue).toMatchObject({ name: "Warehouse 9", city: "Oakland", room_size: 400, usual_start: "23:00", residency: false, archived: false });
    expect((await listVenues(db, A)).map((v) => v.name)).toEqual(["Question Mark Tavern", "The Blue Light", "Warehouse 9"]);

    const edited = await updateVenue(db, A, venue.id, { profile: { peak_bpm_min: 128, peak_bpm_max: 134, genres: ["techno"] } });
    expect(edited.profile).toMatchObject({ peak_bpm_min: 128, peak_bpm_max: 134, genres: ["techno"] });
    expect(await code(updateVenue(db, B, venue.id, { name: "Mine" }))).toBe("not_found");
    expect(await code(getVenueDetail(db, B, venue.id))).toBe("not_found");
  });

  it("learns the room from its reviewed gigs: peak time and tempo, what landed, what got iced", async () => {
    const detail = await getVenueDetail(db, A, await venueId(A, "Question Mark Tavern"));
    expect(detail.gigs.map((g) => [g.name, g.status])).toEqual([["Question Mark Tavern Thursday", "reviewed"]]);
    expect(detail.learned).toMatchObject({ gigs: 1, peak_time: "23:30" });
    expect(detail.learned.peak_bpm!.min).toBeLessThanOrEqual(detail.learned.peak_bpm!.max);
    expect(detail.learned.best_tracks.map((t) => [t.title, t.score])).toEqual([
      ["Pirate Radio Sunday", 8.5],
      ["Overtime", 5],
      ["Rooftop in Peckham", 1.5],
    ]);
    expect(detail.learned.iced.map((t) => [t.title, t.score])).toEqual([
      ["Ashanti Gold", -4],
      ["Okada Ride", -2],
    ]);
    expect(detail.profile.genres).toEqual(detail.learned.genres.map((g) => g.name));
  });

  it("reads Phase 5's crowd batches and a single tap logged as an emoji alike", async () => {
    const id = await venueId(A, "Question Mark Tavern");
    const before = await getVenueDetail(db, A, id);
    const { data } = await db.from("perform_events").select("id, payload").eq("client_id", A).eq("type", "crowd_reaction");
    const batch = (data as Array<{ id: string; payload: { counts: Record<string, number> } }>).find((e) => e.payload.counts.fire === 2)!;
    // Split the 🔥×2 batch into two single emoji taps at the same moment: the profile must not change.
    await db.from("perform_events").update({ payload: { reaction: "🔥" } }).eq("id", batch.id);
    const { data: copy } = await db.from("perform_events").select("*").eq("id", batch.id).single();
    const { id: _id, ...rest } = copy as Record<string, unknown>;
    await db.from("perform_events").insert(rest);
    expect((await getVenueDetail(db, A, id)).learned).toEqual(before.learned);
  });

  it("ignores gigs that aren't reviewed yet", async () => {
    const detail = await getVenueDetail(db, A, await venueId(A, "The Blue Light"));
    expect(detail.gigs.map((g) => [g.name, g.status])).toEqual([["Blue Light Friday", "planned"]]);
    expect(detail.learned.gigs).toBe(0);
    expect(detail.profile).toMatchObject({ works: "Vocal garage after midnight", avoid: "Anything over 132 BPM", peak_bpm: null });
  });
});

describe("venue list", () => {
  it("sums up each room: gig count, last and next gig, and its profile's peak tempo and top genres", async () => {
    const venues = await listVenueSummaries(db, A, { today: "2026-12-09" });
    expect(venues.map((v) => v.name)).toEqual(["Question Mark Tavern", "The Blue Light"]);
    for (const venue of venues) {
      const detail = await getVenueDetail(db, A, venue.id);
      const dates = detail.gigs.flatMap((g) => (g.gig_date ? [g.gig_date] : [])).sort();
      expect(venue.stats).toEqual({
        gigs: detail.gigs.length,
        last_gig_date: dates.filter((d) => d < "2026-12-09").at(-1) ?? null,
        next_gig_date: dates.find((d) => d >= "2026-12-09") ?? null,
        peak_bpm: detail.profile.peak_bpm,
        genres: detail.profile.genres.slice(0, 3),
      });
    }
    const [tavern, blueLight] = venues;
    expect(tavern.stats).toMatchObject({ gigs: 1, next_gig_date: null });
    expect(tavern.stats.last_gig_date).not.toBeNull();
    expect(tavern.stats.peak_bpm).not.toBeNull();
    expect(tavern.stats.genres).toHaveLength(3);
    expect(blueLight.stats).toMatchObject({ gigs: 1, last_gig_date: null, peak_bpm: null, genres: [] });

    // On the day, the gig is still next, as in the gig list.
    const tonight = blueLight.stats.next_gig_date!;
    const onTheDay = (await listVenueSummaries(db, A, { today: tonight })).find((v) => v.id === blueLight.id)!;
    expect(onTheDay.stats).toMatchObject({ last_gig_date: null, next_gig_date: tonight });
  });

  it("shows the DJ's read of a new room, and nothing else until it has gigs", async () => {
    const venue = await createVenue(db, A, { name: "Warehouse 9" });
    const fresh = (await listVenueSummaries(db, A)).find((v) => v.id === venue.id)!;
    expect(fresh.stats).toEqual({ gigs: 0, last_gig_date: null, next_gig_date: null, peak_bpm: null, genres: [] });

    await updateVenue(db, A, venue.id, { profile: { peak_bpm_min: 128, peak_bpm_max: 134, genres: ["techno", "electro", "acid", "minimal"] } });
    const read = (await listVenueSummaries(db, A)).find((v) => v.id === venue.id)!;
    expect(read.stats).toMatchObject({ gigs: 0, peak_bpm: { min: 128, max: 134 }, genres: ["techno", "electro", "acid"] });
    expect((await listVenueSummaries(db, B)).some((v) => v.id === venue.id)).toBe(false);
  });
});

describe("a gig's venue", () => {
  it("sets and clears the venue, only to the visitor's own", async () => {
    const rooftop = await gigId(A, "Rooftop Day Party");
    expect(await getGigVenue(db, A, rooftop)).toMatchObject({ venue: null, profile: null, learned_from: 0 });

    const tavern = await venueId(A, "Question Mark Tavern");
    const set = await setGigVenue(db, A, rooftop, tavern);
    expect(set).toMatchObject({ venue: { name: "Question Mark Tavern" }, learned_from: 1, profile: { peak_time: "23:30" } });
    expect(set.venues.map((v) => v.name)).toEqual(["Question Mark Tavern", "The Blue Light"]);

    expect(await code(setGigVenue(db, A, rooftop, await venueId(B, "The Blue Light")))).toBe("not_found");
    expect(await code(setGigVenue(db, B, rooftop, null))).toBe("not_found");
    expect((await setGigVenue(db, A, rooftop, null)).venue).toBeNull();
  });

  it("keeps an archived venue on the gigs that had it", async () => {
    const blueLight = await venueId(A, "The Blue Light");
    await updateVenue(db, A, blueLight, { archived: true });
    const gig = await getGigVenue(db, A, await gigId(A, "Blue Light Friday"));
    expect(gig.venue).toMatchObject({ name: "The Blue Light", archived: true });
    expect(gig.venues.map((v) => v.name)).toEqual(["Question Mark Tavern", "The Blue Light"]);
  });
});

describe("before the migration", () => {
  it("reports needs_migration while gigs keep working", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const noVenues = {
      from: (table: string) => {
        if (table !== "venues") return db.from(table);
        const result = { data: null, error: { code: "42P01", message: 'relation "public.venues" does not exist' } };
        const query: Record<string, unknown> = { then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve) };
        for (const method of ["select", "insert", "upsert", "update", "eq", "is", "maybeSingle", "single"]) query[method] = () => query;
        return query;
      },
    } as unknown as SupabaseClient;
    expect(await code(listVenues(noVenues, A))).toBe("needs_migration");
    expect((await listGigs(noVenues, A)).length).toBe(3);
  });
});
