# lib/dig — Dig: researched track pools for a gig (Krate, rebuilt in MixInKey)

Dig turns a gig brief into a pool of 50 verified tracks plus a bench of replacements. Three web searches find candidates; every candidate then goes through MixInKey's own BPM/key pipeline before it reaches the pool. The DJ curates with 🔥 / 👍 / 👎 / 🧊, locks, drags and sorts; the bench refills itself and the pool stays at 50. The UI contract (every route, shape, polling cadence and toast) is in [`docs/DIG_API.md`](../../docs/DIG_API.md).

## Module map

| Module | Side | What it does | Key exports |
| --- | --- | --- | --- |
| `model.ts` | both | API shapes (`DigView`, `PoolTrack`, `BenchTrack`, `ResearchRunView`), row mapping, sizes | `POOL_SIZE`, `BENCH_TARGET`, `BENCH_MIN`, `POLL_MS`, `toDigTrack`, `toRunView`, `trackLine` |
| `copy.ts` | both | Error codes (status + "research is paused" copy) and Krate-voice toasts | `DIG_ERRORS`, `digError`, `TOASTS` |
| `brief.ts` | both | Brief settings schema (Krate's + popularity + wanted tracks), chips, example briefs, auto-title, summary, the wanted-track search's Enter guard, when research can run | `briefSettingsSchema`, `EXAMPLE_BRIEFS`, `autoTitle`, `settingsSummary`, `cancelsBriefSubmit`, `canResearch` |
| `taste.ts` | both | Krate's 10 quiz questions, learned signals (🔥/🧊 reactions plus the played sets' feed from `lib/review/feed.ts`), prompt lines, ranking weights, fingerprint | `QUIZ`, `learnFromReaction`, `relearn`, `forgotten`, `takeBack`, `tasteFragments`, `tasteWeights`, `learnedView`, `tasteBody` |
| `vibe.ts` | both | Seed-one-track flow: 6 emoji questions → brief + settings | `VIBE_QUESTIONS`, `vibeBrief` |
| `sort.ts` | both | The pool's four orders | `sortPool`, `POOL_SORTS` |
| `rank.ts` | both | Dig's preferences: candidate order before verification, bench ranking | `rankContext`, `scoreTrack`, `rankTracks`, `orderCandidates` |
| `confidence.ts` | both | BPM/key agreement between web pages and providers → level, score, reason | `assessConfidence`, `providerLabel` |
| `candidates.ts` | server | The structured-output JSON schema, parsing, dedupe across searches | `CANDIDATES_JSON_SCHEMA`, `parseCandidates`, `dedupeCandidates` |
| `prompts.ts` | server | The three research angles, popularity-shaped; the refill search | `buildSearches`, `buildRefillSearch`, `angleCounts` |
| `perplexity.ts` | server | Perplexity client (Chat Completions or Agent API), timeouts, 429 backoff, typed errors | `searchPerplexity`, `PerplexityError`, `hasPerplexityKey` |
| `verify.ts` | server | Spotify → ReccoBeats → BPM/key pipeline → Deezer preview → confidence, per candidate | `verifyCandidates`, `recommendationRow` |
| `research.ts` | server | Durable runs: start a dig/re-dig, one worker step (dispatches refills) | `startResearch`, `stepRun`, `isStalled` |
| `job.ts` | server | The worker's machinery: claimed-run state with lease-checked saves, verification into pool/bench, searches with heartbeats (saved on the run, then checked against the caps, before they're paid for), mock pacing | `Job`, `verifyFromCursor`, `runSearches`, `CapReached` |
| `refill.ts` | server | Bench refills: recommendation engine → leftovers → one small search; pool top-up | `queueRefill`, `stepRefill` |
| `pool.ts` | server | Reactions (saved with their learning in one transaction, `recs_record_reaction`), lock, promote, reorder/sort | `reactToTrack`, `setLocked`, `promoteFromBench`, `reorderPool` |
| `bench.ts` | server | Pool stays at 50, bench stays ranked; reorders write positions only, in one statement (`dig_renumber`) | `topUpPool`, `rankBench`, `renumber` |
| `caps.ts` | server | Daily caps (checked when a dig starts, and again with the run counted just before it searches), `GET /api/dig/status`, brief cache | `digStatus`, `checkCaps`, `overCaps`, `briefHash`, `findCachedRun` |
| `store.ts` | server | Data access, always scoped by client_id; `needs_migration` errors; learned taste changes (`saveReactionAtomically`, `updateLearned`, `resetLearned`, `patchLearned`) | `loadDigView`, `getTaste`, `claimRun`, `digSummaries`, `saveReactionAtomically`, `patchLearned` |
| `schedule.ts`, `http.ts` | server | `after()` + self-fetch between steps; route plumbing | `runInBackground`, `requestNextStep`, `withDigDb`, `digForGigPage` |
| `text.ts` | both | Text folding for dedupe, signals, the brief cache key and the library match (letters of every script kept) | `foldText` |
| `client.ts` | browser | The Dig API from the UI (`visitorFetch`); failures throw `DigApiError` with `code`, `paused` and the route's `toast` | `fetchGigDig`, `startResearch`, `reactToTrack`, `lockTrack`, `promoteTrack`, `reorderPool`, `sortPool`, `fetchDigStatus`, `fetchTaste`, `saveTaste`, `resetTaste` |
| `view.ts` | both | What the UI derives from the API shapes: status line, counters, skeleton rows, gig meta line, reaction copy, confidence/preview labels, optimistic reorder | `REACTIONS`, `researchStatus`, `countsLine`, `checkedCount`, `skeletonRows`, `gigMetaLine`, `moveItem` |
| `view-order.ts` | browser | Which `DigView` the gig page keeps when polls and mutations overlap: the newest | `viewOrder` |
| `advance.ts` | browser | One pending advance at a time for the quiz and seed-track questions: a double-click can't skip a question, Back/Clear/leaving cancel it | `advancer` |

