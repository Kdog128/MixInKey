# `lib/recs` — recommendation engine

Server-side code that finds tracks to play next and proves they mix. Used by
`app/api/recommendations/next-track` (the "What's Next" card on Compatibility
and Recommended Next on the Set Planner, which excludes the whole set),
`app/api/recommendations/agent` (AI picks) and the MCP server at `app/api/mcp`
(`docs/MCP.md`).

Every suggestion must exist on Spotify, be a real release (no radio rips,
stream uploads or DJ-mix cuts), not be either track of the pair or a song
inside a mashup in it, have a known BPM and Camelot key that mix from the seed,
and match the seed's style. Picks rank by style, then key, then BPM, then the
source's own signal (`QUALITY_WEIGHTS` in `next-track.ts`), and must clear
`MIN_QUALITY`; fewer picks beat filler. Nothing unverified reaches the UI.

| Module | What it does |
| --- | --- |
| `next-track.ts` | `recommendNextTracks(seed, { providers, userToken })`: the DJ's own playlists → public playlist co-occurrence → Last.fm `track.getSimilar` → Last.fm `artist.getSimilar` + top tracks → `tracks_cache` pool, verifying each candidate. Returns picks with `source` and `reason`, an `empty` reason code and message when there are none, and `notes` for the DJ. |
| `next-track.ts` (cont.) | `gradeTracks(seed, found, { providers, source })` holds tracks found elsewhere (the agent's picks) to the same bar and says why each dropped one failed. |
| `agent/` | The Claude agent ("AI picks"). `tools.ts`: read-only tools (`search_tracks`, `get_bpm_key`, `check_compatibility`, `lastfm_similar`, `playlist_cooccurrence`, `dj_sets`, `beatport_charts`, `cache_pool`) that record what they returned in a `ToolLedger`. `run.ts`: `runAgent` (SDK tool runner, tool-call budget, timeout; picks must be in the ledger and pass `gradeTracks`) and `agentRecommend` (cache per seed + context, then caps). `guardrails.ts`: `agentConfig` (`RECS_AGENT_*`), per-visitor and global daily caps, result cache. `mock-claude.ts`: scripted Claude for `MOCK_APIS=1` and tests. |
| `mcp-server.ts` | `registerRecsTools(server, providers)`: the agent's tools plus `recommend_next_tracks`, for the MCP route. |
| `providers.ts` | `RecsProviders`, the engine's data-access interface. `getProviders()` returns the live implementation (Last.fm, Spotify, playlist scans, `tracks_cache`, ReccoBeats, then SoundNet for whatever it lacks) or the mock one when `MOCK_APIS=1`. |
| `playlists.ts` | `rankCooccurrence` ("people who played X also played Y": closeness, directly-after bonus, own playlists ×2, artist anchors ×0.35). `scanPublicPlaylists` (Spotify if the app may read playlist contents, else Deezer) and `scanOwnPlaylists` (the DJ's Spotify playlists). |
| `deezer-playlists.ts` | Deezer public playlist search and track lists (no key; 4 in flight, 40 per 5 s). |
| `scan-cache.ts` | `cachedScan`: memory in front of the `playlist_scan_cache` table (3-day TTL, 1 day for empty results); works without the table. |
| `sets.ts` | `rankSetCooccurrence` (right after ×3, right before ×1.5, same set; weighted by recency and notability), `setReason`, tracklist parsing for pasted text and 1001Tracklists / YouTube / SoundCloud / MixesDB pages, `songKeys`. `songIndex` files ranking entries under every `songKeys` key (also used by `rankChartNeighbours`); `isUnknownTrack` spots "ID" rows, which keep their slot but are never picks. |
| `set-store.ts` | DJ sets stored once (`dj_sets`) and found by any track in them. Each researched window has its own row, so research never replaces another window or a pasted tracklist; reads return one set per page. |
| `beatport.ts` | `rankChartNeighbours`, `chartLabel`/`chartReason` ("Mara Vey's April chart"), `beatportKey`, `releaseFor`. |
| `web-research.ts` | Low-volume Claude web research behind the DJ-set and Beatport sources (allow-listed sites, 2 searches and 3 page reads per lookup, daily cap, cached 7–30 days), run in the background with `after()`. |
| `ai/` | `config.ts` (provider, model, limits from env; Anthropic API or Vercel AI Gateway), `usage.ts` (daily caps; paid runs stay off on Vercel without the shared counter), `research.ts` (search → fetch → strict `report` tool). |
| `style.ts` | `styleMatch(profile, candidate)`: same artist, Last.fm similar artist, shared specific genre, or shared genre family; broad tags ("electronic", "dance") never count. |
| `normalize.ts` | Title/artist cleanup: straight quotes, mix/edit/feat/upload-junk stripping, credit splitting, `trackKey` for dedupe, `displayTitle`, `isNonRelease` (radio/stream uploads, catalogue codes, DJ-mix cuts), `versionRank` (original/extended first). |
| `mix-segment.ts` | `detectMixSegment`: flags DJ-mix segments ("- Mixed", "(DJ Mix)" albums) and mashups ("A / B"), and splits out the original songs. |
| `spotify.ts` | `spotifyGet` and the calls built on it (`searchSpotifyTrack`, `searchSpotifyPlaylists`, `getSpotifyPlaylistTracks`, `getUserPlaylists`): at most 5 in flight, `SPOTIFY_RECS_BUDGET` per 30 s, 429 backoff with `Retry-After`, a cooldown after rate limiting, memoized track searches. |
| `limiter.ts` | `createLimiter(n)`, `createWindowBudget`, `fetchWithBackoff`. |
| `mock/` | Fixture catalog (including the real-world DON'T BELIEVE IT pair) and `mockProviders`. |

## Mock mode

`MOCK_APIS=1` swaps every provider for `mock/providers.ts` and Claude for
`agent/mock-claude.ts`, so the engine, AI picks and the MCP server run with no
keys, network or database. Mock responses are never written to the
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
`app/api/recommendations/next-track/route.test.ts`. `agent/run.test.ts` runs
the real SDK tool runner against scripted Claude (verification, budget,
timeout, caps, cache); `app/api/mcp/route.test.ts` speaks JSON-RPC to the MCP
route (auth, tool list, `recommend_next_tracks`, rate limit).
