import { describe, expect, it } from "vitest";
import { addCounts, countsFromPayload, crowdMood, meterShares, tallyReactions, totalTaps } from "@/lib/requests/reactions";

const ev = (position: number | null, counts: unknown, type = "crowd_reaction") => ({ type, position, spotify_id: position == null ? null : `id-${position}`, payload: { counts } });

describe("crowd reactions", () => {
  it("adds batches and counts taps", () => {
    const sum = addCounts({ fire: 2, ice: 0, hands: 1 }, { fire: 1, ice: 3, hands: 0 });
    expect(sum).toEqual({ fire: 3, ice: 3, hands: 1 });
    expect(totalTaps(sum)).toBe(7);
  });

  it("reads a logged batch, treating anything malformed as no taps", () => {
    expect(countsFromPayload({ counts: { fire: 2, ice: 1.9, hands: -4 } })).toEqual({ fire: 2, ice: 1, hands: 0 });
    expect(countsFromPayload({ counts: { fire: "9" } })).toEqual({ fire: 0, ice: 0, hands: 0 });
    expect(countsFromPayload(null)).toEqual({ fire: 0, ice: 0, hands: 0 });
  });

  it("totals each track's batches by position, ignoring other events", () => {
    const tally = tallyReactions([
      ev(2, { fire: 3, ice: 0, hands: 1 }),
      ev(0, { fire: 0, ice: 1, hands: 0 }),
      ev(2, { fire: 2, ice: 1, hands: 0 }),
      ev(2, { fire: 5 }, "track_started"),
      ev(null, { fire: 9 }),
    ]);
    expect(tally).toEqual([
      { position: 0, spotify_id: "id-0", counts: { fire: 0, ice: 1, hands: 0 } },
      { position: 2, spotify_id: "id-2", counts: { fire: 5, ice: 1, hands: 1 } },
    ]);
  });

  it("gives the meter each reaction's share", () => {
    expect(meterShares({ fire: 3, ice: 1, hands: 0 })).toEqual({ fire: 0.75, ice: 0.25, hands: 0 });
    expect(meterShares({ fire: 0, ice: 0, hands: 0 })).toEqual({ fire: 0, ice: 0, hands: 0 });
  });

  it("names the room's mood only once a few taps agree", () => {
    expect(crowdMood({ fire: 1, ice: 0, hands: 0 })).toBeNull();
    expect(crowdMood({ fire: 4, ice: 1, hands: 2 })).toBe("fire");
    expect(crowdMood({ fire: 2, ice: 2, hands: 0 })).toBeNull();
    expect(crowdMood({ fire: 0, ice: 1, hands: 5 })).toBe("hands");
  });
});
