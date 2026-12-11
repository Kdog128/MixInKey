import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE as deleteFeedRoute, GET as getFeedRoute, PUT as putFeedRoute } from "@/app/api/gig-feed/route";
import { GET as listGigsRoute } from "@/app/api/gigs/route";
import { DELETE as unpublishRoute, GET as getPublicationRoute, PUT as publishRoute } from "@/app/api/gigs/[id]/publication/route";
import { GET as icsRoute } from "@/app/feeds/[token]/gigs.ics/route";
import { GET as jsonRoute } from "@/app/feeds/[token]/gigs.json/route";
import { resetMockDb } from "@/lib/mock/db/store";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

function request(path: string, { clientId, method = "GET", body }: { clientId?: string; method?: string; body?: unknown } = {}) {
  return new NextRequest(`https://mixinkey.test${path}`, {
    method,
    headers: { ...(clientId && { "x-client-id": clientId }), "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
}

const params = <T extends string>(key: T, value: string) => ({ params: Promise.resolve({ [key]: value } as Record<T, string>) });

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

async function blueLightId(clientId: string) {
  const { gigs } = await (await listGigsRoute(request("/api/gigs", { clientId }))).json();
  return (gigs as { id: string; name: string }[]).find((g) => g.name === "Blue Light Friday")!.id;
}

async function turnOnFeed(clientId = A) {
  const res = await putFeedRoute(request("/api/gig-feed", { clientId, method: "PUT", body: { title: "DJ KYN" } }));
  expect(res.status).toBe(200);
  const { feed } = await res.json();
  return { feed, token: new URL(feed.json_url).pathname.split("/")[2] };
}

describe("/api/gig-feed", () => {
  it("needs a visitor, validates the name, and turns the feed on and off", async () => {
    expect((await getFeedRoute(request("/api/gig-feed"))).status).toBe(400);
    expect(await (await getFeedRoute(request("/api/gig-feed", { clientId: A }))).json()).toEqual({ feed: null, published: [] });
    const tooLong = await putFeedRoute(request("/api/gig-feed", { clientId: A, method: "PUT", body: { title: "x".repeat(101) } }));
    expect(tooLong.status).toBe(400);
    expect((await tooLong.json()).error).toMatch(/^title: Keep the name under 100 characters/);

    const { feed } = await turnOnFeed();
    expect(feed.json_url).toMatch(/^https:\/\/mixinkey\.test\/feeds\/[\w-]{32}\/gigs\.json$/);
    expect((await deleteFeedRoute(request("/api/gig-feed", { clientId: A, method: "DELETE" }))).status).toBe(200);
    expect((await (await getFeedRoute(request("/api/gig-feed", { clientId: A }))).json()).feed).toBeNull();
  });
});

describe("/api/gigs/[id]/publication", () => {
  it("publishes with validated links, only for the gig's owner", async () => {
    const id = await blueLightId(A);
    const put = (clientId: string, body: unknown) => publishRoute(request(`/api/gigs/${id}/publication`, { clientId, method: "PUT", body }), params("id", id));

    const bad = await put(A, { venue: "The Blue Light", show_times: true, flyer_url: "javascript:alert(1)", tracklist_url: null });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toMatch(/^flyer_url: Use a full https:\/\/ link/);
    expect((await put(B, { venue: null, show_times: true, flyer_url: null, tracklist_url: null })).status).toBe(404);

    const ok = await put(A, { venue: "  The Blue Light ", show_times: true, flyer_url: "https://example.com/f.jpg", tracklist_url: null });
    expect(await ok.json()).toEqual({
      publication: { venue: "The Blue Light", show_times: true, flyer_url: "https://example.com/f.jpg", tracklist_url: null },
    });
    const read = await getPublicationRoute(request(`/api/gigs/${id}/publication`, { clientId: A }), params("id", id));
    expect(await read.json()).toMatchObject({ feed_on: false, shared_tracklist_url: null, publication: { venue: "The Blue Light" } });

    expect((await unpublishRoute(request(`/api/gigs/${id}/publication`, { clientId: A, method: "DELETE" }), params("id", id))).status).toBe(200);
    expect((await getPublicationRoute(request("/api/gigs/nope/publication", { clientId: A }), params("id", "nope"))).status).toBe(404);
  });
});

describe("/feeds/[token]/gigs.{json,ics}", () => {
  it("serves the public gigs as JSON (CORS open, cached) and as a calendar, with no visitor header", async () => {
    const { token } = await turnOnFeed();
    const id = await blueLightId(A);
    await publishRoute(
      request(`/api/gigs/${id}/publication`, { clientId: A, method: "PUT", body: { venue: "The Blue Light", show_times: true, flyer_url: null, tracklist_url: null } }),
      params("id", id)
    );

    const json = await jsonRoute(request(`/feeds/${token}/gigs.json`), params("token", token));
    expect(json.status).toBe(200);
    expect(json.headers.get("access-control-allow-origin")).toBe("*");
    expect(json.headers.get("cache-control")).toBe("public, max-age=60, s-maxage=60");
    const feed = await json.json();
    expect(feed).toMatchObject({ version: 1, title: "DJ KYN", past: [], ical_url: `https://mixinkey.test/feeds/${token}/gigs.ics` });
    expect(feed.upcoming.map((g: { title: string; venue: string }) => [g.title, g.venue])).toEqual([["Blue Light Friday", "The Blue Light"]]);

    const ics = await icsRoute(request(`/feeds/${token}/gigs.ics`), params("token", token));
    expect(ics.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    const body = await ics.text();
    expect(body).toMatch(/^BEGIN:VCALENDAR\r\n/);
    expect(body).toContain("SUMMARY:Blue Light Friday\r\n");
    expect(body).toContain("DTSTART:20261212T060000Z\r\n");
  });

  it("is a 404 for an unknown or replaced token", async () => {
    const { token } = await turnOnFeed();
    await putFeedRoute(request("/api/gig-feed", { clientId: A, method: "PUT", body: { title: "DJ KYN", new_link: true } }));
    const res = await jsonRoute(request(`/feeds/${token}/gigs.json`), params("token", token));
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect((await res.json()).error).toMatch(/replaced or turned off/);
  });
});
