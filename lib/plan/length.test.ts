import { describe, expect, it } from "vitest";
import { committedLength } from "@/lib/plan/length";

describe("committedLength", () => {
  it("commits what was typed, so a two-digit length isn't clamped on its first digit", () => {
    // Typing "45" goes through "4"; only the finished draft is committed.
    expect(committedLength("45", "minutes")).toBe(45);
    expect(committedLength("4", "minutes")).toBe(10);
    expect(committedLength("12", "tracks")).toBe(12);
  });

  it("clamps to the unit's limits and keeps the current length for an empty or non-numeric draft", () => {
    expect(committedLength("999", "minutes")).toBe(360);
    expect(committedLength("1", "tracks")).toBe(2);
    expect(committedLength("", "minutes")).toBeNull();
    expect(committedLength("  ", "tracks")).toBeNull();
    expect(committedLength("abc", "minutes")).toBeNull();
  });
});
