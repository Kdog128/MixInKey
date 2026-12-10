import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTaste, resetLearned } from "@/lib/dig/store";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { getRecommendations } from "@/lib/recs/engine";
import { FIXTURE_TRACKS, TRACK_1, TRACK_2 } from "@/lib/recs/mock/fixtures";
import { mockProviders } from "@/lib/recs/mock/providers";
import { recommendNextTracks, type NextTrackSeed } from "@/lib/recs/next-track";
import { HISTORY_SETS, loadPersonalSignals, noSignals, PERSONAL, personalLift, recordReaction, type PersonalSignals } from "@/lib/recs/personal";

const CLIENT = "33333333-3333-4333-8333-333333333333";
const db = createMockSupabaseClient();
const holdTheFloor = { spotify_id: "mock-hold-the-floor", name: "Hold The Floor", artist: "Duskline", genres: ["tech house"] };

/** `base` before the `recs_record_reaction` migration: the function answers PGRST202, like PostgREST. */
const unmigrated = <T extends object>(base: T): T =>
  new Proxy(base, {
    get: (target, key) =>
      key === "rpc"
        ? async () => ({ data: null, error: { message: "Could not find the function", code: "PGRST202", details: null, hint: null } })
        : Reflect.get(target, key),
  });

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_SEED", "0");
  vi.stubEnv("MOCK_DB_FILE", "");
  resetMockDb();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetMockDb();
});

const signals = (patch: Partial<PersonalSignals>): PersonalSignals => ({ ...noSignals(), ...patch });
/** The visitor's learned artist and style scores, exactly (`toMatchObject({ artists: {} })` would match any). */
const taste = async () => {
  const { artists, styles } = (await getTaste(db, CLIENT)).learned;
  return { artists, styles };
};
const track = { id: "x", name: "Static Bloom (Extended Mix)", artist: "Kilo Harbor, Duskline", genres: ["tech house"] };

describe("personalLift", () => {
  it("is nothing without reactions", () => {
    expect(personalLift(null, track)).toEqual({ lift: 0, reason: null });
    expect(personalLift(noSignals(), track)).toEqual({ lift: 0, reason: null });
  });

  it("lifts a song the DJ 🔥'd, whichever release, and leaves out one they 🧊'd", () => {
    expect(personalLift(signals({ songs: { "static bloom::kilo harbor": "fire" } }), track)).toEqual({ lift: PERSONAL.song, reason: "You 🔥'd this" });
    expect(personalLift(signals({ ids: { x: "ice" } }), track)).toBe("iced");
  });

  it("follows learned artist and style scores, capped, naming the strongest", () => {
    expect(personalLift(signals({ artists: { duskline: 2 } }), track)).toEqual({ lift: 2 * PERSONAL.artist, reason: "You 🔥'd Duskline" });
    expect(personalLift(signals({ artists: { "kilo harbor": -5 } }), track)).toEqual({ lift: -PERSONAL.artistCap, reason: null });
    expect(personalLift(signals({ styles: { "tech house": 3 } }), track)).toEqual({ lift: 3 * PERSONAL.style, reason: "You lean into tech house" });
    const all = personalLift(signals({ songs: { "static bloom::kilo harbor": "fire" }, artists: { duskline: 5 }, styles: { "tech house": 5 } }), track);
    expect(all).toMatchObject({ lift: PERSONAL.cap });
  });
});

