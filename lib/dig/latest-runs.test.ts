import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { latestRuns, type Db } from "@/lib/dig/store";

const A = "11111111-1111-4111-8111-111111111111";
const db = createMockSupabaseClient() as unknown as Db;

beforeEach(() => {
  vi.stubEnv("MOCK_SEED", "0");
  vi.stubEnv("MOCK_DB_FILE", "");
  resetMockDb();
});
afterEach(() => {
  vi.unstubAllEnvs();
  resetMockDb();
});

describe("latestRuns", () => {
  it("finds the gig's dig however many refills came after it", async () => {
    const { data } = await db.from("gigs").insert({ client_id: A, name: "Busy bench" }).select("id").single();
    const gigId = String((data as { id: string }).id);
    const at = (minute: number) => new Date(Date.UTC(2026, 11, 9, 20, minute)).toISOString();
    await db.from("research_runs").insert({ client_id: A, gig_id: gigId, kind: "dig", status: "succeeded", created_at: at(0) });
    // Every 🧊/👎 that drops the bench below its minimum can queue a refill.
    for (let i = 1; i <= 25; i++) await db.from("research_runs").insert({ client_id: A, gig_id: gigId, kind: "refill", status: "succeeded", created_at: at(i) });
    const { research, refill } = await latestRuns(db, A, gigId);
    expect(research).toMatchObject({ kind: "dig", created_at: at(0) });
    expect(refill).toMatchObject({ kind: "refill", created_at: at(25) });
  });
});
