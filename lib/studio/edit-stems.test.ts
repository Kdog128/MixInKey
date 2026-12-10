import { describe, expect, it } from "vitest";
import { editBlockedReason, editNeedsStems } from "@/lib/studio/edits";

describe("re-edits that need stems", () => {
  it("a drum-only intro waits for the deck's stems; the other edits don't need them", () => {
    expect(editNeedsStems({ kind: "drum-intro", bars: 16, from: 0 })).toBe(true);
    expect(editNeedsStems({ kind: "extend-intro", bars: 16 })).toBe(false);
    expect(editBlockedReason({ kind: "drum-intro", bars: 16, from: 0 }, "a", false)).toBe("Split Track A's stems first.");
    expect(editBlockedReason({ kind: "drum-intro", bars: 16, from: 0 }, "b", true)).toBeNull();
    expect(editBlockedReason({ kind: "cut", from: 4, to: 8 } as never, "b", false)).toBeNull();
  });
});
