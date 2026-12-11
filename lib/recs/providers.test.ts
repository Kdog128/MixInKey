import { afterEach, describe, expect, it, vi } from "vitest";
import { parseMusicalKeyString } from "@/lib/camelot";
import { fetchReccoBeatsBySpotifyIds } from "@/lib/reccobeats";
import { liveProviders } from "@/lib/recs/providers";
import { fetchSoundNetAnalysis } from "@/lib/soundnet";

vi.mock("@/lib/reccobeats", () => ({ fetchReccoBeatsBySpotifyIds: vi.fn() }));
vi.mock("@/lib/soundnet", () => ({ fetchSoundNetAnalysis: vi.fn() }));

const KEY = parseMusicalKeyString("8A")!;
const recco = (analysis: { bpm: number | null; camelot: typeof KEY | null }) =>
  vi.mocked(fetchReccoBeatsBySpotifyIds).mockResolvedValue(new Map([["t1", { analysis }]]) as never);
const soundnet = (analysis: { bpm: number | null; camelot: typeof KEY | null }) =>
  vi.mocked(fetchSoundNetAnalysis).mockResolvedValue({ ...analysis, musicalKey: null, source: "soundnet", popularity: null, genres: [] } as never);

afterEach(() => vi.resetAllMocks());

describe("lookupAnalysis", () => {
  it("uses ReccoBeats alone when it has BPM and key", async () => {
    recco({ bpm: 126, camelot: KEY });
    expect(await liveProviders.lookupAnalysis("t1")).toEqual({ bpm: 126, camelot: KEY });
    expect(fetchSoundNetAnalysis).not.toHaveBeenCalled();
  });

  it("asks SoundNet for the key ReccoBeats lacks, keeping ReccoBeats' BPM", async () => {
    recco({ bpm: 126, camelot: null });
    soundnet({ bpm: 125, camelot: KEY });
    expect(await liveProviders.lookupAnalysis("t1")).toEqual({ bpm: 126, camelot: KEY });
  });

  it("has nothing when neither knows", async () => {
    recco({ bpm: null, camelot: null });
    soundnet({ bpm: null, camelot: null });
    expect(await liveProviders.lookupAnalysis("t1")).toEqual({ bpm: null, camelot: null });
  });
});
