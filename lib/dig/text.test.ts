import { describe, expect, it } from "vitest";
import { foldText } from "@/lib/dig/text";

describe("foldText", () => {
  it("folds accents, case, ampersands and punctuation", () => {
    expect(foldText("Beyoncé & Co.")).toBe("beyonce and co");
    expect(foldText("  Body Language - Club Mix ")).toBe("body language club mix");
  });
  it("keeps letters of every script, so non-Latin names stay distinct", () => {
    expect(foldText("山田太郎")).toBe("山田太郎");
    expect(foldText("田中花子")).not.toBe(foldText("山田太郎"));
    expect(foldText("Мурат Насыров")).toBe("мурат насыров");
    expect(foldText("DJ Ünal")).toBe("dj unal");
  });
});
