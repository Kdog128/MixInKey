import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTaste, patchLearned, resetLearned, saveTaste, type Db } from "@/lib/dig/store";
import { emptyLearned, listeningSignals, relearn, type Learning } from "@/lib/dig/taste";
import { reactToTrack } from "@/lib/dig/pool";
import { thawTrack } from "@/lib/graveyard/archive-store";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { feedTaste } from "@/lib/review/patterns-store";

const A = "11111111-1111-4111-8111-111111111111";
const db = createMockSupabaseClient() as unknown as Db;
const bro = { artist: "Big Room Bro", title: "Drop", genres: ["big room"] };

/** A Dig 🧊 row, learned under `resetAt` (the profile's `learned_reset_at` then; undefined: from before resets were noted). */
const ice = (spotify_id: string, title: string, created_at: string, gig_id: string | null = null, resetAt?: string | null) => ({
  client_id: A,
  gig_id,
  context: "dig",
  reaction: "ice",
  spotify_id,
  track_key: `big room bro|${title.toLowerCase()}`,
  title,
  artist: bro.artist,
  track: { genres: bro.genres, ...(resetAt !== undefined && { taste_reset_at: resetAt }) },
  created_at,
});
const times = (n: number, start: number) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 11, 1, 12, 0, start + i)).toISOString());
/** `n` 🧊 learned as the app learns them: capped at ±5, with what the cap holds back kept as overflow. */
const iced = (n: number, from: Learning = { learned: emptyLearned(), overflow: { artists: {}, styles: {} } }) =>
  Array.from({ length: n }).reduce<Learning>((state) => relearn(state, { apply: { track: bro, reaction: "ice" } }), from);
const saveLearning = async ({ learned, overflow }: Learning) => {
  await saveTaste(db, A, { learned });
  await db.from("taste_profiles").update({ learned_overflow: overflow }).eq("client_id", A);
};
const iceCount = async (spotifyId: string) => (((await db.from("track_reactions").select("id").eq("spotify_id", spotifyId)).data ?? []) as unknown[]).length;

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
    await saveLearning(iced(10));
    expect((await getTaste(db, A)).learned.artists["big room bro"]).toBe(-5);
    expect(await thawTrack(db, A, "sp-drop")).toBe(10);
    const { learned } = await getTaste(db, A);
    expect(learned.artists["big room bro"]).toBeUndefined();
    expect(learned.styles["big room"]).toBeUndefined();
    expect(await iceCount("sp-drop")).toBe(0);
  });

  it("thaws every gig's 🧊s, a deleted gig's too, and keeps what the other tracks' 🧊s say", async () => {
    const { data: gig } = await db.from("gigs").insert({ client_id: A, name: "Friday" }).select("id").single();
    const gigId = String((gig as { id: string }).id);
    await db.from("track_reactions").insert([ice("sp-drop", "Drop", times(1, 0)[0], gigId), ice("sp-drop", "Drop", times(1, 1)[0]), ...times(2, 30).map((at) => ice("sp-other", "Other", at))]);
    await saveLearning(iced(4));
    expect(await thawTrack(db, A, "sp-drop")).toBe(2);
    expect((await getTaste(db, A)).learned.artists["big room bro"]).toBe(-2);
    expect(await iceCount("sp-drop")).toBe(0);
    expect(await iceCount("sp-other")).toBe(2);
  });

  it("takes nothing back for 🧊s learned before a Reset", async () => {
    await db.from("track_reactions").insert(times(3, 0).map((at) => ice("sp-old", "Old", at)));
    await saveLearning(iced(3));
    await resetLearned(db, A);
    const { data } = await db.from("taste_profiles").select("learned_reset_at").eq("client_id", A).single();
    const resetAt = (data as { learned_reset_at: string }).learned_reset_at;
    await db.from("track_reactions").insert(times(2, 30).map((at) => ice("sp-new", "New", at, null, resetAt)));
    await saveLearning(iced(2));
    expect(await thawTrack(db, A, "sp-old")).toBe(3);
    expect((await getTaste(db, A)).learned.artists["big room bro"]).toBe(-2);
    expect(await thawTrack(db, A, "sp-new")).toBe(2);
    expect((await getTaste(db, A)).learned.artists["big room bro"]).toBeUndefined();
  });

  it("keeps the played-sets feed and the listening signals", async () => {
    await db.from("track_reactions").insert(ice("sp-drop", "Drop", times(1, 0)[0]));
    await saveLearning(iced(1));
    const lastfm = listeningSignals("lastfm", { artists: [{ name: "Kayla Strand", genres: ["uk garage"] }], period: "6month", username: "djkyn" });
    await patchLearned(db, A, { set: { sets: { set_count: 2, artists: {}, lines: [], updated_at: "2026-12-01" } }, merge: { listening: { lastfm } } });
    await thawTrack(db, A, "sp-drop");
    const { learned } = await getTaste(db, A);
    expect(learned.artists).toEqual({});
    expect(learned.sets?.set_count).toBe(2);
    expect(Object.keys(learned.listening)).toEqual(["lastfm"]);
  });
});

