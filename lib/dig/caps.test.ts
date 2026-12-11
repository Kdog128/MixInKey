import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { briefHash, digLimits, digStatus, findCachedRun, utcDayStart } from "@/lib/dig/caps";
import { deleteGig } from "@/lib/gigs/store";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import type { Db } from "@/lib/dig/store";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const db = createMockSupabaseClient() as unknown as Db;
const NOW = Date.parse("2026-12-09T21:30:00Z");

beforeEach(() => {
  vi.stubEnv("MOCK_SEED", "0");
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("PERPLEXITY_API_KEY", "key");
  resetMockDb();
});
afterEach(() => {
  vi.unstubAllEnvs();
  resetMockDb();
});

async function run(clientId: string, extra: Record<string, unknown>) {
  const { data } = await db.from("gigs").insert({ client_id: clientId, name: "g" }).select("id").single();
  await db.from("research_runs").insert({ client_id: clientId, gig_id: (data as { id: string }).id, ...extra });
}

describe("limits and status", () => {
  it("reads env with defaults; 0 is allowed, junk falls back", () => {
    expect(digLimits()).toEqual({ perVisitor: 5, global: 100, cacheTtlHours: 48 });
    vi.stubEnv("DIG_DAILY_CAP_PER_VISITOR", "0");
    vi.stubEnv("DIG_DAILY_CAP_GLOBAL", "lots");
    vi.stubEnv("DIG_CACHE_TTL_HOURS", "6");
    expect(digLimits()).toEqual({ perVisitor: 0, global: 100, cacheTtlHours: 6 });
  });

  it("counts runs that spent since midnight UTC, per visitor and site-wide", async () => {
    vi.stubEnv("DIG_DAILY_CAP_PER_VISITOR", "2");
    vi.stubEnv("DIG_DAILY_CAP_GLOBAL", "3");
    await run(A, { searches: 3, created_at: "2026-12-09T01:00:00Z" });
    await run(A, { searches: 0, created_at: "2026-12-09T02:00:00Z" }); // brief-cache hit: free
    await run(A, { searches: 3, created_at: "2026-12-08T23:59:00Z" }); // yesterday
    await run(B, { searches: 1, created_at: "2026-12-09T03:00:00Z" });
    expect(await digStatus(db, A, NOW)).toMatchObject({
      ai: true,
      paused: false,
      code: null,
      remaining: { visitor: 1, global: 1 },
      resets_at: "2026-12-10T00:00:00.000Z",
    });
    await run(A, { searches: 3, created_at: "2026-12-09T04:00:00Z" });
    expect(await digStatus(db, A, NOW)).toMatchObject({ paused: true, code: "cap_global", remaining: { visitor: 0, global: 0 } });
    vi.stubEnv("DIG_DAILY_CAP_GLOBAL", "10");
    expect(await digStatus(db, A, NOW)).toMatchObject({ paused: true, code: "cap_visitor", reason: expect.stringMatching(/^Research is paused for today/) });
    expect(await digStatus(db, B, NOW)).toMatchObject({ paused: false, remaining: { visitor: 1 } });
    vi.stubEnv("PERPLEXITY_API_KEY", "");
    expect(await digStatus(db, B, NOW)).toMatchObject({ ai: false, paused: true, code: "no_key" });
    expect(utcDayStart(NOW).toISOString()).toBe("2026-12-09T00:00:00.000Z");
  });
});

describe("festival lookups", () => {
  it("count against the same caps as digs when they spent a search", async () => {
    vi.stubEnv("DIG_DAILY_CAP_PER_VISITOR", "2");
    await run(A, { searches: 3, created_at: "2026-12-09T01:00:00Z" });
    const lookup = (clientId: string, searches: number) =>
      db.from("festival_lookups").insert({ client_id: clientId, url: "https://f.com/", url_hash: "h".repeat(64), searches, created_at: "2026-12-09T02:00:00Z" });
    await lookup(A, 0); // a cache hit: free
    expect(await digStatus(db, A, NOW)).toMatchObject({ paused: false, remaining: { visitor: 1, global: 99 } });
    await lookup(A, 1);
    expect(await digStatus(db, A, NOW)).toMatchObject({ paused: true, code: "cap_visitor", remaining: { visitor: 0, global: 98 } });
    await lookup(B, 1);
    expect(await digStatus(db, B, NOW)).toMatchObject({ paused: false, remaining: { visitor: 1, global: 97 } });
  });
});

describe("brief cache", () => {
  it("hashes the normalized brief, settings (minus vibe answers) and taste", () => {
    const hash = briefHash("Rooftop day party, Afro house!", { genres: ["Afro House"], popularity: 40 }, "t1");
    expect(briefHash("  rooftop DAY party afro house ", { popularity: 40, genres: ["afro house"], vibe: { room: "club" } }, "t1")).toBe(hash);
    expect(briefHash("Rooftop day party, Afro house!", { genres: ["Afro House"], popularity: 41 }, "t1")).not.toBe(hash);
    expect(briefHash("Rooftop day party, Afro house!", { genres: ["Afro House"], popularity: 40 }, "t2")).not.toBe(hash);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("finds a succeeded run with candidates within the TTL, from any visitor", async () => {
    await run(B, { brief_hash: "h", status: "succeeded", candidates: [{ title: "t" }], created_at: "2026-12-08T22:00:00Z" });
    await run(A, { brief_hash: "h", status: "failed", candidates: [{ title: "x" }], created_at: "2026-12-09T20:00:00Z" });
    await run(A, { brief_hash: "h", status: "succeeded", candidates: [], created_at: "2026-12-09T20:30:00Z" });
    expect(await findCachedRun(db, "h", NOW)).toMatchObject({ client_id: B, candidates: [{ title: "t" }] });
    vi.stubEnv("DIG_CACHE_TTL_HOURS", "12");
    expect(await findCachedRun(db, "h", NOW)).toBeNull();
    vi.stubEnv("DIG_CACHE_TTL_HOURS", "0");
    expect(await findCachedRun(db, "h", NOW)).toBeNull();
  });
});

describe("spend survives a deleted gig", () => {
  it("deleting a gig doesn't give back the research it spent today, and stops its unfinished runs", async () => {
    vi.stubEnv("DIG_DAILY_CAP_PER_VISITOR", "2");
    const { data } = await db.from("gigs").insert({ client_id: A, name: "Throwaway" }).select("id").single();
    const gigId = (data as { id: string }).id;
    await db.from("research_runs").insert({ client_id: A, gig_id: gigId, searches: 3, status: "succeeded", created_at: "2026-12-09T20:00:00Z" });
    await db.from("research_runs").insert({ client_id: A, gig_id: gigId, searches: 3, status: "running", lease_owner: "w1", created_at: "2026-12-09T21:00:00Z" });
    expect(await digStatus(db, A, NOW)).toMatchObject({ paused: true, code: "cap_visitor" });

    await deleteGig(db as unknown as Parameters<typeof deleteGig>[0], A, gigId);
    expect(await digStatus(db, A, NOW)).toMatchObject({ paused: true, code: "cap_visitor", remaining: { visitor: 0 } });
    const { data: runs } = await db.from("research_runs").select("gig_id, status, lease_owner").eq("client_id", A);
    expect(runs).toEqual(
      expect.arrayContaining([
        { gig_id: null, status: "succeeded", lease_owner: null },
        { gig_id: null, status: "cancelled", lease_owner: null },
      ])
    );
  });
});
