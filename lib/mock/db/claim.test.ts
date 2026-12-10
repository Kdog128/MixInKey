import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { mockDb, resetMockDb } from "@/lib/mock/db/store";

const U1 = "aaaaaaaa-0000-4000-8000-000000000001";
const U2 = "aaaaaaaa-0000-4000-8000-000000000002";
const C = "33333333-3333-4333-8333-333333333333";
const D = "44444444-4444-4444-8444-444444444444";

const db = () => createMockSupabaseClient();
const claim = async (user: string, client: string, mode = "claim") => (await db().rpc("claim_client_data", { p_user_id: user, p_client_id: client, p_mode: mode })).data;
const preview = async (user: string, client: string) => (await db().rpc("account_claim_preview", { p_user_id: user, p_client_id: client })).data;

beforeEach(async () => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("MOCK_SEED", "none");
  resetMockDb();
  const client = db();
  await client.from("gigs").insert([
    { id: "c1000000-0000-4000-8000-000000000001", client_id: C, name: "C gig" },
    { id: "d1000000-0000-4000-8000-000000000001", client_id: D, name: "D gig" },
  ]);
  await client.from("setlists").insert({ id: "d2000000-0000-4000-8000-000000000001", client_id: D, name: "D set" });
  await client.from("setlist_tracks").insert([
    { setlist_id: "d2000000-0000-4000-8000-000000000001", spotify_id: "sp-d1", position: 1 },
    { setlist_id: "d2000000-0000-4000-8000-000000000001", spotify_id: "sp-d2", position: 2 },
  ]);
  await client.from("favorites").insert([
    { client_id: C, spotify_id: "sp-2", name: "Two" },
    { client_id: D, spotify_id: "sp-2", name: "Two (D)" },
    { client_id: D, spotify_id: "sp-3", name: "Three" },
  ]);
  await client.from("taste_profiles").insert([{ client_id: C, answers: { q1: "a" } }, { client_id: D, answers: { q1: "b" } }]);
  await client.from("share_tokens").insert({ token: "tok-d1-pool-0123456789abcdefgh", client_id: D, gig_id: "d1000000-0000-4000-8000-000000000001", scope: "pool" });
});