describe("set history", () => {
  it("pushes down a track from a recent set and says when it was played", () => {
    const played = personalLift(signals({ played: { "static bloom::kilo harbor": "2026-12-05T22:10:00Z" } }), track);
    expect(played).toEqual({ lift: -PERSONAL.played, reason: "In your set on 5 Dec" });
    const both = personalLift(signals({ played: { x: "2026-12-05T22:10:00Z" }, artists: { duskline: 1 } }), track);
    expect(both).toEqual({ lift: PERSONAL.artist - PERSONAL.played, reason: "You 🔥'd Duskline · In your set on 5 Dec" });
  });

  it(`reads the tracks started in the last ${HISTORY_SETS} Perform sets, not older ones or Chill`, async () => {
    const session = async (id: string, started_at: string, mode = "perform") => {
      await db.from("perform_sessions").insert({ id, client_id: CLIENT, mode, started_at });
      return id;
    };
    const started = (session_id: string, spotify_id: string, title: string, artist: string, at: string) =>
      db.from("perform_events").insert({ client_id: CLIENT, session_id, type: "track_started", spotify_id, track: { spotify_id, name: title, artist }, at });
    const ids = ["0", "1", "2", "3"].map((n) => `00000000-0000-4000-8000-00000000000${n}`);
    await session(ids[0], "2026-11-01T20:00:00Z"); // 4th most recent: too old
    await session(ids[1], "2026-12-01T20:00:00Z");
    await session(ids[2], "2026-12-03T20:00:00Z");
    await session(ids[3], "2026-12-05T20:00:00Z");
    const chill = await session("00000000-0000-4000-8000-000000000009", "2026-12-06T20:00:00Z", "chill");
    await started(ids[0], "mock-old", "Old One", "Someone", "2026-11-01T21:00:00Z");
    await started(ids[3], "mock-static-bloom", "Static Bloom", "Kilo Harbor", "2026-12-05T22:10:00Z");
    await started(chill, "mock-chill", "Background", "Someone", "2026-12-06T21:00:00Z");

    const { played } = await loadPersonalSignals(db, CLIENT);
    expect(played).toEqual({ "mock-static-bloom": "2026-12-05T22:10:00Z", "static bloom::kilo harbor": "2026-12-05T22:10:00Z" });
  });
});

