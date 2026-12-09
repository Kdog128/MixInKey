# Phase 2 report — Dig

Branch `murmur/phase-2-dig` (from `murmur/phase-1-foundations`; `origin/main` had nothing new), Kdog128/MixInKey#15, stacked on Kdog128/MixInKey#12 (still open). Built in two parts on the same branch: **2a** the backend (research engine, durable jobs, caps, pool/bench/reactions/taste APIs), **2b** the screens, e2e and evidence. Every number was measured in this VM on 2026-12-09; "before" is the Phase 1 head (6a3485c) unless noted.

## What changed, and why

### 2a — the backend (details in `lib/dig/README.md`, contract in `docs/DIG_API.md`)

- **Research engine.** Three Perplexity searches in parallel (edits/remixes of known tracks, underground picks, era/throwback picks), shaped by the popularity value and the taste profile, asking for structured JSON; deduped; every candidate then goes through MixInKey's own pipeline (Spotify search → ReccoBeats → `fetchTrackAudioAnalysis` → Deezer preview) and gets a confidence level from how web pages and providers agree. The client speaks Chat Completions (bare Sonar ids, the default `sonar-pro`) or the Agent API (`provider/model` ids), switchable by env.
- **Durable runs: a job table and a worker route, not Vercel Workflow.** A `research_runs` row holds the run (stage, log, counts, candidates, cursor); a step claims it with a 90 s lease, works ~40 s, saves, releases and self-fetches the next step (`after()`); any poll of the gig resumes a run nobody holds. Why not Workflow: a new dependency and a second execution model for state the schema already has; it doesn't run the same way in `next dev`, mock mode or the local Postgres harness, so durability couldn't be tested here; and the UI's state has to live in our tables anyway. The job table is testable (a test kills a worker mid-run and resumes from the cursor) and inspectable with SQL; the cost is owning the lease logic, which `pnpm test:db` covers.
- **Cost guardrails.** Per-visitor and global daily caps (UTC day, counted from runs that spent searches), a cross-visitor brief cache (SHA-256 of brief + settings + taste, 48 h; works while paused), `GET /api/dig/status`.
- **Pool/bench/reactions/taste APIs** with Krate's exact semantics and toasts; bench refills through `lib/recs-client.ts` (interim adapter, see Known limits); `lib/mix-badges.ts` (the brief's seven multi-factor badges); one add-only migration; a mock Perplexity provider that streams a 50-track dig in ~20 s; a demo pool for Blue Light Friday.

### 2b — the screens

