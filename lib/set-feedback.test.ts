import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SET_FEEDBACK_KEY, parseSetFeedback, readSetFeedback, readSetFeedbackTimes, writeSetFeedback } from "@/lib/set-feedback";

let store: Map<string, string>;

beforeEach(() => {
  store = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
});

afterEach(() => vi.unstubAllGlobals());

describe("set feedback (🔥/🧊 kept on this device)", () => {
  it("keeps only fire and ice per Spotify id", () => {
    expect(parseSetFeedback('{"a":"fire","b":"ice","c":"keep","d":1}')).toEqual({ a: "fire", b: "ice" });
    expect(parseSetFeedback("[1,2]")).toEqual({});
    expect(parseSetFeedback("{")).toEqual({});
    expect(parseSetFeedback(null)).toEqual({});
  });

  it("sets, switches and clears a track's reaction", () => {
    writeSetFeedback("t1", "fire");
    writeSetFeedback("t2", "ice");
    expect(readSetFeedback()).toEqual({ t1: "fire", t2: "ice" });
    writeSetFeedback("t1", "ice");
    writeSetFeedback("t2", null);
    expect(readSetFeedback()).toEqual({ t1: "ice" });
    expect(JSON.parse(store.get(SET_FEEDBACK_KEY)!)).toEqual({ t1: "ice" });
  });

  it("notes when each reaction was made, and forgets it with the reaction", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T08:00:00Z") });
    try {
      writeSetFeedback("t1", "fire");
      vi.setSystemTime(new Date("2026-12-10T08:05:00Z"));
      writeSetFeedback("t1", "ice");
      writeSetFeedback("t2", "fire");
      expect(readSetFeedbackTimes()).toEqual({ t1: "2026-12-10T08:05:00.000Z", t2: "2026-12-10T08:05:00.000Z" });
      writeSetFeedback("t2", null);
      expect(readSetFeedbackTimes()).toEqual({ t1: "2026-12-10T08:05:00.000Z" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns the same object until the stored value changes", () => {
    writeSetFeedback("t1", "fire");
    expect(readSetFeedback()).toBe(readSetFeedback());
  });
});
