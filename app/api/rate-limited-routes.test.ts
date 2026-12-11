import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as signInEmail } from "@/app/api/auth/account/route";
import { DELETE as turnOffBackupLink, POST as makeBackupLink } from "@/app/api/backup/token/route";
import { POST as matchFestival } from "@/app/api/festival/match/route";
import { POST as startResearch } from "@/app/api/gigs/[id]/research/route";
import { POST as exportPlaylist } from "@/app/api/me/spotify/playlist/route";
import { POST as candidates } from "@/app/api/plan/candidates/route";
import { POST as syncListening } from "@/app/api/taste/listening/route";
import { resetMockDb } from "@/lib/mock/db/store";
import { installMockMode } from "@/lib/mock/install";
import { limitRoute, resetRouteLimits, ROUTE_LIMITS, type RouteLimitName } from "@/lib/rate-limit";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));

const CLIENT = "44444444-4444-4444-8444-444444444444";
const GIG = "a1000000-0000-4000-8000-000000000001";
const SEED = { spotify_id: "sp-1", title: "Track", artist: "Artist", bpm: 124, camelot: "8A" };

const req = (ip: string, path: string, init: { method?: string; body?: unknown } = {}) =>
  new NextRequest(`http://127.0.0.1:3300${path}`, {
    method: init.method ?? "POST",
    headers: { "x-forwarded-for": ip, "x-client-id": CLIENT, "content-type": "application/json" },
    ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
  } as never);

/** Each costly route, a valid request for it, and the policy it must consult. */
const ROUTES: { name: string; policy: RouteLimitName; call: (ip: string) => Promise<Response> }[] = [
  { name: "POST /api/gigs/[id]/research", policy: "research", call: (ip) => startResearch(req(ip, `/api/gigs/${GIG}/research`), { params: Promise.resolve({ id: GIG }) }) },
  { name: "POST /api/festival/match", policy: "festival", call: (ip) => matchFestival(req(ip, "/api/festival/match", { body: { lineup: "Amani Sol\nDJ Koze" } })) },
  { name: "POST /api/plan/candidates", policy: "candidates", call: (ip) => candidates(req(ip, "/api/plan/candidates", { body: { seeds: [SEED] } })) },
  { name: "POST /api/taste/listening", policy: "listening", call: (ip) => syncListening(req(ip, "/api/taste/listening", { body: { source: "lastfm", username: "djkyn" } })) },
  { name: "POST /api/me/spotify/playlist", policy: "playlist", call: (ip) => exportPlaylist(req(ip, "/api/me/spotify/playlist", { body: { name: "Set", tracks: [{ spotify_id: "sp-1", title: "T", artist: "A" }] } })) },
  { name: "POST /api/auth/account", policy: "signInEmail", call: (ip) => signInEmail(req(ip, "/api/auth/account", { body: { email: "dj@example.com" } })) },
  { name: "POST /api/backup/token", policy: "backupToken", call: (ip) => makeBackupLink(req(ip, "/api/backup/token", { body: {} })) },
  { name: "DELETE /api/backup/token", policy: "backupToken", call: (ip) => turnOffBackupLink(req(ip, "/api/backup/token", { method: "DELETE" })) },
];

/** Uses up `ip`'s allowance for `policy` without calling the route. */
function exhaust(ip: string, policy: RouteLimitName) {
  const caller = { headers: new Headers({ "x-forwarded-for": ip }) };
  const { limit } = ROUTE_LIMITS[policy].ip[0];
  for (let i = 0; i < limit; i++) expect(limitRoute(caller, policy, policy === "signInEmail" ? { key: `filler-${i}@example.com` } : {})).toBeNull();
}

beforeAll(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_LATENCY", "0");
  vi.stubEnv("MOCK_SEED", "none");
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("RATE_LIMIT_SCALE", "");
  vi.stubGlobal("fetch", () => Promise.reject(new Error("real network used in a test")));
  installMockMode();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterAll(() => vi.unstubAllEnvs());

beforeEach(() => {
  resetMockDb();
  resetRouteLimits();
});

describe("costly routes answer 429 with Retry-After once a caller is over the limit", () => {
  it.each(ROUTES)("$name ($policy)", async ({ policy, call }) => {
    exhaust("203.0.113.7", policy);
    const res = await call("203.0.113.7");
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(await res.json()).toMatchObject({ code: "rate_limited", error: ROUTE_LIMITS[policy].message });
    // Another caller still gets through to the route itself.
    expect((await call("198.51.100.9")).status).not.toBe(429);
  });

  it("the sign-in email is limited per address across IPs too", async () => {
    const { limit } = ROUTE_LIMITS.signInEmail.key[0];
    for (let i = 0; i < limit; i++) expect((await signInEmail(req(`192.0.2.${i}`, "/api/auth/account", { body: { email: "dj@example.com" } }))).status).toBe(200);
    const res = await signInEmail(req("192.0.2.200", "/api/auth/account", { body: { email: "DJ@example.com" } }));
    expect(res.status).toBe(429);
    expect((await signInEmail(req("192.0.2.200", "/api/auth/account", { body: { email: "other@example.com" } }))).status).toBe(200);
  });

  it("bad input is refused before it counts against the caller", async () => {
    for (let i = 0; i < 20; i++) expect((await signInEmail(req("192.0.2.250", "/api/auth/account", { body: { email: "not an email" } }))).status).toBe(400);
    expect((await signInEmail(req("192.0.2.250", "/api/auth/account", { body: { email: "fresh@example.com" } }))).status).toBe(200);
  });
});
