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
    // Vowel signs are combining marks: "कबीर" keeps its ी rather than splitting into "कब र".
    expect(foldText("कबीर")).toBe("कबीर");
  });

  it("keeps letters of every script, so different non-Latin titles stay different", () => {
    expect(foldText("東京")).toBe("東京");
    expect(foldText("東京")).not.toBe(foldText("大阪"));
    expect(foldText("東京 Love")).not.toBe(foldText("大阪 Love"));
    expect(foldText("Кино — Группа крови")).toBe("кино группа крови");
    // Accents still fold away; kana marks and Hangul survive the round trip.
    expect(foldText("Fête")).toBe("fete");
    expect(foldText("ガ")).not.toBe(foldText("カ"));
    expect(foldText("한국")).toBe("한국");
  });
});