describe("thawTrack, atomically", () => {
  /** `db` with a hook that runs once, just before the thaw's first save. */
  function racing(beforeSave: () => Promise<unknown>) {
    let fired = false;
    return {
      from: db.from.bind(db),
      rpc: async (fn: string, args: object) => {
        if (fn === "recs_record_reaction" && !fired) {
          fired = true;
          await beforeSave();
        }
        return db.rpc(fn, args);
      },
    } as unknown as Db;
  }

  it("a Reset landing mid-thaw isn't undone: the 🧊s go and the scores stay cleared", async () => {
    await db.from("track_reactions").insert([...times(3, 0).map((at) => ice("sp-old", "Old", at)), ...times(2, 10).map((at) => ice("sp-drop", "Drop", at))]);
    await saveLearning(iced(5));
    expect(await thawTrack(racing(() => resetLearned(db, A)), A, "sp-drop")).toBe(2);
    const { learned } = await getTaste(db, A);
    expect(learned.artists).toEqual({});
    expect(learned.styles).toEqual({});
    expect(await iceCount("sp-drop")).toBe(0);
  });

  it("a failure before the save leaves the 🧊s and the scores as they were, so a retry can still thaw", async () => {
    await db.from("track_reactions").insert(times(4, 0).map((at) => ice("sp-drop", "Drop", at)));
    await saveLearning(iced(4));
    const broken = racing(async () => {
      throw new Error("connection reset");
    });
    await expect(thawTrack(broken, A, "sp-drop")).rejects.toThrow("connection reset");
    expect(await iceCount("sp-drop")).toBe(4);
    expect((await getTaste(db, A)).learned.artists["big room bro"]).toBe(-4);
    expect(await thawTrack(db, A, "sp-drop")).toBe(4);
    expect((await getTaste(db, A)).learned.artists["big room bro"]).toBeUndefined();
  });

  it("two thaws of the same track on two servers take its 🧊s back once", async () => {
    await db.from("track_reactions").insert([...times(2, 0).map((at) => ice("sp-drop", "Drop", at)), ice("sp-other", "Other", times(1, 10)[0])]);
    await saveLearning(iced(3));
    let arrived = 0;
    let release!: () => void;
    const together = new Promise<void>((resolve) => (release = resolve));
    const server = () =>
      ({
        from: db.from.bind(db),
        rpc: async (fn: string, args: object) => {
          if (fn === "recs_record_reaction" && ++arrived === 2) release();
          if (fn === "recs_record_reaction" && arrived <= 2) await together;
          return db.rpc(fn, args);
        },
      }) as unknown as Db;
    expect((await Promise.all([thawTrack(server(), A, "sp-drop"), thawTrack(server(), A, "sp-drop")])).sort()).toEqual([0, 2]);
    expect((await getTaste(db, A)).learned.artists["big room bro"]).toBe(-1);
  });
});

describe("a 🧊 in Dig and a thaw at the same moment", () => {
  it("a 🧊 saved just before the thaw saves keeps its penalty and note", async () => {
    await db.from("track_reactions").insert(ice("sp-old", "Old", times(1, 0)[0]));
    await saveLearning(iced(1));
    const { data: gig } = await db.from("gigs").insert({ client_id: A, name: "Friday" }).select("id").single();
    const gigId = String((gig as { id: string }).id);
    const { data: pooled } = await db
      .from("gig_pool_tracks")
      .insert({ client_id: A, gig_id: gigId, position: 0, spotify_id: "sp-new", title: "New Drop", artist: bro.artist, genres: bro.genres })
      .select("id")
      .single();
    // Another server ices a pool track by the same artist just before the thaw saves.
    let iced_ = false;
    const thawing = {
      from: db.from.bind(db),
      rpc: async (fn: string, args: object) => {
        if (fn === "recs_record_reaction" && !iced_) {
          iced_ = true;
          await reactToTrack(db, A, gigId, String((pooled as { id: string }).id), "ice");
        }
        return db.rpc(fn, args);
      },
    } as unknown as Db;
    expect(await thawTrack(thawing, A, "sp-old")).toBe(1);
    expect(iced_).toBe(true);
    const ices = ((await db.from("track_reactions").select("spotify_id").eq("client_id", A).eq("reaction", "ice")).data ?? []) as { spotify_id: string }[];
    expect(ices.map((r) => r.spotify_id)).toEqual(["sp-new"]);
    const { learned } = await getTaste(db, A);
    expect(learned.artists["big room bro"]).toBe(-1);
    expect(learned.notes[0]).toMatch(/^🧊 Less like Big Room Bro — New Drop/);
  });
});

