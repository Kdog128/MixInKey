# `lib/recs` — recommendation engine

Server-side code that finds tracks to play next and proves they mix. Used by
`app/api/recommendations/next-track` (the "What's Next" card on Compatibility
and Recommended Next on the Set Planner, which excludes the whole set),
`app/api/recommendations/bridge` (Bridge tracks), `app/api/recommendations/agent`
(AI picks), the MCP server at `app/api/mcp` (`docs/MCP.md`) and the recs lab
at `/recs-lab`.

**Entry point:** `getRecommendations({ seeds, context, mode, count, sources? }, { providers })`
in `engine.ts`, for every mode: `next` (What's Next), `bridge` (Bridge
tracks), `set` (the next track for a set so far) and `bench` (backups for a
set). It returns `{ tracks: RankedTrack[], sourcesUsed, notes, empty, seed }`;
each `RankedTrack` has `score`, `source`, `sources` and a one-line `reason`.

Every suggestion must exist on Spotify, be a real release (no radio rips,
stream uploads or DJ-mix cuts), not be either track of the pair or a song
inside a mashup in it, have a known BPM and Camelot key that mix from the seed,
and match the seed's style. Nothing unverified reaches the UI; fewer picks
beat filler.

## Blended score

All sources gather candidates in parallel (DJ sets, Beatport charts, own and
public playlists, Last.fm, the label & remixer graph, this week's new releases,
the cache); a source that misses the budget
(`SOURCE_BUDGET_MS`, 8 s) is left out. Candidates are verified round-robin
across sources (strongest first; DJ sets and own playlists take two per round,
so more sources can't starve them) until there are twice `count` passing (or `pool` + `count` when the caller
chooses among them), then
so more sources can't starve them) until there are twice `count` passing, then
All sources gather candidates in parallel; a source that misses the budget
(`SOURCE_BUDGET_MS`, 8 s) is left out, and so is a slow part of the seed's
style profile. Finding a mashup's original songs comes first and gets a
quarter of the budget. Candidates are verified round-robin
across sources (strongest first) until there are twice `count` passing, then
ranked by `blendScore` (`next-track.ts`):

| Signal | Weight (`QUALITY_WEIGHTS`) | Evidence-led (`sets`, `own_playlists`) |
| --- | --- | --- |
| Style: shared specific genre, genre family or similar artist (`styleMatch`, floored per source) | 0.45 | 0.25 |
| Key: Camelot relation (the weaker of both hops in bridge mode) | 0.25 | 0.20 |
| BPM fit: closeness (half/double time counts); with `context.energy`, half of it is direction (`bpmFit`): `energyFit` of the two tracks' audio energy when both are known, else tempo and key | 0.15 | 0.10 |
| Evidence: co-occurrence strength (sets, playlists), Last.fm match, chart strength, AI confidence; + up to 0.25 for a shared Beatport chart or extra sources | 0.15 | 0.45 |
| Popularity: closeness to `context.popularity` (0–100), only when set | `POPULARITY_WEIGHT` 0.1 of the total | same |

A pick needs style ≥ `MIN_STYLE` (0.4) and score ≥ `MIN_QUALITY` (0.55). After
the bar, `SOURCE_LIFT` ranks the DJ's own playlists (+0.1) and DJ sets (+0.05)
first, a vibe (`context.energy` with known energies) moves picks by
(`energyFit` − 0.5) × `VIBE_WEIGHT` (0.3), AI picks included (`gradeTracks` reads their energies), then the DJ's 🔥/🧊 (`personal.ts`, below) lift picks they lean towards
and drop songs they 🧊'd (AI picks too; their style tags are read with
`styleTags`, as grading reads them), and tracks from their last 3 Perform sets sink by 0.25.
In the browser, owned tracks (the Prep library scan) get +0.1 (`library.ts`).
Cached AI picks join the blend for free; a fresh agent run only happens
when `sources` includes `"agent"`. All weights are constants in
`next-track.ts` with unit tests in `engine.test.ts`.