Outside this folder: `lib/recs-client.ts` (the recommendation-engine adapter), `lib/mix-badges.ts` (multi-factor transition badges), `lib/popularity.ts` (the popularity slider's filter for search and Recommendations), the Perplexity mock (`lib/mock/providers/perplexity.ts`) and the demo pool seed (`lib/mock/db/seed-dig.ts`).

## The UI (`components/dig/`, Phase 2b)

| Route | What it is | Components |
| --- | --- | --- |
| `/gigs/new` | The brief composer; `?from=track` is the seed-one-track flow | `brief-composer`, `brief-settings`, `wanted-tracks`, `seed-track-flow`, `ways-in`, `research-paused`, `use-start-dig` (create the gig → start research → open it) |
| `/gigs/[id]` | The gig page's Dig section under the Phase 1 stage card | `dig-section`, `use-gig-dig` (load, poll every `POLL_MS` while `dig.poll`, mutations that swap in the returned `DigView`), `research-bar`, `pool-board` (pool + bench, drag), `pool-toolbar`, `dig-track-row`, `reaction-buttons`, `confidence`, `TransitionBadge` (`components/mix-badges.tsx`, shared with the Set Planner), `preview-player` (one shared 30-second player) |
| `/taste` | Quiz, then "What MixInKey knows about you" | `taste-quiz`, `taste-profile` |
| `/gigs` | Gig cards show pool size / researching | `components/gigs/gig-card.tsx` |

Shared pieces other screens can use: `components/ui/toast.tsx` (`toast()` + `<Toaster />` in the root layout; base-ui Toast, stacks 3), `components/ui/slider.tsx`, `components/popularity-slider.tsx`, `components/audio-feature-chips.tsx`, `components/artwork.tsx`. Rows lay out by container width (`@container`): one line in the desktop pool, stacked with a thumb-reach bottom bar in the bench and on phones. e2e: `qa/e2e/dig-ui.test.mjs`.

## How a dig runs

1. **Start** (`POST /api/gigs/[id]/research`): a dig when the pool is empty, a re-dig (keeps 🔒 and 🔥) otherwise. The run's `input` snapshots the brief, settings, taste lines, and what not to suggest. An identical brief inside the cache TTL reuses earlier candidates (no spend); otherwise the key and the caps are checked and a `research_runs` row is queued.
2. **Search** (first step): three Perplexity searches in parallel — *edits and remixes of well-known tracks*, *underground picks that fit*, *era and throwback picks* — each asking for structured JSON (artist, title, mix, label, year, BPM and key as a cited page states them, sources — including the track's official SoundCloud or Hypeddit page when there is one — why it fits, energy, wildcard). Sources are trimmed to 4 per search (6 merged), but a SoundCloud/Hypeddit page always survives the trim: those become the track's link-out icons (`lib/track-links.ts`, link out only). The popularity value moves 15–35 of the 75 candidates between the edits and underground angles and changes the wording. One failing search is logged and the others carry on; all three failing fails the run with its code. Candidates are deduped, wanted tracks put first, the rest ordered by Dig's preferences, and saved on the run.
3. **Verify** (next steps, 8 at a time, 4 in flight; every step verifies at least one chunk, so a step that starts late still moves the cursor): Spotify search (id, artwork, popularity, ISRC; no match → rejected), one ReccoBeats call per chunk (energy, danceability, a second reading), `fetchTrackAudioAnalysis` (providers → `tracks_cache`, 12 s timeout: a slow provider degrades the track, it doesn't stop the run), a Deezer preview, then confidence. Each verified track is written at once — to the pool until 50 (at most 5 wildcards), then to the bench — with a log line naming which sources agreed. A re-dig clears the old pool (all but the tracks locked or 🔥 at that moment) and the bench just before its first verified track is written, so a re-dig that verifies nothing leaves the gig as it was. A step that saved progress resets the run's `attempts` to 1; six claims in a row that get nowhere fail the run.
4. **Finish**: bench ranked; "Pool ready". No verified track → failed with `nothing_verified` ("Nothing verified. Check the research log, then re-dig."). A short bench queues a refill.

**Refills** (after 🔥, or when the bench drops below 8): the recommendation engine seeded by 🔥/locked tracks (via `lib/recs-client.ts`), minus 🧊 artists and anything already in the gig, ranked by Dig; then unverified leftovers from the last dig; then — only if still short and research isn't paused — one small Perplexity search (counts against the caps). The pool is topped back up to 50 from the bench. Nothing found → `bench_stuck` ("Bench couldn't refill …").

**Confidence** (`confidence.ts`): the pipeline's reading wins; every other reading (ReccoBeats cross-check, each web page) is checked for BPM (±1.5 agree, half/double time agrees, ±3 near) and key (same, relative, next on the wheel, clash). High = a provider and a second source agree on both; medium = a provider alone or small disagreements; low = a clash or web only.

## Durability: a job table and a worker route, not Vercel Workflow

Research takes 1–3 minutes live, must survive a closed tab, and must resume when the gig is reopened. We use the `research_runs` table Phase 1 built for this (lease + heartbeat, `claim_research_run` / `heartbeat_research_run` with `FOR UPDATE SKIP LOCKED`) and a worker route:

- `POST /api/gigs/[id]/research` creates the run and runs its first step in `after()`.
- A step claims the run (90 s lease), works up to ~40 s, saves everything on the row (stage, log, counts, candidates, cursor; pool/bench rows as each track verifies), releases the lease and self-fetches `POST /api/dig/runs/[id]/tick`, which answers 202 at once and runs the next step in its own `after()`.
- Polling (`GET /api/gigs/[id]`, `GET /api/dig/runs/[id]`) resumes any run nobody holds (queued, or lease expired), so a broken chain — killed function, failed self-fetch, deployment protection — heals as soon as the page is open. A worker that lost its lease stops at its next write; claims never overlap.

Why not Vercel Workflow: it would add a new dependency and a second execution model (steps, its own retries and state) for something the schema already models; it doesn't run in `next dev`/mock mode or the local Postgres harness the same way, so durability couldn't be tested here; and the run state the UI needs (stage, log, counts, partial pool) has to live in our tables anyway. The job table keeps everything in one place, testable with the mock DB (`research.test.ts` kills a worker mid-run and resumes from the cursor) and inspectable with SQL. The cost: we own the lease logic (already tested in `pnpm test:db`). Routes declare `maxDuration = 60`, which every Vercel plan allows.

## Cost guardrails

| Env var | Default | Meaning |
| --- | --- | --- |
| `PERPLEXITY_API_KEY` | — | Research is paused (`no_key`) without it. Never logged. |
| `PERPLEXITY_MODEL` | `sonar-pro` | A bare Sonar id uses Chat Completions; a `provider/model` id (e.g. `perplexity/sonar`) uses the Agent API (`/v1/agent` + `web_search`). Perplexity ended Sonar Chat Completions support on 2026-09-27 but still serves sync calls; switch with this variable if that stops. |
| `PERPLEXITY_TIMEOUT_MS` | `50000` | Per search. |
| `DIG_DAILY_CAP_PER_VISITOR` | `5` | Spending runs per visitor per UTC day; `0` disables research. |
| `DIG_DAILY_CAP_GLOBAL` | `100` | Spending runs for the whole site per UTC day. |
| `DIG_CACHE_TTL_HOURS` | `48` | Brief cache lifetime; `0` turns it off. |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | — | Lets the worker's self-fetch through Vercel deployment protection (preview deploys). |

Caps count `research_runs` with `searches > 0` since midnight UTC (a dig spends 3 searches and counts once; cache hits and engine-only refills count zero). The brief cache key is SHA-256 of the folded brief, the sorted settings (minus the seed flow's vibe answers) and the taste fingerprint; a hit copies the earlier run's candidates, from any visitor (they're web research output, not anyone's gig), and still verifies them against this visitor's gig. Re-digs always research afresh. Cache hits run even when research is paused.

The per-visitor cap is per anonymous `client_id`, which a determined visitor can rotate, so the global cap is the hard spending limit; set it to what a day of research may cost (a dig is 3 Sonar searches).

## Recommendation engine boundary

Dig doesn't rank or generate candidates beyond its own Perplexity research. Bench refills call `getRecommendations()` in `lib/recs-client.ts`, the single adapter. Until the recs agent publishes the official interface it calls their `recommendNextTracks(seed, { providers: getProviders() })` read-only, once per seed (🔥 / locked tracks with BPM and key). Dig then applies its own filters and ordering (`rank.ts`). Nothing in `lib/recs/` is edited. In mock mode the engine answers from its own fixture catalog, so refilled bench tracks are recs-catalog tracks.

## Energy and danceability

ReccoBeats' audio features carry energy and danceability (0–1); `lib/reccobeats.ts` now passes them through, and Dig stores them on pool/bench rows (which already had the columns). When ReccoBeats doesn't know a track, the research's own 1–10 energy estimate is used (÷10), marked `provider_data.energy_source: "research"`. `tracks_cache` is not changed (it's shared with the recs agent).

## Mock mode

- `lib/mock/providers/perplexity.ts` answers both APIs from the shared catalog: it reads the angle, the count, the brief's styles, wanted tracks, the "don't suggest" list and refill seeds from the prompt; deals catalog tracks to the angles with a few cross-angle duplicates, two wildcards per angle and one invented track per angle (rejected as "not on Spotify"); and states BPM/key imperfectly on purpose (half time, relative or next-door keys, a few BPM off, nothing) so confidence varies. About one track in five cites a SoundCloud page and one in seven a Hypeddit page (the demo pools too). `MOCK_FAIL=perplexity[:429|401|503|timeout]` works.
- The worker paces pool inserts in mock mode so a dig streams into the pool over about 20 s × `MOCK_LATENCY` (measured: first track 2.5 s, 50th at 23.6 s at `MOCK_LATENCY=1`; `lib/dig/streaming.test.ts`). `pnpm test:e2e` runs at `MOCK_LATENCY=0`, where a dig finishes in about 3 s.
- The demo seed gives the planned gig "Blue Light Friday" a finished dig (50 in the pool, 10 on the bench, two 🔥, a lock, three wildcards, the run log); "Rooftop Day Party" is undug.
- The in-memory DB emulates `claim_research_run` and `heartbeat_research_run` via `rpc()`.

## Database

Phase 1's tables plus `supabase/migrations/20261209030500_dig_research_state.sql` (add-only: `research_runs.candidates`, `cursor`, `searches`, `cached_from`, two indexes). Until they're applied every Dig route answers 503 `needs_migration` (logged once), `GET /api/gigs/[id]` returns the gig with `dig: null` + `dig_error`, `GET /api/gigs` returns `dig: null` per gig, and `GET /api/dig/status` reports `paused` with `needs_migration`. Nothing else in the app depends on them. `20261210000000_dig_renumber.sql` adds `dig_renumber`, which reorders a pool or bench in one statement; until it's applied, `renumber` falls back to one update per moved row (logged once).

## Tests

`pnpm test`: every module here has a `*.test.ts`; `research.test.ts` (full dig, resume after a dead worker, brief cache across visitors, failure paths), `streaming.test.ts` (progressive timing), `app/api/gigs/[id]/research/route.test.ts` and `app/api/gigs/[id]/pool/pool-routes.test.ts` (routes, reactions, pool stays at 50, refills). `pnpm test:e2e`: `qa/e2e/dig-api.test.mjs` (API) and `qa/e2e/dig-ui.test.mjs` (the screens). `pnpm test:db`: the migration's assertions.
