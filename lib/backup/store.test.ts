import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { derivedId } from "@/lib/backup/plan";
import { exportBackup, restoreBackup } from "@/lib/backup/store";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { mockDb, resetMockDb } from "@/lib/mock/db/store";
import { BACKUP_TABLES, parseBackup, type Backup } from "@/lib/backup/format";
import { reactToTrack } from "@/lib/dig/pool";
import { getTaste, resetLearned, saveTaste, type Db } from "@/lib/dig/store";
import { emptyLearned } from "@/lib/dig/taste";
import { thawTrack } from "@/lib/graveyard/archive-store";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

/** The mock DB, minus `tables` (they answer like PostgREST before a migration), and minus `rpc` functions when asked. */
function withoutTables(db: SupabaseClient, tables: string[], functions: string[] = []): Pick<SupabaseClient, "from" | "rpc"> {
  const missing = { data: null, error: { code: "42P01", message: "relation does not exist" } };
  const chain: Record<string, unknown> = new Proxy({}, { get: (_, key) => (key === "then" ? (resolve: (v: unknown) => void) => resolve(missing) : () => chain) });
  const noFunction = { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
  return {
    from: ((table: string) => (tables.includes(table) ? chain : db.from(table))) as SupabaseClient["from"],
    rpc: ((fn: string, args?: object) => (functions.includes(fn) ? Promise.resolve(noFunction) : db.rpc(fn, args))) as SupabaseClient["rpc"],
  };
}

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("MOCK_NOW", "2026-12-09T21:30:00.000Z");
  resetMockDb();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetMockDb();
});

describe("backup store without the database update", () => {
  const cycle = ["gigs", "gig_pool_tracks", "gig_bench_tracks", "track_reactions", "taste_profiles", "perform_sessions", "perform_events", "guest_requests"];

  it("exports what exists and lists the rest as missing", async () => {
    const backup = await exportBackup(withoutTables(createMockSupabaseClient(), cycle), A);
    expect(backup.missing).toEqual(cycle);
    expect(backup.data.favorites.length).toBeGreaterThan(0);
    expect(backup.data.setlists.length).toBeGreaterThan(0);
    expect(backup.data.gigs).toEqual([]);
  });

  it("finds a missing set-tracks table even when there's nothing to read from it", async () => {
    const db = createMockSupabaseClient();
    const full = await exportBackup(db, A);
    const fresh = "33333333-3333-4333-8333-333333333333";
    await db.from("setlists").delete().eq("client_id", fresh); // no sets of their own: nothing to read set tracks through
    const noTracks = withoutTables(db, ["setlist_tracks"]);
    expect((await exportBackup(noTracks, fresh)).missing).toEqual(["setlist_tracks"]);
    for (const mode of ["merge", "replace"] as const) {
      const result = await restoreBackup(noTracks, fresh, full, mode);
      expect(result.missing, mode).toEqual(["setlist_tracks"]);
      expect(result.tables.setlist_tracks, mode).toEqual({ added: 0, skipped: 0 });
    }
  });

  it("restores what the database can take and reports the rest", async () => {
    const db = createMockSupabaseClient();
    const full = await exportBackup(db, A);
    const result = await restoreBackup(withoutTables(db, cycle), B, full, "merge");
    expect(result.missing).toEqual(cycle);
    expect(result.tables.favorites.added + result.tables.favorites.skipped).toBe(full.data.favorites.length);
    expect(result.tables.setlists.added).toBe(full.data.setlists.length);
    expect(result.tables.gigs).toEqual({ added: 0, skipped: 0 });
  });
});

