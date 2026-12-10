import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTaste, patchLearned, saveTaste, type Db } from "@/lib/dig/store";
import { emptyLearned, learnFromReaction, type LearnedSignals } from "@/lib/dig/taste";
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
  it("sets and removes only the given scores and keys", async () => {
    await saveTaste(db, A, { learned: { ...emptyLearned(), artists: { a: 2, b: -1 }, styles: { house: 1 }, notes: ["kept"] } });
    await patchLearned(db, A, { scores: { artists: { a: 0, c: 3 } }, set: { sets: null } });
    const { learned } = await getTaste(db, A);
    expect(learned).toMatchObject({ artists: { b: -1, c: 3 }, styles: { house: 1 }, notes: ["kept"], sets: null });
  });
});
