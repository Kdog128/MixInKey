import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GoldenStoreError, listRatings, listRuns, listSeeds, resetGoldenStore, saveRating, saveRun } from "@/lib/recs/lab/store";

/** A stand-in Supabase whose writes fail with `writeError` and reads with `readError` (null = succeed, reads return nothing). */
let writeError: string | null = null;
let readError: string | null = null;
// Hoisted above the imports by Vitest, so the store gets this client.
vi.mock("@/lib/supabase", () => {
  const result = () => Promise.resolve({ data: [], error: writeError ? { message: writeError } : null });
  const query = (): Record<string, unknown> => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit"]) q[m] = () => q;
    q.then = (resolve: (v: unknown) => unknown) => resolve({ data: readError ? null : [], error: readError ? { message: readError } : null });
    for (const m of ["upsert", "insert", "delete"]) q[m] = () => Object.assign(result(), { eq: () => Object.assign(result(), { eq: result }) });
    return q;
  };
  return { createSupabaseServerClient: () => ({ from: query }) };
});


const rating = { seed_id: "cola", pick_key: "x::y", pick_spotify_id: null, pick_name: "X", pick_artist: "Y", rating: 1 as const };
const score = { score: 1, liked: 1, disliked: 0, unrated: 0, seeds: 1, perSeed: [] };

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  resetGoldenStore();
  writeError = null;
  readError = null;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("golden store writes", () => {
  it("reports a rating or score the database refused, instead of acknowledging it", async () => {
    writeError = "permission denied for table recs_golden_ratings";
    await expect(saveRating(rating)).rejects.toBeInstanceOf(GoldenStoreError);
    await expect(saveRating({ ...rating, rating: 0 })).rejects.toThrow("Couldn't save the rating.");
    await expect(saveRun("abc1234", score)).rejects.toThrow("Couldn't save the score.");
  });

  it("falls back to memory when the tables aren't there yet", async () => {
    writeError = 'relation "public.recs_golden_ratings" does not exist';
    await expect(saveRating(rating)).resolves.toBeUndefined();
    expect(await listRatings()).toContainEqual(rating);
  });
});

describe("golden store reads", () => {
  it("reports ratings or scores it couldn't load, instead of answering from memory", async () => {
    // A 👍 saved to the database, which memory also holds for this instance.
    await saveRating(rating);
    readError = "canceling statement due to statement timeout";
    await expect(listRatings()).rejects.toThrow("Couldn't load the ratings.");
    await expect(listRuns()).rejects.toThrow("Couldn't load the scores.");
    // The seeds too: ones added to the table would be missing, and scoring would drop their ratings.
    await expect(listSeeds()).rejects.toThrow("Couldn't load the golden seeds.");
  });

  it("falls back to memory when the tables aren't there yet", async () => {
    readError = 'relation "public.recs_golden_ratings" does not exist';
    expect(await listRatings()).toEqual([]);
    expect(await listRuns()).toEqual([]);
    expect((await listSeeds())[0].id).toBe("dont-believe-it");
  });
});
