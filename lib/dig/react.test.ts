import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reactToTrack } from "@/lib/dig/pool";
import { getTaste, patchLearned, type Db } from "@/lib/dig/store";
import { listeningSignals } from "@/lib/dig/taste";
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

  it("two 🔥 on an unreacted track at the same moment, on two servers, leave one 🔥 and +1, not two and +2", async () => {
    const { gigId, ids } = await pool("Big Room Bro");
    // Both read the track as unreacted and work the change out before either saves.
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
    await Promise.all([reactToTrack(server(), A, gigId, ids[0], "fire"), reactToTrack(server(), A, gigId, ids[0], "fire")]);
    expect(await standing()).toEqual([{ reaction: "fire", spotify_id: "sp-0" }]);
    expect((await getTaste(db, A)).learned.artists["big room bro"]).toBe(1);
  });

  it("a 🔥 landing between another 🔥's look at the track and its save still leaves one 🔥 and +1", async () => {
    const { gigId, ids } = await pool("Big Room Bro");
    // B finds no standing reaction; A's 🔥 (another server) lands before B reads the taste.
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

  it("a 🧊 landing while another reaction works itself out keeps its note in 'what MixInKey learned'", async () => {
    const { gigId, ids } = await pool("Big Room Bro", "Tech House Tim");
    await reactToTrack(db, A, gigId, ids[1], "keep"); // a profile to compare-and-swap on
    await getTaste(db, A);
    // B reads its rows, then A (another server) ices track 0, then B reads the taste and saves.
    let landed = false;
    const late = {
      rpc: db.rpc.bind(db),
      from: (table: string) => {
        if (table === "taste_profiles" && !landed) {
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
    expect(learned.artists).toMatchObject({ "big room bro": -1, "tech house tim": -1 });
  });

  it("keeps the played-sets feed and the listening signals while it learns", async () => {
    const { gigId, ids } = await pool("Big Room Bro");
    const lastfm = listeningSignals("lastfm", { artists: [{ name: "Kayla Strand", genres: ["uk garage"] }], period: "6month", username: "djkyn" });
    await patchLearned(db, A, { set: { sets: { set_count: 2, artists: { "kayla strand": 2 }, lines: ["You close on garage"], updated_at: "2026-12-01" } }, merge: { listening: { lastfm } } });
    await reactToTrack(db, A, gigId, ids[0], "fire");
    const { learned } = await getTaste(db, A);
    expect(learned.artists["big room bro"]).toBe(1);
    expect(learned.sets?.set_count).toBe(2);
    expect(Object.keys(learned.listening)).toEqual(["lastfm"]);
  });
});