describe("reactions in the shared Krate model", () => {
  it("records 🔥 like Dig: a track_reactions row and learned artist + style scores", async () => {
    await recordReaction(db, CLIENT, holdTheFloor, "fire");
    expect((await getTaste(db, CLIENT)).learned).toMatchObject({ artists: { duskline: 1 }, styles: { "tech house": 1 } });
    const loaded = await loadPersonalSignals(db, CLIENT, { "mock-static-bloom": "ice" });
    expect(loaded.songs["hold the floor::duskline"]).toBe("fire");
    expect(loaded.ids).toMatchObject({ "mock-hold-the-floor": "fire", "mock-static-bloom": "ice" });
  });

  it("switching 🔥 to 🧊 undoes the 🔥's learning, and null takes it back", async () => {
    await recordReaction(db, CLIENT, holdTheFloor, "fire");
    await recordReaction(db, CLIENT, holdTheFloor, "ice");
    expect((await getTaste(db, CLIENT)).learned.artists).toEqual({ duskline: -1 });
    expect((await loadPersonalSignals(db, CLIENT)).songs["hold the floor::duskline"]).toBe("ice");
    await recordReaction(db, CLIENT, holdTheFloor, null);
    expect((await getTaste(db, CLIENT)).learned.artists).toEqual({});
    expect((await loadPersonalSignals(db, CLIENT)).songs).toEqual({});
  });

  it("still leaves out a song 🧊'd long ago, behind more than a page of newer reactions", async () => {
    const at = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString();
    const row = (i: number, title: string, reaction: string) =>
      ({ client_id: CLIENT, context: "recs", reaction, spotify_id: `t-${i}`, title, artist: "Someone", created_at: at(i) });
    await db.from("track_reactions").insert(row(0, "Old Ice", "ice"));
    await db.from("track_reactions").insert(Array.from({ length: 1200 }, (_, i) => row(i + 1, `Track ${i}`, "fire")));
    const loaded = await loadPersonalSignals(db, CLIENT);
    expect(loaded.songs["old ice::someone"]).toBe("ice");
    expect(Object.keys(loaded.songs)).toHaveLength(1201);
  });

  it("doesn't skip a row when a reaction is taken back between pages", async () => {
    const at = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString();
    const row = (i: number, title: string, reaction: string) =>
      ({ client_id: CLIENT, context: "recs", reaction, spotify_id: `t-${i}`, title, artist: "Someone", created_at: at(i) });
    // Exactly one page of newer reactions, so the old 🧊 opens the second page.
    await db.from("track_reactions").insert(row(0, "Old Ice", "ice"));
    await db.from("track_reactions").insert(Array.from({ length: 1000 }, (_, i) => row(i + 1, `Track ${i}`, "fire")));
    let pages = 0;
    const takingBack = new Proxy(db, {
      get(target, key) {
        if (key !== "from") return Reflect.get(target, key);
        return (name: string) => {
          const query = target.from(name);
          if (name !== "track_reactions" || ++pages !== 2) return query;
          // Between the first page and the second, one of the newer reactions is taken back. (The mock's
          // builder is its own thenable, and its filters return it, so this `then` is the one awaited.)
          const thenable = query as unknown as PromiseLike<unknown>;
          const run = thenable.then.bind(thenable);
          return Object.assign(query, {
            then: (...done: Parameters<typeof run>) =>
              Promise.resolve(target.from("track_reactions").delete().eq("client_id", CLIENT).eq("spotify_id", "t-500")).then(() => run(...done)),
          });
        };
      },
    });
    const loaded = await loadPersonalSignals(takingBack, CLIENT);
    expect(pages).toBe(2);
    expect(loaded.songs["old ice::someone"]).toBe("ice");
  });

  it("this browser's 🔥 gives way to a newer 🧊 on another release (another device), but not to an older one", async () => {
    const lift = (signals: PersonalSignals) =>
      personalLift(signals, { id: holdTheFloor.spotify_id, name: holdTheFloor.name, artist: holdTheFloor.artist, genres: [] });
    const local = { [holdTheFloor.spotify_id]: "fire" as const };
    const before = new Date(Date.now() - 60_000).toISOString();
    await recordReaction(db, CLIENT, { ...holdTheFloor, spotify_id: "hold-the-floor-extended", name: "Hold The Floor (Extended Mix)" }, "ice");
    const after = new Date(Date.now() + 60_000).toISOString();
    expect(lift(await loadPersonalSignals(db, CLIENT, local, { [holdTheFloor.spotify_id]: before }))).toBe("iced");
    expect(lift(await loadPersonalSignals(db, CLIENT, local, { [holdTheFloor.spotify_id]: after }))).toMatchObject({ reason: "You 🔥'd this" });
  });

  it("a 🧊 on another release of a song outranks an older 🔥 on this one", async () => {
    await recordReaction(db, CLIENT, holdTheFloor, "fire");
    await new Promise((resolve) => setTimeout(resolve, 2)); // newest first, by created_at
    await recordReaction(db, CLIENT, { ...holdTheFloor, spotify_id: "hold-the-floor-extended", name: "Hold The Floor (Extended Mix)" }, "ice");
    const signals = await loadPersonalSignals(db, CLIENT);
    expect(personalLift(signals, { id: holdTheFloor.spotify_id, name: holdTheFloor.name, artist: holdTheFloor.artist, genres: [] })).toBe("iced");
    // The browser's own record still wins for the releases it covers (it's this device's latest).
    const browser = await loadPersonalSignals(db, CLIENT, { [holdTheFloor.spotify_id]: "fire" });
    expect(personalLift(browser, { id: holdTheFloor.spotify_id, name: holdTheFloor.name, artist: holdTheFloor.artist, genres: [] })).toMatchObject({ lift: expect.any(Number) });
  });

  describe("a failed save leaves the reaction and its learning in step", () => {
    /** `db` without the migration (these steps are what it saves one by one), with the first `times` writes to `table` failing as if the database were down; reads still work. */
    const failingWrites = (table: string, times = Infinity) =>
      new Proxy(unmigrated(db), {
        get(target, key) {
          if (key !== "from") return Reflect.get(target, key);
          return (name: string) => {
            const query = target.from(name);
            if (name !== table || times <= 0) return query;
            const down: unknown = new Proxy(() => {}, {
              get: (_, k) => (k === "then" ? (resolve: (v: unknown) => void) => resolve({ data: null, error: { message: "down", code: "08006" } }) : () => down),
            });
            const fail = () => (times-- > 0 ? down : undefined);
            return Object.assign(query, {
              insert: (...args: Parameters<typeof query.insert>) => fail() ?? target.from(name).insert(...args),
              update: (...args: Parameters<typeof query.update>) => fail() ?? target.from(name).update(...args),
              upsert: (...args: Parameters<typeof query.upsert>) => fail() ?? target.from(name).upsert(...args),
            });
          };
        },
      });
    const state = async () => ({
      reaction: (await loadPersonalSignals(db, CLIENT)).songs["hold the floor::duskline"] ?? null,
      duskline: (await getTaste(db, CLIENT)).learned.artists.duskline ?? 0,
    });

    it("when the learning can't be saved, the reaction isn't either, and a retry saves both", async () => {
      await recordReaction(db, CLIENT, holdTheFloor, "fire");
      await expect(recordReaction(failingWrites("taste_profiles"), CLIENT, holdTheFloor, "ice")).rejects.toThrow(/save taste/);
      expect(await state()).toEqual({ reaction: "fire", duskline: 1 });
      await recordReaction(db, CLIENT, holdTheFloor, "ice");
      expect(await state()).toEqual({ reaction: "ice", duskline: -1 });

      // Taking it back, the same way.
      await expect(recordReaction(failingWrites("taste_profiles"), CLIENT, holdTheFloor, null)).rejects.toThrow(/save taste/);
      expect(await state()).toEqual({ reaction: "ice", duskline: -1 });
      await recordReaction(db, CLIENT, holdTheFloor, null);
      expect(await state()).toEqual({ reaction: null, duskline: 0 });
    });

    it("when the new reaction can't be saved, the old one stays, with its learning", async () => {
      await recordReaction(db, CLIENT, holdTheFloor, "fire");
      // The 🧊's insert fails once; putting the 🔥 back works.
      await expect(recordReaction(failingWrites("track_reactions", 1), CLIENT, holdTheFloor, "ice")).rejects.toThrow(/save reaction/);
      expect(await state()).toEqual({ reaction: "fire", duskline: 1 });
      await recordReaction(db, CLIENT, holdTheFloor, "ice");
      expect(await state()).toEqual({ reaction: "ice", duskline: -1 });
    });
  });

  it("undoes a reaction with the genres it was learned from, not the ones sent now", async () => {
    await recordReaction(db, CLIENT, holdTheFloor, "fire");
    // The card sends whatever genres it has today; the 🔥 was learned from "tech house".
    await recordReaction(db, CLIENT, { ...holdTheFloor, genres: ["afro house"] }, "ice");
    expect((await getTaste(db, CLIENT)).learned.styles).toEqual({ "afro house": -1 });
    await recordReaction(db, CLIENT, { ...holdTheFloor, genres: [] }, null);
    expect(await taste()).toEqual({ artists: {}, styles: {} });
  });

  describe("the same reaction again", () => {
    const tick = () => new Promise((resolve) => setTimeout(resolve, 2)); // newest first, by created_at
    const extended = { ...holdTheFloor, spotify_id: "hold-the-floor-extended", name: "Hold The Floor (Extended Mix)" };
    const song = async () => (await loadPersonalSignals(db, CLIENT)).songs["hold the floor::duskline"];

    it("after a newer, different one on another release, makes this release the song's latest, learning nothing new", async () => {
      await recordReaction(db, CLIENT, holdTheFloor, "fire");
      await tick();
      await recordReaction(db, CLIENT, extended, "ice");
      await tick();
      await recordReaction(db, CLIENT, holdTheFloor, "fire");
      expect(await song()).toBe("fire");
      expect((await getTaste(db, CLIENT)).learned.artists).toEqual({}); // the 🔥 (+1) and the other release's 🧊 (−1) still stand
      await tick();
      await recordReaction(db, CLIENT, extended, "ice");
      expect(await song()).toBe("ice");
      expect((await getTaste(db, CLIENT)).learned.artists).toEqual({});
    });

    it("when it's already the song's latest, changes nothing", async () => {
      await recordReaction(db, CLIENT, holdTheFloor, "fire");
      const rows = async () => (await db.from("track_reactions").select("id, created_at").eq("client_id", CLIENT)).data;
      const first = await rows();
      await tick();
      await recordReaction(db, CLIENT, holdTheFloor, "fire");
      expect(await rows()).toEqual(first);
      expect((await getTaste(db, CLIENT)).learned.artists).toEqual({ duskline: 1 });
    });
  });

  it("taking back 🔥s past the ±5 cap leaves no taste behind", async () => {
    const tracks = Array.from({ length: 6 }, (_, i) => ({ ...holdTheFloor, spotify_id: `duskline-${i}`, name: `Track ${i}` }));
    for (const t of tracks) await recordReaction(db, CLIENT, t, "fire");
    expect((await getTaste(db, CLIENT)).learned).toMatchObject({ artists: { duskline: 5 }, styles: { "tech house": 5 } });
    // Switching the capped 🔥 to 🧊: five 🔥 and a 🧊 stand, so 4.
    await recordReaction(db, CLIENT, tracks[5], "ice");
    expect((await getTaste(db, CLIENT)).learned.artists).toEqual({ duskline: 4 });
    for (const t of tracks) await recordReaction(db, CLIENT, t, null);
    expect(await taste()).toEqual({ artists: {}, styles: {} });
  });

  describe("after the Taste page clears learned taste", () => {
    const tick = () => new Promise((resolve) => setTimeout(resolve, 2)); // the reset and the reactions go by time

    it("taking back a 🔥 from before takes nothing, and switching it to 🧊 teaches only the 🧊", async () => {
      await recordReaction(db, CLIENT, holdTheFloor, "fire");
      await tick();
      await resetLearned(db, CLIENT);
      await tick();
      await recordReaction(db, CLIENT, holdTheFloor, "ice");
      expect(await taste()).toEqual({ artists: { duskline: -1 }, styles: { "tech house": -1 } });
      await recordReaction(db, CLIENT, holdTheFloor, null);
      expect(await taste()).toEqual({ artists: {}, styles: {} });
    });

    it("forgets what the cap held back too, and a re-saved reaction from before stays forgotten", async () => {
      const tracks = Array.from({ length: 7 }, (_, i) => ({ ...holdTheFloor, spotify_id: `duskline-${i}`, name: `Track ${i}` }));
      for (const t of tracks) await recordReaction(db, CLIENT, t, "fire");
      await tick();
      await resetLearned(db, CLIENT);
      await tick();
      // A 🧊 on another release of Track 0 since; 🔥 on Track 0 again moves its row to the front, learning nothing.
      await recordReaction(db, CLIENT, { ...tracks[0], spotify_id: "duskline-0-extended", name: "Track 0 (Extended Mix)" }, "ice");
      await tick();
      await recordReaction(db, CLIENT, tracks[0], "fire");
      expect((await loadPersonalSignals(db, CLIENT)).songs["track 0::duskline"]).toBe("fire");
      expect((await taste()).artists).toEqual({ duskline: -1 });
      for (const t of tracks) await recordReaction(db, CLIENT, t, null);
      expect((await taste()).artists).toEqual({ duskline: -1 }); // the 🧊 since the reset still stands
    });
  });

  describe("a reaction, what it taught and the taste are saved together", () => {
    /** `db` whose direct writes to the reaction and taste tables throw: with the migration, only the function writes. */
    const noDirectWrites = new Proxy(db, {
      get(target, key) {
        if (key !== "from") return Reflect.get(target, key);
        return (name: string) => {
          const query = target.from(name);
          if (name !== "track_reactions" && name !== "taste_profiles") return query;
          const refuse = () => {
            throw new Error(`direct write to ${name}`);
          };
          return Object.assign(query, { insert: refuse, update: refuse, delete: refuse, upsert: refuse });
        };
      },
    });

    it("in one transaction, so a request that dies half way leaves nothing to put right", async () => {
      await recordReaction(noDirectWrites, CLIENT, holdTheFloor, "fire");
      await recordReaction(noDirectWrites, CLIENT, holdTheFloor, "ice");
      await recordReaction(noDirectWrites, CLIENT, holdTheFloor, null);
      expect(await taste()).toEqual({ artists: {}, styles: {} });
    });

    it("a 🔥 sent twice at once is learned once, so taking it back leaves nothing behind", async () => {
      await Promise.all([recordReaction(db, CLIENT, holdTheFloor, "fire"), recordReaction(db, CLIENT, holdTheFloor, "fire")]);
      expect((await getTaste(db, CLIENT)).learned.artists).toEqual({ duskline: 1 });
      const rows = await db.from("track_reactions").select("reaction").eq("client_id", CLIENT);
      expect(rows.data).toEqual([{ reaction: "fire" }]);
      await recordReaction(db, CLIENT, holdTheFloor, null);
      expect(await taste()).toEqual({ artists: {}, styles: {} });
    });

    it("a change that lost a race, however slow, is worked out again instead of saved", async () => {
      // Another tab's 🔥 lands between this request's read and its save.
      let raced = false;
      const slow = new Proxy(db, {
        get: (target, key) =>
          key === "rpc"
            ? async (fn: string, args: Record<string, unknown>) => {
                if (!raced) {
                  raced = true;
                  await recordReaction(db, CLIENT, holdTheFloor, "fire");
                }
                return target.rpc(fn, args);
              }
            : Reflect.get(target, key),
      });
      await recordReaction(slow, CLIENT, holdTheFloor, "fire");
      expect((await getTaste(db, CLIENT)).learned.artists).toEqual({ duskline: 1 });
      expect((await db.from("track_reactions").select("reaction").eq("client_id", CLIENT)).data).toHaveLength(1);
    });

    it("taking reactions back in any order, past either cap, leaves exactly what the rest teach", async () => {
      // One 🔥 then six 🧊 on Duskline tracks: −5. Taking the 🔥 back first used to lose it to the cap, leaving +1 at the end.
      const tracks = Array.from({ length: 7 }, (_, i) => ({ ...holdTheFloor, spotify_id: `duskline-${i}`, name: `Track ${i}` }));
      await recordReaction(db, CLIENT, tracks[0], "fire");
      for (const t of tracks.slice(1)) await recordReaction(db, CLIENT, t, "ice");
      expect((await getTaste(db, CLIENT)).learned.artists).toEqual({ duskline: -5 });
      await recordReaction(db, CLIENT, tracks[0], null);
      expect((await getTaste(db, CLIENT)).learned.artists).toEqual({ duskline: -5 }); // six 🧊 stand
      for (const t of tracks.slice(1, 6)) await recordReaction(db, CLIENT, t, null);
      expect((await getTaste(db, CLIENT)).learned.artists).toEqual({ duskline: -1 }); // one 🧊 stands
      await recordReaction(db, CLIENT, tracks[6], null);
      expect(await taste()).toEqual({ artists: {}, styles: {} });
    });

    it("in any order of any reactions: the score is always the capped sum of those standing", async () => {
      let seed = 7;
      const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
      const tracks = Array.from({ length: 9 }, (_, i) => ({ ...holdTheFloor, spotify_id: `duskline-${i}`, name: `Track ${i}` }));
      const standing = new Map<string, 1 | -1>();
      for (let step = 0; step < 80; step++) {
        const track = tracks[Math.floor(random() * tracks.length)];
        const pick = random();
        const reaction = pick < 0.45 ? "fire" : pick < 0.8 ? "ice" : null;
        await recordReaction(db, CLIENT, track, reaction);
        if (reaction) standing.set(track.spotify_id, reaction === "fire" ? 1 : -1);
        else standing.delete(track.spotify_id);
        const sum = [...standing.values()].reduce((a, b) => a + b, 0);
        expect((await getTaste(db, CLIENT)).learned.artists.duskline ?? 0).toBe(Math.max(-5, Math.min(5, sum)));
      }
    });

    it("without the migration, saves the same change in steps, still exact", async () => {
      const steps = unmigrated(db);
      const tracks = Array.from({ length: 6 }, (_, i) => ({ ...holdTheFloor, spotify_id: `duskline-${i}`, name: `Track ${i}` }));
      for (const t of tracks) await recordReaction(steps, CLIENT, t, "fire");
      await recordReaction(steps, CLIENT, tracks[5], "ice");
      expect((await getTaste(db, CLIENT)).learned.artists).toEqual({ duskline: 4 });
      for (const t of tracks) await recordReaction(steps, CLIENT, t, null);
      expect(await taste()).toEqual({ artists: {}, styles: {} });
      expect((await db.from("track_reactions").select("id").eq("client_id", CLIENT)).data).toEqual([]);
    });

    it("without the migration, two take-backs at once on two servers undo the 🔥 once", async () => {
      await recordReaction(unmigrated(db), CLIENT, holdTheFloor, "fire");
      // Both read the 🔥 before either deletes it: the first delete waits until the second is sent.
      let arrived = 0;
      let both!: () => void;
      const together = new Promise<void>((resolve) => (both = resolve));
      // One database client per server; on one server they'd take turns instead.
      const server = () =>
        unmigrated(
          new Proxy(db, {
            get(target, key) {
              if (key !== "from") return Reflect.get(target, key);
              return (name: string) => {
                const query = target.from(name);
                if (name !== "track_reactions" || arrived >= 2) return query;
                const remove = query.delete.bind(query);
                return Object.assign(query, {
                  delete: () => {
                    const builder = remove();
                    if (++arrived === 2) both();
                    const run = builder.then.bind(builder);
                    // The builder's filters return it, so this `then` is the one the chain ends on.
                    return Object.assign(builder, { then: (...args: Parameters<typeof run>) => together.then(() => run(...args)) });
                  },
                });
              };
            },
          })
        );
      await Promise.all([recordReaction(server(), CLIENT, holdTheFloor, null), recordReaction(server(), CLIENT, holdTheFloor, null)]);
      expect(await taste()).toEqual({ artists: {}, styles: {} });
      expect((await db.from("track_reactions").select("id").eq("client_id", CLIENT)).data).toEqual([]);
    });

    it("without the migration, a visitor's changes on one server take turns, so the taste matches what stands", async () => {
      // 🔥 then a take-back, the take-back sent as soon as the 🔥's row is in and its taste write slow to land.
      const server = unmigrated(db);
      let takeBack: Promise<unknown> | null = null;
      let slowed = false;
      const racing = new Proxy(server, {
        get(target, key) {
          if (key !== "from") return Reflect.get(target, key);
          return (name: string) => {
            const query = target.from(name);
            if (name === "track_reactions") {
              const insert = query.insert.bind(query);
              return Object.assign(query, {
                insert: (...args: Parameters<typeof insert>) => {
                  const builder = insert(...args);
                  if (!takeBack) {
                    const run = builder.then.bind(builder);
                    Object.assign(builder, {
                      then: (...done: Parameters<typeof run>) =>
                        run((value) => ((takeBack = recordReaction(racing, CLIENT, holdTheFloor, null)), value)).then(...done),
                    });
                  }
                  return builder;
                },
              });
            }
            if (name === "taste_profiles") {
              const insert = query.insert.bind(query);
              return Object.assign(query, {
                insert: (...args: Parameters<typeof insert>) => {
                  const builder = insert(...args);
                  if (slowed) return builder;
                  slowed = true;
                  const run = builder.then.bind(builder);
                  return Object.assign(builder, {
                    then: (...done: Parameters<typeof run>) => new Promise((r) => setTimeout(r, 30)).then(() => run(...done)),
                  });
                },
              });
            }
            return query;
          };
        },
      });
      await recordReaction(racing, CLIENT, holdTheFloor, "fire");
      await takeBack;
      expect((await db.from("track_reactions").select("id").eq("client_id", CLIENT)).data).toEqual([]);
      expect(await taste()).toEqual({ artists: {}, styles: {} });
    });

    it("if the save fails, nothing is saved, and it says so", async () => {
      await recordReaction(db, CLIENT, holdTheFloor, "fire");
      const down = new Proxy(db, {
        get: (target, key) =>
          key === "rpc" ? async () => ({ data: null, error: { message: "down", code: "08006", details: null, hint: null } }) : Reflect.get(target, key),
      });
      await expect(recordReaction(down, CLIENT, holdTheFloor, "ice")).rejects.toThrow(/save reaction: down/);
      expect((await loadPersonalSignals(db, CLIENT)).songs["hold the floor::duskline"]).toBe("fire");
      expect((await getTaste(db, CLIENT)).learned.artists).toEqual({ duskline: 1 });
    });
  });

  it("keeps both of two reactions sent at once", async () => {
    const staticBloom = { spotify_id: "mock-static-bloom", name: "Static Bloom", artist: "Kilo Harbor", genres: ["deep house"] };
    await Promise.all([recordReaction(db, CLIENT, holdTheFloor, "fire"), recordReaction(db, CLIENT, staticBloom, "fire")]);
    expect((await getTaste(db, CLIENT)).learned).toMatchObject({
      artists: { duskline: 1, "kilo harbor": 1 },
      styles: { "tech house": 1, "deep house": 1 },
    });
    // And once the profile exists: two more at once.
    await Promise.all([recordReaction(db, CLIENT, holdTheFloor, "ice"), recordReaction(db, CLIENT, staticBloom, "ice")]);
    expect((await getTaste(db, CLIENT)).learned.artists).toEqual({ duskline: -1, "kilo harbor": -1 });
  });
});

