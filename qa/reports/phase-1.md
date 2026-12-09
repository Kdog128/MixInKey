# Phase 1 report — foundations

Branch `murmur/phase-1-foundations` (from `murmur/phase-0-baseline`, `origin/main` merged in), PR Kdog128/MixInKey#PHASE1, base `main`. Every number was measured in this VM on 2026-12-09; the "before" column is `origin/main` (7437eae) in the throwaway worktree `/home/murmur/wt-phase1-before` unless noted.

## What changed, and why

1. **Navigation around the cycle.** The app's nav was a flat list of five tools. It now leads with the cycle stages that exist (Dig → `/gigs`, Plan → `/setlist`, Perform → `/perform`) and keeps Compatibility, Favorites, Recommendations and History as a Tools group (`lib/cycle.ts`, `lib/nav-items.ts`, `components/app-sidebar.tsx`, `components/app-mobile-nav.tsx`).
   - **Prep and Review are not in the nav yet.** The owner's rule is that a nav entry leads somewhere useful or isn't shown. `CYCLE_STAGES` gives each stage an `href` or `null`; Phases 4 and 6 switch theirs on.
   - **Phone bar.** `mobileNavLayout()` puts the built stages first, fills up to four slots with tools, and puts the rest in a Tools sheet. Today: Dig · Plan · Perform · Mix · Tools. With all five stages built: the five stages + Tools. The sheet is an opaque popover (Escape closes it and returns focus; tapping outside closes it).
   - **Cycle indicator** (`components/cycle-indicator.tsx`): five steps with done/current/upcoming states, `aria-current="step"` and screen-reader text. Unbuilt stages are dashed, with a "not built yet" note on hover and for screen readers. It has a full variant (gig page) and a compact variant (lists). The brief's Play stage shows as **Perform**; its status stays `played`.
2. **`/perform` launcher** (owner instruction 01:28Z). Pick the Set Planner's working set, a gig (its linked set) or a saved set. The choice is URL state (`lib/perform-pick.ts`: `?set=local|<id>`, `?gig=<id>`), so the Set Planner and gig pages open it preselected.
   - The page renders the phases 10–18 track's `LiveSyncPanel` and `useControllerSync` as they are. Our side: `components/perform-launcher/perform-session.tsx`, remounted per set so each set starts a clean sync session.
   - It also shows a running order with now playing and up next marked.
   - **Set Planner:** the Live sync button and panel are gone. **Perform this set →** opens `/perform?set=local&name=…`, which is exactly the set on screen, not a possibly stale saved copy.
   - None of their files changed. Only the navigation lines of their e2e helper `qa/e2e/live-sync.mjs` moved to the new location, and a stale sentence in `docs/CONTROLLERS.md` ("lives in the Set Planner") was updated.
3. **Gigs.**
   - **Migrations:** four add-only files with ten tables plus `setlists.gig_id`.
   - **Local Postgres harness:** `qa/db/`, run with `pnpm test:db`.
   - **Mock DB:** mirrors the tables and seeds two demo gigs per visitor.
   - **`lib/gigs/`:** Zod-validated `GET/POST /api/gigs` and `GET/PATCH/DELETE /api/gigs/[id]`.
   - **Pages:** `/gigs` and `/gigs/[id]`. You can create a gig, rename it, set the date, start/peak/end times, venue and vibe notes and the brief, link or unlink a saved set (linking moves a digging gig to Plan), change the stage by hand, and delete it after an in-app confirm. Krate used a native `confirm()` for delete.
   - **Before the migration is applied,** the routes answer 503 `needs_migration` (logged once), `/gigs` shows "Gigs need a database update", and `/perform` leaves gigs out. Nothing else touches the new tables.
4. **Shared track model** (fork B): `lib/track.ts` with `Track`, `normalizeTrack`, `trackKey` and `toTrackResult`. `TrackResult` moved there and is re-exported from `components/track-search.tsx`.
   - **Moved onto it:** favorites, the Set Planner's storage, search's favorites list, `metadataToTrackResult`, Recommendations' add-to-set and the Set Planner's add-from-What's-Next.
   - **No behaviour change:** each moved function is tested deep-equal against a verbatim copy of the old code over legacy localStorage and DB shapes.
   - **Not moved (other owners):** `lib/recs/`, `lib/midi/`, What's Next/Bridge internals and `components/compatibility-card.tsx`. They're adapted at their boundaries.
5. **Tests and types** (fork C):
   - Suites for `lib/camelot.ts`, `lib/compatibility-score.ts` and `lib/bridge-path.ts` (tests only), plus `lib/deezer.ts`.
   - The 8 `tsc` errors in our files are fixed.
   - Coverage tooling is set up.
   - `pnpm test:e2e` now starts its own mock-mode server (`qa/e2e/server.mjs`), and there are new navigation, gigs and perform suites.
6. **404 page.** Next's default 404 draws black text on our dark background, so every unknown URL looked like an empty page. `app/not-found.tsx` matches the app and links into the cycle and tools. This was found while making the pairs: it is the "before" of every new route.

## Before/after pairs

