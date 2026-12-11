import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteFeed,
  deletePublication,
  getFeed,
  getPublication,
  loadPublicFeed,
  saveFeed,
  savePublication,
} from "@/lib/gig-feed/store";
import { createGig, deleteGig, GigStoreError, listGigs } from "@/lib/gigs/store";
import { NextRequest } from "next/server";
import { serveGigFeed } from "@/lib/gig-feed/serve";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const ORIGIN = "https://mixinkey.test";
const NOW = new Date("2026-12-09T21:30:00.000Z");
const db = createMockSupabaseClient();

beforeEach(() => {
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("MOCK_NOW", NOW.toISOString());
  vi.stubEnv("MOCK_SEED", "demo");
  resetMockDb();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetMockDb();
});

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (err: unknown) => (err instanceof GigStoreError ? err.code : err)
  );
const tokenOf = (url: string) => url.split("/feeds/")[1].split("/")[0];
const gigId = async (clientId: string, name: string) => (await listGigs(db, clientId)).find((g) => g.name === name)!.id;
const publication = { venue: "The Blue Light", show_times: true, flyer_url: "https://example.com/flyer.jpg", tracklist_url: null };

describe("feed settings", () => {
  it("is off until turned on, then has a long random token in both URLs", async () => {
    expect(await getFeed(db, A, ORIGIN)).toEqual({ feed: null, published: [] });
    const feed = await saveFeed(db, A, { title: "DJ KYN" }, ORIGIN);
    const token = tokenOf(feed.json_url);
    expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(feed).toEqual({
      title: "DJ KYN",
      json_url: `${ORIGIN}/feeds/${token}/gigs.json`,
      ical_url: `${ORIGIN}/feeds/${token}/gigs.ics`,
      created_at: expect.any(String),
    });
    expect(JSON.stringify(feed)).not.toContain(A);
  });

  it("keeps the token when renamed, replaces it on request, and forgets it when turned off", async () => {
    const first = await saveFeed(db, A, { title: "DJ KYN" }, ORIGIN);
    const renamed = await saveFeed(db, A, { title: "KYN" }, ORIGIN);
    expect(renamed).toMatchObject({ title: "KYN", json_url: first.json_url });
    const replaced = await saveFeed(db, A, { title: "KYN", new_link: true }, ORIGIN);
    expect(replaced.json_url).not.toBe(first.json_url);
    expect(await loadPublicFeed(db, tokenOf(first.json_url), ORIGIN, NOW)).toBeNull();
    expect(await loadPublicFeed(db, tokenOf(replaced.json_url), ORIGIN, NOW)).not.toBeNull();

    await deleteFeed(db, A);
    expect((await getFeed(db, A, ORIGIN)).feed).toBeNull();
    expect(await loadPublicFeed(db, tokenOf(replaced.json_url), ORIGIN, NOW)).toBeNull();
  });

  it("a rename racing a new link from another tab doesn't bring the old link back", async () => {
    const first = await saveFeed(db, A, { title: "DJ KYN" }, ORIGIN);
    // This tab reads the feed, then another tab replaces the link before this rename writes.
    let raced: Awaited<ReturnType<typeof saveFeed>> | null = null;
    const racing = {
      from: (table: string) => {
        const query = db.from(table);
        if (table !== "gig_feeds" || raced) return query;
        return new Proxy(query, {
          get(target, prop, receiver) {
            const value = Reflect.get(target, prop, receiver);
            if (prop !== "maybeSingle") return value;
            return () =>
              (value as () => Promise<unknown>).call(target).then(async (result) => {
                raced = await saveFeed(db, A, { title: "DJ KYN", new_link: true }, ORIGIN);
                return result;
              });
          },
        });
      },
    } as unknown as SupabaseClient;
    const renamed = await saveFeed(racing, A, { title: "KYN" }, ORIGIN);
    expect(tokenOf(raced!.json_url)).not.toBe(tokenOf(first.json_url));
    expect(tokenOf(renamed.json_url)).toBe(tokenOf(raced!.json_url));
    expect((await getFeed(db, A, ORIGIN)).feed).toMatchObject({ title: "KYN", json_url: raced!.json_url });
  });

  it("gives each visitor their own feed", async () => {
    const a = await saveFeed(db, A, { title: "A" }, ORIGIN);
    const b = await saveFeed(db, B, { title: "B" }, ORIGIN);
    expect(a.json_url).not.toBe(b.json_url);
    expect((await getFeed(db, B, ORIGIN)).feed?.title).toBe("B");
  });
});

describe("publications", () => {
  it("publishes, updates and unpublishes only the visitor's own gigs", async () => {
    const id = await gigId(A, "Blue Light Friday");
    expect(await getPublication(db, A, id, ORIGIN)).toEqual({ publication: null, feed_on: false, shared_tracklist_url: null });

    expect(await savePublication(db, A, id, publication)).toEqual(publication);
    await savePublication(db, A, id, { ...publication, show_times: false });
    expect((await getPublication(db, A, id, ORIGIN)).publication?.show_times).toBe(false);
    expect((await getFeed(db, A, ORIGIN)).published).toEqual([{ gig_id: id, name: "Blue Light Friday", gig_date: "2026-12-11" }]);

    expect(await code(savePublication(db, B, id, publication))).toBe("not_found");
    expect(await code(getPublication(db, B, id, ORIGIN))).toBe("not_found");
    expect(await code(deletePublication(db, B, id))).toBe("not_found");

    await deletePublication(db, A, id);
    expect((await getPublication(db, A, id, ORIGIN)).publication).toBeNull();
  });

  it("deleting a gig takes it off the feed", async () => {
    const gig = await createGig(db, A, { name: "One-off", gig_date: "2027-01-15" });
    await savePublication(db, A, gig.id, publication);
    await deleteGig(db, A, gig.id);
    expect((await getFeed(db, A, ORIGIN)).published).toEqual([]);
  });
});