describe("merge restore is all or nothing (restore_backup_merge)", () => {
  it("a merge the database refuses part-way changes nothing, so a retry brings the sets with their tracks", async () => {
    const db = createMockSupabaseClient();
    const backup = await exportBackup(db, A);
    const [first, ...rest] = backup.data.setlist_tracks;
    const bad: Backup = { ...backup, data: { ...backup.data, setlist_tracks: [...rest, { ...first, position: null }] } };
    await db.from("setlists").select("id").eq("client_id", B); // B's own demo seed
    const before = JSON.stringify(mockDb().tables);
    await expect(restoreBackup(db, B, bad, "merge")).rejects.toMatchObject({ status: 500, message: expect.stringContaining("nothing was changed") });
    expect(JSON.stringify(mockDb().tables)).toBe(before);

    const result = await restoreBackup(db, B, backup, "merge");
    expect(result.tables.setlist_tracks.added).toBe(backup.data.setlist_tracks.length);
    for (const set of backup.data.setlists) {
      const tracks = mockDb().tables.setlist_tracks.filter((t) => t.setlist_id === derivedId(B, set.id as string));
      expect(tracks, set.name as string).toHaveLength(backup.data.setlist_tracks.filter((t) => t.setlist_id === set.id).length);
    }
  });
});

