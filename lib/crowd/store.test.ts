import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { crowdState } from "@/lib/crowd/protocol";
import { publishCrowdState } from "@/lib/crowd/store";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { initialPerformState } from "@/lib/perform/state";
import { DEFAULT_VISUALIZER } from "@/lib/visualizer/settings";

const A = "11111111-1111-4111-8111-111111111111";
const SESSION = "a5000000-0000-4000-8000-0000000000c2";
const row = { spotify_id: "sp1", position: 0, name: "Tension Wire", artist: "Two Step Theory", album: "", image: null, bpm: 130, original_bpm: 130, musical_key: null, camelot_label: "4A", duration_ms: 300_000 };
const STATE = crowdState(initialPerformState([row]), 1000, { rev: 7, showTrack: true, clock: { bpm: 130, origin: 1000 }, visuals: DEFAULT_VISUALIZER });
const nowPlaying = (position: number) => ({ position, show: true, track: { ...row, position } });

type Db = ReturnType<typeof createMockSupabaseClient>;

/**
 * `db`, except that right after the first read of a perform session resolves,
 * `meanwhile` runs: another request writing the same row between this one's
 * read and its write.
 */
function racing(db: Db, meanwhile: () => Promise<void>): Db {
  let raced = false;
  const wrap = <T extends object>(builder: T): T =>
    new Proxy(builder, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);
        if (typeof value !== "function" || prop === "then") return typeof value === "function" ? value.bind(target) : value;
        if (prop === "maybeSingle")
          return (...args: unknown[]) =>
            Promise.resolve(value.apply(target, args)).then(async (result) => {
              if (!raced) {
                raced = true;
                await meanwhile();
              }
              return result;
            });
        return (...args: unknown[]) => {
          const out = value.apply(target, args);
          return out && typeof out === "object" ? wrap(out) : out;
        };
      },
    });
  return new Proxy(db, {
    get(target, prop, receiver) {
      if (prop !== "from") return Reflect.get(target, prop, receiver);
      return (table: string) => (table === "perform_sessions" ? wrap(target.from(table)) : target.from(table));
    },
  });
}

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-09T22:00:00.000Z") });
  resetMockDb();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  resetMockDb();
});

describe("publishCrowdState", () => {
  it("doesn't undo now playing that guest requests wrote between its read and its write", async () => {
    const db = createMockSupabaseClient();
    await db.from("perform_sessions").insert({ id: SESSION, client_id: A, plan: [row], settings: { requests_now: nowPlaying(0) } });

    // Perform mode moves to the next track: the requests side publishes now playing while the crowd publish is in flight.
    const publishNowPlaying = async () => {
      vi.advanceTimersByTime(5);
      const { data } = await db.from("perform_sessions").select("settings").eq("id", SESSION).single();
      const settings = { ...(data as { settings: Record<string, unknown> }).settings, requests_now: nowPlaying(1) };
      await db.from("perform_sessions").update({ settings }).eq("id", SESSION).eq("client_id", A);
      vi.advanceTimersByTime(5);
    };
    await publishCrowdState(racing(db, publishNowPlaying), A, SESSION, STATE);

    const { data } = await db.from("perform_sessions").select("settings").eq("id", SESSION).single();
    const settings = (data as { settings: Record<string, unknown> }).settings;
    expect(settings.requests_now).toEqual(nowPlaying(1));
    expect(settings.crowd).toEqual(STATE);
    expect(settings.crowd_at).toBe("2026-12-09T22:00:00.000Z");
  });

  it("writes straight through when nothing else touched the session", async () => {
    const db = createMockSupabaseClient();
    await db.from("perform_sessions").insert({ id: SESSION, client_id: A, plan: [row], settings: { visuals: "keep" } });
    await publishCrowdState(db, A, SESSION, STATE);
    const { data } = await db.from("perform_sessions").select("settings").eq("id", SESSION).single();
    expect((data as { settings: Record<string, unknown> }).settings).toMatchObject({ visuals: "keep", crowd: STATE });
  });
});
