import { describe, expect, it } from "vitest";
import { foldText } from "@/lib/dig/text";

describe("foldText", () => {
  it("folds accents, case, ampersands and punctuation", () => {
    expect(foldText("Beyoncé & Co.")).toBe("beyonce and co");
    expect(foldText("  Body Language - Club Mix ")).toBe("body language club mix");
  });
});
