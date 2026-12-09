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
- 2026-12-09T00:52Z PR [#3](https://github.com/Kdog128/MixInKey/pull/3) opened against `main`.

## Part 2: Spotify playlist source (`murmur/recs-2-spotify-playlists`)

- 2026-12-09T00:53Z Started from `murmur/recs-1-whats-next-fix`. Spotify docs research (delegated to a research agent, verified against the cited pages) is written up in `qa/SPOTIFY_ACCESS.md`.
- 2026-12-09T00:53Z Blocker (Spotify policy, not code): on the Personal tier (old Development Mode), client-credentials tokens can't read any playlist's items, and user tokens can read only the user's own and collaborative playlists. Public-playlist co-occurrence from Spotify is impossible unless the app is on Business or still grandfathered. No credentials here to check which tier MixInKey is on.
- 2026-12-09T00:53Z Judgment call: build the source to probe Spotify first and switch to **Deezer public playlists** (no key, user-made playlists) on the first 401/403/404, for 12 hours. Same ranking either way; a Business-tier app gets Spotify with no code change. Added `scripts/check-spotify-access.mjs` so the owner can settle the tier question in one run.
- 2026-12-09T00:53Z Judgment call: the DJ's own playlists (the one Spotify path that works on Personal) are personal data. They're memoized in memory for 30 min per token and never written to Supabase. Responses for signed-in DJs bypass the shared `next_track_cache`.
- 2026-12-09T00:54Z Judgment call: one guard for all recommendation calls to Spotify. A rolling budget (`SPOTIFY_RECS_BUDGET`, default 60 per 30 s) skips calls instead of queueing them, on top of 5-in-flight and the post-429 pause. The app's own search box stays outside the guard, so recs traffic backs off first.
- 2026-12-09T00:55Z Owner merged PR #3 (merge commit `e22ff42`). Vercel deployment for `e22ff42`: success. Part 2 now targets `main` directly; the branch already contains Part 1, so its diff is Part 2 only.
- 2026-12-09T00:58Z **Live check on production** (public catalog data, fresh visitor, no customer data):
  - `GET /api/spotify/search` finds DON'T BELIEVE IT as `5TbTOkgK8UAjtjIuIVPAjE` (released 2026-04-15).
  - `POST /api/spotify/features` gives 128 BPM, Ab = 4B (SoundNet).
  - `POST /api/recommendations/next-track` for that seed returned **3 verified picks** where it used to say "No suggestions found": Witch Doctor (Hot Since 82 Remix) (128, 4B), FISHER "Atmosphere" (126, 4B) and Zedd "Clarity" (128, 4B), all from `sources_used: ["cache"]`. A re-roll returned 3 different cache picks.
- 2026-12-09T00:59Z Finding: on production both Last.fm steps contributed nothing, and requests finished in about 0.5 s. That held even for FISHER "Atmosphere", which Last.fm certainly knows. This points to `LASTFM_API_KEY` being missing or invalid on Vercel, or Last.fm calls failing outright. It predates Part 1: the old route depended on the same key. Check the Vercel logs for `[lastfm] LASTFM_API_KEY is not set`. Part 4 adds per-source status to responses to make this visible.
- 2026-12-09T01:00Z Fixture correction: Spotify credits the Witch Doctor remix to John Summit, Nic Fanciulli and Hot Since 82, so the fixture now matches. BPM/key fixtures stay invented and labelled.
- 2026-12-09T01:02Z Tests: 95 passing (co-occurrence ranking, Spotify→Deezer switch, scan cache with and without the table, guard budget, playlist endpoints, own-playlist scope handling). `tsc`: no new errors.
- 2026-12-09T01:05Z PR [#6](https://github.com/Kdog128/MixInKey/pull/6) opened.
- 2026-12-09T01:09Z Owner merged #6 (`d717b0f`); Vercel deploy green. Live check: the playlists source works on production (Deezer path), 18 s for a cold request; picks for DON'T BELIEVE IT were weak single-playlist co-occurrences (Jinko, CosmicJelly, a 136 BPM John Summit track).
- 2026-12-09T01:12Z Owner asked for two new sources (DJ sets, Beatport) before Part 3, then lab/reactions/library/vibe/graph/variety/new-this-week. Part 3 work parked locally (`murmur/recs-3-agent-and-mcp`, not pushed); DJ sets + Beatport built on `murmur/recs-2b-sets-and-beatport` (local).

## Part 2a: quality fixes (`murmur/recs-2a-quality`)

- 2026-12-09T01:29Z Owner report: What's Next on main returned a Lost Frequencies Armada radio-stream upload, Radiohead and Track 1 itself for the test pair, all from the cache fallback. Quality fixes jump the queue; branched from the latest `main` (`4495e88`, with phase-0 and phase-10 merged).
- 2026-12-09T01:30Z Root causes: the cache ranking only *excluded* genre mismatches when both sides had genres (untagged rows passed, and re-rolls relaxed genres entirely); "electronic" counted as a shared genre; nothing filtered stream uploads or catalogue-coded titles; Track 1 wasn't sent to the server, so the pair's own songs could come back; picks ranked by key first.
- 2026-12-09T01:35Z Judgment call: one style bar for every source (`style.ts`) instead of patching the cache path. Evidence = same artist, Last.fm similar artist, a shared *specific* genre tag, or a shared genre family (0.45). Broad tags never count. Co-occurrence chosen by people (own playlists, Last.fm listeners) counts as style evidence; public playlists and the cache need genre or artist evidence.
- 2026-12-09T01:35Z Judgment call: quality = 0.45 style + 0.25 key + 0.15 BPM + 0.15 source signal; minimum style 0.4, minimum quality 0.55. A family-only match with an adjacent key (deep house, 9B next to an 8A tech house record) now falls just below the bar: fewer picks beat filler, as asked. Re-rolls widen the search but never lower the bar.
- 2026-12-09T01:36Z Judgment call: What's Next moved into `components/whats-next.tsx` (props unchanged plus `pairedWith`), because the other agent is redesigning the Compatibility card and will render What's Next as a compact list.
- 2026-12-09T01:37Z Environment: two vitest builds in the pnpm store after switching branches made most suites fail to load ("Cannot read properties of undefined (reading 'config')"). Fixed with a clean `node_modules` reinstall; not a code problem.
- 2026-12-09T01:42Z Evidence: "before" is production for the real pair (public catalog, fresh visitor, history write blocked) plus `main`'s engine running the same mock fixtures as "after", which add production-like junk (Radiohead, a Sin Retorno/latin track, an Armada stream upload, the Witch Doctor remix) to two public playlists and the cache.
- 2026-12-09T01:43Z Tests: 225 passing, including a regression suite for the pair (no Radiohead, no stream uploads, no Track 1 or its mashup songs, an explanation instead of filler).
- 2026-12-09T02:05Z Found while building 2b: `verify` graded cached candidates first and stopped once it had enough, so a cached weaker co-occurrence could crowd out a stronger candidate that needed a BPM/key lookup (Pressure Point, right after the seed in 2 playlists, lost to single-playlist neighbours). Now candidates are analysed in rank order. Pushed to this PR.
