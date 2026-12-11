import { NextRequest } from "next/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/taste/route";
import { POST as reset } from "@/app/api/taste/reset/route";
import { getTaste, saveTaste, type Db } from "@/lib/dig/store";
import { learnFromReaction, emptyLearned } from "@/lib/dig/taste";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { installMockMode } from "@/lib/mock/install";

const A = "11111111-1111-4111-8111-111111111111";
const db = createMockSupabaseClient() as unknown as Db;
const request = (method: string, path: string) => new NextRequest(`http://localhost${path}`, { method, headers: { "x-client-id": A } });

const sets = { set_count: 3, artists: { "dex carrow": 2 }, lines: ["Home keys 8A, 9A"], updated_at: "2026-12-09T12:00:00.000Z" };

beforeAll(() => {
  vi.stubEnv("MOCK_APIS", "1");
  installMockMode();
});

beforeEach(() => {
  vi.stubEnv("MOCK_SEED", "cache");
  vi.stubEnv("MOCK_DB_FILE", "");
  resetMockDb();
});

afterEach(() => resetMockDb());

describe("the taste profile's set feed through /api/taste", () => {
  it("shows what the played sets taught, and Reset clears it with the other learned signals", async () => {
    const learned = { ...learnFromReaction(emptyLearned(), { artist: "Amani Sol", title: "Umoya", genres: ["afro house"] }, "fire"), sets };
    await saveTaste(db, A, { learned });

    const shown = await (await GET(request("GET", "/api/taste"))).json();
    expect(shown.learned.sets).toEqual(sets);
    expect(shown.view.sets).toEqual({ set_count: 3, lines: sets.lines, artists: [{ name: "dex carrow", score: 2 }], updated_at: sets.updated_at });

    const cleared = await (await reset(request("POST", "/api/taste/reset"))).json();
    expect(cleared.learned).toEqual(emptyLearned());
    expect(cleared.view.sets).toBeNull();
    expect((await getTaste(db, A)).learned.sets).toBeNull();
    // A new reset generation: reactions from before no longer count when taken back.
    const { data } = await db.from("taste_profiles").select("learned_reset_at").eq("client_id", A).single();
    expect((data as { learned_reset_at: string | null }).learned_reset_at).toEqual(expect.any(String));
  });
});
