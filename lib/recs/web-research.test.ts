import Anthropic from "@anthropic-ai/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetUsage } from "@/lib/recs/ai/usage";
import { resetScanCache } from "@/lib/recs/scan-cache";
import { findSetsWithSong, resetSetStore } from "@/lib/recs/set-store";
import {
  cachedBeatportReleases,
  researchBeatportCharts,
  researchBeatportReleases,
  researchDjSets,
  setsResearched,
} from "@/lib/recs/web-research";

const requests: Array<Record<string, unknown>> = [];
let reportInput: unknown = null;
/** Reports Claude sends before `reportInput`, one per reply (e.g. one that fails the schema). */
const firstReports: unknown[] = [];

/** A Claude that immediately calls `report` with `reportInput` (after any `firstReports`). */
const fakeClaude = new Anthropic({
  apiKey: "test",
  authToken: null,
  baseURL: "https://claude.test",
  maxRetries: 0,
  fetch: async (_url, init) => {
    requests.push(JSON.parse(String(init?.body)));
    return Response.json({
      id: `msg_${requests.length}`,
      type: "message",
      role: "assistant",
      model: "claude-opus-5-5",
      content: [{ type: "tool_use", id: `toolu_${requests.length}`, name: "report", input: firstReports.length ? firstReports.shift() : reportInput }],
      stop_reason: "tool_use",
      stop_sequence: null,
      usage: { input_tokens: 900, output_tokens: 300 },
    });
  },
});

vi.mock("@/lib/recs/ai/config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/recs/ai/config")>();
  return { ...actual, createClaudeClient: (config: { provider: string | null }) => (config.provider ? fakeClaude : null) };
});

const SEED = { title: "DON’T BELIEVE IT", artist: "John Summit, Absolutely" };
const set = {
  url: "https://www.1001tracklists.com/tracklist/abc",
  title: "Defected Ibiza 2026",
  dj: "Marta Spins",
  date: "2026-10-04",
  notability: 1,
  tracks: [
    { title: "Pressure Point", artist: "Oto Ferro" },
    { title: "DON'T BELIEVE IT", artist: "John Summit & Absolutely" },
    { title: "Static Bloom", artist: "Kilo Harbor" },
  ],
};

