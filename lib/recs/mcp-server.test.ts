import type { McpServer } from "@modelcontextprotocol/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseMusicalKeyString } from "@/lib/camelot";
import { registerRecsTools } from "@/lib/recs/mcp-server";
import { TRACK_1, TRACK_2 } from "@/lib/recs/mock/fixtures";
import { mockProviders } from "@/lib/recs/mock/providers";
import type { RecsProviders } from "@/lib/recs/providers";

type Handler = (args: Record<string, unknown>) => Promise<{ content: Array<{ text: string }>; isError?: boolean }>;

function serve(providers: RecsProviders): Map<string, Handler> {
  const handlers = new Map<string, Handler>();
  const server = { registerTool: (name: string, _config: unknown, handler: Handler) => handlers.set(name, handler) };
  registerRecsTools(server as unknown as McpServer, providers);
  return handlers;
}

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("recommend_next_tracks", () => {
  it("uses a cached BPM with a looked-up key when each source has only one", async () => {
    const providers: RecsProviders = {
      ...mockProviders,
      async cachedAnalysis(ids) {
        const found = await mockProviders.cachedAnalysis(ids);
        if (found.has(TRACK_2.id)) found.set(TRACK_2.id, { bpm: 126, camelot: null });
        return found;
      },
      lookupAnalysis: async (id) =>
        id === TRACK_2.id ? { bpm: null, camelot: parseMusicalKeyString("8A") } : mockProviders.lookupAnalysis(id),
    };
    const result = await serve(providers).get("recommend_next_tracks")!({ spotify_id: TRACK_2.id, paired_with_spotify_id: TRACK_1.id });
    expect(result.isError).toBeUndefined();
    const payload = JSON.parse(result.content[0].text);
    expect(payload.seed).toMatchObject({ spotify_id: TRACK_2.id, bpm: 126, camelot: "8A" });
    expect(payload.picks.length).toBeGreaterThan(0);
  });
});
