import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/recommendations/tracklists/route";
import { resetUsage } from "@/lib/recs/ai/usage";
import { findSetsWithSong, resetSetStore } from "@/lib/recs/set-store";

const post = (body: unknown) =>
  POST(new NextRequest("http://localhost/api/recommendations/tracklists", { method: "POST", body: JSON.stringify(body) }));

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
});
