import { describe, expect, it } from "vitest";
import { TtlCache } from "@/lib/lru-cache";

describe("TtlCache", () => {
  it("expires entries after their TTL", () => {
    let now = 0;
    const cache = new TtlCache<string, number>(10, 1000, () => now);
    cache.set("a", 1);
    cache.set("b", 2, 100);
    now = 99;
    expect([cache.get("a"), cache.get("b")]).toEqual([1, 2]);
    now = 100;
    expect(cache.get("b")).toBeUndefined();
    now = 1000;
    expect(cache.get("a")).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it("drops the least recently used past maxEntries; reading counts as use", () => {
    const cache = new TtlCache<string, number>(2, 1000, () => 0);
    cache.set("a", 1);
    cache.set("b", 2);
    cache.get("a");
    cache.set("c", 3);
    expect([cache.get("a"), cache.get("b"), cache.get("c")]).toEqual([1, undefined, 3]);
  });

  it("lists live entries without touching recency", () => {
    let now = 0;
    const cache = new TtlCache<string, number>(5, 10, () => now);
    cache.set("old", 1, 5);
    cache.set("new", 2);
    now = 6;
    expect([...cache.live()]).toEqual([["new", 2]]);
  });
});
