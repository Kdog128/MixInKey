import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startResearch } from "@/lib/dig/research";
import { getRun, type Db } from "@/lib/dig/store";
import { loadGraveyard, setTrackMark } from "@/lib/graveyard/store";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { installMockMode } from "@/lib/mock/install";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const db = createMockSupabaseClient() as unknown as Db;
const finally_ = { spotify_id: "sp-finally", title: "Finally", artist: "Kings of Tomorrow", bpm: 124, camelot: "8A" };
const drop = { spotify_id: "sp-drop", title: "Drop", artist: "Big Room Bro" };

beforeAll(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubGlobal("fetch", () => Promise.reject(new Error("real network used in a test")));
  installMockMode();
});
beforeEach(() => {
  vi.stubEnv("MOCK_LATENCY", "0");
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("PERPLEXITY_API_KEY", "mock-perplexity-key");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  resetMockDb();
});
afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});
afterAll(() => vi.unstubAllEnvs());

describe("never-play / always-play marks", () => {
  it("one mark per track: setting one list replaces the other, null clears; per visitor", async () => {
    await setTrackMark(db, A, { track: finally_, list: "never", context: "pool" });
    let lists = await setTrackMark(db, A, { track: finally_, list: "always", context: "review" });
    expect(lists.never).toEqual([]);
    expect(lists.always).toMatchObject([{ spotify_id: "sp-finally", title: "Finally", context: "review", track: { bpm: 124, camelot: "8A" } }]);
    expect(await loadGraveyard(db, B)).toEqual({ never: [], always: [] });
    lists = await setTrackMark(db, A, { track: finally_, list: null, context: "graveyard" });
    expect(lists).toEqual({ never: [], always: [] });
    const { data } = await db.from("track_reactions").select("id").eq("client_id", A).in("reaction", ["never", "always"]);
    expect(data).toEqual([]);
  });

  it("a failed save keeps the old mark (the new one is written before the old one goes)", async () => {
    await setTrackMark(db, A, { track: finally_, list: "never", context: "pool" });
    const failingInsert = {
      from: (table: string) => {
        const query = db.from(table);
        return new Proxy(query, {
          get: (target, key) =>
            key === "insert"
              ? () => Promise.resolve({ data: null, error: { code: "XX000", message: "disk full", details: null, hint: null } })
              : Reflect.get(target, key, target),
        });
      },
    } as unknown as Db;
    await expect(setTrackMark(failingInsert, A, { track: finally_, list: "always", context: "pool" })).rejects.toThrow();
    expect((await loadGraveyard(db, A)).never.map((m) => m.title)).toEqual(["Finally"]);
  });

  it("the next research run's prompt and don't-suggest lists carry them", async () => {
    await setTrackMark(db, A, { track: drop, list: "never", context: "pool" });
    await setTrackMark(db, A, { track: finally_, list: "always", context: "pool" });
    const { data } = await db.from("gigs").insert({ client_id: A, name: "Rooftop", brief: "Rooftop day party: deep and Afro house, UK garage to finish." }).select("id").single();
    const { run } = await startResearch(db, A, String((data as { id: string }).id));
    const input = (await getRun(db, A, run.id)).input as { taste: string[]; avoid: string[]; avoid_ids: string[]; graveyard: { never: unknown[]; always: unknown[] } };
    expect(input.taste).toEqual(expect.arrayContaining([expect.stringMatching(/^Always-play staples .*Kings of Tomorrow — Finally/), expect.stringMatching(/^Never play again .*Big Room Bro — Drop/)]));
    expect(input.avoid).toContain("Big Room Bro — Drop");
    expect(input.avoid_ids).toContain("sp-drop");
    expect(input.graveyard.always).toHaveLength(1);
  });
});
