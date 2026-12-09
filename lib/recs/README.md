# `lib/recs` — recommendation engine

Server-side code that finds tracks to play next and proves they mix. Used by
`app/api/recommendations/next-track` (the "What's Next" card on Compatibility
and the Set Planner's cache-pool suggestion).

Every suggestion must exist on Spotify and have a known BPM and Camelot key
that mix from the seed. Nothing unverified reaches the UI.

| Module | What it does |
| --- | --- |
| `next-track.ts` | `recommendNextTracks(seed, { providers })`: Last.fm `track.getSimilar` → Last.fm `artist.getSimilar` + top tracks → `tracks_cache` pool, verifying each candidate. Returns picks with `source` and `reason`, or an `empty` reason code and message. |
| `providers.ts` | `RecsProviders`, the engine's data-access interface. `getProviders()` returns the live implementation (Last.fm, Spotify, `tracks_cache`, ReccoBeats → SoundNet) or the mock one when `MOCK_APIS=1`. |
| `normalize.ts` | Title/artist cleanup: straight quotes, mix/edit/feat suffix stripping, credit splitting, `trackKey` for dedupe. |
| `mix-segment.ts` | `detectMixSegment`: flags DJ-mix segments ("- Mixed", "(DJ Mix)" albums) and mashups ("A / B"), and splits out the original songs. |
| `spotify.ts` | `searchSpotifyTrack`: at most 5 searches in flight, 429 backoff with `Retry-After`, a cooldown after rate limiting, and per-instance memoization. |
| `limiter.ts` | `createLimiter(n)` and `fetchWithBackoff`. |
| `mock/` | Fixture catalog (including the real-world DON'T BELIEVE IT pair) and `mockProviders`. |

## Mock mode

`MOCK_APIS=1` swaps every provider for `mock/providers.ts`, so the engine runs
with no keys, network or database. Mock responses are never written to the
`next_track_cache` table.

## Tests

`pnpm test` runs Vitest. Each fallback step, empty reason, and guardrail has a
test in `next-track.test.ts`; the route contract is covered by
`app/api/recommendations/next-track/route.test.ts`.
