import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchReccoBeatsBySpotifyIds } from "@/lib/reccobeats";
import { liveProviders } from "@/lib/recs/providers";

vi.mock("@/lib/reccobeats", () => ({ fetchReccoBeatsBySpotifyIds: vi.fn() }));

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe("liveProviders.energies", () => {
  it("gives up on a hung ReccoBeats request after 6 s, keeping the batches that answered", async () => {
    vi.useFakeTimers();
    const ids = Array.from({ length: 41 }, (_, i) => `t${i}`);
    vi.mocked(fetchReccoBeatsBySpotifyIds)
      .mockResolvedValueOnce(new Map([["t0", { energy: 0.8 }]]) as never) // first batch of 40 answers
      .mockReturnValueOnce(new Promise(() => {})); // the 41st id's batch never does
    const energies = liveProviders.energies(ids);
    await vi.advanceTimersByTimeAsync(6000);
    expect(await energies).toEqual(new Map([["t0", 0.8]]));
  });
});
