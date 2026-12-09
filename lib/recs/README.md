# `lib/recs` — recommendation engine

Server-side code that finds tracks to play next and proves they mix. Used by
`app/api/recommendations/next-track` (the "What's Next" card on Compatibility
and the Set Planner's cache-pool suggestion).

Every suggestion must exist on Spotify, be a real release (no radio rips,
stream uploads or DJ-mix cuts), not be either track of the pair or a song
inside a mashup in it, have a known BPM and Camelot key that mix from the seed,
and match the seed's style. Picks rank by style, then key, then BPM, then the
source's own signal (`QUALITY_WEIGHTS` in `next-track.ts`), and must clear
`MIN_QUALITY`; fewer picks beat filler. Nothing unverified reaches the UI.

| Module | What it does |
| --- | --- |
| `next-track.ts` | `recommendNextTracks(seed, { providers, userToken })`: the DJ's own playlists → public playlist co-occurrence → Last.fm `track.getSimilar` → Last.fm `artist.getSimilar` + top tracks → `tracks_cache` pool, verifying each candidate. Returns picks with `source` and `reason`, an `empty` reason code and message when there are none, and `notes` for the DJ. |
| `providers.ts` | `RecsProviders`, the engine's data-access interface. `getProviders()` returns the live implementation (Last.fm, Spotify, playlist scans, `tracks_cache`, ReccoBeats → SoundNet) or the mock one when `MOCK_APIS=1`. |
| `playlists.ts` | `rankCooccurrence` ("people who played X also played Y": closeness, directly-after bonus, own playlists ×2, artist anchors ×0.35). `scanPublicPlaylists` (Spotify if the app may read playlist contents, else Deezer) and `scanOwnPlaylists` (the DJ's Spotify playlists). |
| `deezer-playlists.ts` | Deezer public playlist search and track lists (no key; 4 in flight, 40 per 5 s). |
| `scan-cache.ts` | `cachedScan`: memory in front of the `playlist_scan_cache` table (3-day TTL, 1 day for empty results); works without the table. |
| `style.ts` | `styleMatch(profile, candidate)`: same artist, Last.fm similar artist, shared specific genre, or shared genre family; broad tags ("electronic", "dance") never count. |
| `normalize.ts` | Title/artist cleanup: straight quotes, mix/edit/feat/upload-junk stripping, credit splitting, `trackKey` for dedupe, `displayTitle`, `isNonRelease` (radio/stream uploads, catalogue codes, DJ-mix cuts), `versionRank` (original/extended first). |
| `mix-segment.ts` | `detectMixSegment`: flags DJ-mix segments ("- Mixed", "(DJ Mix)" albums) and mashups ("A / B"), and splits out the original songs. |
| `spotify.ts` | `spotifyGet` and the calls built on it (`searchSpotifyTrack`, `searchSpotifyPlaylists`, `getSpotifyPlaylistTracks`, `getUserPlaylists`): at most 5 in flight, `SPOTIFY_RECS_BUDGET` per 30 s, 429 backoff with `Retry-After`, a cooldown after rate limiting, memoized track searches. |
| `limiter.ts` | `createLimiter(n)`, `createWindowBudget`, `fetchWithBackoff`. |
| `mock/` | Fixture catalog (including the real-world DON'T BELIEVE IT pair) and `mockProviders`. |

## Mock mode

`MOCK_APIS=1` swaps every provider for `mock/providers.ts`, so the engine runs
with no keys, network or database. Mock responses are never written to the
`next_track_cache` or `playlist_scan_cache` tables. Any Spotify user cookie
counts as a connected DJ with one fixture playlist.

## Database

`supabase/migrations/20261209010000_playlist_scan_cache.sql` adds
`playlist_scan_cache` (RLS on, no policies; server-only). Until it's applied,
scans are cached in memory only.

## Tests

`pnpm test` runs Vitest. Each fallback step, empty reason, and guardrail has a
test in `next-track.test.ts`; the route contract is covered by
`app/api/recommendations/next-track/route.test.ts`.