Both sides run in mock mode with the same clock (2026-12-09 21:30 PT), seed and per-scene visitor (`qa/run-capture.sh --phase=phase-1 --pairs --base-mock`). The before side is `origin/main` 7437eae. Composites are local in `qa/screenshots/phase-1/` and shared through uploads; every image was inspected before upload.

| # | Change | Viewport | Upload |
| --- | --- | --- | --- |
| 01 | Sidebar organised around the cycle: Dig, Plan, Perform, then the tools (expanded on hover) | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/e745d89f-0df5-4a44-aa6f-33b0d3efb987 |
| 02 | Phone bar Dig · Plan · Perform · Mix + Tools sheet (Favorites, Recommendations, History) | mobile | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/22d294a1-f73a-4b03-998e-b6e3a67d84f6 |
| 03 | Set Planner: Live sync panel (before, opened) → "Perform this set →" button (after) | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/1b903160-1703-4cce-ae76-d3f82a3ccb34 |
| 04 | New `/perform` launcher with the working set, Live sync and running order (before: main's 404) | desktop, full page | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/61e954ee-86ac-4111-82d0-c8ff3f3b1216 |
| 05 | New gig list with each gig's set and compact cycle indicator (before: main's 404) | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/59e569f6-0b08-409d-b3b7-fcfdc36b79af |
| 06 | New gig page: cycle indicator (Dig done, Plan current), linked set, details (before: main's 404) | mobile | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/58ea8d54-8081-402b-a38e-a985fb714a53 |
| 07 | 404 page in the app's style with links into the cycle (before: black text on the dark background) | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/a3626c16-c353-49bd-ac4c-954799444743 |

The "before" halves of 04–07 are all main's 404, which looks empty (pair 07 explains why). That is the base's real state for brand-new routes, so the halves look alike.

## Numbers

| Check | `origin/main` (7437eae) | Phase 1 |
| --- | --- | --- |
| `pnpm test` (Vitest) | 206 tests, 16 files | **433 passed + 2 todo**, 27 files |
| `pnpm test:e2e` | 2 (Live sync; needed a server you started) | **13**, starts its own mock-mode server, 14.5 s |
| `pnpm test:db` (RLS + migration assertions) | n/a | **178 / 178** |
| `npx tsc --noEmit` | 11 errors | **3** (all in `components/compatibility-card.tsx`, not ours) |
| `pnpm lint` | 0 errors / 20 warnings | 0 errors / 20 warnings |
| `lib/` coverage, statements / branches / functions / lines | 56.7 / 48.0 / 68.5 / 58.2 % (4495e88) | **64.6 / 58.4 / 73.1 / 66.0 %** |
| `lib/` coverage without `lib/mock` and `lib/recs` | 32.7 / 30.7 / 39.6 / 34.2 % (4495e88) | **48.8 / 48.6 / 55.0 / 49.9 %** |
| `camelot.ts` · `compatibility-score.ts` · `bridge-path.ts` statements | 49.6 % · 48.4 % · 0 % | 98.3 % · 100 % · 98.1 % |
| Capture console errors (desktop + mobile walk) | 14 (Phase 0) | 18, all pre-existing: 14× Vercel analytics 404 off-Vercel, 4× recently-played 401. None from Phase 1 |

Coverage before was measured by fork C on 4495e88, which is `main` before the Compatibility dashboard merge. That merge adds one small `lib/` module.

**Typecheck errors left for other agents** (`components/compatibility-card.tsx`, `fetchBridgeTracks`; Bridge tracks belong to the recs agent, and the card is the Compatibility dashboard agent's):
- 278:13 TS2322: `{ type: string, … }` is not assignable to `BridgeTracksResponse`.
- 280:39 TS2345: `Promise<{ type: string, … }>` is not assignable to `Promise<BridgeTracksResponse>`.
- 283:5 TS2322: the same as 278.

The fix is `type: (data.type === "partial" ? "partial" : "path") as const` (or annotating the IIFE's return type). `typescript.ignoreBuildErrors` stays on until those are fixed.

## Migrations (apply in this order; files only, never applied to production)

1. `supabase/migrations/20261209020000_cycle_gigs.sql`: `mixinkey_client_id()`, `mixinkey_set_updated_at()`, `gigs`, `setlists.gig_id` (nullable, on delete set null).
2. `supabase/migrations/20261209020100_cycle_dig.sql`: `research_runs` (status, stage, log, counts, input, brief hash, error, attempts, lease owner/expiry, heartbeat; service-role-only `claim_research_run` / `heartbeat_research_run` with `FOR UPDATE SKIP LOCKED`), `gig_pool_tracks`, `gig_bench_tracks`, `track_reactions`, `taste_profiles`.
3. `supabase/migrations/20261209020200_cycle_perform.sql`: `perform_sessions`, `perform_events` (fits Phase 10's `PerformEvent`), `guest_requests`.
4. `supabase/migrations/20261209020300_cycle_share.sql`: `share_tokens` and the STABLE SECURITY DEFINER `shared_gig(token)` (gig + pool JSON, no ids, client ids, bench or notes).

They come after the recs agent's `20261209010000_playlist_scan_cache.sql`.

**RLS:** on for all ten tables, with one policy for `anon, authenticated`: `client_id = mixinkey_client_id()`, the `x-client-id` header (null when missing). Child writes also require the parent gig or session to be the caller's. The server routes use the service key and filter by `client_id` themselves; RLS is defense in depth.

**How they were tested:** `pnpm test:db` (`qa/db/test-migrations.sh`) creates a throwaway PostgreSQL 15 cluster under `/home/murmur/pgdata-phase1-*`. It applies, in order:
1. `bootstrap.sql`: Supabase-like roles, `auth.uid()` stub and default grants, so RLS is the only gate.
2. `baseline-inferred.sql`: today's tables reconstructed from the code comments, plus an `sf7x7_guard` stand-in.
3. Every migration.

It then runs 178 assertions, prints a pass/fail table, and always deletes the cluster. They cover:
- RLS enabled on all ten tables.
- Visitor A vs B isolation for reads, updates, deletes, inserts and cross-gig child writes.
- No header means no access.
- Share tokens: exactly one gig, read-only, no client id; revoked, expired and backup tokens give nothing; an `x-share-token` header alone opens nothing.
- Lease semantics of the claim functions.
- Additive-only: every baseline column unchanged and the sf7x7 stand-in identical.
- FK cascades and set-null.
- Check constraints and the `updated_at` trigger.

A deliberately broken copy (weakened policies, grants and columns) fails 16 assertions and exits 1.

## What was verified, and how

- **Unit:** `pnpm test`, 433 passing. This includes the gig store against the mock DB and against fakes of every missing-table error shape (42P01, 42703, PGRST204, PGRST205), and the route handlers (Zod 400s, 404 across visitors and for non-uuid ids, 503 when the table is missing).
- **Browser:** `pnpm test:e2e`, 13 passing in mock mode (desktop 1440×900 and phone 390×844):
  - navigation and the active state
  - the Tools sheet's keyboard behaviour
  - all 7 pages load with no console errors
  - the full gig lifecycle
  - the needs-migration notice, with `/perform` still working
  - the Set Planner → Perform handoff
  - picker URL state across a reload
  - a fake DDJ-400 driving the running order
  - the existing Live sync suite at its new location
- **DB:** `pnpm test:db`, 178/178.
- **Visual:** every new or changed screen screenshotted on desktop and phone in a live mock-mode server and checked. Fixes from that pass:
  - The Tools sheet was see-through: a backdrop-filter nested in the nav's backdrop-filter can't blur the page. It's now opaque.
  - The running-order card had double padding at `md`.
  - The picker's sr-only radios let the card intercept clicks. Each input now covers its card.
- **Health:** `qa/run-capture.sh --phase=phase-1`: 20 steps ok, 0 failed, 10 skipped (Phase 2–6 stages), with no new console errors (`qa/console/phase-1.log`).

## Judgment calls

- **Prep and Review are hidden from the nav** and shown as upcoming steps in the indicator, rather than linking to a filtered gig list.
- **Dig → `/gigs`:** a gig and its brief are where digging starts. Phase 2 can point Dig at its brief composer.
- **Status meanings:** a gig's status names the stage it is in (digging = Dig, …, played = Perform, reviewed = Review). Linking a set moves digging → planned. Later stages move by hand until Phases 4–6 automate them.
- **Gig ↔ set:** `setlists.gig_id` (a gig can have several sets; the UI shows and performs the newest).
- **Times:** gig times are venue-local wall-clock `time` plus an IANA `timezone` (an end before the start runs past midnight). This avoids timezone shifts on display and gives Phase 14's iCal feed what it needs.
- **Open vocabularies:** `perform_events.type`/`source`, `track_reactions.context`, `research_runs.kind` and `gig_bench_tracks.origin` use a snake_case check instead of a fixed list, so later phases add values without dropping a constraint.
- **The launcher remounts the Live sync session per set:** switching sets means pressing Connect again, which is instant once MIDI is allowed. This keeps sync positions from pointing into the previous set.
- **Base worktree:** pairs ran with the base in mock mode too (new `--base-mock` flag in `qa/run-capture.sh`), so each pair differs only by Phase 1.

## Known limits

- The 3 `tsc` errors in `components/compatibility-card.tsx` remain, so `ignoreBuildErrors` stays on.
- The mock DB has no `rpc()`, so `shared_gig` and `claim_research_run` can only be called on real Postgres (`pnpm test:db`). Phase 2 adds `rpc()` when it uses them.
- `perform_sessions.setlist_id` isn't ownership-checked by RLS. `setlists` predates RLS here, and production RLS on the old tables is unknown. The server route that writes sessions (Phase 5) must check it.
- Pool, bench, reactions, taste, research runs, perform sessions and events, guest requests and share tokens exist only as schema (plus mock tables) until Phases 2–7 build on them.
- `lib/midi/README.md` (phases 10–18 track) still says the panel is used by the Set Planner. Left for that agent; flagged in the PR.