1. **Brief composer** (`/gigs/new`): Krate's composer (brief, examples, gig name with the auto-title as placeholder, optional settings open by default with the summary line) plus MixInKey's **popularity slider**, **tracks I already want** through the existing track search, and date and venue. Only touched settings are sent. **Build the 50** creates the gig and starts research. While research is paused (no key, a daily cap) the composer says so with the server's reason and the button reads **Save the gig** — it still tries research, because an identical brief can be served from the cache while paused; the gig page then explains the pause.
2. **Seed one track** (`/gigs/new?from=track`): pick a track (BPM/key/genres from `/api/spotify/features`), six emoji questions one per step with Back, the brief they build shown before **Build the 50**. Both ways in are a two-link switch at the top of `/gigs/new` and on `/gigs`.
3. **Research on the gig page** (`useGigDig`): `GET /api/gigs/[id]` every 2.5 s while `dig.poll`; tracks land as they verify, with skeleton rows under them, the stage, Krate's counters, progress ("22 of 66 candidates checked") and "Your gig is safe; research keeps running on the server." The research log follows new lines; research notes sit under it. Failures show the run's exact copy ("Nothing verified. Check the research log, then re-dig." etc.). **Re-dig (keeps 🔒 + 🔥)** waits while research is paused (re-digs always search). A failed poll keeps the last data and says the gig is safe.
4. **Pool of 50**: artwork that plays the 30-second preview (one shared player bar; Deezer previews through `POST /api/deezer/preview`), title + mix + ✨ wildcard, artist + why it fits, the confidence dot whose popover lists every source (web links and provider readings), Energy / Dance chips, BPM, Camelot, lock, 🔥 👍 👎 🧊. The Sort menu has the four orders; Transitions shows the multi-factor badges between rows, coloured by how hard the blend is (Krate's were uncoloured). Drag to reorder; drop a bench track on a row to promote it into that slot.
5. **Bench and reactions**: "Might also work" as a sticky column (desktop) or a bottom sheet behind a **Bench (n)** pill (phones), **+ Pool**, "Filling…" while refilling; every mutation swaps in the returned `DigView`, shows the API's Krate-voice toast and highlights the replacement for 2.2 s; "Bench couldn't refill" when a refill finds nothing. Toasts: `components/ui/toast.tsx` on base-ui Toast (already a dependency), stacking three (Krate showed one at a time).
6. **One thumb on phones**: rows lay out by container width — one line in the desktop pool; stacked in the bench and on phones, with the drag handle, number and lock bottom-left and the four reactions bottom-right as 44 px targets. No hover-only control: the confidence popover opens on tap, reaction meaning is in the accessible name and the toast.
7. **Taste** (`/taste`, a Tools item): Krate's ten questions one per step, retake pre-filled; then **What MixInKey knows about you** with the answers (Retake) and the learned 🔥/🧊 signals (Reset).
8. **Gig list**: pool size / "Researching · n/50" / "Not dug yet" on each card; the list polls every 3 s while something researches.
9. **Popularity slider elsewhere**: heading track-search results (Compatibility, Set Planner, the composer) and on Recommendations (the route now passes each track's cached popularity through; the recs-owned ranking is untouched). Bridges: coordinated with the recs agent, not touched.
10. **Deployment reality**: before the Dig migration, the gig page keeps working and shows "Dig needs a database update" (e2e intercepts the response to prove it); `/gigs` cards skip the pool line.

Design-system notes: everything uses the zinc cohesive cards, the purple→blue gradient, `PageHeader` with `GradientFlowIcon` (new `sliders-horizontal` mask for Taste), the mosaic background, lucide icons and base-ui primitives (Slider, Menu, Switch, Popover, Tooltip, Toast) styled after the existing accent/secondary buttons and the Set Planner rows. Focus rings are visible on every custom control.

## Before/after pairs

Both sides run in mock mode with the same clock (2026-12-09 21:30 PT), seed and per-scene visitor (`qa/run-capture.sh --phase=phase-2 --pairs --base-mock --base-dir=/home/murmur/wt-phase2-before --base-ref=origin/murmur/phase-1-foundations`). The before side is the Phase 1 head 6a3485c. New screens show what the same route did on Phase 1. Every composite was inspected before upload.

| # | Change | Viewport | Upload |
| --- | --- | --- | --- |
| 01 | Brief composer at `/gigs/new` (before: an unknown gig on Phase 1) | desktop, full page | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/69c0498c-b0c7-44e2-bcbc-551081a13c59 |
| 02 | Seed one track → six emoji vibe questions | mobile | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/46534987-8d90-49eb-a7db-61e30120c0d0 |
| 03 | Research streaming mid-run: stage, counters, progress, "Your gig is safe…", log, rows + skeletons | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/0dc0fd14-86fc-4bc6-addd-7d06c92c02dd |
| 04 | Finished pool of 50 and the bench | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/33cc8989-9982-4811-b98b-a0f58dc006c4 |
| 05 | Phone, one thumb: 🧊 → toast, replacement highlighted, pool still 50, Bench pill | mobile | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/1835e6f2-25d8-4eab-8ec4-518fe44235b6 |
| 06 | Sorted around the Camelot wheel, Transitions on, preview player | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/a3c600a0-5da7-477c-ac1b-ecdcab6e7b74 |
| 07 | Taste quiz (before: the 404) | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/59a2c6d5-2b36-4504-9882-15f1b3b84328 |
| 08 | What MixInKey knows about you: learned signals + Reset (before: the 404) | mobile | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/9f488e30-e3d5-45f6-bc99-712605f02c89 |
| 09 | Gig list: both ways in replace the form; pool size per gig | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/cd297d35-57eb-492d-b54a-6b3518f08c08 |
| 10 | Popularity slider on track search results | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/a9ee3572-b3e7-470f-a6ba-6abb0c4ac871 |
| 11 | Popularity slider on Recommendations | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/2f983843-3d66-4b61-a560-2fb192e70e1b |

Not pictured (no distinct visual, or covered by e2e instead): the research-paused notice (e2e drives a visitor through the daily cap), "Dig needs a database update" (e2e), the Taste item in the sidebar (visible in 07's collapsed sidebar), long `PageHeader` titles wrapping.

## Numbers

| | Phase 1 head | After 2a | After 2b |
| --- | --- | --- | --- |
| `pnpm test` (Vitest) | 433 + 2 todo | 567 + 2 todo | 583 + 2 todo |
| `pnpm test:db` (migration/RLS assertions) | 178 | 187 | 187 |
| `pnpm test:e2e` (mock mode, own server) | 13 | 15 | 21 |
| `pnpm lint` | 0 errors / 20 warnings | 0 / 20 | 0 / 20 |
| `tsc --noEmit` errors | 3 (compatibility-card) | 3 | 3 |
| Mock dig, first / 50th track in the pool | — | 2.5 s / 23.6 s | same (UI polls every 2.5 s) |
| Capture walk (`qa/capture.mjs`, both viewports) | 20 ok / 10 skipped | — | 32 ok / 0 failed / 4 skipped (Prep, Review) |
| Console errors in the capture walk | 18, all pre-existing | — | 26, all pre-existing (Vercel analytics 404 off-Vercel ×20, recently-played 401 ×6); 0 page errors |

New e2e (`qa/e2e/dig-ui.test.mjs`): brief → research → pool of 50 → 🔥 / 👍 / 👎 / 🧊 → the bench keeps the pool at 50 → + Pool ("Pool stays at 50") → lock disables skip/ice → sort by BPM (asserted ascending) → Transitions badges → preview player → confidence sources → pool size on the gig list; seed one track → six answers → the brief → research → seed in the pool; taste quiz → profile → reset → retake pre-filled; phone: 44 px reaction targets, bench sheet + Pool; research paused (visitor cap) → "Save the gig" → gig page explains; Dig migration missing → gig page still loads. Phase 1's lifecycle test now creates its gig from the composer. New unit tests: `lib/dig/view.test.ts` (12), `lib/popularity.test.ts` (4).

## Migrations (apply in this order)

1. `supabase/migrations/20261209020000_cycle_gigs.sql` (Phase 1)
2. `supabase/migrations/20261209020100_cycle_dig.sql` (Phase 1)
3. `supabase/migrations/20261209020200_cycle_perform.sql` (Phase 1)
4. `supabase/migrations/20261209020300_cycle_share.sql` (Phase 1)
5. `supabase/migrations/20261209030500_dig_research_state.sql` (Phase 2: `research_runs.candidates`, `cursor`, `searches`, `cached_from` + two indexes; add-only)

Tested with `pnpm test:db` on a throwaway Postgres 15 (187/187). Not applied to production. Until they are, Dig answers `needs_migration` and the rest of the app works.

## Env vars

| Var | Default | Meaning |
| --- | --- | --- |
| `PERPLEXITY_API_KEY` | — | Research is paused without it (saved pools still work). Never logged. |
| `PERPLEXITY_MODEL` | `sonar-pro` | Bare Sonar id → Chat Completions; `provider/model` (e.g. `perplexity/sonar`) → Agent API. |
| `PERPLEXITY_TIMEOUT_MS` | `50000` | Per search. |
| `DIG_DAILY_CAP_PER_VISITOR` | `5` | Spending runs per visitor per UTC day; `0` disables research. |
| `DIG_DAILY_CAP_GLOBAL` | `100` | The hard daily spending limit for the site. |
| `DIG_CACHE_TTL_HOURS` | `48` | Brief cache lifetime; `0` turns it off. |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | — | Lets the worker's self-fetch through deployment protection on preview deploys. |

## Judgment calls (also in `qa/LOG.md`)

- The composer lives at `/gigs/new` (both ways in), so the Dig stage keeps `href: "/gigs"`; Taste is a Tools item at `/taste`.
- The quiz isn't forced on first visit (Krate's was); the composer links it while incomplete.
- While paused, "Save the gig" still tries research (brief-cache hits run while paused).
- The seed flow shows the brief it wrote before digging.
- Polling continues in hidden tabs (a poll also resumes a run whose worker died).
- Inline source links show only on very wide rows; the confidence popover lists every source (rows stayed two lines instead of three).
- `PageHeader` titles wrap to two lines instead of truncating (found with "What MixInKey knows about you" on phones).
- Dev-only finding: adding app routes while `next dev` runs resets `process.env` (Next's client-router-filter change forces `loadEnvConfig`), dropping mock mode's placeholder keys until a restart. Fresh servers, e2e and builds are unaffected.

## Known limits

- **Real Perplexity was never called** (no key in this VM). Everything here is verified in mock mode; verify a live dig on a preview deploy with `PERPLEXITY_API_KEY` set.
- **Bench refills use the interim recs adapter.** `lib/recs-client.ts` calls the recs agent's `recommendNextTracks` read-only until their `getRecommendations()` is posted; swapping is a one-file change. In mock mode refilled bench tracks come from the recs engine's own catalog and have no Deezer preview.
- **Read-only share page not built** (the `shared_gig()` function exists); moved to Phase 6 with the tracklist page.
- Learned artist/style names show folded to lower case (how 2a stores them).
- Energy/danceability on the Compatibility results is the dashboard agent's to wire (the chips component is ready); bridges' popularity filter is the recs agent's.
- `components/compatibility-card.tsx` still has its 3 `tsc` errors (another agent's file).
