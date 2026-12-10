import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renumber } from "@/lib/dig/bench";
import { benchRows, poolRows, type Db } from "@/lib/dig/store";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";

const A = "11111111-1111-4111-8111-111111111111";
const db = createMockSupabaseClient() as unknown as Db;
/** The same database before `20261210000000_dig_renumber.sql` is applied. */
const withoutRenumber = {
  from: db.from.bind(db),
  rpc: async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.dig_renumber in the schema cache" } }),
} as unknown as Db;

beforeEach(() => {
  vi.stubEnv("MOCK_SEED", "0");
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  resetMockDb();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetMockDb();
});

async function gigWith(table: "gig_pool_tracks" | "gig_bench_tracks", titles: string[]) {
  const { data } = await db.from("gigs").insert({ client_id: A, name: "Gig" }).select("id").single();
  const gigId = String((data as { id: string }).id);
  for (const [position, title] of titles.entries()) {
    const { error } = await db.from(table).insert({ client_id: A, gig_id: gigId, spotify_id: `sp-${title}`, title, artist: "Artist", position });
    if (error) throw new Error(error.message);
  }
  return gigId;
}

describe.each([
  ["in one statement", db],
  ["before the dig_renumber migration", withoutRenumber],
])("renumber %s", (_label, client) => {
  it("moves rows without undoing what changed since they were read", async () => {
    const gigId = await gigWith("gig_pool_tracks", ["a", "b", "c"]);
    const [a, b, c] = await poolRows(db, A, gigId);
    // Between the read and the write: the DJ locks b, and c is skipped out of the pool.
    await db.from("gig_pool_tracks").update({ locked: true }).eq("id", String(b.id));
    await db.from("gig_pool_tracks").delete().eq("id", String(c.id));

    await renumber(client, "gig_pool_tracks", A, [c, b, a]);

    const after = await poolRows(db, A, gigId);
    expect(after.map((row) => row.title)).toEqual(["b", "a"]);
    expect(after.find((row) => row.id === b.id)).toMatchObject({ locked: true, position: 1 });
    expect(after.find((row) => row.id === a.id)).toMatchObject({ position: 2 });
  });

  it("writes the bench's ranking with the positions", async () => {
    const gigId = await gigWith("gig_bench_tracks", ["a", "b"]);
    const [a, b] = await benchRows(db, A, gigId);
    await renumber(client, "gig_bench_tracks", A, [b, a], (row) => ({ rank_score: row.title === "b" ? 0.9 : 0.2, rank_reason: `ranked ${String(row.title)}` }));
    const after = await benchRows(db, A, gigId);
    expect(after.map((row) => [row.title, row.position, row.rank_score, row.rank_reason])).toEqual([
      ["b", 0, 0.9, "ranked b"],
      ["a", 1, 0.2, "ranked a"],
    ]);
  });
});

describe("renumber in one statement", () => {
  it("two overlapping reorders end as one of them, never with duplicate positions", async () => {
    const gigId = await gigWith("gig_pool_tracks", ["a", "b", "c"]);
    const [a, b, c] = await poolRows(db, A, gigId);
    // Both read a, b, c; one moves b first, the other moves a first.
    await Promise.all([renumber(db, "gig_pool_tracks", A, [b, a, c]), renumber(db, "gig_pool_tracks", A, [a, c, b])]);
    const after = (await poolRows(db, A, gigId)).map((row) => [row.title, row.position]);
    expect([after.map(([, position]) => position)]).toEqual([[0, 1, 2]]);
    expect([JSON.stringify(after)]).toSatisfy(([order]: string[]) =>
      [JSON.stringify([["b", 0], ["a", 1], ["c", 2]]), JSON.stringify([["a", 0], ["c", 1], ["b", 2]])].includes(order)
    );
  });
});
