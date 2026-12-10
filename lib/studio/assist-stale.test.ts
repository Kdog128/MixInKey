import { describe, expect, it } from "vitest";
import { assistInputKey, currentSuggestions, type AssistInput, type AssistResponse } from "@/lib/studio/assist";

const track = (bars: number): AssistInput["a"] => ({ bpm: 124, camelot: "8A", bars, sections: [{ label: "drop", start: 0, bars, vocals: true, drums: true }] }) as AssistInput["a"];
const response: AssistResponse = { source: "rules", suggestions: [{ kind: "pair", title: "Drop on drop", reason: "", vocalStart: 0, bars: 8, landing: 16 }] };

describe("assist suggestions follow the input they were made for", () => {
  it("shows a response only for the exact structure it was made from", () => {
    const before = assistInputKey({ a: track(64), b: track(96) });
    const after = assistInputKey({ a: track(64), b: track(128) });
    expect(currentSuggestions({ key: before, response }, before)).toBe(response);
    // Track B changed (another file, or re-analysed): its old bar ranges mustn't be applied to the new grid.
    expect(currentSuggestions({ key: before, response }, after)).toBeNull();
    expect(currentSuggestions({ key: null, response: null }, after)).toBeNull();
  });
});