describe("mock claim_client_data (same rules as the migration)", () => {
  it("first claim links without moving; a repeat is 'already' with the recorded result", async () => {
    const first = await claim(U1, C);
    expect(first).toMatchObject({ status: "claimed", mode: "claim", canonical_client_id: C, moved: { gigs: 1, favorites: 1, taste_profiles: 1 } });
    expect(await claim(U1, C)).toEqual({ ...first, status: "already" });
    expect(await claim(U1, C, "merge")).toEqual({ ...first, status: "already" });
    expect(mockDb().tables.account_links).toHaveLength(1);
    expect(mockDb().tables.client_claims).toHaveLength(1);
  });

  it("another account gets 'taken' and writes nothing; its preview shows no counts", async () => {
    await claim(U1, C);
    expect(await claim(U2, C)).toEqual({ status: "taken" });
    expect(await claim(U2, C, "merge")).toEqual({ status: "taken" });
    expect(mockDb().tables.account_links.map((l) => l.user_id)).toEqual([U1]);
    expect(await preview(U2, C)).toEqual({ canonical_client_id: null, claim: { mine: false }, device: null, account: null });
  });

  it("a second device is asked to merge, then merges: rows re-keyed, the account's duplicates win, nothing deleted", async () => {
    await claim(U1, C);
    expect(await claim(U1, D)).toEqual({ status: "needs_merge", canonical_client_id: C });
    expect(mockDb().tables.client_claims).toHaveLength(1);
    expect(await preview(U1, D)).toMatchObject({ canonical_client_id: C, claim: null, device: { gigs: 1, favorites: 2, setlist_tracks: 2 }, account: { gigs: 1, favorites: 1 } });

    const merged = await claim(U1, D, "merge");
    expect(merged).toMatchObject({
      status: "merged",
      canonical_client_id: C,
      moved: { gigs: 1, setlists: 1, setlist_tracks: 2, favorites: 1, taste_profiles: 0, share_tokens: 1 },
      kept: { favorites: 1, taste_profiles: 1 },
    });
    const tables = mockDb().tables;
    expect(tables.gigs.filter((g) => g.client_id === C).map((g) => g.name).sort()).toEqual(["C gig", "D gig"]);
    expect(tables.favorites.find((f) => f.client_id === C && f.spotify_id === "sp-2")?.name).toBe("Two");
    expect(tables.favorites.find((f) => f.client_id === D)?.name).toBe("Two (D)");
    expect(tables.taste_profiles.find((t) => t.client_id === C)?.answers).toEqual({ q1: "a" });
    expect(tables.taste_profiles.some((t) => t.client_id === D)).toBe(true);
    expect((await db().rpc("shared_gig", { p_token: "tok-d1-pool-0123456789abcdefgh" })).data).toMatchObject({ gig: { name: "D gig" } });
    expect(await claim(U1, D, "merge")).toEqual({ ...merged, status: "already" });
    expect(await preview(U1, D)).toMatchObject({ claim: { mine: true, mode: "merge", canonical_client_id: C }, device: null });
  });

  it("a merge carries the phases 10–18 tables: the account's feed and residencies win, gigs follow to the account's copy", async () => {
    const client = db();
    await client.from("venues").insert([
      { id: "c3000000-0000-4000-8000-000000000001", client_id: C, name: "The Blue Light", seed_key: "the-blue-light", residency: true },
      { id: "d3000000-0000-4000-8000-000000000001", client_id: D, name: "The Blue Light", seed_key: "the-blue-light", residency: true },
      { id: "d3000000-0000-4000-8000-000000000002", client_id: D, name: "Warehouse 9" },
    ]);
    await client.from("gigs").update({ venue_id: "d3000000-0000-4000-8000-000000000001" }).eq("id", "d1000000-0000-4000-8000-000000000001");
    await client.from("gig_feeds").insert([
      { client_id: C, token: "feed-c-0123456789abcdefghij" },
      { client_id: D, token: "feed-d-0123456789abcdefghij" },
    ]);
    await client.from("gig_publications").insert({ gig_id: "d1000000-0000-4000-8000-000000000001", client_id: D, venue: "The Blue Light" });

    await claim(U1, C);
    const merged = await claim(U1, D, "merge");
    expect(merged).toMatchObject({
      moved: { gig_feeds: 0, gig_publications: 1, venues: 1 },
      kept: { gig_feeds: 1, venues: 1 },
    });
    const tables = mockDb().tables;
    expect(tables.gigs.find((g) => g.id === "d1000000-0000-4000-8000-000000000001")).toMatchObject({ client_id: C, venue_id: "c3000000-0000-4000-8000-000000000001" });
    expect(tables.venues.find((v) => v.id === "d3000000-0000-4000-8000-000000000002")?.client_id).toBe(C);
    expect(tables.venues.find((v) => v.id === "d3000000-0000-4000-8000-000000000001")?.client_id).toBe(D);
    expect(tables.gig_feeds.find((f) => f.client_id === C)?.token).toBe("feed-c-0123456789abcdefghij");
    expect(tables.gig_publications[0].client_id).toBe(C);
  });

  it("concurrent claims can't interleave: two accounts → one wins; one account's two devices → one canonical id", async () => {
    const [a, b] = await Promise.all([claim(U1, C), claim(U2, C)]);
    expect([a.status, b.status]).toEqual(["claimed", "taken"]);
    resetMockDb();
    const [first, second] = await Promise.all([claim(U2, C), claim(U2, D)]);
    expect(first.status).toBe("claimed");
    expect(second).toEqual({ status: "needs_merge", canonical_client_id: C });
    const merges = await Promise.all([claim(U2, D, "merge"), claim(U2, D, "merge")]);
    expect(merges.map((m) => m.status)).toEqual(["merged", "already"]);
    expect(merges[1].moved).toEqual(merges[0].moved);
  });

  it("refuses malformed input like the function (22023)", async () => {
    const bad = await db().rpc("claim_client_data", { p_user_id: U1, p_client_id: "nope" });
    expect(bad.error).toMatchObject({ code: "22023" });
    const mode = await db().rpc("claim_client_data", { p_user_id: U1, p_client_id: C, p_mode: "steal" });
    expect(mode.error).toMatchObject({ code: "22023" });
  });
});
