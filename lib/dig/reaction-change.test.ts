import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reactToTrack } from "@/lib/dig/pool";
import { getTaste, type Db } from "@/lib/dig/store";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";

const A = "11111111-1111-4111-8111-111111111111";
const db = createMockSupabaseClient() as unknown as Db;

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("MOCK_SEED", "none");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  resetMockDb();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetMockDb();
});

/** A gig with pool tracks by `artists` (one each, genre "big room"); answers the gig and the pool rows' ids. */
async function pool(...artists: string[]) {
  const { data: gig } = await db.from("gigs").insert({ client_id: A, name: "Friday" }).select("id").single();
  const gigId = String((gig as { id: string }).id);
  const { data } = await db
    .from("gig_pool_tracks")
    .insert(artists.map((artist, i) => ({ client_id: A, gig_id: gigId, position: i, spotify_id: `sp-${i}`, title: `Track ${i}`, artist, genres: ["big room"] })))
    .select("id");
  return { gigId, ids: ((data ?? []) as { id: string }[]).map((row) => row.id) };
}

const standing = async () =>
  ((await db.from("track_reactions").select("reaction, spotify_id").eq("client_id", A).eq("context", "dig")).data ?? []) as { reaction: string; spotify_id: string }[];

/** A query on `table` whose `then` first runs `before` (another request landing just before this read). */
function landsFirst(table: string, before: () => Promise<unknown>) {
  const calls: [string, unknown[]][] = [];
  const recorder: Record<string, unknown> = new Proxy(
    {},
    {
      get: (_, key) =>
        key === "then"
          ? (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) =>
              before()
                .then(() => calls.reduce<Record<string, (...a: unknown[]) => unknown>>((query, [name, args]) => query[name](...args) as never, db.from(table) as never))
                .then(ok, ko)
          : (...args: unknown[]) => (calls.push([String(key), args]), recorder),
    }
  );
  return recorder;
}

describe("reactToTrack and the learned scores", () => {
  it("swapping a 🔥 for a 🧊 on a track leaves the artist and style at −1, not the old +1", async () => {
    const { gigId, ids } = await pool("Big Room Bro");
    await reactToTrack(db, A, gigId, ids[0], "fire");
    expect((await getTaste(db, A)).learned.artists["big room bro"]).toBe(1);
    await reactToTrack(db, A, gigId, ids[0], "ice");
    const { learned } = await getTaste(db, A);
    expect(learned.artists["big room bro"]).toBe(-1);
    expect(learned.styles["big room"]).toBe(-1);
    expect(await standing()).toEqual([{ reaction: "ice", spotify_id: "sp-0" }]);
  });

  it("two 🔥 on an unreacted track at the same moment leave one 🔥 and +1, not two and +2", async () => {
    const { gigId, ids } = await pool("Big Room Bro");
    // Both read the track as unreacted and plan before either applies.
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
    await Promise.all([reactToTrack(meeting, A, gigId, ids[0], "fire"), reactToTrack(meeting, A, gigId, ids[0], "fire")]);
    expect(await standing()).toEqual([{ reaction: "fire", spotify_id: "sp-0" }]);
    expect((await getTaste(db, A)).learned.artists["big room bro"]).toBe(1);
  });

  it("a 🔥 landing between another 🔥's look at the track and its plan still leaves one 🔥 and +1", async () => {
    const { gigId, ids } = await pool("Big Room Bro");
    // B finds no standing reaction; A's 🔥 lands before B reads the profile and the reactions to plan.
    let landed = false;
    const late = {
      rpc: db.rpc.bind(db),
      from: (table: string) => {
        if (table === "taste_profiles" && !landed) {
          landed = true;
          return landsFirst(table, () => reactToTrack(db, A, gigId, ids[0], "fire"));
        }
        return db.from(table);
      },
    } as unknown as Db;
    await reactToTrack(late, A, gigId, ids[0], "fire");
    expect(landed).toBe(true);
    expect(await standing()).toEqual([{ reaction: "fire", spotify_id: "sp-0" }]);
    expect((await getTaste(db, A)).learned.artists["big room bro"]).toBe(1);
  });

  it("a 🧊 landing while another reaction plans keeps its note in 'what MixInKey learned'", async () => {
    const { gigId, ids } = await pool("Big Room Bro", "Tech House Tim");
    // B reads the profile, then A (another tab) ices track 0, then B reads the reactions and applies.
    let reads = 0;
    let landed = false;
    const late = {
      rpc: db.rpc.bind(db),
      from: (table: string) => {
        if (table === "track_reactions" && ++reads === 3 && !landed) {
          landed = true;
          return landsFirst(table, () => reactToTrack(db, A, gigId, ids[0], "ice"));
        }
        return db.from(table);
      },
    } as unknown as Db;
    await reactToTrack(late, A, gigId, ids[1], "ice");
    expect(landed).toBe(true);
    const { learned } = await getTaste(db, A);
    expect(learned.notes.slice(0, 2)).toEqual([expect.stringMatching(/^🧊 Less like Tech House Tim — Track 1/), expect.stringMatching(/^🧊 Less like Big Room Bro — Track 0/)]);
  });
});
