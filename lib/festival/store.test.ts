import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/dig/store";
import { FestivalError } from "@/lib/festival/copy";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { mockDb, resetMockDb } from "@/lib/mock/db/store";
import { parseLineup } from "@/lib/festival/lineup";
import { artistFacts, clearArtistFacts, EMPTY_FACTS_TTL_MS, factNames, loadFestivalTaste, lookupFestival, MAX_LOOKUPS, researchStatus } from "@/lib/festival/store";

const A = "11111111-1111-4111-8111-111111111111";
const MISSING = { code: "42P01", message: 'relation "public.x" does not exist', details: null, hint: null };

/** A database where `missing` tables don't exist and every other query reads nothing. */
function fakeDb(missing: (table: string) => boolean): Db {
  const query = (table: string) => {
    const result = missing(table) ? { data: null, error: MISSING, count: null } : { data: [], error: null, count: 0 };
    const chain: Record<string, unknown> = {};
    for (const method of ["select", "eq", "in", "gt", "gte", "order", "limit", "maybeSingle", "insert"]) chain[method] = () => chain;
    chain.then = (resolve: (value: unknown) => unknown) => Promise.resolve(table === "taste_profiles" && !missing(table) ? { data: null, error: null } : result).then(resolve);
    return chain;
  };
  return { from: query, rpc: () => query("rpc") } as unknown as Db;
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.stubEnv("PERPLEXITY_API_KEY", "key");
  clearArtistFacts();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("before the migrations", () => {
  it("loadFestivalTaste reads every missing table as empty", async () => {
    const taste = await loadFestivalTaste(fakeDb(() => true), A);
    expect(taste).toMatchObject({ answers: {}, sets: [], lists: { never: [], always: [] }, favorites: [] });
  });

  it("lookupFestival refuses without the ledger (uncounted research would bypass the caps)", async () => {
    const db = fakeDb((table) => table === "festival_lookups");
    await expect(lookupFestival(db, A, { url: "https://f.org/", key: "f.org" })).rejects.toMatchObject({ code: "needs_migration" });
    await expect(lookupFestival(fakeDb((table) => table === "research_runs"), A, { url: "https://f.org/", key: "f.org" })).rejects.toBeInstanceOf(FestivalError);
    expect(await researchStatus(db, A)).toMatchObject({ paused: true, code: "needs_migration" });
    expect(await researchStatus(fakeDb(() => false), A)).toEqual({ paused: false, code: null, reason: null });
  });
});

describe("lookupFestival's reservation", () => {
  it("stops before the paid search when the spend can't be recorded", async () => {
    const search = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", search);
    const broken = { code: "XX000", message: "disk full", details: null, hint: null };
    const db = fakeDb(() => false) as unknown as { from: (table: string) => Record<string, unknown> };
    const from = db.from;
    db.from = (table: string) => {
      const chain = from(table);
      if (table !== "festival_lookups") return chain;
      const failing: Record<string, unknown> = { ...chain };
      failing.insert = () => ({ select: () => ({ single: () => Promise.resolve({ data: null, error: broken }) }) });
      return failing;
    };
    await expect(lookupFestival(db as unknown as Db, A, { url: "https://f.org/", key: "f.org" })).rejects.toThrow(/reservation: disk full/);
    expect(search).not.toHaveBeenCalled();
  });
});

describe("lookupFestival's reservation, released", () => {
  it("releases the reservation when the cap check after it fails (nothing was searched)", async () => {
    vi.stubEnv("MOCK_APIS", "1");
    vi.stubEnv("MOCK_DB_FILE", "");
    resetMockDb();
    const search = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", search);
    const mock = createMockSupabaseClient();
    let reserved = false;
    const db = {
      rpc: mock.rpc.bind(mock),
      from: (table: string) => {
        const query = mock.from(table) as unknown as Record<string, (...args: unknown[]) => unknown>;
        if (table === "festival_lookups") {
          const insert = query.insert.bind(query);
          query.insert = (...args: unknown[]) => ((reserved = true), insert(...args));
        }
        // After the reservation, counting today's research fails.
        if (table === "research_runs" && reserved) return { select: () => { throw new Error("connection reset"); } };
        return query;
      },
    } as unknown as Db;
    await expect(lookupFestival(db, A, { url: "https://f.org/", key: "f.org" })).rejects.toThrow("connection reset");
    expect(reserved).toBe(true);
    expect(search).not.toHaveBeenCalled();
    expect(mockDb().tables.festival_lookups.filter((row) => row.client_id === A)).toEqual([]);
    resetMockDb();
  });
});

describe("artistFacts", () => {
  it("looks up billed artists first, then & sides, at most MAX_LOOKUPS, a few at a time, cached", async () => {
    vi.stubEnv("LASTFM_API_KEY", "k");
    let inFlight = 0;
    let peak = 0;
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 2));
      inFlight--;
      const params = new URL(String(input)).searchParams;
      const body = params.get("method") === "artist.getsimilar" ? { similarartists: { artist: [{ name: "Shy Margate", match: "0.8" }] } } : { artist: { tags: { tag: [{ name: "uk garage" }] } } };
      return new Response(JSON.stringify(body));
    });
    vi.stubGlobal("fetch", fetchMock);

    const acts = parseLineup(["Kayla Strand & Friends", ...Array.from({ length: MAX_LOOKUPS + 5 }, (_, i) => `Artist ${i}`)].join("\n")).acts;
    const names = factNames(acts);
    expect(names.slice(0, 2)).toEqual(["Kayla Strand & Friends", "Artist 0"]);
    expect(names.at(-1)).toBe("Kayla Strand");

    const { facts, lastfm } = await artistFacts(names);
    expect(lastfm).toBe(true);
    expect(facts.size).toBe(MAX_LOOKUPS);
    expect(facts.get("artist 0")).toEqual({ genres: ["uk garage"], similar: [{ name: "Shy Margate", match: 0.8 }] });
    expect(peak).toBeLessThanOrEqual(12); // 6 artists × 2 methods
    const calls = fetchMock.mock.calls.length;
    await artistFacts(names.slice(0, 3));
    expect(fetchMock.mock.calls.length).toBe(calls);
  });

  it("asks again soon after an empty answer (an outage looks the same as an unknown artist)", async () => {
    vi.stubEnv("LASTFM_API_KEY", "k");
    let down = true;
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      if (down) return new Response("Service Unavailable", { status: 503 });
      const method = new URL(String(input)).searchParams.get("method");
      return new Response(JSON.stringify(method === "artist.getsimilar" ? { similarartists: { artist: [] } } : { artist: { tags: { tag: [{ name: "house" }] } } }));
    });
    vi.stubGlobal("fetch", fetchMock);
    const t0 = Date.now();
    expect((await artistFacts(["Nova Reyes"], t0)).facts.get("nova reyes")).toEqual({ genres: [], similar: [] });
    down = false;
    const calls = fetchMock.mock.calls.length;
    await artistFacts(["Nova Reyes"], t0 + 60_000); // still within the short window: cached
    expect(fetchMock.mock.calls.length).toBe(calls);
    expect((await artistFacts(["Nova Reyes"], t0 + EMPTY_FACTS_TTL_MS + 1)).facts.get("nova reyes")).toEqual({ genres: ["house"], similar: [] });
  });

  it("asks nothing without a key", async () => {
    vi.stubEnv("LASTFM_API_KEY", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await artistFacts(["Kayla Strand"])).toEqual({ facts: new Map(), lastfm: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
