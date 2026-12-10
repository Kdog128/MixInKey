/**
 * Dig's paid searches: a run searches the web at most once, and the daily
 * caps hold when several runs start before any of them has spent.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { installMockMode } from "@/lib/mock/install";
import { startResearch, stepRun } from "@/lib/dig/research";
import { getRun, type Db } from "@/lib/dig/store";
import type { PerplexityAnswer, PerplexitySearch } from "@/lib/dig/perplexity";

/** Counts Perplexity calls; `answer` replaces the mock provider's answer when set. */
const perplexity = vi.hoisted(() => ({ calls: 0, answer: null as null | ((search: PerplexitySearch) => Promise<PerplexityAnswer>) }));
vi.mock("@/lib/dig/perplexity", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/dig/perplexity")>();
  return {
    ...real,
    searchPerplexity: (search: PerplexitySearch) => {
      perplexity.calls++;
      return perplexity.answer ? perplexity.answer(search) : real.searchPerplexity(search);
    },
  };
});

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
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
  vi.stubEnv("DIG_DAILY_CAP_PER_VISITOR", "");
  vi.stubEnv("DIG_DAILY_CAP_GLOBAL", "");
  for (const level of ["log", "warn", "info", "error"] as const) vi.spyOn(console, level).mockImplementation(() => {});
  perplexity.calls = 0;
  perplexity.answer = null;
  resetMockDb();
});

afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});

afterAll(() => vi.unstubAllEnvs());

async function gig(clientId: string, brief: string) {
  const { data, error } = await db.from("gigs").insert({ client_id: clientId, name: "Gig", brief, brief_settings: { genres: ["Afro House"] } }).select("id").single();
  if (error) throw new Error(error.message);
  return String((data as { id: string }).id);
}

async function runToEnd(clientId: string, runId: string, budgetMs = 60_000) {
  for (let i = 0; i < 20; i++) if ((await stepRun(db, clientId, runId, `worker-${i}`, { budgetMs })) === "done") return;
  throw new Error("run never finished");
}

describe("Dig spend", () => {
  it("searches once per run, even when the searches come back empty and the step runs out of time", async () => {
    perplexity.answer = async () => ({ data: { tracks: [], notes: "" }, citations: [], model: "sonar-pro", api: "chat", ms: 1 });
    const gigId = await gig(A, "A slow night nobody has written about before");
    const { run } = await startResearch(db, A, gigId);
    // A 1 ms budget: every step is "out of time" right after its first piece of work.
    await runToEnd(A, run.id, 1);
    expect(perplexity.calls).toBe(3);
    expect(await getRun(db, A, run.id)).toMatchObject({ status: "failed", searches: 3 });
  }, 30_000);

  it("holds the per-visitor cap when two digs start before either has spent", async () => {
    vi.stubEnv("DIG_DAILY_CAP_PER_VISITOR", "1");
    const first = await gig(A, "Rooftop day party: deep and Afro house through golden hour");
    const second = await gig(A, "Basement warehouse night: hard groove and techno until close");
    const one = await startResearch(db, A, first);
    const two = await startResearch(db, A, second);
    await runToEnd(A, one.run.id);
    await runToEnd(A, two.run.id);
    expect(perplexity.calls).toBe(3);
    const runs = [await getRun(db, A, one.run.id), await getRun(db, A, two.run.id)];
    expect(runs.filter((r) => Number(r.searches) > 0)).toHaveLength(1);
    expect(runs.find((r) => Number(r.searches) === 0)).toMatchObject({ status: "failed", error_code: "cap_visitor" });
  }, 30_000);

  it("holds the site-wide cap across visitors the same way", async () => {
    vi.stubEnv("DIG_DAILY_CAP_GLOBAL", "1");
    const mine = await startResearch(db, A, await gig(A, "Rooftop day party: deep and Afro house through golden hour"));
    const theirs = await startResearch(db, B, await gig(B, "Basement warehouse night: hard groove and techno until close"));
    await runToEnd(A, mine.run.id);
    await runToEnd(B, theirs.run.id);
    expect(perplexity.calls).toBe(3);
    expect(await getRun(db, B, theirs.run.id)).toMatchObject({ status: "failed", error_code: "cap_global", searches: 0 });
  }, 30_000);
});
