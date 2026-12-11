import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/placeholders/route";
import { resetMockDb } from "@/lib/mock/db/store";

const get = (query = "") => GET(new NextRequest(`http://localhost/api/placeholders${query}`));

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_DB_FILE", "");
  resetMockDb();
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetMockDb();
});

describe("GET /api/placeholders", () => {
  it("answers tracks by default and artists for ?kind=artists", async () => {
    expect(Object.keys(await (await get()).json())).toEqual(["tracks"]);
    expect(Object.keys(await (await get("?kind=tracks")).json())).toEqual(["tracks"]);
    expect(Object.keys(await (await get("?kind=artists")).json())).toEqual(["artists"]);
  });

  it("answers 400 for an unknown kind (Zod)", async () => {
    const res = await get("?kind=everything");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/^kind: /);
  });
});
