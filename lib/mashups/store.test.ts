import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GigStoreError, listGigs } from "@/lib/gigs/store";
import type { IdeaTrack, SaveIdeaInput } from "@/lib/mashups/model";
import { deleteIdea, listIdeas, saveIdea } from "@/lib/mashups/store";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const db = createMockSupabaseClient();

beforeEach(() => {
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("MOCK_NOW", "2026-12-09T21:30:00.000Z");
  vi.stubEnv("MOCK_SEED", "demo");
  resetMockDb();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetMockDb();
});

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (err: unknown) => (err instanceof GigStoreError ? err.code : err)
  );

const track = (title: string, part: IdeaTrack["part"]): IdeaTrack => ({ spotify_id: `id-${title}`, title, artist: "Artist", bpm: 127, camelot: "8A", image: null, part });
const idea = (target: Pick<SaveIdeaInput, "gig_id" | "setlist_id">, vocal = "Night Bus Theory"): SaveIdeaInput => ({
  ...target,
  instrumental: track("Backroom Ritual", "instrumental_track"),
  vocal: track(vocal, "vocal_mix"),
  key_shift: -1,
  note: "",
});

/** A's demo gig with a linked set (Blue Light Friday → UKG Peak Hour) and a gig without one. */
async function demo() {
  await listGigs(db, A); // seeds the demo
  const gigs = await listGigs(db, A);
  const linked = gigs.find((g) => g.name === "Blue Light Friday")!;
  const other = gigs.find((g) => g.name === "Rooftop Day Party")!;
  const { data } = await db.from("setlists").select("id, name, gig_id").eq("client_id", A);
  const set = (data as Array<{ id: string; name: string; gig_id: string | null }>).find((s) => s.gig_id === linked.id)!;
  return { linked, other, set };
}

describe("mashup ideas", () => {
  it("saves to a gig or a set, and a gig lists both its own ideas and its set's, newest first, with names", async () => {
    const { linked, other, set } = await demo();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-09T21:30:00.000Z"));
    const toGig = await saveIdea(db, A, idea({ gig_id: linked.id }));
    expect(toGig).toMatchObject({ gig_id: linked.id, gig_name: "Blue Light Friday", setlist_id: null, key_shift: -1, vocal: { title: "Night Bus Theory", part: "vocal_mix" } });

    vi.setSystemTime(new Date("2026-12-09T21:31:00.000Z"));
    const toSet = await saveIdea(db, A, idea({ setlist_id: set.id }, "Concrete Bloom"));
    expect(toSet).toMatchObject({ setlist_name: set.name, gig_id: null });
    vi.setSystemTime(new Date("2026-12-09T21:32:00.000Z"));
    await saveIdea(db, A, idea({ gig_id: other.id }, "Warehouse Prayer"));

    expect((await listIdeas(db, A, { gigId: linked.id })).map((i) => i.vocal.title)).toEqual(["Concrete Bloom", "Night Bus Theory"]);
    expect((await listIdeas(db, A)).map((i) => i.vocal.title)).toEqual(["Warehouse Prayer", "Concrete Bloom", "Night Bus Theory"]);
  });

  it("only saves to the visitor's own gig and set, and only deletes its own ideas", async () => {
    const { linked, set } = await demo();
    expect(await code(saveIdea(db, B, idea({ gig_id: linked.id })))).toBe("not_found");
    expect(await code(saveIdea(db, B, idea({ setlist_id: set.id })))).toBe("not_found");
    const saved = await saveIdea(db, A, idea({ gig_id: linked.id }));
    expect(await listIdeas(db, B)).toEqual([]);
    expect(await code(deleteIdea(db, B, saved.id))).toBe("not_found");
    await deleteIdea(db, A, saved.id);
    expect(await listIdeas(db, A)).toEqual([]);
  });

  it("goes when its gig is deleted", async () => {
    const { other } = await demo();
    await saveIdea(db, A, idea({ gig_id: other.id }));
    await db.from("gigs").delete().eq("id", other.id);
    expect(await listIdeas(db, A)).toEqual([]);
  });

  it("reports needs_migration before the table exists", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const noIdeas = {
      from: (table: string) => {
        if (table !== "mashup_ideas") return db.from(table);
        const result = { data: null, error: { code: "42P01", message: 'relation "public.mashup_ideas" does not exist' } };
        const query: Record<string, unknown> = { then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve) };
        for (const method of ["select", "insert", "delete", "eq", "in", "order", "single"]) query[method] = () => query;
        return query;
      },
    } as unknown as SupabaseClient;
    expect(await code(listIdeas(noIdeas, A))).toBe("needs_migration");
    const { other } = await demo();
    expect(await code(saveIdea(noIdeas, A, idea({ gig_id: other.id })))).toBe("needs_migration");
  });
});
