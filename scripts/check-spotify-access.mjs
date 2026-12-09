#!/usr/bin/env node
// Probe which Spotify Web API endpoints this app's credentials can still call.
// Prints one line per endpoint with the HTTP status; never prints the token.
//
//   SPOTIFY_CLIENT_ID=… SPOTIFY_CLIENT_SECRET=… node scripts/check-spotify-access.mjs
//
// About 11 requests, run one at a time. See qa/SPOTIFY_ACCESS.md for what each result means.

const id = process.env.SPOTIFY_CLIENT_ID?.trim();
const secret = process.env.SPOTIFY_CLIENT_SECRET?.trim();
const market = process.env.SPOTIFY_MARKET ?? "US";
if (!id || !secret) {
  console.error("Set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET.");
  process.exit(1);
}

const tokenRes = await fetch("https://accounts.spotify.com/api/token", {
  method: "POST",
  headers: {
    Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
    "Content-Type": "application/x-www-form-urlencoded",
  },
  body: "grant_type=client_credentials",
});
if (!tokenRes.ok) {
  console.error(`Token request failed: ${tokenRes.status}`);
  process.exit(1);
}
const { access_token: token } = await tokenRes.json();

async function get(path) {
  const res = await fetch(`https://api.spotify.com/v1${path}`, { headers: { Authorization: `Bearer ${token}` } });
  const body = await res.json().catch(() => null);
  return { status: res.status, body, retryAfter: res.headers.get("retry-after") };
}

function report(label, { status, retryAfter }, note = "") {
  const verdict = status >= 200 && status < 300 ? "works" : status === 429 ? `rate limited (Retry-After ${retryAfter})` : "blocked";
  console.log(`${String(status).padEnd(4)} ${verdict.padEnd(8)} ${label}${note ? ` — ${note}` : ""}`);
}

const q = (s) => encodeURIComponent(s);
const trackSearch = await get(`/search?q=${q("track:DON'T BELIEVE IT artist:John Summit")}&type=track&limit=10&market=${market}`);
report("GET /search type=track limit=10", trackSearch);
const tooMany = await get(`/search?q=${q("John Summit")}&type=track&limit=50&market=${market}`);
report("GET /search type=track limit=50", tooMany, "400 means the Personal-tier cap of 10 applies");

const seed = trackSearch.body?.tracks?.items?.[0];
const artistId = seed?.artists?.[0]?.id;

const playlistSearch = await get(`/search?q=${q("tech house")}&type=playlist&limit=10&market=${market}`);
const playlist = (playlistSearch.body?.playlists?.items ?? []).find((p) => p && p.owner?.id !== "spotify");
report("GET /search type=playlist", playlistSearch, playlist ? `first user playlist: ${playlist.id}` : "no user playlists");
if (playlist) {
  const meta = await get(`/playlists/${playlist.id}?market=${market}`);
  const hasItems = Array.isArray(meta.body?.items?.items ?? meta.body?.tracks?.items);
  report("GET /playlists/{id} (someone else's public playlist)", meta, hasItems ? "includes contents" : "metadata only");
  report("GET /playlists/{id}/items (someone else's public playlist)", await get(`/playlists/${playlist.id}/items?limit=5&market=${market}`), "the co-occurrence source needs this");
}
if (seed) {
  report("GET /tracks/{id}", await get(`/tracks/${seed.id}?market=${market}`));
  report("GET /tracks?ids= (batch)", await get(`/tracks?ids=${seed.id}&market=${market}`));
  report("GET /audio-features/{id}", await get(`/audio-features/${seed.id}`));
  report("GET /recommendations", await get(`/recommendations?seed_tracks=${seed.id}&limit=5&market=${market}`));
}
if (artistId) {
  report("GET /artists/{id}/top-tracks", await get(`/artists/${artistId}/top-tracks?market=${market}`));
  report("GET /artists/{id}/related-artists", await get(`/artists/${artistId}/related-artists`));
}
report("GET /browse/new-releases", await get(`/browse/new-releases?limit=5`));