describe("thawTrack after a device was merged into an account", () => {
  it("thawing the device's 🧊 leaves the account's scores alone when the account kept its own profile", async () => {
    const DEVICE = "33333333-3333-4333-8333-333333333333";
    const USER = "44444444-4444-4444-8444-444444444444";
    // The account's own 🧊 (−1) and the device's 🧊 of the same artist, learned into the device's profile.
    await db.from("track_reactions").insert([ice("sp-account", "Account", times(1, 0)[0]), { ...ice("sp-device", "Device", times(1, 5)[0]), client_id: DEVICE }]);
    await saveLearning(iced(1));
    await saveTaste(db, DEVICE, { learned: iced(1).learned });
    expect((await db.rpc("claim_client_data", { p_user_id: USER, p_client_id: A, p_mode: "claim" })).error).toBeNull();
    expect(((await db.rpc("claim_client_data", { p_user_id: USER, p_client_id: DEVICE, p_mode: "merge" })).data as { status: string }).status).toBe("merged");
    expect(await thawTrack(db, A, "sp-device")).toBe(1);
    expect((await getTaste(db, A)).learned.artists["big room bro"]).toBe(-1);
    expect(await thawTrack(db, A, "sp-account")).toBe(1);
    expect((await getTaste(db, A)).learned.artists["big room bro"]).toBeUndefined();
  });
});

describe("thawTrack before the database update", () => {
  it("still thaws without recs_record_reaction (the learning, then the rows)", async () => {
    await db.from("track_reactions").insert(times(2, 0).map((at) => ice("sp-drop", "Drop", at)));
    await saveLearning(iced(2));
    const old = {
      from: db.from.bind(db),
      rpc: (fn: string, args: object) =>
        fn === "recs_record_reaction" ? Promise.resolve({ data: null, error: { code: "PGRST202", message: "Could not find the function public.recs_record_reaction" } }) : db.rpc(fn, args),
    } as unknown as Db;
    expect(await thawTrack(old, A, "sp-drop")).toBe(2);
    expect((await getTaste(db, A)).learned.artists["big room bro"]).toBeUndefined();
    expect(await iceCount("sp-drop")).toBe(0);
  });
});
describe("feedTaste", () => {
  it("changes only learned.sets, so a Reset at the same moment isn't undone", async () => {
    vi.stubEnv("MOCK_SEED", "demo");
    resetMockDb();
    await saveLearning(iced(3));
    const reset = () => resetLearned(db, A);
    let raced = false;
    // Another request resets the profile just before feedTaste writes.
    const racing = {
      rpc: async (fn: string, args: object) => {
        if (fn === "patch_taste_learned" && !raced) {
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
  it("with only 20261209100000 applied, a merge is resolved against a fresh read and sent as a whole key", async () => {
    const spotify = listeningSignals("spotify", { artists: [{ name: "Amani Sol", genres: ["afro house"] }], period: "medium_term" });
    const lastfm = listeningSignals("lastfm", { artists: [{ name: "Kayla Strand", genres: ["uk garage"] }], period: "6month", username: "djkyn" });
    await saveTaste(db, A, { learned: { ...emptyLearned(), notes: ["kept"], listening: { spotify } } });
    const calls: object[] = [];
    const older = {
      from: db.from.bind(db),
      rpc: (fn: string, args: Record<string, unknown>) => {
        calls.push(args);
        // 20261209100000's update_taste_learned: whole keys only.
        return fn === "update_taste_learned" ? db.rpc("patch_taste_learned", args) : Promise.resolve({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
      },
    } as unknown as Db;
    await patchLearned(older, A, { merge: { listening: { lastfm } } });
    expect(calls).toEqual([expect.objectContaining({ p_merge: { listening: { lastfm } } }), { p_client_id: A, p_set: { listening: { spotify, lastfm } } }]);
    const { learned } = await getTaste(db, A);
    expect(Object.keys(learned.listening)).toEqual(["spotify", "lastfm"]);
    expect(learned.notes).toEqual(["kept"]);
  });

  it("changes only the given keys and entries", async () => {
    const spotify = listeningSignals("spotify", { artists: [{ name: "Amani Sol", genres: ["afro house"] }], period: "medium_term" });
    await saveTaste(db, A, { learned: { ...emptyLearned(), artists: { a: 2 }, styles: { house: 1 }, notes: ["kept"], listening: { spotify } } });
    await patchLearned(db, A, { set: { sets: null }, merge: { listening: { spotify: null } } });
    const { learned } = await getTaste(db, A);
    expect(learned).toMatchObject({ artists: { a: 2 }, styles: { house: 1 }, notes: ["kept"], sets: null, listening: {} });
  });
});
