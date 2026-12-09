import { beforeEach, describe, expect, it } from "vitest";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { currentShareToken, liveShareToken, resolveShareToken, revokeShareTokens, type DbFail } from "@/lib/share-tokens";

const fail: DbFail = (error) => {
  throw new Error(error.message);
};

describe("share tokens", () => {
  beforeEach(() => resetMockDb());

  it("a visitor-wide backup token: minted once, rotated, revoked, resolved only for its scope", async () => {
    const db = createMockSupabaseClient();
    const first = await liveShareToken(db, "visitor-a", "visitor", "backup", fail);
    expect(await liveShareToken(db, "visitor-a", "visitor", "backup", fail)).toBe(first);
    expect(await resolveShareToken(db, first, ["backup"], fail)).toEqual({ client_id: "visitor-a", scope: "backup", session_id: null, gig_id: null });
    expect(await resolveShareToken(db, first, ["pool", "tracklist"], fail)).toBeNull();

    const second = await liveShareToken(db, "visitor-a", "visitor", "backup", fail, { rotate: true });
    expect(second).not.toBe(first);
    expect(await resolveShareToken(db, first, ["backup"], fail)).toBeNull();
    expect(await currentShareToken(db, "visitor-b", "visitor", "backup", fail)).toBeNull();

    await revokeShareTokens(db, "visitor-a", "visitor", "backup", fail);
    expect(await currentShareToken(db, "visitor-a", "visitor", "backup", fail)).toBeNull();
    expect(await resolveShareToken(db, second, ["backup"], fail)).toBeNull();
  });

  it("gig tokens stay per gig and per scope", async () => {
    const db = createMockSupabaseClient();
    const gig = async (name: string) => ((await db.from("gigs").insert({ client_id: "visitor-a", name }).select("id").single()).data as { id: string }).id;
    const [gig1, gig2] = [await gig("One"), await gig("Two")];
    const pool = await liveShareToken(db, "visitor-a", { gig_id: gig1 }, "pool", fail);
    const tracklist = await liveShareToken(db, "visitor-a", { gig_id: gig1 }, "tracklist", fail);
    const other = await liveShareToken(db, "visitor-a", { gig_id: gig2 }, "pool", fail);
    expect(new Set([pool, tracklist, other]).size).toBe(3);
    await revokeShareTokens(db, "visitor-a", { gig_id: gig1 }, "pool", fail);
    expect(await currentShareToken(db, "visitor-a", { gig_id: gig1 }, "pool", fail)).toBeNull();
    expect(await currentShareToken(db, "visitor-a", { gig_id: gig1 }, "tracklist", fail)).toBe(tracklist);
    expect(await currentShareToken(db, "visitor-a", { gig_id: gig2 }, "pool", fail)).toBe(other);
  });
});
