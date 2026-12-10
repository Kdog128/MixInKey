import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/recommendations/tracklists/route";
import { resetUsage } from "@/lib/recs/ai/usage";
import { findSetsWithSong, resetSetStore, saveSets } from "@/lib/recs/set-store";

const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(new NextRequest("http://localhost/api/recommendations/tracklists", { method: "POST", body: JSON.stringify(body), headers }));

/** A visitor id per call, like a script rotating `x-client-id`. */
const visitor = (n: number) => ({ "x-client-id": `00000000-0000-4000-8000-${String(n).padStart(12, "0")}` });

const TEXT = [
  "Tracklist:",
  "01. Oto Ferro - Pressure Point",
  "02. John Summit & Absolutely - DON'T BELIEVE IT",
  "03. Kilo Harbor - Static Bloom",
  "04. ID - ID",
  "05. Mara Vey - Fever Logic",
  "06. Duskline - Hold The Floor",
].join("\n");

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  resetSetStore();
  resetUsage();
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("POST /api/recommendations/tracklists", () => {
  it("stores pasted text as a set that feeds Played in sets", async () => {
    const res = await post({ text: TEXT });
    expect(res.status).toBe(200);
    expect((await res.json()).message).toBe("Added 5 tracks from “Pasted tracklist”.");
    expect(await findSetsWithSong("DON’T BELIEVE IT", "John Summit")).toMatchObject([{ origin: "pasted", notability: 0.5 }]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reads a SoundCloud set description from the page", async () => {
    const description = JSON.stringify(TEXT);
    fetchMock.mockResolvedValue(new Response(`<meta property="og:title" content="Ibiza closing set">"description":${description}`));
    const data = await (await post({ url: "https://soundcloud.com/dj/ibiza-closing" })).json();
    expect(data.set).toMatchObject({ title: "Ibiza closing set", tracks: 5, url: "https://soundcloud.com/dj/ibiza-closing" });
  });

  it("follows redirects only on allowed hosts", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } }));
    expect((await post({ url: "https://youtu.be/abc" })).status).toBe(422);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("refuses other hosts and asks for the text instead", async () => {
    const res = await post({ url: "https://example.com/my-set" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/paste the tracklist text/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("explains a blocked page", async () => {
    fetchMock.mockResolvedValue(new Response("Forbidden", { status: 403 }));
    const res = await post({ url: "https://www.1001tracklists.com/tracklist/abc" });
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/may need a login or block apps/);
  });

  it("needs at least five tracks", async () => {
    const res = await post({ text: "A - One\nB - Two" });
    expect(res.status).toBe(422);
  });

  it("keeps ID rows in place but doesn't count them as tracks", async () => {
    const res = await post({ text: "A - One\nID - ID\nID - ID\nB - Two\nID - ID\nC - Three\nD - Four" });
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/^Found 4 tracks/);
  });

  it("never stores pasted text under a link the caller supplies", async () => {
    const url = "https://www.1001tracklists.com/tracklist/abc";
    const real = [
      { title: "Pressure Point", artist: "Oto Ferro" },
      { title: "Night Ferry", artist: "Duskline" },
    ];
    await saveSets([{ url, title: "Defected Ibiza 2026", dj: "Marta Spins", date: null, notability: 1, origin: "pasted", tracks: real }]);

    const data = await (await post({ url, text: TEXT, title: "Not the real set" })).json();
    expect(data.set.url).toMatch(/^pasted:[0-9a-f]{16}$/);
    expect(await findSetsWithSong("Night Ferry", "Duskline")).toMatchObject([{ url, title: "Defected Ibiza 2026", tracks: real }]);
    // No caller-chosen link ends up on other visitors' cards.
    expect((await findSetsWithSong("DON'T BELIEVE IT", "John Summit")).map((s) => s.url)).toEqual([data.set.url]);
  });

  it("caps pastes per IP and site-wide, however many visitor ids a client makes up", async () => {
    vi.stubEnv("RECS_PASTE_DAILY_CAP", "3");
    const ip = (n: number) => ({ ...visitor(n), "x-forwarded-for": `203.0.113.${n}` });
    for (let n = 1; n <= 3; n++) expect((await post({ text: TEXT }, ip(n))).status).toBe(200);
    expect((await post({ text: TEXT }, ip(4))).status).toBe(429);

    resetUsage();
    vi.stubEnv("RECS_PASTE_DAILY_CAP", "");
    const sameIp = (n: number) => ({ ...visitor(n), "x-forwarded-for": "198.51.100.7" });
    const statuses: number[] = [];
    for (let n = 1; n <= 41; n++) statuses.push((await post({ text: TEXT }, sameIp(n))).status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(40);
    expect(statuses.at(-1)).toBe(429);
  });

  it("doesn't spend a cap on input it refuses", async () => {
    vi.stubEnv("RECS_PASTE_DAILY_CAP", "1");
    expect((await post({ text: "A - One\nB - Two" })).status).toBe(422);
    expect((await post({ url: "https://example.com/my-set" })).status).toBe(400);
    expect((await post({ text: TEXT })).status).toBe(200);
  });
});
