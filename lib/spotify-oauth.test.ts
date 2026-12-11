import { createHash } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { installMockMode } from "@/lib/mock/install";
import { seal, unseal } from "@/lib/sealed-cookie";
import {
  SPOTIFY_SCOPES,
  authorizeUrl,
  challengeFor,
  createPkce,
  exchangeCode,
  missingScopes,
  needsRefresh,
  oauthCallbackParams,
  refreshTokens,
  safeReturnTo,
  spotifyOAuthConfig,
  SpotifyAuthError,
} from "@/lib/spotify-oauth";

beforeAll(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_LATENCY", "0");
  vi.stubGlobal("fetch", () => Promise.reject(new Error("real network used in a test")));
  installMockMode();
});

afterEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("SPOTIFY_OAUTH", "");
});

describe("PKCE", () => {
  it("makes an RFC 7636 verifier and its S256 challenge", () => {
    const { verifier, challenge, state } = createPkce();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    expect(challenge).toBe(createHash("sha256").update(verifier).digest("base64url"));
    expect(challenge).not.toMatch(/[=+/]/);
    expect(state.length).toBeGreaterThanOrEqual(16);
    expect(createPkce().verifier).not.toBe(verifier);
  });

  it("puts the challenge, method, state and every scope in the authorize URL; mock mode points at the mock consent page", () => {
    const config = spotifyOAuthConfig({ SPOTIFY_OAUTH: "1", SPOTIFY_CLIENT_ID: "abc", SPOTIFY_TOKEN_SECRET: "x".repeat(32) });
    const url = new URL(authorizeUrl(config, { origin: "http://127.0.0.1:3000", redirectUri: "http://127.0.0.1:3000/cb", challenge: "ch", state: "st" }));
    expect(url.origin + url.pathname).toBe("http://127.0.0.1:3000/api/mock/spotify/authorize");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ client_id: "abc", response_type: "code", code_challenge: "ch", code_challenge_method: "S256", state: "st", redirect_uri: "http://127.0.0.1:3000/cb", scope: SPOTIFY_SCOPES.join(" ") });
    vi.stubEnv("MOCK_APIS", "");
    expect(authorizeUrl(spotifyOAuthConfig({ SPOTIFY_OAUTH: "1" }), { origin: "https://x.app", redirectUri: "r", challenge: "c", state: "s" })).toMatch(/^https:\/\/accounts\.spotify\.com\/authorize\?/);
  });
});

describe("config", () => {
  it("is off in production unless SPOTIFY_OAUTH=1, and names what's missing", () => {
    vi.stubEnv("MOCK_APIS", "");
    expect(spotifyOAuthConfig({}).enabled).toBe(false);
    const on = spotifyOAuthConfig({ SPOTIFY_OAUTH: "1", SPOTIFY_TOKEN_SECRET: "short" });
    expect(on.enabled).toBe(true);
    expect(on.missing).toEqual(["SPOTIFY_CLIENT_ID", "SPOTIFY_TOKEN_SECRET (32+ characters)"]);
    expect(spotifyOAuthConfig({ SPOTIFY_OAUTH: "1", SPOTIFY_CLIENT_ID: "id", SPOTIFY_TOKEN_SECRET: "s".repeat(32), SPOTIFY_REDIRECT_URI: "https://x/cb" })).toMatchObject({ missing: [], redirectUri: "https://x/cb" });
  });

  it("is on and ready in mock mode unless SPOTIFY_OAUTH=0", () => {
    expect(spotifyOAuthConfig({})).toMatchObject({ enabled: true, mock: true, missing: [] });
    expect(spotifyOAuthConfig({ SPOTIFY_OAUTH: "0" }).enabled).toBe(false);
  });
});

