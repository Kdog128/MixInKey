import { NextRequest } from "next/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as start } from "@/app/api/auth/spotify/route";
import { GET as callback } from "@/app/api/auth/callback/spotify/route";
import { GET as status, DELETE as disconnect } from "@/app/api/me/spotify/route";
import { POST as playlist } from "@/app/api/me/spotify/playlist/route";
import { GET as seeds } from "@/app/api/me/spotify/seeds/route";
import { GET as consent } from "@/app/api/mock/spotify/authorize/route";
import { GET as recentlyPlayed } from "@/app/api/spotify/recently-played/route";
import { POST as syncListening } from "@/app/api/taste/listening/route";
import { MOCK_TRACKS } from "@/lib/mock/catalog";
import { installMockMode } from "@/lib/mock/install";
import { seal, unseal } from "@/lib/sealed-cookie";
import { getUserAccessToken, type SpotifySession } from "@/lib/spotify-session";

/** A browser's cookie jar for `next/headers` (route handlers read and write it). */
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string, options?: { maxAge?: number }) => (value && options?.maxAge !== 0 ? jar.set(name, value) : jar.delete(name)),
    delete: (name: string) => jar.delete(name),
  }),
}));

const ORIGIN = "http://127.0.0.1:3300";
const SECRET = "mock-mode-only-spotify-token-secret";
/** Requests carry the Host header a browser sends (Next's nextUrl would say localhost). */
const req = (url: string, init: RequestInit = {}) => new NextRequest(url.startsWith("http") ? url : `${ORIGIN}${url}`, { ...init, headers: { host: "127.0.0.1:3300", ...init.headers } } as never);

/** The whole sign-in: start → the mock consent page's Agree link → callback. `raw`: `returnTo` goes into the query as typed. */
async function connect(returnTo = "/settings", { raw = false } = {}) {
  const authorize = (await start(req(`/api/auth/spotify?return_to=${raw ? returnTo : encodeURIComponent(returnTo)}`))).headers.get("location")!;
  const page = await (await consent(req(authorize))).text();
  const agree = page.match(/class="ok" href="([^"]+)"/)![1].replace(/&#38;/g, "&");
  return callback(req(agree));
}

const session = () => unseal<SpotifySession>(jar.get("mik_spotify"), SECRET)!;

