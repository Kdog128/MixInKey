/**
 * Mock-mode streaming: a full research run to 50 fills the pool
 * progressively over about 20 s × MOCK_LATENCY (the worker paces pool
 * inserts; `MOCK_POOL_FILL_MS`). CI runs it at MOCK_LATENCY=0.1 (~2 s);
 * `DIG_TIMING_LATENCY=1 npx vitest run lib/dig/streaming.test.ts` checks the
 * real ~20 s.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { installMockMode } from "@/lib/mock/install";
import { POOL_SIZE } from "@/lib/dig/model";
import { MOCK_POOL_FILL_MS, startResearch, stepRun } from "@/lib/dig/research";
import { poolRows, type Db } from "@/lib/dig/store";

const A = "11111111-1111-4111-8111-111111111111";
const db = createMockSupabaseClient() as unknown as Db;
const factor = Number(process.env.DIG_TIMING_LATENCY ?? "0.1");

beforeAll(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_LATENCY", String(factor));
  vi.stubEnv("MOCK_SEED", "cache");
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubGlobal("fetch", () => Promise.reject(new Error("real network used in a test")));
  installMockMode();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  resetMockDb();
});

afterAll(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetMockDb();
});

describe("mock research streams in", () => {
  it(`fills the pool to ${POOL_SIZE} progressively in about ${(MOCK_POOL_FILL_MS * factor) / 1000} s (MOCK_LATENCY=${factor})`, async () => {
    const { data } = await db
      .from("gigs")
      .insert({ client_id: A, name: "Timing", brief: "Friday club night: vocal house and UK garage at peak.", brief_settings: { popularity: 60 } })
      .select("id")
      .single();
    const gigId = String((data as { id: string }).id);
    const { run } = await startResearch(db, A, gigId);

    const started = Date.now();
    const samples: { at: number; pool: number }[] = [];
    let finished = false;
    const sampler = (async () => {
      while (!finished) {
        samples.push({ at: Date.now() - started, pool: (await poolRows(db, A, gigId)).length });
        await new Promise((resolve) => setTimeout(resolve, Math.max(20, 250 * factor)));
      }
    })();
    for (let i = 0; i < 10 && (await stepRun(db, A, run.id, `w${i}`, { budgetMs: 60_000 })) !== "done"; i++);
    finished = true;
    await sampler;

    const full = samples.find((s) => s.pool >= POOL_SIZE)?.at ?? Date.now() - started;
    const firstTrack = samples.find((s) => s.pool > 0)?.at ?? 0;
    const partial = new Set(samples.filter((s) => s.pool > 0 && s.pool < POOL_SIZE).map((s) => s.pool));
    console.info(`[streaming] MOCK_LATENCY=${factor}: first track ${firstTrack} ms, 50 in the pool at ${full} ms, ${partial.size} partial states seen`);

    expect((await poolRows(db, A, gigId)).length).toBe(POOL_SIZE);
    const target = MOCK_POOL_FILL_MS * factor;
    expect(full).toBeGreaterThan(target * 0.8);
    expect(full).toBeLessThan(target * 2 + 2_000);
    expect(firstTrack).toBeLessThan(full * 0.4);
    expect(partial.size).toBeGreaterThanOrEqual(10);
  }, 120_000);
});
