import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { listGigs } from "@/lib/gigs/store";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { currentShareToken, liveShareToken, resolveShareToken, type DbFail } from "@/lib/share-tokens";

const A = "11111111-1111-4111-8111-111111111111";
const db = createMockSupabaseClient();
const fail: DbFail = (error) => {
  throw new Error(error.message);
};

beforeEach(() => {
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("MOCK_SEED", "demo");
  resetMockDb();
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetMockDb();
});

describe("liveShareToken", () => {
  it("two rotations at once leave one live link, and both return it", async () => {
    const [gig] = await listGigs(db, A);
    const owner = { gig_id: gig.id };
    const old = await liveShareToken(db, A, owner, "collab", fail);

    // Each query on share_tokens runs a millisecond after the last, so the two rotations interleave like real requests.
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-12-09T21:30:00.000Z") });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const racing = {
      from: (table: string) => {
        if (table === "share_tokens") vi.setSystemTime(Date.now() + 1);
        return db.from(table);
      },
    } as unknown as SupabaseClient;

    const [first, second] = await Promise.all([
      liveShareToken(racing, A, owner, "collab", fail, { rotate: true }),
      liveShareToken(racing, A, owner, "collab", fail, { rotate: true }),
    ]);
    const { data } = await db.from("share_tokens").select("token").eq("gig_id", gig.id).eq("scope", "collab").is("revoked_at", null);
    expect((data as { token: string }[]).map((row) => row.token)).toEqual([first]);
    expect(second).toBe(first);
    expect(await resolveShareToken(db, old, ["collab"], fail)).toBeNull();
    expect(await currentShareToken(db, A, owner, "collab", fail)).toBe(first);
  });
});
