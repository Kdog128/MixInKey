# `lib/recs` — recommendation engine

Server-side code that finds tracks to play next and proves they mix. Used by
`app/api/recommendations/next-track` (the "What's Next" card on Compatibility
and Recommended Next on the Set Planner, which excludes the whole set).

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
| `sets.ts` | `rankSetCooccurrence` (right after ×3, right before ×1.5, same set; weighted by recency and notability), `setReason`, tracklist parsing for pasted text and 1001Tracklists / YouTube / SoundCloud / MixesDB pages, `songKeys`. |
| `set-store.ts` | DJ sets stored once (`dj_sets`) and found by any track in them. Each researched window has its own row, so research never replaces another window or a pasted tracklist; reads return one set per page. |
| `beatport.ts` | `rankChartNeighbours`, `chartLabel`/`chartReason` ("Mara Vey's April chart"), `beatportKey`, `releaseFor`. |
| `web-research.ts` | Low-volume Claude web research behind the DJ-set and Beatport sources (allow-listed sites, 2 searches and 3 page reads per lookup, daily cap, cached 7–30 days), run in the background with `after()`. |
| `ai/` | `config.ts` (provider, model, limits from env; Anthropic API or Vercel AI Gateway), `usage.ts` (daily caps), `research.ts` (search → fetch → strict `report` tool). |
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
`playlist_scan_cache`; `20261209030000_recs_research.sql` adds `dj_sets`,
`recs_research_cache`, `recs_ai_usage` and `recs_ai_take_run`. RLS is on with
no policies (server-only). Until they're applied, everything is kept in memory
per instance.

## Tests

`pnpm test` runs Vitest. Each fallback step, empty reason, and guardrail has a
test in `next-track.test.ts`; the route contract is covered by
`app/api/recommendations/next-track/route.test.ts`.
