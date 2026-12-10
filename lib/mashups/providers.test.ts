import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchReccoBeatsBySpotifyIds } from "@/lib/reccobeats";
import { RECCO_BATCH, reccoTraits } from "@/lib/mashups/providers";

vi.mock("@/lib/reccobeats", () => ({ fetchReccoBeatsBySpotifyIds: vi.fn() }));
const fetchRecco = vi.mocked(fetchReccoBeatsBySpotifyIds);

afterEach(() => fetchRecco.mockReset());

const data = (energy: number) => ({ analysis: null, popularity: null, genres: ["house"], energy, danceability: null, instrumentalness: 0.2 });

describe("reccoTraits", () => {
  it("asks ReccoBeats 40 ids at a time and keeps the traits of every batch that answers", async () => {
    const ids = Array.from({ length: 95 }, (_, i) => `id-${i}`);
    fetchRecco.mockImplementation(async (batch: string[]) => {
      if (batch.includes("id-40")) throw new Error("ReccoBeats down");
      return new Map(batch.map((id) => [id, data(0.5)]));
    });
    const traits = await reccoTraits([...ids, "id-0"]);
    expect(fetchRecco.mock.calls.map(([batch]) => batch.length)).toEqual([RECCO_BATCH, RECCO_BATCH, 15]);
    expect(traits.size).toBe(55); // the failed batch (id-40…id-79) loses only its own ids
    expect(traits.get("id-0")).toEqual({ energy: 0.5, instrumentalness: 0.2, genres: ["house"] });
    expect(traits.has("id-40")).toBe(false);
  });
});
