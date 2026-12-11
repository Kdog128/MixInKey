/**
 * Spotify fixtures: the accounts service (`POST /api/token` for client
 * credentials, authorization codes — with PKCE: a code from the mock consent
 * page, `app/api/mock/spotify/authorize`, carries the S256 challenge and the
 * scopes, and the `code_verifier` must match — and refresh tokens) and the
 * Web API endpoints the app calls — `GET /v1/search`, `/v1/tracks/{id}`,
 * `/v1/tracks?ids=`, `/v1/artists/{id}`, `/v1/artists?ids=`, and for user
 * tokens only `GET /v1/me`, `/v1/me/player/recently-played`,
 * `/v1/me/top/artists`, `/v1/me/top/tracks`, `POST /v1/me/playlists` and
 * `POST /v1/playlists/{id}/items` (at most 100 uris). Objects follow
 * Spotify's documented shapes; images point at the mock artwork route and
 * `preview_url` is null, as it is for new apps.
 */
import { createHash } from "node:crypto";
import { mockArtworkUrl } from "@/lib/mock/artwork";
import {
  MOCK_TRACKS,
  findArtistById,
  findTrackById,
  hashInts,
  searchTracks,
  type MockArtist,
  type MockTrack,
} from "@/lib/mock/catalog";
import { mockNow } from "@/lib/mock/env";
import { json, type MockProvider, type MockRequest } from "@/lib/mock/http";

const API = "https://api.spotify.com/v1";
const MARKETS = ["CA", "DE", "ES", "FR", "GB", "IT", "NL", "US", "ZA"];
const USER_TOKEN_PREFIX = "mock-user-";

function apiError(status: number, message: string, headers?: HeadersInit): Response {
  return json({ error: { status, message } }, status, headers);
}

function artistRef(artist: MockArtist) {
  return {
    external_urls: { spotify: `https://open.spotify.com/artist/${artist.id}` },
    href: `${API}/artists/${artist.id}`,
    id: artist.id,
    name: artist.name,
    type: "artist",
    uri: `spotify:artist:${artist.id}`,
  };
}

function albumTracks(track: MockTrack): MockTrack[] {
  return MOCK_TRACKS.filter((t) => t.album.id === track.album.id);
}

function albumObject(track: MockTrack, market: string | null) {
  const { album } = track;
  return {
    album_type: album.type,
    artists: [artistRef(track.artists[0])],
    ...(market ? {} : { available_markets: MARKETS }),
    external_urls: { spotify: `https://open.spotify.com/album/${album.id}` },
    href: `${API}/albums/${album.id}`,
    id: album.id,
    images: [640, 300, 64].map((size) => ({ url: mockArtworkUrl(album.id, String(size)), height: size, width: size })),
    name: album.name,
    release_date: album.releaseDate,
    release_date_precision: "day",
    total_tracks: albumTracks(track).length,
    type: "album",
    uri: `spotify:album:${album.id}`,
  };
}

function trackObject(track: MockTrack, market: string | null) {
  return {
    album: albumObject(track, market),
    artists: track.artists.map(artistRef),
    ...(market ? { is_playable: true } : { available_markets: MARKETS }),
    disc_number: 1,
    duration_ms: track.durationMs,
    explicit: track.explicit,
    external_ids: { isrc: track.isrc },
    external_urls: { spotify: `https://open.spotify.com/track/${track.id}` },
    href: `${API}/tracks/${track.id}`,
    id: track.id,
    is_local: false,
    name: track.title,
    popularity: track.popularity,
    preview_url: null,
    track_number: albumTracks(track).indexOf(track) + 1,
    type: "track",
    uri: `spotify:track:${track.id}`,
  };
}

function artistObject(artist: MockArtist) {
  return {
    ...artistRef(artist),
    followers: { href: null, total: artist.followers },
    genres: artist.genres,
    images: [],
    popularity: artist.popularity,
  };
}

const isBase62Id = (id: string) => /^[0-9A-Za-z]{22}$/.test(id);

function idsParam(url: URL): string[] | Response {
  const ids = (url.searchParams.get("ids") ?? "").split(",").filter(Boolean);
  if (ids.length === 0) return apiError(400, "invalid request");
  if (ids.length > 50) return apiError(400, "Too many ids requested");
  return ids;
}

function search(url: URL): Response {
  const q = url.searchParams.get("q")?.trim();
  if (!q) return apiError(400, "No search query");
  const types = (url.searchParams.get("type") ?? "").split(",");
  if (!types.includes("track")) return apiError(400, "Unsupported type (mock serves type=track)");
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 20) || 20, 1), 50);
  const offset = Math.max(Number(url.searchParams.get("offset") ?? 0) || 0, 0);
  const market = url.searchParams.get("market");

  const all = searchTracks(q, { limit: 1000, provider: "spotify" });
  const page = all.slice(offset, offset + limit);
  const href = (o: number) => `${API}/search?offset=${o}&limit=${limit}&query=${encodeURIComponent(q)}&type=track`;
  return json({
    tracks: {
      href: href(offset),
      items: page.map((t) => trackObject(t, market)),
      limit,
      next: offset + limit < all.length ? href(offset + limit) : null,
      offset,
      previous: offset > 0 ? href(Math.max(offset - limit, 0)) : null,
      total: all.length,
    },
  });
}

