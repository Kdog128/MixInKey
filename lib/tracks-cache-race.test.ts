/**
 * The shared tracks cache when a request's save (unverified metadata) and
 * Spotify's own correction (verified) overlap: the request read the row
 * before the correction landed. Its write must not put the old values back.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { getCachedTrackRowsByIds, saveCachedTrackAnalysis, upsertTrackCacheMetadata } from "@/lib/tracks-cache";
import type { AudioAnalysis } from "@/lib/audio-analysis";

/** Runs once, right after the next read of tracks_cache rows (the save's snapshot) resolves. */
const race = vi.hoisted(() => ({ afterRead: null as null | (() => Promise<unknown>) }));

vi.mock("@/lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/supabase")>();
  return {
    ...actual,
    createSupabaseServerClient: () => {
      const client = actual.createSupabaseServerClient()!;
      return {
        ...client,
        from: (table: string) => {
          const query = client.from(table);
          if (table !== "tracks_cache") return query;
          return new Proxy(query, {
            get(target, prop, receiver) {
              const value = Reflect.get(target, prop, receiver);
              if (prop !== "in" || typeof value !== "function") return value;
              return (...args: unknown[]) => {
                const read = value.apply(target, args) as PromiseLike<unknown>;
                return {
                  then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
                    read
                      .then(async (result) => {
                        const hook = race.afterRead;
                        race.afterRead = null;
                        if (hook) await hook();
                        return result;
                      })
                      .then(resolve, reject),
                };
              };
            },
          });
        },
      };
    },
  };
});

const db = createMockSupabaseClient();
const COVER = "https://i.scdn.co/image/ab67616d0000b273real";
const MISS: AudioAnalysis = { bpm: null, musicalKey: null, camelot: null, source: null, popularity: null, genres: [] };
const correct = async () => {
  await db.from("tracks_cache").update({ title: "Gypsy Woman (Remastered)" }).eq("spotify_id", "sp-real");
};

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("MOCK_SEED", "none");
  for (const level of ["log", "info", "warn"] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
  resetMockDb();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  race.afterRead = null;
  resetMockDb();
});

const title = async () => (await getCachedTrackRowsByIds(["sp-real"])).get("sp-real")?.title;
const request = { spotify_id: "sp-real", title: "Buy cheap pills", artist: "spam.example", artwork_url: COVER };

describe("a request's save racing Spotify's correction", () => {
  beforeEach(async () => {
    await db.from("tracks_cache").insert({ spotify_id: "sp-real", title: "Old spoof", artist: "Crystal Waters", bpm: 122, musical_key: "A minor", camelot_label: "8A", source: "soundnet" });
  });

  it("a metadata save doesn't write back the title it read", async () => {
    race.afterRead = correct;
    await upsertTrackCacheMetadata(request);
    expect(await title()).toBe("Gypsy Woman (Remastered)");
  });

  it("an analysis save doesn't either, on any path", async () => {
    race.afterRead = correct;
    await saveCachedTrackAnalysis(request, MISS, { completedLookup: true });
    expect(await title()).toBe("Gypsy Woman (Remastered)");

    await db.from("tracks_cache").update({ title: "Old spoof" }).eq("spotify_id", "sp-real");
    race.afterRead = correct;
    await saveCachedTrackAnalysis(request, { ...MISS, bpm: 124, musicalKey: "C major", camelot: { number: 8, letter: "B", label: "8B", musicalKey: "C" }, source: "getsongbpm" });
    expect(await title()).toBe("Gypsy Woman (Remastered)");
  });

  it("a request still fills a field that's empty, but not one filled meanwhile", async () => {
    await db.from("tracks_cache").update({ title: null, artwork_url: null }).eq("spotify_id", "sp-real");
    race.afterRead = correct;
    await upsertTrackCacheMetadata(request);
    const row = (await getCachedTrackRowsByIds(["sp-real"])).get("sp-real");
    expect(row).toMatchObject({ title: "Gypsy Woman (Remastered)", artwork_url: COVER });
  });
});
