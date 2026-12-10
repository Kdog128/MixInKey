/**
 * A re-dig clears the old pool only for a replacement it will actually add:
 * a verified candidate that is one of the tracks it keeps clears nothing.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { installMockMode } from "@/lib/mock/install";
import { startResearch, stepRun } from "@/lib/dig/research";
import { getRun, loadDigView, poolRows, type Db } from "@/lib/dig/store";
import type { VerifyOutcome } from "@/lib/dig/verify";

/** When `only` is set, verification passes just that row and rejects every other candidate; `during` runs while it's in flight. */
const verify = vi.hoisted(() => ({ only: null as null | Record<string, unknown>, during: null as null | (() => PromiseLike<unknown>) }));
vi.mock("@/lib/dig/verify", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/dig/verify")>();
  return {
    ...real,
    verifyCandidates: async (candidates: Parameters<typeof real.verifyCandidates>[0], onOutcome: Parameters<typeof real.verifyCandidates>[1]) => {
      if (!verify.only) return real.verifyCandidates(candidates, onOutcome);
      for (const [index, candidate] of candidates.entries()) {
        if (index === 0) await verify.during?.();
        const outcome: VerifyOutcome =
          index === 0
            ? { ok: true, candidate, row: verify.only as never, confidence: "high" as never, log: `✓ ${String(verify.only.title)}`, warnings: [] }
            : { ok: false, candidate, reason: "not on Spotify", log: "✗ not on Spotify" };
        await onOutcome(outcome, index);
      }
    },
  };
});

const A = "11111111-1111-4111-8111-111111111111";
const db = createMockSupabaseClient() as unknown as Db;

beforeAll(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubGlobal("fetch", () => Promise.reject(new Error("real network used in a test")));
  installMockMode();
});

beforeEach(() => {
  vi.stubEnv("MOCK_LATENCY", "0");
  vi.stubEnv("MOCK_SEED", "cache");
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("MOCK_FAIL", "");
  vi.stubEnv("PERPLEXITY_API_KEY", "mock-perplexity-key");
  for (const level of ["log", "warn", "info", "error"] as const) vi.spyOn(console, level).mockImplementation(() => {});
  verify.only = null;
  verify.during = null;
  resetMockDb();
});

afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});

afterAll(() => vi.unstubAllEnvs());

async function runToEnd(runId: string) {
  for (let i = 0; i < 50; i++) if ((await stepRun(db, A, runId, `worker-${i}`, { budgetMs: 60_000 })) === "done") return;
  throw new Error("run never finished");
}

describe("re-dig clearing", () => {
  it("a re-dig whose only verified candidate is a track it keeps leaves the old pool and bench intact", async () => {
    const { data } = await db
      .from("gigs")
      .insert({ client_id: A, name: "Rooftop", brief: "Rooftop day party: deep and Afro house through golden hour.", brief_settings: { genres: ["Afro House"] } })
      .select("id")
      .single();
    const gigId = String((data as { id: string }).id);
    await runToEnd((await startResearch(db, A, gigId)).run.id);
    const before = await loadDigView(db, A, gigId);

    const redig = await startResearch(db, A, gigId);
    // Locked after the re-dig was queued, so it isn't on the run's avoid list; it's the only candidate that verifies.
    const [locked] = await poolRows(db, A, gigId);
    await db.from("gig_pool_tracks").update({ locked: true }).eq("id", String(locked.id));
    const { id: _id, client_id: _client, gig_id: _gig, position: _position, locked: _locked, created_at: _created, updated_at: _updated, ...track } = locked;
    void [_id, _client, _gig, _position, _locked, _created, _updated];
    verify.only = track;
    await runToEnd(redig.run.id);

    expect(await getRun(db, A, redig.run.id)).toMatchObject({ status: "failed", error_code: "nothing_verified" });
    const after = await loadDigView(db, A, gigId);
    expect(after.pool.map((t) => t.id)).toEqual(before.pool.map((t) => t.id));
    expect(after.bench.map((t) => t.id).sort()).toEqual(before.bench.map((t) => t.id).sort());
  }, 30_000);

  it("a re-dig whose only verified candidate was iced while it ran leaves the old pool and bench intact", async () => {
    const { data } = await db
      .from("gigs")
      .insert({ client_id: A, name: "Rooftop", brief: "Rooftop day party: deep and Afro house through golden hour.", brief_settings: { genres: ["Afro House"] } })
      .select("id")
      .single();
    const gigId = String((data as { id: string }).id);
    await runToEnd((await startResearch(db, A, gigId)).run.id);
    const before = await loadDigView(db, A, gigId);

    const redig = await startResearch(db, A, gigId);
    // An unkept pool track the research finds again, which the DJ ices while its verification is in flight.
    const [, iced] = await poolRows(db, A, gigId);
    const { id: _id, client_id: _client, gig_id: _gig, position: _position, locked: _locked, created_at: _created, updated_at: _updated, ...track } = iced;
    void [_id, _client, _gig, _position, _locked, _created, _updated];
    verify.during = () => db.from("track_reactions").insert({ client_id: A, gig_id: gigId, context: "dig", reaction: "ice", spotify_id: track.spotify_id, title: track.title, artist: track.artist });
    verify.only = track;
    await runToEnd(redig.run.id);

    expect(await getRun(db, A, redig.run.id)).toMatchObject({ status: "failed", error_code: "nothing_verified" });
    const after = await loadDigView(db, A, gigId);
    expect(after.pool.map((t) => t.id)).toEqual(before.pool.map((t) => t.id));
    expect(after.bench.map((t) => t.id).sort()).toEqual(before.bench.map((t) => t.id).sort());
  }, 30_000);
});
