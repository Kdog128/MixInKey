import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTaste, patchLearned, saveTaste, type Db } from "@/lib/dig/store";
import { emptyLearned, learnFromReaction, listeningSignals, type LearnedSignals } from "@/lib/dig/taste";
import { reactToTrack } from "@/lib/dig/pool";
import { thawTrack } from "@/lib/graveyard/archive-store";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { feedTaste } from "@/lib/review/patterns-store";

const A = "11111111-1111-4111-8111-111111111111";
const db = createMockSupabaseClient() as unknown as Db;
const bro = { artist: "Big Room Bro", title: "Drop", genres: ["big room"] };

const ice = (spotify_id: string, title: string, created_at: string) => ({
  client_id: A,
  gig_id: null,
  context: "dig",
  reaction: "ice",
  spotify_id,
  track_key: `big room bro|${title.toLowerCase()}`,
  title,
  artist: bro.artist,
  track: { genres: bro.genres },
  created_at,
});
const times = (n: number, start: number) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 11, 1, 12, 0, start + i)).toISOString());
const iceTimes = (learned: LearnedSignals, n: number) => Array.from({ length: n }).reduce<LearnedSignals>((acc) => learnFromReaction(acc, bro, "ice"), learned);

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("MOCK_SEED", "none");
  resetMockDb();
});
afterEach(() => {
  vi.unstubAllEnvs();
  resetMockDb();
});

describe("thawTrack", () => {
  it("ten 🧊 of one track saturate at −5; thawing them leaves 0, not +5", async () => {
    await db.from("track_reactions").insert(times(10, 0).map((at) => ice("sp-drop", "Drop", at)));
    await saveTaste(db, A, { learned: iceTimes(emptyLearned(), 10) });
    expect((await getTaste(db, A)).learned.artists["big room bro"]).toBe(-5);
    expect(await thawTrack(db, A, "sp-drop")).toBe(10);
    const { learned } = await getTaste(db, A);
    expect(learned.artists["big room bro"]).toBeUndefined();
    expect(learned.styles["big room"]).toBeUndefined();
  });

  it("keeps what the remaining 🧊 still say, and ignores reactions from before a Reset", async () => {
    await db.from("track_reactions").insert([
      ...times(3, 0).map((at) => ice("sp-old", "Old", at)), // before the reset
      ...times(2, 30).map((at) => ice("sp-other", "Other", at)),
      ...times(4, 40).map((at) => ice("sp-drop", "Drop", at)),
    ]);
    await saveTaste(db, A, { learned: { ...iceTimes(emptyLearned(), 6), reset_at: new Date(Date.UTC(2026, 11, 1, 12, 0, 20)).toISOString() } });
    await thawTrack(db, A, "sp-drop");
    expect((await getTaste(db, A)).learned.artists["big room bro"]).toBe(-2);
  });
});