beforeAll(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_LATENCY", "0");
  vi.stubGlobal("fetch", () => Promise.reject(new Error("real network used in a test")));
  installMockMode();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

beforeEach(() => {
  jar.clear();
  vi.stubEnv("MOCK_FAIL", "");
  vi.stubEnv("SPOTIFY_OAUTH", "");
});

describe("Spotify sign-in (PKCE, mock mode)", () => {
  it("connects end to end and lands back where it started; the tokens stay sealed", async () => {
    const res = await connect("/gigs/abc");
    expect(res.headers.get("location")).toBe(`${ORIGIN}/gigs/abc?spotify=connected`);
    expect(jar.has("mik_spotify_login")).toBe(false);
    expect(jar.get("mik_spotify")).not.toMatch(/mock-user-|mock-refresh-/);
    const body = await (await status()).json();
    expect(body).toMatchObject({ enabled: true, connected: true, user: { id: "mockdj", name: "DJ KYN (mock)" }, missing_scopes: [], mock: true });
    expect(JSON.stringify(body)).not.toMatch(/mock-user-|mock-refresh-|access_token/);
  });

  it("never sends the browser off-site after sign-in (the review's return_to payloads, as a link would carry them)", async () => {
    for (const payload of ["/%09/evil.example", "/%0a/evil.example", "/%0d%5Cevil.example", "//evil.example", "/%5Cevil.example", "/%5C%5Cevil.example", "/a/..//evil.example"]) {
      jar.clear();
      const location = (await connect(payload, { raw: true })).headers.get("location")!;
      expect(new URL(location).origin, payload).toBe(ORIGIN);
      expect(location, payload).not.toContain("evil.example/");
    }
  });

  it("refuses a callback whose state doesn't match, and a denied consent", async () => {
    await start(req("/api/auth/spotify"));
    const forged = await callback(req("/api/auth/callback/spotify?code=mock.x.y&state=forged"));
    expect(forged.headers.get("location")).toBe(`${ORIGIN}/settings?spotify=state`);
    await start(req("/api/auth/spotify"));
    const denied = await callback(req("/api/auth/callback/spotify?error=access_denied&state=x"));
    expect(denied.headers.get("location")).toBe(`${ORIGIN}/settings?spotify=denied`);
    expect(jar.has("mik_spotify")).toBe(false);
  });

  it("validates the sign-in's query strings (Zod): a junk callback ends as state without asking Spotify, a huge return_to is a 400", async () => {
    expect((await start(req(`/api/auth/spotify?return_to=/${"x".repeat(600)}`))).status).toBe(400);
    expect((await start(req("/api/auth/spotify?return_to=//evil.example"))).headers.get("location")).toContain("/api/mock/spotify/authorize");
    await start(req("/api/auth/spotify"));
    // "state", not "failed": the code never reached the token exchange.
    const junk = await callback(req(`/api/auth/callback/spotify?code=${"c".repeat(3000)}&state=x`));
    expect(junk.headers.get("location")).toBe(`${ORIGIN}/settings?spotify=state`);
    expect(jar.has("mik_spotify_login")).toBe(false);
    expect(jar.has("mik_spotify")).toBe(false);
    for (const query of ["", "?code_challenge=c&code_challenge_method=plain", `?redirect_uri=${encodeURIComponent(`${ORIGIN}/api/auth/callback/spotify`)}&code_challenge=c&code_challenge_method=S256&scope=${"s".repeat(1001)}`, "?redirect_uri=not%20a%20url&code_challenge=c&code_challenge_method=S256"]) {
      expect((await consent(req(`/api/mock/spotify/authorize${query}`))).status).toBe(400);
    }
  });

  it("explains an account that isn't allow-listed (403 from /me)", async () => {
    const authorize = (await start(req("/api/auth/spotify"))).headers.get("location")!;
    const agree = (await (await consent(req(authorize))).text()).match(/class="ok" href="([^"]+)"/)![1].replace(/&#38;/g, "&");
    vi.stubEnv("MOCK_FAIL", "spotify:403");
    expect((await callback(req(agree))).headers.get("location")).toBe(`${ORIGIN}/settings?spotify=not_allowlisted`);
  });

  it("is a 404 with the flag off, and the consent page refuses foreign redirect URIs", async () => {
    vi.stubEnv("SPOTIFY_OAUTH", "0");
    expect((await start(req("/api/auth/spotify"))).status).toBe(404);
    expect((await (await status()).json()).enabled).toBe(false);
    const evil = await consent(req(`/api/mock/spotify/authorize?redirect_uri=${encodeURIComponent("https://evil.example/api/auth/callback/spotify")}&code_challenge=c&code_challenge_method=S256`));
    expect(evil.status).toBe(400);
  });

  it("refreshes an expiring token and rewrites the cookie; a refused refresh leaves the cookie alone and reads as not connected", async () => {
    await connect();
    const before = session();
    jar.set("mik_spotify", seal({ ...before, tokens: { ...before.tokens, expires_at: Date.now() + 10_000 } }, SECRET));
    const token = await getUserAccessToken();
    expect(token).toMatch(/^mock-user-/);
    expect(token).not.toBe(before.tokens.access_token);
    expect(session().tokens.expires_at).toBeGreaterThan(Date.now() + 3_000_000);
    // Refused (rotated by a parallel refresh on another instance, or revoked): no token for this request,
    // and no Set-Cookie that could overwrite the winner's fresh cookie.
    const stale = seal({ ...before, tokens: { ...before.tokens, refresh_token: "revoked", expires_at: 0 } }, SECRET);
    jar.set("mik_spotify", stale);
    expect(await getUserAccessToken()).toBeNull();
    expect(jar.get("mik_spotify")).toBe(stale);
    expect((await (await status()).json()).connected).toBe(false);
    await connect(); // reconnecting replaces it
    expect((await (await status()).json()).connected).toBe(true);
  });

  it("disconnects", async () => {
    await connect();
    jar.set("spotify_access_token", "legacy");
    expect((await (await disconnect()).json()).connected).toBe(false);
    expect([...jar.keys()]).toEqual([]);
  });
});

