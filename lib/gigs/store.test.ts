import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { createGig, deleteGig, getGig, GigStoreError, listGigs, updateGig } from "@/lib/gigs/store";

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

const setIdByName = async (clientId: string, name: string) => {
  const { data } = await db.from("setlists").select("id, name").eq("client_id", clientId);
  return (data as { id: string; name: string }[]).find((s) => s.name === name)!.id;
};

const rejection = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (err: unknown) => (err instanceof GigStoreError ? err.code : err)
  );

describe("gig store (mock DB)", () => {
  it("lists the visitor's seeded gigs with their linked sets and track counts", async () => {
    const gigs = await listGigs(db, A);
    expect(gigs.map((g) => [g.name, g.status])).toEqual(
      expect.arrayContaining([
        ["Blue Light Friday", "planned"],
        ["Rooftop Day Party", "digging"],
      ])
    );
    const blueLight = gigs.find((g) => g.name === "Blue Light Friday")!;
    expect(blueLight.sets).toEqual([expect.objectContaining({ name: "UKG Peak Hour", track_count: 8 })]);
    expect(blueLight).toMatchObject({ start_time: "22:00", end_time: "02:00", peak_time: "00:30" });
    expect(gigs.find((g) => g.name === "Rooftop Day Party")!.sets).toEqual([]);
    expect(JSON.stringify(gigs)).not.toContain(A);
  });

  it("creates, edits and deletes a gig, scoped to its visitor", async () => {
    const gig = await createGig(db, A, { name: "Warehouse", gig_date: "2027-01-15", start_time: "23:00" });
    expect(gig).toMatchObject({ name: "Warehouse", status: "digging", gig_date: "2027-01-15", start_time: "23:00", sets: [] });

    expect(await rejection(getGig(db, B, gig.id))).toBe("not_found");
    expect(await rejection(updateGig(db, B, gig.id, { name: "Mine now" }))).toBe("not_found");
    expect(await rejection(deleteGig(db, B, gig.id))).toBe("not_found");

    const edited = await updateGig(db, A, gig.id, { name: "Warehouse NYE", vibe_notes: "Dark and fast", status: "prepped" });
    expect(edited).toMatchObject({ name: "Warehouse NYE", vibe_notes: "Dark and fast", status: "prepped" });

    expect(await deleteGig(db, A, gig.id)).toEqual({ id: gig.id, name: "Warehouse NYE" });
    expect(await rejection(getGig(db, A, gig.id))).toBe("not_found");
  });

  it("linking a set moves a digging gig to planned; unlinking keeps the stage", async () => {
    const rooftop = (await listGigs(db, A)).find((g) => g.name === "Rooftop Day Party")!;
    const setId = await setIdByName(A, "Friday Warm-up — Deep & Afro");

    const linked = await updateGig(db, A, rooftop.id, { link_set_id: setId });
    expect(linked.status).toBe("planned");
    expect(linked.sets).toEqual([expect.objectContaining({ id: setId, track_count: 6 })]);

    const unlinked = await updateGig(db, A, rooftop.id, { unlink_set_id: setId });
    expect(unlinked).toMatchObject({ status: "planned", sets: [] });
  });

  it("an explicit status wins over the link's automatic move", async () => {
    const rooftop = (await listGigs(db, A)).find((g) => g.name === "Rooftop Day Party")!;
    const setId = await setIdByName(A, "Friday Warm-up — Deep & Afro");
    expect((await updateGig(db, A, rooftop.id, { link_set_id: setId, status: "digging" })).status).toBe("digging");
  });

  it("refuses to link another visitor's set, or to unlink a set from a gig it isn't on", async () => {
    const mine = await createGig(db, A, { name: "Mine" });
    const theirSet = await setIdByName(B, "UKG Peak Hour");
    expect(await rejection(updateGig(db, A, mine.id, { link_set_id: theirSet }))).toBe("not_found");

    const mySet = await setIdByName(A, "UKG Peak Hour");
    expect(await rejection(updateGig(db, A, mine.id, { unlink_set_id: mySet }))).toBe("not_found");
  });

  it("a PATCH that links one set and unlinks one that isn't on the gig changes nothing", async () => {
    const mine = await createGig(db, A, { name: "Swap" });
    const setId = await setIdByName(A, "Friday Warm-up — Deep & Afro");
    const notOnIt = await setIdByName(A, "UKG Peak Hour");
    expect(await rejection(updateGig(db, A, mine.id, { link_set_id: setId, unlink_set_id: notOnIt }))).toBe("not_found");
    expect(await getGig(db, A, mine.id)).toMatchObject({ status: "digging", sets: [] });
  });

  it("merges Prep state key by key, so saves from different parts of the page don't clobber each other", async () => {
    const gig = await createGig(db, A, { name: "Prep me" });
    expect(gig.prep).toEqual({ acknowledged: [], owned: [], scanned: null, exported: null });
    await updateGig(db, A, gig.id, { prep: { owned: ["t1", "t2"], scanned: { folder: "Beatport", at: "2026-12-09T21:30:00.000Z", owned: 2, total: 3 } } });
    const exported = await updateGig(db, A, gig.id, { prep: { exported: { format: "rekordbox", at: "2026-12-09T21:31:00.000Z" } } });
    expect(exported.prep).toMatchObject({ owned: ["t1", "t2"], scanned: { folder: "Beatport" }, exported: { format: "rekordbox" } });
    expect(exported.status).toBe("digging");
  });

  it("concurrent Prep saves keep each other's keys, and two quick acknowledgements both stick", async () => {
    const gig = await createGig(db, A, { name: "Racing saves" });
    // Each query on `gigs` runs a millisecond after the last, like real saves, so updated_at moves on every write.
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-12-09T21:30:00.000Z") });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const racing = {
      from: (table: string) => {
        if (table === "gigs") vi.setSystemTime(Date.now() + 1);
        return db.from(table);
      },
    } as unknown as typeof db;

    // The library match's background save and an export finishing at the same moment.
    await Promise.all([
      updateGig(racing, A, gig.id, { prep: { owned: ["t1"], scanned: { folder: "Music", at: "2026-12-09T21:30:00.000Z", owned: 1, total: 2 } } }),
      updateGig(racing, A, gig.id, { prep: { exported: { format: "rekordbox", at: "2026-12-09T21:30:00.000Z" } } }),
    ]);
    expect((await getGig(db, A, gig.id)).prep).toMatchObject({ owned: ["t1"], scanned: { folder: "Music" }, exported: { format: "rekordbox" } });

    // Two "I'll handle it live" clicks before either save returns.
    await Promise.all([updateGig(racing, A, gig.id, { prep: { acknowledge: ["a>b"] } }), updateGig(racing, A, gig.id, { prep: { acknowledge: ["c>d"] } })]);
    expect((await getGig(db, A, gig.id)).prep.acknowledged.sort()).toEqual(["a>b", "c>d"]);
    const undone = await updateGig(racing, A, gig.id, { prep: { unacknowledge: ["a>b"] } });
    expect(undone.prep).toMatchObject({ acknowledged: ["c>d"], owned: ["t1"], exported: { format: "rekordbox" } });
  });

  it("deleting a gig keeps its sets saved and unlinks them", async () => {
    const blueLight = (await listGigs(db, A)).find((g) => g.name === "Blue Light Friday")!;
    await deleteGig(db, A, blueLight.id);
    const { data } = await db.from("setlists").select("name, gig_id").eq("client_id", A);
    expect(data).toContainEqual({ name: "UKG Peak Hour", gig_id: null });
  });
});

describe("gig store without the migration", () => {
  const missing = (code: string, message: string) =>
    ({
      from: () => {
        const result = { data: null, error: { code, message } };
        const query: Record<string, unknown> = {
          then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve),
        };
        for (const method of ["select", "insert", "update", "delete", "eq", "in", "order", "single", "maybeSingle"]) {
          query[method] = () => query;
        }
        return query;
      },
    }) as unknown as SupabaseClient;

  it.each([
    ["42P01", 'relation "public.gigs" does not exist'],
    ["PGRST205", "Could not find the table 'public.gigs' in the schema cache"],
    ["PGRST204", "Could not find the 'gig_id' column of 'setlists' in the schema cache"],
    ["42703", "column setlists.gig_id does not exist"],
  ])("reports needs_migration for %s and logs it once", async (code, message) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const err = await listGigs(missing(code, message), A).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GigStoreError);
    expect((err as GigStoreError).code).toBe("needs_migration");
    await createGig(missing(code, message), A, { name: "x" }).catch(() => undefined);
    expect(warn.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it("reports other database errors as db errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const err = await listGigs(missing("57014", "canceling statement due to statement timeout"), A).catch((e: unknown) => e);
    expect((err as GigStoreError).code).toBe("db");
  });
});
