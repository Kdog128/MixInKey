import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as readCrowd } from "@/app/api/perform/crowd/[token]/route";
import { PATCH as patchSession } from "@/app/api/perform/sessions/[id]/route";
import { PUT as publish } from "@/app/api/perform/sessions/[id]/crowd/route";
import { DELETE as revoke, POST as mint } from "@/app/api/perform/sessions/[id]/crowd-token/route";
import { POST as createSession } from "@/app/api/perform/sessions/route";
import { crowdState } from "@/lib/crowd/protocol";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { initialPerformState, perform } from "@/lib/perform/state";
import { DEFAULT_VISUALIZER } from "@/lib/visualizer/settings";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const SESSION = "a5000000-0000-4000-8000-0000000000c1";

function request(path: string, { clientId, method = "GET", body }: { clientId?: string; method?: string; body?: unknown } = {}) {
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers: { ...(clientId && { "x-client-id": clientId }), "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const tokenParams = (token: string) => ({ params: Promise.resolve({ token }) });

const row = { spotify_id: "sp1", position: 0, name: "Tension Wire", artist: "Two Step Theory", album: "", image: null, bpm: 130, original_bpm: 130, musical_key: null, camelot_label: "4A", duration_ms: 300_000 };
const STATE = crowdState(perform(initialPerformState([row]), { type: "next" }, { at: 1000, newId: () => "e" }).state, 2000, {
  rev: 1,
  showTrack: true,
  clock: { bpm: 130, origin: 1000 },
  visuals: { ...DEFAULT_VISUALIZER, deviceId: "secret-mic" },
});

const start = (clientId = A) =>
  createSession(request("/api/perform/sessions", { clientId, method: "POST", body: { id: SESSION, started_at: "2026-12-09T21:30:00.000Z", plan: [row] } }));

const mintToken = (clientId: string, body?: unknown) => mint(request(`/api/perform/sessions/${SESSION}/crowd-token`, { clientId, method: "POST", body }), params(SESSION));
const put = (clientId: string, state: unknown = STATE) => publish(request(`/api/perform/sessions/${SESSION}/crowd`, { clientId, method: "PUT", body: { state } }), params(SESSION));
const read = (token: string, screen?: string) => readCrowd(request(`/api/perform/crowd/${token}${screen ? `?screen=${screen}` : ""}`), tokenParams(token));

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("MOCK_NOW", "2026-12-09T21:30:00.000Z");
  resetMockDb();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetMockDb();
});

describe("crowd links for another device (MOCK_APIS=1)", () => {
  it("mints one read-only token per session for its owner, and nobody else", async () => {
    expect((await mintToken(A)).status).toBe(404); // no session on the server yet
    await start();
    const first = await mintToken(A);
    expect(first.status).toBe(200);
    const { token, path, realtime } = await first.json();
    expect(token).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(path).toBe(`/crowd/${token}`);
    expect(realtime).toBe(false); // mock mode never touches a real Supabase project
    expect((await (await mintToken(A)).json()).token).toBe(token);
    expect((await mintToken(B)).status).toBe(404);
    expect((await mintToken(A, { rotate: "yes" })).status).toBe(400);
  });

  it("serves the DJ's published state through the token, without ids or the input device", async () => {
    await start();
    const { token } = await (await mintToken(A)).json();
    const before = await read(token);
    expect(before.status).toBe(200);
    expect(before.headers.get("cache-control")).toBe("no-store");
    expect(await before.json()).toEqual({ state: null, age_ms: null, ended: false, realtime: false });

    expect((await put(A)).status).toBe(200);
    const body = await (await read(token)).json();
    expect(body.state).toEqual(STATE);
    expect(body.age_ms).toBeGreaterThanOrEqual(0);
    expect(body.age_ms).toBeLessThan(5000);
    const text = JSON.stringify(body);
    for (const secret of [A, SESSION, "secret-mic", "client_id"]) expect(text).not.toContain(secret);
  });

  it("only the owner publishes, and only crowd states", async () => {
    await start();
    expect((await put(B)).status).toBe(404);
    expect((await put(A, { rev: "x" })).status).toBe(400);
    expect((await put(A, null)).status).toBe(400);
  });

  it("counts the screens polling the link for the DJ", async () => {
    await start();
    const { token } = await (await mintToken(A)).json();
    expect(await (await put(A)).json()).toEqual({ screens: 0 });
    await read(token, "screen-one-1234");
    await read(token, "screen-two-1234");
    await read(token, "screen-one-1234");
    // A malformed screen id is a 400 (Zod), counted nowhere.
    const bad = await read(token, encodeURIComponent("bad screen!"));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toMatch(/^screen: /);
    expect((await read(token, "x".repeat(65))).status).toBe(400);
    expect(await (await put(A)).json()).toEqual({ screens: 2 });
  });

  it("rotating revokes the old link; stopping revokes them all; ended sets say so", async () => {
    await start();
    const { token: old } = await (await mintToken(A)).json();
    const { token: fresh } = await (await mintToken(A, { rotate: true })).json();
    expect(fresh).not.toBe(old);
    expect((await read(old)).status).toBe(404);
    expect((await read(fresh)).status).toBe(200);
    expect((await mintToken(A)).status).toBe(200);
    expect((await (await mintToken(A)).json()).token).toBe(fresh);

    await patchSession(request(`/api/perform/sessions/${SESSION}`, { clientId: A, method: "PATCH", body: { status: "ended" } }), params(SESSION));
    expect((await (await read(fresh)).json()).ended).toBe(true);

    expect((await revoke(request(`/api/perform/sessions/${SESSION}/crowd-token`, { clientId: B, method: "DELETE" }), params(SESSION))).status).toBe(404);
    expect((await read(fresh)).status).toBe(200);
    expect((await revoke(request(`/api/perform/sessions/${SESSION}/crowd-token`, { clientId: A, method: "DELETE" }), params(SESSION))).status).toBe(200);
    const gone = await read(fresh);
    expect(gone.status).toBe(404);
    expect((await gone.json()).error).toMatch(/expired or was turned off/);
  });

  it("a token of another scope, an expired one or a malformed one opens nothing", async () => {
    await start();
    const db = createMockSupabaseClient();
    await db.from("share_tokens").insert({ token: "pool-token-0123456789abcdef", client_id: A, session_id: SESSION, scope: "requests" });
    await db.from("share_tokens").insert({ token: "expired-token-0123456789ab", client_id: A, session_id: SESSION, scope: "crowd", expires_at: "2020-01-01T00:00:00.000Z" });
    expect((await read("pool-token-0123456789abcdef")).status).toBe(404);
    expect((await read("expired-token-0123456789ab")).status).toBe(404);
    expect((await read("short")).status).toBe(404);
    expect((await read("x".repeat(22) + "/../")).status).toBe(404);
  });

  it("answers 503 needs_migration when share tokens aren't in the database", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await start();
    const schema = await import("@/lib/mock/db/schema");
    const tables = schema.MOCK_TABLES as Record<string, unknown>;
    const saved = tables.share_tokens;
    delete tables.share_tokens;
    try {
      const res = await mintToken(A);
      expect(res.status).toBe(503);
      expect(await res.json()).toMatchObject({ code: "needs_migration", error: expect.stringMatching(/another device/) });
    } finally {
      tables.share_tokens = saved;
    }
  });
});
