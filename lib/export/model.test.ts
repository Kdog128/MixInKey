import { describe, expect, it } from "vitest";
import { camelotKeyOf, fullTitle, mixCredit } from "@/lib/export/model";

describe("mixCredit, fullTitle, camelotKeyOf", () => {
  it.each([
    ["Umoya", "Extended Mix", "Extended Mix", "Umoya (Extended Mix)"],
    ["Umoya (Extended Mix)", "Extended Mix", "", "Umoya (Extended Mix)"],
    ["Umoya [extended  mix]", "Extended Mix", "", "Umoya [extended  mix]"],
    ["Hold the Light - Extended Mix", "Extended Mix", "", "Hold the Light - Extended Mix"],
    ["Original Sin", "Original Mix", "Original Mix", "Original Sin (Original Mix)"],
    ["Umoya", "  ", "", "Umoya"],
    ["Umoya", null, "", "Umoya"],
  ])("%s + %s → credit %j, title %j", (title, mix, credit, full) => {
    expect(mixCredit({ title, mix })).toBe(credit);
    expect(fullTitle({ title, mix })).toBe(full);
  });

  it("reads the Camelot label, else the musical key", () => {
    expect(camelotKeyOf({ camelot: "8a", musical_key: "Em" })?.label).toBe("8A");
    expect(camelotKeyOf({ camelot: null, musical_key: "A minor" })?.label).toBe("8A");
    expect(camelotKeyOf({ camelot: "??", musical_key: null })).toBeNull();
  });
});