/** A stable listening history for the OAuth'd mock user, newest first. */
function recentlyPlayed(url: URL): Response {
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 20) || 20, 1), 50);
  const picks = MOCK_TRACKS.filter((t) => !t.missing.has("spotify") && t.popularity >= 50);
  const now = mockNow();
  const items = picks.slice(0, limit).map((track, i) => ({
    track: trackObject(track, null),
    played_at: new Date(now - (i + 1) * 7 * 60_000).toISOString(),
    context: null,
  }));
  const before = items.at(-1) ? String(Date.parse(items.at(-1)!.played_at)) : null;
  return json({
    items,
    next: null,
    cursors: items.length ? { after: String(Date.parse(items[0].played_at)), before } : null,
    limit,
    href: `${API}/me/player/recently-played?limit=${limit}`,
  });
}

/** The OAuth'd mock user's top artists (most-followed catalog artists with a Spotify presence) or tracks, shifted by time range. */
function top(kind: "artists" | "tracks", url: URL): Response {
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 20) || 20, 1), 50);
  const offset = ["short_term", "medium_term", "long_term"].indexOf(url.searchParams.get("time_range") ?? "medium_term");
  if (offset < 0) return apiError(400, "Invalid time range");
  const tracks = MOCK_TRACKS.filter((t) => !t.missing.has("spotify")).sort((a, b) => b.popularity - a.popularity || a.id.localeCompare(b.id));
  const items =
    kind === "tracks"
      ? tracks.slice(offset * 3, offset * 3 + limit).map((t) => trackObject(t, null))
      : [...new Set(tracks.map((t) => t.artists[0]))].slice(offset * 2, offset * 2 + limit).map(artistObject);
  return json({ items, total: items.length, limit, offset: 0, href: `${API}/me/top/${kind}?limit=${limit}`, next: null, previous: null });
}

const MOCK_USER = { id: "mockdj", display_name: "DJ KYN (mock)" };

function profile(): Response {
  return json({
    ...MOCK_USER,
    external_urls: { spotify: `https://open.spotify.com/user/${MOCK_USER.id}` },
    href: `${API}/users/${MOCK_USER.id}`,
    images: [],
    type: "user",
    uri: `spotify:user:${MOCK_USER.id}`,
  });
}

function readJson(req: MockRequest): Record<string, unknown> | null {
  try {
    const body = JSON.parse(req.body ?? "");
    return body && typeof body === "object" ? body : null;
  } catch {
    return null;
  }
}

function createPlaylist(req: MockRequest): Response {
  const body = readJson(req);
  if (typeof body?.name !== "string" || !body.name.trim()) return apiError(400, "Missing required field: name");
  const id = hashInts(`playlist:${body.name}:${Date.now()}:${Math.random()}`, 22).map((n) => "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"[n % 62]).join("");
  return json(
    {
      collaborative: false,
      description: typeof body.description === "string" ? body.description : null,
      external_urls: { spotify: `https://open.spotify.com/playlist/${id}` },
      href: `${API}/playlists/${id}`,
      id,
      images: [],
      name: body.name,
      owner: { ...MOCK_USER, type: "user", uri: `spotify:user:${MOCK_USER.id}` },
      public: body.public !== false,
      snapshot_id: token("snap-"),
      items: { href: `${API}/playlists/${id}/items`, total: 0 },
      type: "playlist",
      uri: `spotify:playlist:${id}`,
    },
    201
  );
}

function addItems(req: MockRequest): Response {
  const uris = readJson(req)?.uris;
  if (!Array.isArray(uris) || uris.length === 0) return apiError(400, "Missing uris");
  if (uris.length > 100) return apiError(400, "Too many tracks requested, maximum is 100");
  if (!uris.every((u) => typeof u === "string" && /^spotify:track:[0-9A-Za-z]{22}$/.test(u))) return apiError(400, "Invalid track uri");
  return json({ snapshot_id: token("snap-") }, 201);
}

