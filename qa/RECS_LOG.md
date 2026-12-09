# Recommendation engine log

Timestamped (UTC) record of the recommendation-engine run (`murmur/recs-1…4`):
steps, blockers and judgment calls. The parallel Dig → Plan → Prep → Play →
Review run keeps its own log in `qa/LOG.md` on the `murmur/phase-*` branches.

## Part 1: What's Next fix (`murmur/recs-1-whats-next-fix`)

- 2026-12-09T00:05Z Started. Read README, `lib/`, `app/api/recommendations/*`, the What's Next card in `components/compatibility-card.tsx`, and the other agent's `murmur/phase-0-baseline` (adds Vitest, ESLint, `lib/mock/*`; no `instrumentation.ts` yet).
- 2026-12-09T00:05Z Environment: no Spotify, Last.fm, Supabase, RapidAPI or GetSongBPM keys on this VM. Everything below is verified in mock mode and unit tests; there is no live-source run.
- 2026-12-09T00:05Z Baseline on `main`: `tsc --noEmit` has 11 pre-existing errors (compatibility-card ×3, audio-analysis ×1, deezer ×2, tracks-cache ×5). My changes add none. `next build` passes (`ignoreBuildErrors: true`).
- 2026-12-09T00:10Z Root causes confirmed in code: raw Spotify titles sent to Last.fm with no `autocorrect`; `findNextTracksFromCache` only reachable via `pool: "tracks_cache"` (Set Planner), never as a What's Next fallback; up to 50 Spotify searches fired with `Promise.all`, non-OK responses (429s included) silently dropped; no DJ-mix/mashup handling; card shows a bare "No suggestions found" for both errors and empty results.
- 2026-12-09T00:12Z Judgment call: the engine reads data through a `RecsProviders` interface (live / mock / test fakes) instead of a global fetch interceptor. Keeps my code in its own modules, avoids colliding with the other agent's planned `instrumentation.ts`, and makes every fallback step unit-testable.
- 2026-12-09T00:12Z Judgment call: Vitest `^5.1.2` with a `vitest.config.mts` byte-identical to `murmur/phase-0-baseline`, and the same `test`/`dev:mock` script names, so the two branches merge with minimal conflict (lockfiles will still need regenerating).
- 2026-12-09T00:15Z Judgment call: fixture candidates are fictional artists/tracks. The two seeds are the real pair from the bug report, but their BPM/key values are invented and labelled as such; I won't put invented keys on real songs.
- 2026-12-09T00:20Z Finding: `getBpmCompatibility` (`lib/camelot.ts`) treats every tempo ratio under 2.1 as half-time (`halfRatio <= 1.05` has no lower bound), so 126 vs 100 BPM scores 60. Not fixed here (it changes the Compatibility score the other agent owns); the engine filters with its own `bpmGap` (±10%, or half/double time). Flagged in the handoff.
- 2026-12-09T00:25Z Judgment call: picks require BOTH BPM and key (the old Last.fm path accepted key-only). "Verified" means mixable, and the cache path already required BPM.
- 2026-12-09T00:25Z Judgment call: per-credit genre lookup lives in `fetchLastFmTrackGenres` and is wired into `audio-analysis.ts`'s background genre enrichment (one-line change). The features route itself is untouched.
- 2026-12-09T00:30Z Judgment call: mock responses are never read from or written to `next_track_cache`, so a dev box with real Supabase keys and `MOCK_APIS=1` can't poison production.
- 2026-12-09T00:35Z Evidence approach: the card renders on the real home page with the real `/api/recommendations/next-track` route in mock mode. Only the routes upstream of the card (`/api/tracks/metadata`, `/api/spotify/features`, `/api/history`, artwork wall) are stubbed in the browser with fixture data, because they need Spotify keys and belong to the other agent. Before = `main` worktree, same stubs, same pair: its route 500s without Spotify keys and the card shows the same bare "No suggestions found" production shows.
- 2026-12-09T00:40Z Tests: 64 passing across normalize, mix-segment, limiter, Spotify search, Last.fm, engine and route.
- 2026-12-09T00:45Z `next build` passes.