describe("thawTrack, atomically", () => {
  /** `db` with a hook that runs once, just before the first write that would apply a thaw. */
  function racing(beforeWrite: () => Promise<void>) {
    let fired = false;
    const fire = async () => {
      if (fired) return;
      fired = true;
      await beforeWrite();
    };
    return {
      rpc: async (fn: string, args: object) => {
        if (fn === "change_dig_reactions" || fn === "update_taste_learned") await fire();
        return db.rpc(fn, args);
      },
      from: (table: string) => {
        const query = db.from(table);
        if (table !== "track_reactions") return query;
        return new Proxy(query, {
          get: (target, key) =>
            key === "delete"
              ? (...args: unknown[]) => {
                  // The old thaw deleted first: the hook runs right after.
                  const deleting = (target.delete as (...a: unknown[]) => PromiseLike<unknown>)(...args);
                  return new Proxy(deleting as object, {
                    get: (t, k) => (k === "then" ? (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => fire().then(() => (t as PromiseLike<unknown>).then(ok, ko)) : typeof Reflect.get(t, k) === "function" ? (...a: unknown[]) => (Reflect.get(t, k) as (...x: unknown[]) => unknown).apply(t, a) : Reflect.get(t, k)),
                  });
                }
              : Reflect.get(target, key, target),
        });
      },
    } as unknown as Db;
  }

  it("a Reset landing mid-thaw isn't undone by scores replayed from before it", async () => {
    await db.from("track_reactions").insert([...times(3, 0).map((at) => ice("sp-old", "Old", at)), ...times(2, 10).map((at) => ice("sp-drop", "Drop", at))]);
    await saveTaste(db, A, { learned: iceTimes(emptyLearned(), 5) });
    const reset = () => saveTaste(db, A, { learned: { ...emptyLearned(), reset_at: new Date().toISOString() } }).then(() => undefined);
    expect(await thawTrack(racing(reset), A, "sp-drop")).toBe(2);
    const { learned } = await getTaste(db, A);
    expect(learned.artists).toEqual({});
    expect(learned.styles).toEqual({});
    expect(learned.reset_at).toBeTruthy();
  });

  it("a failure before the write leaves the 🧊s and the scores as they were, so a retry can still thaw", async () => {
    await db.from("track_reactions").insert(times(4, 0).map((at) => ice("sp-drop", "Drop", at)));
    await saveTaste(db, A, { learned: iceTimes(emptyLearned(), 4) });
    const broken = racing(async () => {
      throw new Error("connection reset");
    });
    await expect(thawTrack(broken, A, "sp-drop")).rejects.toThrow("connection reset");
    const ices = ((await db.from("track_reactions").select("id").eq("spotify_id", "sp-drop")).data ?? []) as unknown[];
    expect(ices).toHaveLength(4);
    expect((await getTaste(db, A)).learned.artists["big room bro"]).toBe(-4);
    expect(await thawTrack(db, A, "sp-drop")).toBe(4);
    expect((await getTaste(db, A)).learned.artists["big room bro"]).toBeUndefined();
  });
});

describe("thawTrack, two at once", () => {
  it("two thaws of the same artist's tracks, planned together, leave no penalty once both 🧊s are gone", async () => {
    await db.from("track_reactions").insert([ice("sp-a", "A", times(1, 0)[0]), ice("sp-b", "B", times(1, 10)[0])]);
    await saveTaste(db, A, { learned: iceTimes(emptyLearned(), 2) });
    // Both plans are read before either applies (each replays the other's 🧊 as still there).
    let arrived = 0;
    let release!: () => void;
    const together = new Promise<void>((resolve) => (release = resolve));
    const meeting = {
      from: db.from.bind(db),
      rpc: async (fn: string, args: object) => {
        if (fn === "change_dig_reactions" && ++arrived === 2) release();
        if (fn === "change_dig_reactions" && arrived <= 2) await together;
        return db.rpc(fn, args);
      },
    } as unknown as Db;
    expect(await Promise.all([thawTrack(meeting, A, "sp-a"), thawTrack(meeting, A, "sp-b")])).toEqual([1, 1]);
    const { learned } = await getTaste(db, A);
    expect(learned.artists["big room bro"]).toBeUndefined();
    expect(learned.styles["big room"]).toBeUndefined();
  });
});

describe("a 🧊 in Dig and a thaw at the same moment", () => {
  it("a thaw landing right after a 🧊 is saved keeps that 🧊's penalty", async () => {
    // One standing 🧊 for the artist (-1), and a pool track by them to ice.
    await db.from("track_reactions").insert(ice("sp-old", "Old", times(1, 0)[0]));
    await saveTaste(db, A, { learned: iceTimes(emptyLearned(), 1) });
    const { data: gig } = await db.from("gigs").insert({ client_id: A, name: "Friday" }).select("id").single();
    const gigId = String((gig as { id: string }).id);
    const { data: pooled } = await db
      .from("gig_pool_tracks")
      .insert({ client_id: A, gig_id: gigId, position: 0, spotify_id: "sp-new", title: "New Drop", artist: bro.artist, genres: bro.genres })
      .select("id")
      .single();
    // Another request thaws the old 🧊 as soon as the reaction's first write has landed.
    let thawed = false;
    const thawAfter = async <T>(result: T) => {
      if (!thawed) {
        thawed = true;
        await thawTrack(db, A, "sp-old");
      }
      return result;
    };
    const racing = {
      rpc: async (fn: string, args: object) => (fn === "change_dig_reactions" ? thawAfter(await db.rpc(fn, args)) : db.rpc(fn, args)),
      from: (table: string) => {
        const query = db.from(table);
        if (table !== "taste_profiles") return query;
        return new Proxy(query, {
          get: (target, key) =>
            key === "upsert" ? async (...args: unknown[]) => thawAfter(await (target.upsert as (...a: unknown[]) => unknown)(...args)) : Reflect.get(target, key, target),
        });
      },
    } as unknown as Db;
    await reactToTrack(racing, A, gigId, String((pooled as { id: string }).id), "ice");
    expect(thawed).toBe(true);
    // Left: the new 🧊 only, and the profile says so.
    const ices = ((await db.from("track_reactions").select("spotify_id").eq("client_id", A).eq("reaction", "ice")).data ?? []) as { spotify_id: string }[];
    expect(ices.map((r) => r.spotify_id)).toEqual(["sp-new"]);
    const { learned } = await getTaste(db, A);
    expect(learned.artists["big room bro"]).toBe(-1);
    expect(learned.notes[0]).toMatch(/^🧊 Less like Big Room Bro — New Drop/);
  });
});

describe("thawTrack before the database update", () => {
  it("still thaws without change_dig_reactions (delete, then patch)", async () => {
    await db.from("track_reactions").insert(times(2, 0).map((at) => ice("sp-drop", "Drop", at)));
    await saveTaste(db, A, { learned: iceTimes(emptyLearned(), 2) });
    const old = {
      from: db.from.bind(db),
      rpc: (fn: string, args: object) =>
        fn === "change_dig_reactions" ? Promise.resolve({ data: null, error: { code: "PGRST202", message: "Could not find the function public.change_dig_reactions" } }) : db.rpc(fn, args),
    } as unknown as Db;
    expect(await thawTrack(old, A, "sp-drop")).toBe(2);
    expect((await getTaste(db, A)).learned.artists["big room bro"]).toBeUndefined();
  });
});

describe("feedTaste", () => {
  it("changes only learned.sets, so a Reset at the same moment isn't undone", async () => {
    vi.stubEnv("MOCK_SEED", "demo");
    resetMockDb();
    await saveTaste(db, A, { learned: iceTimes(emptyLearned(), 3) });
    const reset = () => saveTaste(db, A, { learned: { ...emptyLearned(), reset_at: new Date().toISOString() } });
    let raced = false;
    // Another request resets the profile just before feedTaste writes.
    const racing = {
      rpc: async (fn: string, args: object) => {
        if (fn === "update_taste_learned" && !raced) {
          raced = true;
          await reset();
        }
        return db.rpc(fn, args);
      },
      from: (table: string) => {
        const query = db.from(table);
        if (table !== "taste_profiles") return query;
        return new Proxy(query, {
          get: (target, key) =>
            key === "upsert" && !raced
              ? async (...args: unknown[]) => {
                  raced = true;
                  await reset();
                  return (target.upsert as (...a: unknown[]) => unknown)(...args);
                }
              : Reflect.get(target, key, target),
        });
      },
    } as unknown as Db;
    expect(await feedTaste(racing, A)).toBe(true);
    const { learned } = await getTaste(db, A);
    expect(learned.artists).toEqual({});
    expect(learned.sets?.set_count).toBeGreaterThan(0);
  });
});

describe("patchLearned", () => {
  it("with only 20261209100000 applied, a merge and a note are resolved against a fresh read and sent as whole keys", async () => {
    const spotify = listeningSignals("spotify", { artists: [{ name: "Amani Sol", genres: ["afro house"] }], period: "medium_term" });
    const lastfm = listeningSignals("lastfm", { artists: [{ name: "Kayla Strand", genres: ["uk garage"] }], period: "6month", username: "djkyn" });
    await saveTaste(db, A, { learned: { ...emptyLearned(), notes: ["kept"], listening: { spotify } } });
    const calls: object[] = [];
    const older = {
      from: db.from.bind(db),
      rpc: (fn: string, args: Record<string, unknown>) => {
        calls.push(args);
        return "p_merge" in args ? Promise.resolve({ data: null, error: { code: "PGRST202", message: "Could not find the function" } }) : db.rpc(fn, args);
      },
    } as unknown as Db;
    await patchLearned(older, A, { merge: { listening: { lastfm } }, note: "newest" });
    expect(calls).toHaveLength(2);
    const { learned } = await getTaste(db, A);
    expect(Object.keys(learned.listening)).toEqual(["spotify", "lastfm"]);
    expect(learned.notes).toEqual(["newest", "kept"]);
  });


  it("sets and removes only the given scores and keys", async () => {
    await saveTaste(db, A, { learned: { ...emptyLearned(), artists: { a: 2, b: -1 }, styles: { house: 1 }, notes: ["kept"] } });
    await patchLearned(db, A, { scores: { artists: { a: 0, c: 3 } }, set: { sets: null } });
    const { learned } = await getTaste(db, A);
    expect(learned).toMatchObject({ artists: { b: -1, c: 3 }, styles: { house: 1 }, notes: ["kept"], sets: null });
  });
});