| Module | What it does |
| --- | --- |
| `engine.ts` | `getRecommendations`: the four modes over the engine and AI picks, merging duplicates and crediting every source. `next` and `set` keep one pick per artist: the engine verifies until it has twice `count` picks by different artists (`onePerArtist`), so one prolific artist can't leave the list short and leave out the pair and the set so far by song as well as by id, mashups' parts included, for AI picks too (`excludeSongs`, `songsIn`, `inBlocked`). `bench` leaves out every seed by song. Bench merges each seed's full ranking (so a track that fits several seeds gets its bonus) and keeps one per artist after. |
| `next-track.ts` | `recommendNextTracks(seed, { providers, context, target, budgetMs, sources })`: DJ sets, Beatport charts, the DJ's own playlists, public playlist co-occurrence, Last.fm similar tracks and artists, and the `tracks_cache` pool, gathered in parallel and verified once; `target` makes it bridge mode. Picks become their Beatport release when one is known for that recording, regraded with its BPM and key; one that no longer mixes gives way to the next best. Every passing pick is regraded from the release cache before choosing (`research: false`); paid research is scheduled only for the picks shown. Returns picks with `score`, `source`, `sources` and `reason`, an `empty` reason code and message when there are none, and `notes` for the DJ. `blendScore`, `bpmFit` and the weights live here. Tempo window out of the seed: ±10% for a clean key move, ±6% (`MAX_BPM_GAP_LOOSE_KEY`) for a diagonal or two-step move, wider on a re-roll. Candidates merge by recording (a remix and its original stay apart), and a candidate that names a remix only takes that remix from search. |
| `next-track.ts` (cont.) | `gradeTracks(seed, found, { providers, source })` holds tracks found elsewhere (the agent's picks) to the same bar and says why each dropped one failed. |
| `agent/` | The Claude agent ("AI picks"). `tools.ts`: read-only tools (`search_tracks`, `get_bpm_key`, `check_compatibility`, `lastfm_similar`, `playlist_cooccurrence`, `dj_sets`, `beatport_charts`, `cache_pool`) that record what they returned in a `ToolLedger`. `run.ts`: `runAgent` (SDK tool runner, tool-call budget, timeout; picks must be in the ledger and pass `gradeTracks`, scored with the request's energy and popularity like the engine's) and `agentRecommend` (cache per seed + context, then caps; the engine's cache-only reads look for the run the same request would make, then the plain answer). `guardrails.ts`: `agentConfig` (`RECS_AGENT_*`), per-visitor and global daily caps, result cache. `mock-claude.ts`: scripted Claude for `MOCK_APIS=1` and tests. |
| `personal.ts` | Personal ranking from 🔥/🧊 on the reaction model Dig shares with Krate: `taste_profiles.learned` artist/style scores plus `track_reactions` (latest per song, read in full a page at a time) plus the browser's Set Planner/What's Next record. `personalLift` (after the bar: 🔥'd song +0.15, artist 0.03/point up to 0.12, style 0.01/point up to 0.05, at most ±0.2; a 🧊'd song is left out; the reason names the strongest positive signal), `loadPersonalSignals`, `recordReaction` (as Dig records one, context `recs`; a switch undoes the old reaction from its stored snapshot, learning is saved with a compare-and-swap on `updated_at`, and a failed save puts the reaction rows back, so row and learning stay in step; Dig's 🔥/🧊 saves through the same transaction (`saveReactionAtomically` in `lib/dig/store.ts`, compare-and-swap steps without it), so neither overwrites the other, and a visitor's changes take turns on a server (`inTurn`); the row and the taste (with `taste_profiles.learned_overflow`, what the ±5 cap holds back from the uncapped total, kept by Dig too through `relearn` in `lib/dig/taste.ts`, so undoing in any order is exact; a reaction learned under an earlier `learned_reset_at` than the profile's takes nothing back) are saved in one transaction by `recs_record_reaction`, checked against what the change was worked out from, so a double tap is learned once and a dead request leaves nothing (separate writes without the migration); the same reaction again moves the release's row to the front when another release reacted differently since; a browser reaction gives way to a newer stored one on the same song, going by `reacted_at`). |
| `next-track.ts` (label graph) | `fromLabelGraph`: remixes credited to the seed's artists (`providers.remixesBy`), the remixer's own tracks when the seed is a remix (`artistTopTracks`), and tracks on the seed's label from its Beatport release (`providers.labelTracks`, Spotify `label:` search). Remix credits are read in brackets or after a dash; Spotify searches ask for 10 tracks, the Personal-tier limit. Source `label_graph`, style floor 0.5, signal 0.4–0.5. |
| `next-track.ts` (new this week) | `fromNewReleases`: Spotify's new-releases feed (`providers.newReleases`; on the Personal tier, where the feed is gone, an album search with `tag:new` for the first 4 artists, kept 6 hours per instance) filtered to the seed's artists and its Last.fm-similar artists, released in the last `NEW_THIS_WEEK_DAYS` (7). Any pick that new gets `new_this_week` and `NEW_LIFT` (0.05) after the bar. |
| `variety.ts` | `varied(ranked, count)`: one track per artist (any shared credit), and every third slot (`WILDCARD_EVERY`) a wildcard: the best remaining pick from a source not in the list yet, else one with a different key move; `wildcard: true`, reason "Wildcard · …". Applied by `engine.ts` in `next`/`set` mode over `pool: count × 2` verified picks. |
| `library.ts` | "In your library", in the browser: the card asks for `LIBRARY_POOL` (6) picks when a Prep library scan is cached, and `liftOwned` matches them with `matchLibrary` (`lib/library/match.ts`), adds `OWNED_LIFT` (0.1) to owned ones, marks them `in_library` and keeps the best 3. The scan never leaves the browser. |
| `lab/` | The recs lab (`/recs-lab`, `app/api/recs-lab`). `golden.ts`: `GOLDEN_SEEDS` (the test pair plus 20 house, UK garage and Afro house tracks), `scoreGolden` (per seed, liked − disliked over the top `GOLDEN_K` = 3, averaged over rated seeds, −1…1) and `formatGoldenScore`; fixture seeds and ratings. `run.ts`: `runSeed` (find the seed, then the `GOLDEN_K` What's Next picks with its pair: what the lab shows and the score counts) and `scoreEngine`. `store.ts`: the seeds (`recs_golden_seeds`, else `GOLDEN_SEEDS`), ratings and score history; a read or write the database fails (seeds included) throws `GoldenStoreError` (the API answers 502), missing tables fall back to memory. `pnpm recs:score` prints the fixture score; `golden.test.ts` fails on a 👎 pick in a top 3 or a seed without a 👍. |
| `mcp-server.ts` | `registerRecsTools(server, providers)`: the agent's tools plus `recommend_next_tracks`, for the MCP route. |
| `providers.ts` | `RecsProviders`, the engine's data-access interface (`energies` reads audio-feature energy from ReccoBeats, 40 ids per request). `getProviders()` returns the live implementation (Last.fm, Spotify, playlist scans, `tracks_cache`, ReccoBeats, then SoundNet for whatever it lacks) or the mock one when `MOCK_APIS=1`. |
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
`recs_research_cache`, `recs_ai_usage` and `recs_ai_take_run`;
`20261210010000_recs_golden.sql` adds `recs_golden_seeds` (seeded with the
golden set), `recs_golden_ratings` and `recs_golden_runs` (the lab);
`20261210020000_recs_record_reaction.sql` adds `recs_record_reaction` (one
🔥/🧊 change as one transaction) and `taste_profiles.learned_overflow` and
`learned_reset_at` (what the ±5 cap holds back, and the last reset; the
table's own RLS). RLS is on with
no policies, and the functions run for `service_role` only (server-only;
`qa/db/assertions-recs.sql` checks it with `pnpm test:db`). Until they're
applied, everything is kept in memory per instance, and a reaction is saved
in separate writes.

## Tests

`pnpm test` runs Vitest. Each fallback step, empty reason, and guardrail has a
test in `next-track.test.ts`; the route contract is covered by
`app/api/recommendations/next-track/route.test.ts`. `agent/run.test.ts` runs
the real SDK tool runner against scripted Claude (verification, budget,
timeout, caps, cache); `app/api/mcp/route.test.ts` speaks JSON-RPC to the MCP
route (auth, tool list, `recommend_next_tracks`, rate limit).
`lab/golden.test.ts` scores the engine on the fixture golden set and fails on
a 👎 pick in a top 3 or a seed without a 👍; `app/api/recs-lab/route.test.ts` covers the lab
API (token, run, rate, score).
