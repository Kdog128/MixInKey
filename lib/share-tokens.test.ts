import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { listGigs } from "@/lib/gigs/store";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { currentShareToken, liveShareToken, resolveShareToken, revokeShareTokens, type DbFail } from "@/lib/share-tokens";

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

  it("a rotation whose new token another rotation revokes mints again instead of failing", async () => {
    const [gig] = await listGigs(db, A);
    const owner = { gig_id: gig.id };
    await liveShareToken(db, A, owner, "collab", fail);

    // Right after this rotation's first insert lands, another rotation's revoke runs (before that one mints).
    let interrupted = false;
    const racing = {
      from: (table: string) => {
        const query = db.from(table);
        if (table !== "share_tokens") return query;
        return new Proxy(query, {
          get(target, prop, receiver) {
            if (prop !== "insert") return Reflect.get(target, prop, receiver);
            return (...args: Parameters<typeof target.insert>) =>
              target.insert(...args).then(async (result) => {
                if (!interrupted) {
                  interrupted = true;
                  await revokeShareTokens(db, A, owner, "collab", fail);
                }
                return result;
              });
          },
        });
      },
    } as unknown as SupabaseClient;

    const token = await liveShareToken(racing, A, owner, "collab", fail, { rotate: true });
    expect(interrupted).toBe(true);
    expect(await currentShareToken(db, A, owner, "collab", fail)).toBe(token);
  });
});