describe("what a connection powers", () => {
  it("recently played: tracks when connected, a quiet 200 when not (the old 401)", async () => {
    const off = await recentlyPlayed(new NextRequest("http://127.0.0.1/api/spotify/recently-played"));
    expect(off.status).toBe(200);
    expect(await off.json()).toEqual({ tracks: [], connected: false, reason: "not_connected" });
    await connect();
    const { tracks, connected } = await (await recentlyPlayed(new NextRequest("http://127.0.0.1/api/spotify/recently-played"))).json();
    expect(connected).toBe(true);
    expect(tracks).toHaveLength(8);
    expect(tracks[0]).toMatchObject({ id: expect.any(String), name: expect.any(String), artist: expect.any(String) });
    expect(new Set(tracks.map((t: { id: string }) => t.id)).size).toBe(8);
  });

  it("recently played reports a rate limit with Retry-After", async () => {
    await connect();
    vi.stubEnv("MOCK_FAIL", "spotify:429");
    const res = await recentlyPlayed(new NextRequest("http://127.0.0.1/api/spotify/recently-played"));
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("30");
    expect((await res.json()).code).toBe("rate_limited");
  });

  it("seeds: recent then top tracks, one each, BPM/key from the cache where known", async () => {
    expect((await seeds()).status).toBe(401);
    await connect();
    const body = await (await seeds()).json();
    expect(body.seeds.length).toBeGreaterThan(8);
    expect(body.seeds[0].from).toBe("recent");
    expect(body.seeds.some((s: { from: string }) => s.from === "top")).toBe(true);
    expect(new Set(body.seeds.map((s: { spotify_id: string }) => s.spotify_id)).size).toBe(body.seeds.length);
    expect(body.seeds.some((s: { bpm: number | null; camelot: string | null }) => s.bpm && s.camelot)).toBe(true);
  });

  it("exports 150 tracks to a playlist in two batches and reports the ones without a Spotify id", async () => {
    await connect();
    const withIds = MOCK_TRACKS.filter((t) => !t.missing.has("spotify"));
    const tracks = Array.from({ length: 150 }, (_, i) => ({ spotify_id: withIds[i % withIds.length].id, title: `T${i}`, artist: "A" }));
    const post = (body: unknown) => playlist(req("/api/me/spotify/playlist", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
    const calls: string[] = [];
    const spy = vi.spyOn(globalThis, "fetch");
    const res = await post({ name: "Sunset Terrace", description: "From MixInKey", tracks: [...tracks, { spotify_id: null, title: "Local Dub", artist: "Me" }] });
    for (const [input] of spy.mock.calls) calls.push(String(input instanceof Request ? input.url : input));
    spy.mockRestore();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ name: "Sunset Terrace", added: 150, missing: [{ title: "Local Dub", artist: "Me" }] });
    expect(body.url).toMatch(/^https:\/\/open\.spotify\.com\/playlist\/[0-9A-Za-z]{22}$/);
    expect(calls.filter((url) => /\/v1\/playlists\/[^/]+\/items$/.test(url))).toHaveLength(2);
    expect((await post({ name: "", tracks })).status).toBe(400);
  });

  it("top artists' genres join the taste profile, labelled Spotify", async () => {
    const sync = () => syncListening(req("/api/taste/listening", { method: "POST", body: JSON.stringify({ source: "spotify" }), headers: { "content-type": "application/json", "x-client-id": "22222222-2222-4222-8222-222222222222" } }));
    expect(await (await sync()).json()).toMatchObject({ code: "not_connected" });
    await connect();
    const res = await sync();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.learned.listening.spotify).toMatchObject({ label: "Spotify top artists · last 6 months", username: null, period: "medium_term" });
    expect(body.learned.listening.spotify.artists.length).toBeGreaterThan(3);
    expect(Object.keys(body.learned.listening.spotify.genres).length).toBeGreaterThan(0);
    expect(body.view.listening[0].source).toBe("spotify");
  });

  it("explains a 403 on export", async () => {
    await connect();
    vi.stubEnv("MOCK_FAIL", "spotify:403");
    const res = await playlist(req("/api/me/spotify/playlist", { method: "POST", body: JSON.stringify({ name: "x", tracks: [{ spotify_id: null, title: "t", artist: "a" }] }), headers: { "content-type": "application/json" } }));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "not_allowlisted", error: expect.stringMatching(/allow-listed/) });
  });
});