describe("replace restore is all or nothing (restore_backup_replace)", () => {
  async function seeded() {
    const db = createMockSupabaseClient();
    const backup = await exportBackup(db, A);
    const gig = backup.data.gigs[0];
    const { data: venue } = await db.from("venues").insert({ client_id: A, name: "The Blue Light" }).select("id").single();
    await db.from("gigs").update({ venue_id: (venue as { id: string }).id }).eq("id", gig.id as string);
    await db.from("gig_publications").insert({ gig_id: gig.id, client_id: A, venue: "The Blue Light, SF" });
    await db.from("share_tokens").insert({ token: "tracklist-link-kept-0123456789", client_id: A, gig_id: gig.id, scope: "tracklist" });
    await db.from("mashup_ideas").insert({ client_id: A, gig_id: gig.id, instrumental: { title: "Beat" }, vocal: { title: "Hook" }, note: "kept idea" });
    return { db, backup, gigId: gig.id as string, venueId: (venue as { id: string }).id };
  }
  const snapshot = () => JSON.stringify(mockDb().tables);

  it("replaces the visitor's data with the file and keeps the feed and links of gigs that come back", async () => {
    const { db, backup, gigId } = await seeded();
    await db.from("favorites").insert({ client_id: A, spotify_id: "added-after-the-export", name: "Extra" });
    const result = await restoreBackup(db, A, backup, "replace");
    expect(result.mode).toBe("replace");
    const favorites = mockDb().tables.favorites.filter((f) => f.client_id === A).map((f) => f.spotify_id);
    expect(favorites).not.toContain("added-after-the-export");
    expect(favorites).toHaveLength(backup.data.favorites.length);
    const tables = mockDb().tables;
    expect(tables.gig_publications.find((p) => p.gig_id === gigId)?.venue).toBe("The Blue Light, SF");
    expect(tables.share_tokens.some((t) => t.token === "tracklist-link-kept-0123456789")).toBe(true);
    expect(tables.mashup_ideas.filter((m) => m.gig_id === gigId).map((m) => m.note)).toEqual(["kept idea"]);
    // The file is from before the venue link: replace brings back the file's state.
    expect(tables.gigs.find((g) => g.id === gigId)?.venue_id ?? null).toBeNull();
  });

  it("a backup carries venues and each gig's venue to another device", async () => {
    const { db, gigId, venueId } = await seeded();
    const backup = await exportBackup(db, A);
    expect(backup.data.venues.map((v) => v.id)).toContain(venueId);
    expect(backup.data.gigs.find((g) => g.id === gigId)?.venue_id).toBe(venueId);
    for (const mode of ["replace", "merge"] as const) {
      resetMockDb();
      const other = createMockSupabaseClient();
      await restoreBackup(other, B, backup, mode);
      const tables = mockDb().tables;
      // The gig keeps its id on a database where nobody has it (else B gets a derived one).
      const gig = tables.gigs.find((g) => g.client_id === B && [gigId, derivedId(B, gigId)].includes(g.id as string));
      const venue = tables.venues.find((v) => v.id === gig?.venue_id);
      expect(venue, mode).toMatchObject({ client_id: B, name: "The Blue Light" });
      // B's own seeded residencies aren't duplicated.
      const seeded = tables.venues.filter((v) => v.client_id === B && v.seed_key != null).map((v) => v.seed_key);
      expect(new Set(seeded).size, mode).toBe(seeded.length);
    }
  });

  it("a backup from before venues were backed up leaves the visitor's venues and gig links alone", async () => {
    const { db, gigId, venueId } = await seeded();
    const { venues: _venues, ...data } = (await exportBackup(db, A)).data;
    const parsed = parseBackup({ app: "mixinkey", version: 1, exported_at: "2026-12-09T00:00:00Z", data: { ...data, gigs: data.gigs.map(({ venue_id: _v, ...g }) => g) } });
    if (!parsed.ok) throw new Error(parsed.error);
    await restoreBackup(db, A, parsed.backup, "replace");
    const tables = mockDb().tables;
    expect(tables.venues.some((v) => v.id === venueId && v.client_id === A)).toBe(true);
    expect(tables.gigs.find((g) => g.id === gigId)?.venue_id).toBe(venueId);
  });

  it("a row the database refuses changes nothing", async () => {
    const { db, backup } = await seeded();
    const before = snapshot();
    const bad: Backup = { ...backup, data: { ...backup.data, gigs: [...backup.data.gigs, { id: "9f000000-0000-4000-8000-000000000001", name: "Bad", brief: null }] } };
    await expect(restoreBackup(db, A, bad, "replace")).rejects.toMatchObject({ status: 500, message: expect.stringContaining("nothing was changed") });
    expect(snapshot()).toBe(before);
  });

  it("a failed restore doesn't undo another request's write made meanwhile (mock mode runs it in one step)", async () => {
    const db = createMockSupabaseClient();
    await exportBackup(db, A); // seeds A
    // Replace everything, with a gig the database refuses (brief null): the call fails and rolls back.
    const tables = { ...Object.fromEntries(BACKUP_TABLES.map((t) => [t, []])), gigs: [{ name: "Bad", brief: null }] };
    const [restored, other] = await Promise.all([
      db.rpc("restore_backup_replace", { p_client_id: A, p_tables: tables }),
      (async () => {
        for (let i = 0; i < 6; i++) await Promise.resolve(); // lands mid-restore (the old step-by-step emulation lost it at 1–30)
        return db.from("favorites").insert({ client_id: B, spotify_id: "written-meanwhile" });
      })(),
    ]);
    expect(restored.error).toMatchObject({ code: "23502" });
    expect(other.error).toBeNull();
    expect(mockDb().tables.favorites.some((f) => f.client_id === B && f.spotify_id === "written-meanwhile")).toBe(true);
  });

  it("without the database update, replace is refused before anything is deleted; merge still works", async () => {
    const { db, backup } = await seeded();
    const before = snapshot();
    const old = withoutTables(db, [], ["restore_backup_replace", "restore_backup_merge"]);
    await expect(restoreBackup(old, A, backup, "replace")).rejects.toMatchObject({ status: 503, code: "needs_migration" });
    expect(snapshot()).toBe(before);
    expect((await restoreBackup(old, A, backup, "merge")).mode).toBe("merge");
  });
});

