import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/mcp/route";
import { resetUsage } from "@/lib/recs/ai/usage";
import { TRACK_1, TRACK_2 } from "@/lib/recs/mock/fixtures";

let token = "";
let nextId = 1;

async function rpc(method: string, params: Record<string, unknown> = {}, bearer: string | null = token) {
  const res = await POST(
    new Request("http://localhost/api/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
    })
  );
  const text = await res.text();
  const data = text.startsWith("{") ? JSON.parse(text) : JSON.parse(text.match(/^data: (.*)$/m)?.[1] ?? "{}");
  return { status: res.status, data };
}

const callTool = async (name: string, args: Record<string, unknown>) => {
  const { data } = await rpc("tools/call", { name, arguments: args });
  return { result: data.result, payload: JSON.parse(data.result?.content?.[0]?.text ?? "null") };
};

beforeEach(() => {
  token = `test-token-${Math.random()}`;
  resetUsage();
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MCP_TOKEN", token);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("MCP server at /api/mcp", () => {
  it("refuses requests without the token", async () => {
    expect((await rpc("tools/list", {}, null)).status).toBe(401);
    expect((await rpc("tools/list", {}, "wrong")).status).toBe(401);
  });

  it("refuses the token with anything after it, which would skip the rate limits", async () => {
    vi.stubEnv("MCP_RATE_PER_MINUTE", "1");
    expect((await rpc("tools/list", {}, `${token} extra`)).status).toBe(401);
    expect((await rpc("tools/list", {}, `${token} extra`)).status).toBe(401);
    expect((await rpc("tools/list")).status).toBe(200);
    expect((await rpc("tools/list")).status).toBe(429);
  });

  it("is off when MCP_TOKEN isn't set", async () => {
    vi.stubEnv("MCP_TOKEN", "");
    expect((await rpc("tools/list")).status).toBe(503);
  });

  it("lists the read-only tools", async () => {
    const { status, data } = await rpc("tools/list");
    expect(status).toBe(200);
    const tools = data.result.tools as Array<{ name: string; annotations?: { readOnlyHint?: boolean } }>;
    expect(tools.map((t) => t.name).sort()).toEqual(
      [
        "beatport_charts",
        "cache_pool",
        "check_compatibility",
        "dj_sets",
        "get_bpm_key",
        "lastfm_similar",
        "playlist_cooccurrence",
        "recommend_next_tracks",
        "search_tracks",
      ].sort()
    );
    expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true);
  });

  it("finds 3 tracks that mix out of DON'T BELIEVE IT, by title and artist", async () => {
    const { payload } = await callTool("recommend_next_tracks", {
      title: "DON'T BELIEVE IT",
      artist: "John Summit",
      paired_with_spotify_id: TRACK_1.id,
    });
    expect(payload.seed).toMatchObject({ spotify_id: TRACK_2.id, camelot: "8A", bpm: 126 });
    expect(payload.picks).toHaveLength(3);
    for (const pick of payload.picks) {
      expect(pick.reason).toBeTruthy();
      expect(pick.source).toBeTruthy();
      expect(pick.spotify_url).toMatch(/^https:\/\/open\.spotify\.com\/track\//);
    }
    expect(JSON.stringify(payload.picks)).not.toMatch(/Radiohead|Armada|Witch Doctor/);
  });

  it("checks compatibility with the same rules as the app", async () => {
    const { payload } = await callTool("check_compatibility", {
      from: { camelot: "8A", bpm: 126 },
      candidates: [
        { camelot: "9A", bpm: 126 },
        { camelot: "3B", bpm: 126 },
      ],
    });
    expect(payload.results.map((r: { compatible: boolean }) => r.compatible)).toEqual([true, false]);
  });

  it("refuses a token sent with extra fields, so the limits and the auth check see the same token", async () => {
    vi.stubEnv("MCP_RATE_PER_MINUTE", "1");
    expect((await rpc("tools/list")).status).toBe(200);
    expect((await rpc("tools/list", {}, `${token} extra`)).status).toBe(401);
    expect((await rpc("tools/list")).status).toBe(429);
  });

  it("rate-limits each token per minute", async () => {
    vi.stubEnv("MCP_RATE_PER_MINUTE", "2");
    await rpc("tools/list");
    await rpc("tools/list");
    const limited = await rpc("tools/list");
    expect(limited.status).toBe(429);
  });
});
