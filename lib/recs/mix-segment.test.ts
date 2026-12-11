import { describe, expect, it } from "vitest";
import { detectMixSegment } from "@/lib/recs/mix-segment";
import { TRACK_1, TRACK_2 } from "@/lib/recs/mock/fixtures";

const asInput = (track: typeof TRACK_1) => ({
  name: track.name,
  artist: track.artists.join(", "),
  album: track.album,
});

describe("detectMixSegment", () => {
  it("flags the Defected DJ-mix mashup and splits its originals", () => {
    expect(detectMixSegment(asInput(TRACK_1))).toEqual({
      isMixSegment: true,
      isMashup: true,
      lowConfidence: true,
      originals: [
        { title: "Witch Doctor (Hot Since 82 Remix)", remixer: "Hot Since 82" },
        { title: "U Won't C Me", remixer: null },
      ],
      artists: ["John Summit", "Nic Fanciulli", "Mystic Bill", "Hot Since 82"],
    });
  });

  it("leaves a normal single alone", () => {
    const info = detectMixSegment(asInput(TRACK_2));
    expect(info.lowConfidence).toBe(false);
    expect(info.originals).toEqual([{ title: "DON'T BELIEVE IT", remixer: null }]);
  });

  it("detects each signal on its own", () => {
    expect(detectMixSegment({ name: "Song - Mixed", artist: "A" }).isMixSegment).toBe(true);
    expect(detectMixSegment({ name: "Song", artist: "A", album: "Live at X (DJ Mix)" }).isMixSegment).toBe(true);
    expect(detectMixSegment({ name: "Song One / Song Two", artist: "A" }).isMashup).toBe(true);
    expect(detectMixSegment({ name: "Big Song/Other Tune", artist: "A" }).isMashup).toBe(true);
  });

  it("ignores slashes that aren't joining titles", () => {
    expect(detectMixSegment({ name: "24/7", artist: "A" }).isMashup).toBe(false);
    expect(detectMixSegment({ name: "Love/Hate", artist: "AC/DC" }).isMashup).toBe(false);
    expect(detectMixSegment({ name: "Song (feat. Big Voice / Other Voice)", artist: "A" }).isMashup).toBe(false);
    expect(detectMixSegment({ name: "Song Title (Artist One/Artist Two Remix)", artist: "A" }).isMashup).toBe(false);
  });

  it("splits a mashup whose first part has an unbracketed feat. credit", () => {
    expect(detectMixSegment({ name: "Ocean Drive feat. Mara Vey / Losing It - Mixed", artist: "A, B" })).toMatchObject({
      isMashup: true,
      originals: [
        { title: "Ocean Drive", remixer: null },
        { title: "Losing It", remixer: null },
      ],
    });
  });
});
