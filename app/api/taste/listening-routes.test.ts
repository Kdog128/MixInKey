import { NextRequest } from "next/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, POST } from "@/app/api/taste/listening/route";
import { POST as reset } from "@/app/api/taste/reset/route";
import { getTaste, saveTaste, type Db } from "@/lib/dig/store";
import { applyListening, emptyLearned, listeningSignals } from "@/lib/dig/taste";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { installMockMode } from "@/lib/mock/install";

const A = "11111111-1111-4111-8111-111111111111";
const db = createMockSupabaseClient() as unknown as Db;
const post = (body: unknown) =>
  POST(new NextRequest("http://localhost/api/taste/listening", { method: "POST", headers: { "x-client-id": A, "content-type": "application/json" }, body: JSON.stringify(body) }));
const remove = (source: string) => DELETE(new NextRequest(`http://localhost/api/taste/listening?source=${source}`, { method: "DELETE", headers: { "x-client-id": A } }));

beforeAll(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_LATENCY", "0");
  installMockMode();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

beforeEach(() => {
  vi.stubEnv("MOCK_SEED", "cache");
  vi.stubEnv("MOCK_DB_FILE", "");
  resetMockDb();
});

afterEach(() => resetMockDb());

describe("/api/taste/listening", () => {
  it("syncs a Last.fm user's top artists into the taste profile, replacing the last sync, and Remove drops only that source", async () => {
    const spotify = listeningSignals("spotify", { artists: [{ name: "Amani Sol", genres: ["afro house"] }], period: "medium_term" });
    await saveTaste(db, A, { learned: applyListening(emptyLearned(), "spotify", spotify) });

    const res = await post({ source: "lastfm", username: "djkyn", period: "6month" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.learned.listening.lastfm).toMatchObject({ label: "Last.fm · djkyn · last 6 months", username: "djkyn", period: "6month" });
    expect(body.learned.listening.lastfm.artists).toHaveLength(12);
    expect(Object.keys(body.learned.listening.lastfm.genres).length).toBeGreaterThan(0);
    expect(body.view.listening.map((l: { source: string }) => l.source)).toEqual(["spotify", "lastfm"]);
    expect(body.toast.title).toBe("Listening synced: 12 top artists");

    const week = await (await post({ source: "lastfm", username: "djkyn", period: "7day" })).json();
    expect(week.learned.listening.lastfm.period).toBe("7day");
    expect(week.learned.listening.lastfm.artists).not.toEqual(body.learned.listening.lastfm.artists);

    const removed = await (await remove("lastfm")).json();
    expect(removed.learned.listening).toEqual({ spotify });
    expect(removed.toast.description).toContain("Last.fm · djkyn");
    expect((await (await remove("lastfm")).json()).toast).toBeNull();
  });

  it("a sync and a removal of the other source at the same moment keep each other's change", async () => {
    const spotify = listeningSignals("spotify", { artists: [{ name: "Amani Sol", genres: ["afro house"] }], period: "medium_term" });
    await saveTaste(db, A, { learned: applyListening(emptyLearned(), "spotify", spotify) });
    // Spotify is removed (another tab) just before the Last.fm sync writes.
    const client = createMockSupabaseClient();
    const rpc = client.rpc.bind(client);
    let landed = false;
    vi.spyOn(client, "rpc").mockImplementation(((fn: string, args: object) => {
      if (fn === "update_taste_learned" && !landed) {
        landed = true;
        return remove("spotify").then(() => rpc(fn, args));
      }
      return rpc(fn, args);
    }) as typeof client.rpc);
    expect((await post({ source: "lastfm", username: "djkyn", period: "6month" })).status).toBe(200);
    expect(landed).toBe(true);
    expect(Object.keys((await getTaste(db, A)).learned.listening)).toEqual(["lastfm"]);
  });

  it("answers clear errors for an unknown user, no API key, bad input; Reset clears listening", async () => {
    const missing = await post({ source: "lastfm", username: "nobody-here", period: "overall" });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "There’s no Last.fm user called “nobody-here”.", code: "not_found" });

    vi.stubEnv("LASTFM_API_KEY", "");
    const noKey = await post({ source: "lastfm", username: "djkyn" });
    expect(noKey.status).toBe(503);
    expect((await noKey.json()).code).toBe("no_key");
    vi.stubEnv("LASTFM_API_KEY", "mock-lastfm-key");

    expect((await post({ source: "lastfm", username: "a b" })).status).toBe(400);
    expect((await post({ source: "deezer", username: "djkyn" })).status).toBe(400);
    expect((await remove("deezer")).status).toBe(400);
    expect((await getTaste(db, A)).learned).toEqual(emptyLearned());

    await post({ source: "lastfm", username: "djkyn" });
    const cleared = await (await reset(new NextRequest("http://localhost/api/taste/reset", { method: "POST", headers: { "x-client-id": A } }))).json();
    expect(cleared.learned.listening).toEqual({});
    expect(cleared.view.listening).toEqual([]);
  });
});
