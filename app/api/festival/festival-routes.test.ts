import { NextRequest } from "next/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as setup } from "@/app/api/festival/route";
import { POST } from "@/app/api/festival/match/route";
import { PUT as putMark } from "@/app/api/graveyard/route";
import { saveTaste, type Db } from "@/lib/dig/store";
import type { MatchResponse } from "@/lib/festival/client";
import type { ActMatch } from "@/lib/festival/match";
import { clearArtistFacts } from "@/lib/festival/store";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { MOCK_FESTIVAL_EXAMPLE } from "@/lib/mock/festival";
import { installMockMode } from "@/lib/mock/install";
import { resetRouteLimits } from "@/lib/rate-limit";
import { coolDown, resetCooldowns } from "@/lib/http/backoff";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const db = createMockSupabaseClient() as unknown as Db;

const match = (body: unknown, clientId: string | null = A) =>
  POST(
    new NextRequest("http://localhost/api/festival/match", {
      method: "POST",
      headers: { ...(clientId && { "x-client-id": clientId }), "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  );
const ok = async (body: unknown, clientId = A): Promise<MatchResponse> => {
  const res = await match(body, clientId);
  expect(res.status).toBe(200);
  return res.json();
};
const names = (acts: ActMatch[]) => acts.map((a) => a.name);
const all = (body: MatchResponse) => [...body.match.must_see, ...body.match.maybe, ...body.match.skip];
const ledger = async () => ((await db.from("festival_lookups").select("client_id, searches, status, error_code")).data ?? []) as Record<string, unknown>[];

beforeAll(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_LATENCY", "0");
  installMockMode();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_LATENCY", "0");
  vi.stubEnv("MOCK_DB_FILE", "");
  resetMockDb();
  clearArtistFacts();
  resetRouteLimits(); // every test matches from the same "IP"
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetMockDb();
});

describe("POST /api/festival/match — a pasted lineup", () => {
  it("scores the demo visitor's example lineup against their played sets and Last.fm", async () => {
    const body = await ok({ lineup: MOCK_FESTIVAL_EXAMPLE });
    expect(body).toMatchObject({ source: "paste", festival: null, lineup: { acts: 15, truncated: 0 }, lastfm: { used: true } });
    // Five demo nights (seed-review.ts) plus venue memory's reviewed Thursday (seed-venues.ts).
    expect(body.basis).toMatchObject({ sets: 6, quiz: 0, thin: true });
    expect(names(body.match.must_see)).toEqual(expect.arrayContaining(["Amani Sol b2b Zuri Nkosana", "Kayla Strand", "Dex Carrow", "Kito Reyes"]));
    const kayla = all(body).find((a) => a.name === "Kayla Strand")!;
    expect(kayla).toMatchObject({ day: "Friday", stage: "Main Stage", confidence: "high" });
    expect(kayla.reasons[0].text).toBe("You've played 4 of their tracks in all 6 of your sets");
    const unknown = all(body).find((a) => a.name === "Kaleo Drift")!;
    expect(unknown).toMatchObject({ tier: "maybe", unknown: true, confidence: "low" });
    expect(body.match.skip).toEqual([]); // nothing to clash with before the quiz
  });

  it("with a quiz and a never-play mark, disco lands in skip and the marked artist says why", async () => {
    await saveTaste(db, A, { answers: { q2: "b", q5: "b", q7: "b", q8: "a" } });
    const mark = await putMark(
      new NextRequest("http://localhost/api/graveyard", {
        method: "PUT",
        headers: { "x-client-id": A, "content-type": "application/json" },
        body: JSON.stringify({ track: { title: "Rue de la Nuit", artist: "Felix Ambrose" }, list: "never", context: "review" }),
      })
    );
    expect(mark.status).toBe(200);
    const body = await ok({ lineup: `${MOCK_FESTIVAL_EXAMPLE}\nFelix Ambrose` });
    expect(names(body.match.skip)).toContain("Roller Union");
    // Dolores Mirage's sound clashes too, but she's similar to an artist the DJ has played: a maybe.
    expect(all(body).find((a) => a.name === "Dolores Mirage")).toMatchObject({ tier: "maybe", reasons: [{ tone: "plus" }, { text: "Their sound is outside your lanes: disco house", tone: "minus" }] });
    expect(body.match.skip.find((a) => a.name === "Roller Union")!.reasons).toEqual([{ text: "Their sound is outside your lanes: disco, funk", tone: "minus" }]);
    const felix = all(body).find((a) => a.name === "Felix Ambrose")!;
    expect(felix.reasons.map((r) => r.text)).toContain("“Rue de la Nuit” is on your never-play list");
    expect(body.basis).toMatchObject({ quiz: 4, lists: 1 });
  });

  it("another visitor's data never shapes the match", async () => {
    await ok({ lineup: "Kayla Strand" }, A);
    vi.stubEnv("MOCK_SEED", "cache");
    resetMockDb();
    const body = await ok({ lineup: "Kayla Strand" }, B);
    expect(body.basis.sets).toBe(0);
    expect(body.match.must_see).toEqual([]);
  });

  it("validates the body and the client id", async () => {
    expect((await match({ lineup: "x" }, null)).status).toBe(400);
    expect(await (await match({})).json()).toEqual({ error: "Send a lineup or a festival page address." });
    expect((await match({ lineup: "x", url: "https://f.com" })).status).toBe(400);
    expect((await match({ lineup: "x", extra: 1 })).status).toBe(400);
    expect((await match({ lineup: "x".repeat(20_001) })).status).toBe(400);
    const empty = await match({ lineup: "FRIDAY\nMain Stage\n22:00" });
    expect(empty.status).toBe(422);
    expect(await empty.json()).toMatchObject({ code: "empty_lineup", paused: false });
  });

  it("works without a Last.fm key, saying what it couldn't look up", async () => {
    vi.stubEnv("LASTFM_API_KEY", "");
    const body = await ok({ lineup: "Nova Reyes" });
    expect(body.lastfm).toEqual({ used: false, looked_up: 0 });
    expect(body.match.maybe[0].reasons[0].text).toBe("No data on them yet: they're not in your history or lists.");
  });
});

describe("POST /api/festival/match — a festival page", () => {
  it("researches the page once, then answers it from the cache for anyone", async () => {
    const first = await ok({ url: "https://www.goldenhourweekender.com/lineup/?utm_source=ig" });
    expect(first.festival).toMatchObject({
      name: "Golden Hour Weekender 2026",
      dates: "10–12 July 2026",
      location: "Oakland, California",
      cached: false,
      sources: ["https://www.goldenhourweekender.com/lineup/?utm_source=ig", "https://ra.co/events/2026/golden-hour-weekender"],
    });
    expect(first).toMatchObject({ source: "url", lineup: { acts: 16 } });
    expect(all(first).find((a) => a.name === "Dex Carrow b2b Shy Margate")).toMatchObject({ tier: "must_see", day: "Friday", stage: "Main Stage" });

    const again = await ok({ url: "goldenhourweekender.com/lineup" }, B);
    expect(again.festival?.cached).toBe(true);
    expect(await ledger()).toEqual([{ client_id: A, searches: 1, status: "succeeded", error_code: null }]);
  });

  it("counts lookups against the Dig caps and pauses when one is hit", async () => {
    vi.stubEnv("DIG_DAILY_CAP_PER_VISITOR", "1");
    await ok({ url: "https://one.example.org/lineup" });
    const res = await match({ url: "https://two.example.org/lineup" });
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ code: "cap_visitor", paused: true, error: expect.stringMatching(/^Research is paused for today.*Pasting a lineup always works/) });
    expect((await ok({ url: "https://one.example.org/lineup" })).festival?.cached).toBe(true); // a cache hit spends nothing
    expect((await ok({ lineup: "Kayla Strand" })).match.must_see).toHaveLength(1); // pasting always works
    const status = await (await setup(new NextRequest("http://localhost/api/festival", { headers: { "x-client-id": A } }))).json();
    expect(status.research).toMatchObject({ paused: true, code: "cap_visitor" });
  });

  it("two lookups racing for the last allowance can't both spend", async () => {
    vi.stubEnv("DIG_DAILY_CAP_PER_VISITOR", "1");
    const results = await Promise.all([match({ url: "https://one.example.org/lineup" }), match({ url: "https://two.example.org/lineup" })]);
    expect(results.filter((res) => res.status === 200).length).toBeLessThanOrEqual(1);
    expect(results.some((res) => res.status === 429)).toBe(true);
    expect((await ledger()).filter((row) => Number(row.searches) > 0).length).toBeLessThanOrEqual(1);
    expect((await ledger()).some((row) => row.error_code === "in_progress")).toBe(false);
  });

  it("a lookup refused locally by Perplexity's open circuit costs nothing", async () => {
    coolDown("perplexity", 60_000);
    try {
      const res = await match({ url: "https://circuit.example.org/lineup" });
      expect(await res.json()).toMatchObject({ code: "rate_limited" });
      expect(await ledger()).toEqual([]);
    } finally {
      resetCooldowns();
    }
  });

  it("refuses bad and login-walled addresses before spending anything", async () => {
    for (const [url, error] of [
      ["http://localhost:3000/x", /public web page/],
      ["https://www.facebook.com/events/1", /log in/],
    ] as const) {
      const res = await match({ url });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: "bad_url", error: expect.stringMatching(error) });
    }
    expect(await ledger()).toEqual([]);
  });

  it("a page without a lineup is not found (and still counted); no key pauses lookups", async () => {
    const res = await match({ url: "https://festival.example.org/no-lineup" });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: "not_found", error: expect.stringContaining("The page doesn't list a lineup yet.") });
    expect(await ledger()).toEqual([{ client_id: A, searches: 1, status: "failed", error_code: "not_found" }]);

    vi.stubEnv("PERPLEXITY_API_KEY", "");
    const paused = await match({ url: "https://goldenhourweekender.com/lineup" });
    expect(paused.status).toBe(503);
    expect(await paused.json()).toMatchObject({ code: "no_key", paused: true, error: expect.stringContaining("PERPLEXITY_API_KEY") });
    expect(await ledger()).toHaveLength(1);
  });
});

describe("GET /api/festival", () => {
  it("answers the research status and mock mode's example lineup", async () => {
    const res = await setup(new NextRequest("http://localhost/api/festival", { headers: { "x-client-id": A } }));
    expect(await res.json()).toEqual({ research: { paused: false, code: null, reason: null }, example: MOCK_FESTIVAL_EXAMPLE });
    vi.stubEnv("PERPLEXITY_API_KEY", "");
    const off = await (await setup(new NextRequest("http://localhost/api/festival"))).json();
    expect(off.research).toMatchObject({ paused: true, code: "no_key" });
  });
});