function webApi(req: MockRequest): Response {
  const auth = req.headers.get("authorization") ?? "";
  if (!/^Bearer \S+/.test(auth)) return apiError(401, "No token provided");
  const token = auth.slice(7);
  const { pathname, searchParams } = req.url;
  const market = searchParams.get("market");

  if (pathname === "/v1/search") return search(req.url);

  if (pathname === "/v1/tracks") {
    const ids = idsParam(req.url);
    if (ids instanceof Response) return ids;
    return json({ tracks: ids.map((id) => (findTrackById(id) ? trackObject(findTrackById(id)!, market) : null)) });
  }

  if (pathname === "/v1/artists") {
    const ids = idsParam(req.url);
    if (ids instanceof Response) return ids;
    return json({ artists: ids.map((id) => (findArtistById(id) ? artistObject(findArtistById(id)!) : null)) });
  }

  const single = pathname.match(/^\/v1\/(tracks|artists)\/([^/]+)$/);
  if (single) {
    const [, kind, id] = single;
    if (!isBase62Id(id)) return apiError(400, "Invalid base62 id");
    const found = kind === "tracks" ? findTrackById(id) : findArtistById(id);
    if (!found) return apiError(404, "Resource not found");
    return json(kind === "tracks" ? trackObject(found as MockTrack, market) : artistObject(found as MockArtist));
  }

  if (pathname.startsWith("/v1/me") || pathname.startsWith("/v1/playlists/")) {
    if (!token.startsWith(USER_TOKEN_PREFIX)) return apiError(401, "Invalid access token");
    if (pathname === "/v1/me") return profile();
    if (pathname === "/v1/me/player/recently-played") return recentlyPlayed(req.url);
    if (pathname === "/v1/me/top/artists") return top("artists", req.url);
    if (pathname === "/v1/me/top/tracks") return top("tracks", req.url);
    if (pathname === "/v1/me/playlists" && req.method === "POST") return createPlaylist(req);
    if (/^\/v1\/playlists\/[0-9A-Za-z]{22}\/items$/.test(pathname) && req.method === "POST") return addItems(req);
  }

  return apiError(404, "Service not found");
}

function token(kind: string): string {
  return `${kind}${hashInts(`${kind}${Date.now()}${Math.random()}`, 4).map((n) => n.toString(36)).join("")}`;
}

const invalidGrant = (description: string) => json({ error: "invalid_grant", error_description: description }, 400);

/** A PKCE code from the mock consent page: `mock.<challenge>.<base64url scopes>`; null when the verifier doesn't match. */
function pkceGrant(code: string, verifier: string): { scope: string } | null {
  const [prefix, challenge, scopes] = code.split(".");
  if (prefix !== "mock" || !challenge || createHash("sha256").update(verifier).digest("base64url") !== challenge) return null;
  return { scope: Buffer.from(scopes ?? "", "base64url").toString("utf8") };
}

/** Refresh tokens carry their scopes so a refresh answers the same grant. */
const refreshToken = (scope: string) => `mock-refresh-${Buffer.from(scope).toString("base64url")}.${token("")}`;
const refreshScope = (refresh: string) => Buffer.from(refresh.slice("mock-refresh-".length).split(".")[0] ?? "", "base64url").toString("utf8");

function accounts(req: MockRequest): Response {
  if (req.method !== "POST" || req.url.pathname !== "/api/token") return json({ error: "not_found" }, 404);
  const form = new URLSearchParams(req.body ?? "");
  const basic = req.headers.get("authorization")?.startsWith("Basic ");
  // PKCE (public client): client_id in the form, no secret.
  const pkce = !basic && Boolean(form.get("client_id"));
  if (!basic && !pkce) return json({ error: "invalid_client", error_description: "Invalid client" }, 400);
  const user = (scope: string, refresh?: string) => json({ access_token: token(USER_TOKEN_PREFIX), token_type: "Bearer", scope, expires_in: 3600, ...(refresh ? { refresh_token: refresh } : {}) });
  switch (form.get("grant_type")) {
    case "client_credentials":
      if (!basic) return json({ error: "invalid_client", error_description: "Invalid client" }, 400);
      return json({ access_token: token("mock-app-"), token_type: "Bearer", expires_in: 3600 });
    case "authorization_code": {
      const code = form.get("code");
      if (!code) return invalidGrant("Invalid authorization code");
      if (!pkce) return user("user-read-recently-played", refreshToken("user-read-recently-played"));
      const grant = pkceGrant(code, form.get("code_verifier") ?? "");
      if (!grant) return invalidGrant("code_verifier was incorrect");
      return user(grant.scope, refreshToken(grant.scope));
    }
    case "refresh_token": {
      const refresh = form.get("refresh_token");
      if (!refresh?.startsWith("mock-refresh-")) return invalidGrant("Invalid refresh token");
      // Like Spotify's PKCE flow, a refresh also hands back a new refresh token.
      const scope = refreshScope(refresh);
      return user(scope, pkce ? refreshToken(scope) : undefined);
    }
    default:
      return json({ error: "unsupported_grant_type", error_description: "grant_type parameter is missing" }, 400);
  }
}

export const spotify: MockProvider = {
  name: "spotify",
  hosts: ["api.spotify.com"],
  latencyMs: 90,
  failure: 429,
  handle: webApi,
  error: (status) =>
    apiError(
      status,
      status === 429 ? "API rate limit exceeded" : status >= 500 ? "Service unavailable" : "Bad request",
      status === 429 ? { "retry-after": "30" } : undefined
    ),
};

export const spotifyAccounts: MockProvider = {
  name: "spotify-accounts",
  hosts: ["accounts.spotify.com"],
  latencyMs: 120,
  failure: 503,
  handle: accounts,
  error: (status) => json({ error: "server_error", error_description: "The server is temporarily unavailable" }, status),
};
