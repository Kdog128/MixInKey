import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renumber } from "@/lib/dig/bench";
import { poolRows, type Db } from "@/lib/dig/store";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";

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

async function gigWithPool(titles: string[]) {
  const { data } = await db.from("gigs").insert({ client_id: A, name: "Gig" }).select("id").single();
  const gigId = String((data as { id: string }).id);
  for (const [position, title] of titles.entries()) {
    const { error } = await db.from("gig_pool_tracks").insert({ client_id: A, gig_id: gigId, spotify_id: `sp-${title}`, title, artist: "Artist", position });
    if (error) throw new Error(error.message);
  }
  return gigId;
}

describe("renumber", () => {
  it("moves rows without undoing what changed since they were read", async () => {
    const gigId = await gigWithPool(["a", "b", "c"]);
    const snapshot = await poolRows(db, A, gigId);
    const [a, b, c] = snapshot;
    // Between the read and the write: the DJ locks b, and c is skipped out of the pool.
    await db.from("gig_pool_tracks").update({ locked: true }).eq("id", String(b.id));
    await db.from("gig_pool_tracks").delete().eq("id", String(c.id));

    await renumber(db, "gig_pool_tracks", A, [c, b, a]);

    const after = await poolRows(db, A, gigId);
    expect(after.map((row) => row.title)).toEqual(["b", "a"]);
    expect(after.find((row) => row.id === b.id)).toMatchObject({ locked: true, position: 1 });
    expect(after.find((row) => row.id === a.id)).toMatchObject({ position: 2 });
  });

  it("writes the extra fields it's given", async () => {
    const gigId = await gigWithPool(["a", "b"]);
    const [a, b] = await poolRows(db, A, gigId);
    await renumber(db, "gig_pool_tracks", A, [b, a], (_row, i) => ({ note: `#${i}` }));
    const after = await poolRows(db, A, gigId);
    expect(after.map((row) => [row.title, row.position, row.note])).toEqual([
      ["b", 0, "#0"],
      ["a", 1, "#1"],
    ]);
  });
});