describe("loadPublicFeed", () => {
  it("serves only the owner's public gigs and only public fields", async () => {
    const feed = await saveFeed(db, A, { title: "DJ KYN" }, ORIGIN);
    await savePublication(db, A, await gigId(A, "Blue Light Friday"), publication);
    await savePublication(db, B, await gigId(B, "Rooftop Day Party"), publication);

    const result = (await loadPublicFeed(db, tokenOf(feed.json_url), ORIGIN, NOW))!;
    expect(result.upcoming.map((g) => g.title)).toEqual(["Blue Light Friday"]);
    expect(result.upcoming[0]).toMatchObject({
      date: "2026-12-11",
      starts_at: "2026-12-11T22:00:00-08:00",
      ends_at: "2026-12-12T02:00:00-08:00",
      venue: "The Blue Light",
      flyer_url: "https://example.com/flyer.jpg",
    });
    const json = JSON.stringify(result);
    // Client ids, the private venue notes and the brief never leave.
    for (const secret of [A, B, "XDJ-XZ", "Friday residency"]) {
      expect(json).not.toContain(secret);
    }
  });

  it("attaches the newest live tracklist share after the show, else the pasted link", async () => {
    const feed = await saveFeed(db, A, { title: "DJ KYN" }, ORIGIN);
    const past = await createGig(db, A, { name: "Question Mark Tavern", gig_date: "2026-12-03", timezone: "America/Los_Angeles" });
    await savePublication(db, A, past.id, { ...publication, tracklist_url: "https://example.com/pasted" });
    const token = tokenOf(feed.json_url);
    const tracklist = async () => (await loadPublicFeed(db, token, ORIGIN, NOW))!.past[0].tracklist_url;
    expect(await tracklist()).toBe("https://example.com/pasted");

    const share = (t: string, extra: Record<string, unknown> = {}) =>
      db.from("share_tokens").insert({ token: t, client_id: A, gig_id: past.id, scope: "tracklist", ...extra });
    await share("tok-revoked-0123456789abcdefg", { revoked_at: "2026-12-05T00:00:00Z", created_at: "2026-12-06T00:00:00Z" });
    await share("tok-expired-0123456789abcdefg", { expires_at: "2026-12-08T00:00:00Z", created_at: "2026-12-06T00:00:00Z" });
    await share("tok-pool-0123456789abcdefghij", { scope: "pool", created_at: "2026-12-07T00:00:00Z" });
    expect(await tracklist()).toBe("https://example.com/pasted");

    await share("tok-old-0123456789abcdefghijk", { created_at: "2026-12-04T00:00:00Z" });
    await share("tok-new-0123456789abcdefghijk", { created_at: "2026-12-05T00:00:00Z" });
    expect(await tracklist()).toBe(`${ORIGIN}/tracklist/tok-new-0123456789abcdefghijk`);
    expect((await getPublication(db, A, past.id, ORIGIN)).shared_tracklist_url).toBe(`${ORIGIN}/tracklist/tok-new-0123456789abcdefghijk`);
  });
});

describe("before the migration", () => {
  const missing = (tables: string[]) =>
    ({
      from: (table: string) => {
        if (!tables.includes(table)) return db.from(table);
        const result = { data: null, error: { code: "42P01", message: `relation "public.${table}" does not exist` } };
        const query: Record<string, unknown> = { then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve) };
        for (const method of ["select", "insert", "upsert", "update", "delete", "eq", "in", "is", "order", "single", "maybeSingle"]) {
          query[method] = () => query;
        }
        return query;
      },
    }) as unknown as SupabaseClient;

  it("reports needs_migration while gigs keep working", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const noFeed = missing(["gig_feeds", "gig_publications"]);
    expect(await code(getFeed(noFeed, A, ORIGIN))).toBe("needs_migration");
    expect(await code(loadPublicFeed(noFeed, "whatever-0123456789abcdef", ORIGIN))).toBe("needs_migration");
    expect(await code(getPublication(noFeed, A, await gigId(A, "Blue Light Friday"), ORIGIN))).toBe("needs_migration");
    // Every demo gig still lists (the cycle track's seed adds five past nights to the three here).
    expect((await listGigs(noFeed, A)).length).toBe(8);
  });
});

describe("serveGigFeed", () => {
  it("lets caches keep the feed for a minute, never stale, so a replaced or turned-off link is gone within a minute", async () => {
    vi.stubEnv("MOCK_APIS", "1");
    const feed = await saveFeed(db, A, { title: "DJ KYN" }, ORIGIN);
    const token = tokenOf(feed.json_url);
    const res = await serveGigFeed(new NextRequest(`${ORIGIN}/feeds/${token}/gigs.json`), token, "json");
    expect(res.status).toBe(200);
    const cache = res.headers.get("Cache-Control")!;
    expect(cache).not.toMatch(/stale-while-revalidate|stale-if-error/);
    for (const [, seconds] of cache.matchAll(/max-age=(\d+)/g)) expect(Number(seconds)).toBeLessThanOrEqual(60);

    await deleteFeed(db, A);
    const gone = await serveGigFeed(new NextRequest(`${ORIGIN}/feeds/${token}/gigs.json`), token, "json");
    expect(gone.status).toBe(404);
    expect(gone.headers.get("Cache-Control")).toBe("no-store");
  });
});