describe("tokens", () => {
  const code = (verifier: string, scope = SPOTIFY_SCOPES.join(" ")) => `mock.${challengeFor(verifier)}.${Buffer.from(scope).toString("base64url")}`;

  it("swaps a code for tokens with the verifier (no client secret), and refuses a wrong verifier", async () => {
    const { verifier } = createPkce();
    const tokens = await exchangeCode({ code: code(verifier), verifier, clientId: "id", redirectUri: "r" }, 1_000);
    expect(tokens).toMatchObject({ expires_at: 1_000 + 3_600_000, scope: SPOTIFY_SCOPES.join(" ") });
    expect(tokens.access_token).toMatch(/^mock-user-/);
    expect(tokens.refresh_token).toMatch(/^mock-refresh-/);
    await expect(exchangeCode({ code: code(verifier), verifier: createPkce().verifier, clientId: "id", redirectUri: "r" })).rejects.toMatchObject({ code: "invalid_grant", status: 400 });
  });

  it("refreshes, keeping the grant's scopes", async () => {
    const { verifier } = createPkce();
    const tokens = await exchangeCode({ code: code(verifier, "user-top-read"), verifier, clientId: "id", redirectUri: "r" });
    const next = await refreshTokens(tokens, "id", 5_000);
    expect(next.access_token).not.toBe(tokens.access_token);
    expect(next).toMatchObject({ expires_at: 5_000 + 3_600_000, scope: "user-top-read" });
  });

  it("a rejected refresh token is invalid_grant; an outage is failed", async () => {
    await expect(refreshTokens({ access_token: "a", refresh_token: "nope", expires_at: 0, scope: "" }, "id")).rejects.toBeInstanceOf(SpotifyAuthError);
    await expect(refreshTokens({ access_token: "a", refresh_token: "nope", expires_at: 0, scope: "" }, "id")).rejects.toMatchObject({ code: "invalid_grant" });
    vi.stubEnv("MOCK_FAIL", "spotify-accounts");
    await expect(refreshTokens({ access_token: "a", refresh_token: "mock-refresh-x.y", expires_at: 0, scope: "" }, "id")).rejects.toMatchObject({ code: "failed", status: 503 });
    vi.stubEnv("MOCK_FAIL", "");
  });

  it("refreshes a minute before expiry", () => {
    expect(needsRefresh({ expires_at: 120_000 }, 0)).toBe(false);
    expect(needsRefresh({ expires_at: 59_000 }, 0)).toBe(true);
    expect(needsRefresh({ expires_at: 0 }, 1)).toBe(true);
  });

  it("names scopes an older connection lacks", () => {
    expect(missingScopes(SPOTIFY_SCOPES.join(" "))).toEqual([]);
    expect(missingScopes("user-read-recently-played playlist-read-private")).toEqual(["user-top-read", "playlist-modify-public"]);
  });
});

describe("safeReturnTo", () => {
  it("allows same-site paths only", () => {
    expect(safeReturnTo("/settings?tab=1")).toBe("/settings?tab=1");
    expect(safeReturnTo("/gigs/abc")).toBe("/gigs/abc");
    for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "evil", "", null]) expect(safeReturnTo(bad)).toBe("/settings");
  });

  it("refuses paths the URL parser turns into another site (tabs and newlines are dropped), and never returns a control character", () => {
    // `?return_to=/%09/evil.example` arrives decoded.
    for (const bad of ["/\t/evil.example", "/\n/evil.example", "/\r\\evil.example", "/\t\\evil.example"]) expect(safeReturnTo(bad), JSON.stringify(bad)).toBe("/settings");
    expect(safeReturnTo("/gigs\t/abc")).toBe("/gigs/abc");
    expect(safeReturnTo("/%09/evil.example")).toBe("/%09/evil.example");
    expect(new URL(safeReturnTo("/%09/evil.example"), "https://mixinkey.app").origin).toBe("https://mixinkey.app");
  });

  it("falls back for a path that doesn't parse, and for one that dot segments turn into another site", () => {
    for (const bad of ["//[", "/a/..//evil.example", "/%2e%2e//evil.example", "/a/%2E%2E//evil.example", "/a/../\\evil.example"]) {
      expect(safeReturnTo(bad), JSON.stringify(bad)).toBe("/settings");
    }
    expect(safeReturnTo("/gigs/a/../b?x=1#top")).toBe("/gigs/b?x=1#top");
  });
});

describe("sealed cookies", () => {
  it("round-trips, and anything tampered, foreign or junk unseals to null", () => {
    const sealed = seal({ a: 1, b: "two" }, "k".repeat(32));
    expect(sealed).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(sealed).not.toContain("two");
    expect(unseal(sealed, "k".repeat(32))).toEqual({ a: 1, b: "two" });
    expect(unseal(sealed, "j".repeat(32))).toBeNull();
    const flipped = sealed.slice(0, -2) + (sealed.at(-2) === "A" ? "B" : "A") + sealed.at(-1);
    expect(unseal(flipped, "k".repeat(32))).toBeNull();
    expect(unseal("junk", "k".repeat(32))).toBeNull();
    expect(unseal(undefined, "k".repeat(32))).toBeNull();
  });
});

describe("oauthCallbackParams", () => {
  const params = (query: string) => Object.fromEntries(oauthCallbackParams(new URLSearchParams(query)));

  it("keeps code, state and error; drops the rest", () => {
    expect(params("code=abc&state=s1&scope=x&iss=y")).toEqual({ code: "abc", state: "s1" });
    expect(params("error=access_denied&state=s1&error_description=no")).toEqual({ error: "access_denied", state: "s1" });
  });

  it("answers nothing for a malformed callback (sign-in then reports `state`)", () => {
    expect(params(`code=${"c".repeat(2049)}&state=s1`)).toEqual({});
    expect(params("code=&state=s1")).toEqual({});
    expect(params(`state=${"s".repeat(513)}`)).toEqual({});
  });
});