beforeEach(() => {
  requests.length = 0;
  firstReports.length = 0;
  resetUsage();
  resetScanCache();
  resetSetStore();
  vi.stubEnv("ANTHROPIC_API_KEY", "test");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("researchDjSets", () => {
  it("searches only tracklist sites, a few times, and stores what Claude read", async () => {
    reportInput = { sets: [set] };
    expect(await researchDjSets(SEED.title, SEED.artist)).toBe(1);

    const tools = requests[0].tools as Array<Record<string, unknown>>;
    expect(tools.find((t) => t.name === "web_search")).toMatchObject({
      type: "web_search_20260209",
      max_uses: 2,
      allowed_domains: ["1001tracklists.com", "mixesdb.com", "youtube.com", "soundcloud.com"],
    });
    expect(tools.find((t) => t.name === "web_fetch")).toMatchObject({ max_uses: 3 });
    expect(requests[0].output_config).toEqual({ effort: "low" });

    const stored = await findSetsWithSong(SEED.title, SEED.artist);
    expect(stored).toMatchObject([{ title: "Defected Ibiza 2026", origin: "research" }]);
  });

  it("caches the search, so the same song isn't researched twice", async () => {
    reportInput = { sets: [] };
    await researchDjSets(SEED.title, SEED.artist);
    await researchDjSets("Don't Believe It", "john summit");
    expect(requests).toHaveLength(1);
    expect(await setsResearched(SEED.title, SEED.artist)).toBe(true);
  });

  it("stops at the daily research cap", async () => {
    vi.stubEnv("RECS_RESEARCH_DAILY_CAP", "1");
    reportInput = { sets: [] };
    await researchDjSets("Song A", "Artist");
    expect(await researchDjSets("Song B", "Artist")).toBeNull();
    expect(requests).toHaveLength(1);
  });

  it("a report that fails the schema gets corrected in the same paid run", async () => {
    vi.stubEnv("RECS_RESEARCH_DAILY_CAP", "1");
    firstReports.push({ sets: [{ ...set, tracks: [] }] });
    reportInput = { sets: [set] };
    expect(await researchDjSets(SEED.title, SEED.artist)).toBe(1);
    // Claude saw the tool error and sent a valid report: two turns, one run against the cap.
    expect(requests).toHaveLength(2);
    expect(await findSetsWithSong(SEED.title, SEED.artist)).toMatchObject([{ title: "Defected Ibiza 2026" }]);
  });

  it("concurrent misses for the same song share one paid run", async () => {
    reportInput = { sets: [set] };
    const results = await Promise.all([researchDjSets(SEED.title, SEED.artist), researchDjSets("Don't Believe It", "john summit")]);
    expect(results).toEqual([1, 1]);
    expect(requests).toHaveLength(1);
  });

  it("stays off on Vercel until the shared usage counter exists", async () => {
    vi.stubEnv("VERCEL", "1");
    expect(await researchDjSets("Song A", "Artist")).toBeNull();
    expect(requests).toHaveLength(0);
  });

  it("does nothing without an AI provider or when switched off", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(await researchDjSets("Song A", "Artist")).toBeNull();
    vi.stubEnv("ANTHROPIC_API_KEY", "test");
    vi.stubEnv("RECS_RESEARCH_ENABLED", "0");
    expect(await researchDjSets("Song B", "Artist")).toBeNull();
    expect(requests).toHaveLength(0);
  });
});

describe("Beatport research", () => {
  const release = {
    url: "https://www.beatport.com/track/static-bloom/1",
    title: "Static Bloom",
    mix: "Extended Mix",
    artists: ["Kilo Harbor"],
    label: "Harbor Sound",
    bpm: 126,
    key: "E Minor",
    release_date: "2026-03-13",
  };

  it("finds charts on beatport.com only", async () => {
    reportInput = {
      release: null,
      charts: [{ url: "https://www.beatport.com/chart/x/1", name: "April Picks", curator: "Mara Vey", genre: "Tech House", date: "2026-04-28", tracks: [{ title: "A", artist: "B" }, { title: "C", artist: "D" }] }],
    };
    const found = await researchBeatportCharts(SEED.title, SEED.artist);
    expect(found?.charts[0].curator).toBe("Mara Vey");
    const search = (requests[0].tools as Array<Record<string, unknown>>).find((t) => t.name === "web_search");
    expect(search?.allowed_domains).toEqual(["beatport.com"]);
  });

  it("looks up missing releases in one run and caches hits and misses", async () => {
    reportInput = { releases: [{ ...release, query: { title: "Static Bloom", artist: "Kilo Harbor" } }] };
    const tracks = [
      { title: "Static Bloom", artist: "Kilo Harbor" },
      { title: "Nowhere Song", artist: "Nobody" },
    ];
    await researchBeatportReleases(tracks);
    await researchBeatportReleases(tracks);
    expect(requests).toHaveLength(1);

    const cached = await cachedBeatportReleases(tracks);
    expect([...cached.keys()]).toEqual(["static bloom::kilo harbor"]);
    expect(cached.get("static bloom::kilo harbor")).toMatchObject({ label: "Harbor Sound", mix: "Extended Mix" });
  });

  it("keeps each mix's release apart, so a remix never gets the original's", async () => {
    reportInput = { releases: [{ ...release, query: { title: "Static Bloom", artist: "Kilo Harbor" } }] };
    await researchBeatportReleases([{ title: "Static Bloom", artist: "Kilo Harbor" }]);

    const remix = { title: "Static Bloom (Duskline Remix)", artist: "Kilo Harbor" };
    expect((await cachedBeatportReleases([remix])).size).toBe(0);
    reportInput = { releases: [{ ...release, mix: "Duskline Remix", bpm: 124, query: remix }] };
    await researchBeatportReleases([remix]);
    expect(requests).toHaveLength(2);
    expect((await cachedBeatportReleases([remix])).get("static bloom::kilo harbor")).toMatchObject({ mix: "Duskline Remix", bpm: 124 });
    expect((await cachedBeatportReleases([{ title: "Static Bloom", artist: "Kilo Harbor" }])).get("static bloom::kilo harbor")).toMatchObject({
      mix: "Extended Mix",
    });
  });
});