describe("a merge restore and the learned taste", () => {
  const PHONE = "44444444-4444-4444-8444-444444444444";
  const LAPTOP = "55555555-5555-4555-8555-555555555555";
  const artistScore = async (db: Db, clientId: string) => (await getTaste(db, clientId)).learned.artists["big room bro"];

  /** A backup from the phone, which iced one pool track by Big Room Bro in Dig (learned −1, never reset). */
  async function phoneBackup(db: Db) {
    const { data: gig } = await db.from("gigs").insert({ client_id: PHONE, name: "Friday" }).select("id").single();
    const gigId = String((gig as { id: string }).id);
    const { data: pooled } = await db
      .from("gig_pool_tracks")
      .insert({ client_id: PHONE, gig_id: gigId, position: 0, spotify_id: "sp-drop", title: "Drop", artist: "Big Room Bro", genres: ["big room"] })
      .select("id")
      .single();
    await reactToTrack(db, PHONE, gigId, String((pooled as { id: string }).id), "ice");
    expect(await artistScore(db, PHONE)).toBe(-1);
    return exportBackup(db, PHONE);
  }

  beforeEach(() => {
    vi.stubEnv("MOCK_SEED", "none");
    resetMockDb();
  });

  it("into a profile reset since: the file's learning comes with its reset, so thawing the restored 🧊 takes it back", async () => {
    const db = createMockSupabaseClient() as unknown as Db;
    const backup = await phoneBackup(db);
    await resetLearned(db, LAPTOP);
    await restoreBackup(db, LAPTOP, backup, "merge");
    expect(await artistScore(db, LAPTOP)).toBe(-1);
    expect(await thawTrack(db, LAPTOP, "sp-drop")).toBe(1);
    expect(await artistScore(db, LAPTOP)).toBeUndefined();
  });

  it("merged into kept learning, then reset and merged again: thawing the 🧊 leaves the scores in step", async () => {
    const db = createMockSupabaseClient() as unknown as Db;
    const backup = await phoneBackup(db);
    await saveTaste(db, LAPTOP, { learned: { ...emptyLearned(), artists: { kept: 2 }, notes: ["🔥 More like Kept"] } });
    await restoreBackup(db, LAPTOP, backup, "merge");
    await resetLearned(db, LAPTOP);
    await restoreBackup(db, LAPTOP, backup, "merge");
    // The 🧊 is the one from the first merge (counting for no profile), so the second takes its −1 back out.
    expect(await artistScore(db, LAPTOP)).toBeUndefined();
    expect(await thawTrack(db, LAPTOP, "sp-drop")).toBe(1);
    expect(await artistScore(db, LAPTOP)).toBeUndefined();
  });

  it("the visitor's own 🧊s from before their reset don't start counting when the file's learning comes in", async () => {
    const db = createMockSupabaseClient() as unknown as Db;
    const backup = await phoneBackup(db);
    const { data: gig } = await db.from("gigs").insert({ client_id: LAPTOP, name: "Saturday" }).select("id").single();
    const gigId = String((gig as { id: string }).id);
    const { data: pooled } = await db
      .from("gig_pool_tracks")
      .insert({ client_id: LAPTOP, gig_id: gigId, position: 0, spotify_id: "sp-mine", title: "Mine", artist: "Big Room Bro", genres: ["big room"] })
      .select("id")
      .single();
    await reactToTrack(db, LAPTOP, gigId, String((pooled as { id: string }).id), "ice");
    await resetLearned(db, LAPTOP);
    await restoreBackup(db, LAPTOP, backup, "merge");
    expect(await artistScore(db, LAPTOP)).toBe(-1);
    // Learned under "never reset", like the phone's 🧊, but cleared by the laptop's reset: thawing it takes nothing.
    expect(await thawTrack(db, LAPTOP, "sp-mine")).toBe(1);
    expect(await artistScore(db, LAPTOP)).toBe(-1);
    expect(await thawTrack(db, LAPTOP, "sp-drop")).toBe(1);
    expect(await artistScore(db, LAPTOP)).toBeUndefined();
  });

  it("into a profile that keeps its own learning: thawing the restored 🧊 adds nothing it never took", async () => {
    const db = createMockSupabaseClient() as unknown as Db;
    const backup = await phoneBackup(db);
    await saveTaste(db, LAPTOP, { learned: { ...emptyLearned(), artists: { kept: 2 }, notes: ["🔥 More like Kept"] } });
    await restoreBackup(db, LAPTOP, backup, "merge");
    expect(await artistScore(db, LAPTOP)).toBeUndefined();
    expect(await thawTrack(db, LAPTOP, "sp-drop")).toBe(1);
    expect((await getTaste(db, LAPTOP)).learned.artists).toEqual({ kept: 2 });
  });
});
