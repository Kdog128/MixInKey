import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getFavorites, type FavoriteTrack } from "@/lib/favorites";

type StoredFavorite = Partial<FavoriteTrack> & { spotify_id: string; artwork_url?: string | null };

/** lib/favorites.ts `normalizeFavorite` before Phase 1 (verbatim), as the oracle. */
function normalizeFavoriteBefore(raw: StoredFavorite): FavoriteTrack {
  const legacyImage = raw.image?.trim() || raw.artwork_url?.trim() || null;
  return {
    name: raw.name ?? "",
    artist: raw.artist ?? "",
    spotify_id: raw.spotify_id,
    bpm: raw.bpm ?? null,
    key: raw.key ?? null,
    camelot: raw.camelot ?? null,
    image: legacyImage,
    saved_at: raw.saved_at ?? new Date().toISOString(),
  };
}

const NOW = new Date("2026-12-10T05:30:00.000Z");

const CURRENT: FavoriteTrack = {
  name: "Umoya",
  artist: "Mara Vance",
  spotify_id: "4uLU6hMCjMI75M1A2tKUQC",
  bpm: 122,
  key: "Am",
  camelot: "8A",
  image: "/api/mock/artwork/a1.svg?size=300",
  saved_at: "2026-12-09T02:30:00.000Z",
};

const STORED: [string, StoredFavorite][] = [
  ["a current favorite", CURRENT],
  ["a legacy favorite with only artwork_url", { ...CURRENT, image: undefined, artwork_url: "https://i.scdn.co/image/x" }],
  ["a blank image falling back to artwork_url", { ...CURRENT, image: "  ", artwork_url: " https://i.scdn.co/image/y " }],
  ["blank image and artwork_url", { ...CURRENT, image: "", artwork_url: "   " }],
  ["no saved_at", { ...CURRENT, saved_at: undefined }],
  ["a favorite saved before analysis", { ...CURRENT, bpm: null, key: null, camelot: undefined }],
  ["only an id", { spotify_id: "1440833098" }],
  // `/api/favorites` GET rows (toClientTrack): `key`, never `musical_key`.
  ["a /api/favorites row", { ...CURRENT, image: null, saved_at: "2026-12-08T22:00:00+00:00" }],
];

function stubStorage(favorites: unknown) {
  const storage = new Map([["dj-companion-favorites", JSON.stringify(favorites)]]);
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
}

describe("stored favorites still load", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each(STORED)("matches the old normalizer for %s", (_name, raw) => {
    stubStorage([raw]);
    const [expected] = (JSON.parse(JSON.stringify([raw])) as StoredFavorite[]).map(normalizeFavoriteBefore);
    expect(getFavorites()).toStrictEqual([expected]);
  });

  it("dates a favorite without saved_at now", () => {
    stubStorage([{ ...CURRENT, saved_at: undefined }]);
    expect(getFavorites()[0].saved_at).toBe(NOW.toISOString());
  });

  it("reads a raw DB row's musical_key (the old code ignored it)", () => {
    stubStorage([{ spotify_id: "s1", name: "x", musical_key: "Am", camelot: "8A" }]);
    expect(getFavorites()[0]).toMatchObject({ key: "Am", camelot: "8A" });
  });

  it("reads numeric-string BPMs as numbers (the old code kept the string)", () => {
    stubStorage([{ ...CURRENT, bpm: "122" }]);
    expect(getFavorites()[0].bpm).toBe(122);
  });

  it("returns nothing for unreadable storage", () => {
    stubStorage({ not: "a list" });
    expect(getFavorites()).toEqual([]);
  });
});