describe("What's Next with reactions (production pair)", () => {
  const t2 = FIXTURE_TRACKS.find((t) => t.id === TRACK_2.id)!;
  const seed: NextTrackSeed = { spotify_id: t2.id, camelot: t2.camelot!, bpm: t2.bpm!, name: t2.name, artist: t2.artists.join(", ") };
  const pairedWith = { spotify_id: TRACK_1.id, name: TRACK_1.name, artist: TRACK_1.artists.join(", "), album: TRACK_1.album };
  const next = (personal?: PersonalSignals) =>
    getRecommendations({ mode: "next", seeds: [seed], context: { pairedWith, personal } }, { providers: mockProviders });

  it("🔥 lifts the song, saying so; 🧊 takes a song out", async () => {
    const before = await next();
    expect(before.tracks.map((t) => t.name)).toEqual(["Static Bloom (Extended Mix)", "Inside Out (John Summit Remix)", "Night Drive (Original Mix)"]);

    const after = await next(signals({ songs: { "hold the floor::duskline": "fire" }, ids: { "mock-late-checkout": "ice" }, artists: { duskline: 1 } }));
    // Static Bloom, played right after the seed in 3 sets, still leads: taste reorders, it doesn't override evidence.
    expect(after.tracks.map((t) => t.name)).toEqual(["Static Bloom (Extended Mix)", "Hold The Floor (Extended Mix)", "Inside Out (John Summit Remix)"]);
    expect(after.tracks[1].reason).toMatch(/· You 🔥'd this$/);
    expect(after.tracks.map((t) => t.spotify_id)).not.toContain("mock-late-checkout");
    expect(after.tracks).toHaveLength(3);
  });

  it("pushes a track played in a recent set below fresh picks", async () => {
    const after = await next(signals({ played: { "mock-static-bloom": "2026-12-05T22:10:00Z" } }));
    expect(after.tracks.map((t) => t.name)).toEqual(["Inside Out (John Summit Remix)", "Late Checkout (Original Mix)", "Night Drive (Original Mix)"]);
    // In a longer list, before one-per-artist, it still shows, saying why it's lower.
    const longer = await recommendNextTracks(seed, {
      providers: mockProviders,
      pairedWith,
      count: 10,
      personal: signals({ played: { "mock-static-bloom": "2026-12-05T22:10:00Z" } }),
    });
    expect(longer.tracks.find((t) => t.name.startsWith("Static Bloom"))?.reason).toMatch(/· In your set on 5 Dec$/);
  });
});
