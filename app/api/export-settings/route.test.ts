import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, PUT } from "@/app/api/export-settings/route";
import { DEFAULT_EXPORT_SETTINGS } from "@/lib/export/settings";
import { resetMockDb } from "@/lib/mock/db/store";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

const request = (clientId?: string, body?: unknown) =>
  new NextRequest("http://localhost/api/export-settings", {
    method: body === undefined ? "GET" : "PUT",
    headers: { ...(clientId && { "x-client-id": clientId }), "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_DB_FILE", "");
  resetMockDb();
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetMockDb();
});

describe("/api/export-settings (MOCK_APIS=1)", () => {
  it("answers the defaults until the visitor saves, then their settings, per visitor", async () => {
    expect(await (await GET(request(A))).json()).toEqual({ settings: DEFAULT_EXPORT_SETTINGS, saved: false });
    const mine = { libraryPath: "/Users/kyn/Music/Beatport", filenamePattern: "{artist} - {title}.aiff", djName: "DJ KYN" };
    const put = await PUT(request(A, mine));
    expect(put.status).toBe(200);
    expect(await (await GET(request(A))).json()).toEqual({ settings: mine, saved: true });
    expect((await (await GET(request(B))).json()).settings).toEqual(DEFAULT_EXPORT_SETTINGS);
    expect(await (await GET(request())).json()).toEqual({ settings: DEFAULT_EXPORT_SETTINGS, saved: false });
  });

  it("rejects a relative folder, a pattern without {title}, unknown keys and a missing client id", async () => {
    const ok = { libraryPath: "/Music", filenamePattern: "{title}.mp3", djName: "" };
    expect((await PUT(request(A, { ...ok, libraryPath: "~/Music" }))).status).toBe(400);
    expect((await PUT(request(A, { ...ok, filenamePattern: "{artist}.mp3" }))).status).toBe(400);
    expect((await PUT(request(A, { ...ok, pin: "1234" }))).status).toBe(400);
    expect((await PUT(request(undefined, ok))).status).toBe(400);
  });
});
