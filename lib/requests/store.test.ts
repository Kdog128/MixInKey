import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { publishNowPlaying } from "@/lib/requests/store";

const A = "11111111-1111-4111-8111-111111111111";
const SESSION = "a5000000-0000-4000-8000-0000000000c3";
const track = (position: number) => ({ spotify_id: `sp${position}`, name: `Track ${position}`, artist: "Two Step Theory", image: null, bpm: 130, camelot_label: "4A", duration_ms: 300_000 });
const nowPlaying = (position: number) => ({ position, show: true, track: track(position) });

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

async function settingsOf(db: Db) {
  const { data } = await db.from("perform_sessions").select("settings").eq("id", SESSION).single();
  return (data as { settings: Record<string, unknown> }).settings;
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

describe("publishNowPlaying", () => {
  it("doesn't undo the crowd screen's state that was written between its read and its write", async () => {
    const db = createMockSupabaseClient();
    await db.from("perform_sessions").insert({ id: SESSION, client_id: A, plan: [], settings: { crowd: { rev: 1 }, requests_now: nowPlaying(0) } });

    // Perform mode moves to the next track: the crowd screen publishes while the requests side's write is in flight.
    const publishCrowd = async () => {
      vi.advanceTimersByTime(5);
      const settings = { ...(await settingsOf(db)), crowd: { rev: 2 }, crowd_at: "2026-12-09T22:00:00.005Z" };
      await db.from("perform_sessions").update({ settings }).eq("id", SESSION).eq("client_id", A);
      vi.advanceTimersByTime(5);
    };
    await publishNowPlaying(racing(db, publishCrowd), A, SESSION, nowPlaying(1));

    expect(await settingsOf(db)).toEqual({ crowd: { rev: 2 }, crowd_at: "2026-12-09T22:00:00.005Z", requests_now: nowPlaying(1) });
  });

  it("writes straight through when nothing else touched the session, and only for the caller's session", async () => {
    const db = createMockSupabaseClient();
    await db.from("perform_sessions").insert({ id: SESSION, client_id: A, plan: [], settings: { visuals: "keep" } });
    await publishNowPlaying(db, A, SESSION, nowPlaying(3));
    expect(await settingsOf(db)).toEqual({ visuals: "keep", requests_now: nowPlaying(3) });
    await expect(publishNowPlaying(db, "22222222-2222-4222-8222-222222222222", SESSION, null)).rejects.toMatchObject({ code: "not_found" });
  });
});
