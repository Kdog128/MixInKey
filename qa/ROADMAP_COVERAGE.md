# Roadmap coverage — DJ set cycle track (phases 0–9)

One row per item in "The full roadmap" of `qa/CYCLE_BRIEF.md`, plus each phase's numbered deliverables that no roadmap bullet already covers. Updated at the end of every phase. No item is dropped silently: anything not shipped says which phase owns it, or why it's partial or blocked.

**Status legend**
- `shipped`: in a pushed PR (or already on `main` before this run, with the evidence named in Notes), verified as described in that phase's report.
- `partial`: some of it shipped; Notes say what's missing.
- `blocked`: can't be built honestly; Notes say why and what was built instead.
- `planned`: not started; Phase says which phase owns it.

**Coordinated** in Notes means the item lives in another agent's territory, so this track calls into it or builds only the reusable pieces: the recommendation engine (`lib/recs/`, What's Next, Bridge tracks; owner instruction 2026-12-09 00:26Z, consumed through `getRecommendations()`), the phases 10–18 track (MIDI, key shift, Rekordbox history, venues, gig sync, Beatport, mashups, studio, RMX) and the "Compatibility dashboard" agent (`components/compatibility-card.tsx`) — owner instruction 2026-12-09 01:28Z; see `qa/CYCLE_HANDOFF.md`.

**Counts** (as of Phase 1, Kdog128/MixInKey#PHASE1)

| Section | Rows | shipped | partial | blocked | planned |
| --- | --- | --- | --- | --- | --- |
| Product Spec (stages 1–5) | 21 | 1 | 0 | 0 | 20 |
| Bug Log | 2 | 0 | 0 | 0 | 2 |
| Build Log | 8 | 2 | 0 | 0 | 6 |
| Ideas Backlog | 35 | 1 | 0 | 0 | 34 |
| Phase deliverables not covered above | 47 | 13 | 1 | 0 | 33 |
| **Total** | **113** | **17** | **1** | **0** | **95** |

Phase 1 shipped 6 rows (cycle navigation + indicator, gigs + migrations, shared track model, e2e + lib tests, the `/perform` launcher with Live sync moved out of the Set Planner, and the styled 404; the last two are new rows) and 1 partial (tsc: 8 of 11 errors fixed; the other 3 are in another agent's file). The Build Log's collapsible Compatibility headers shipped in Kdog128/MixInKey#10 by the Compatibility dashboard agent. Earlier: 7 Phase 0 rows in Kdog128/MixInKey#2, and 3 rows that were already on `main` (typeahead search, comparison history ×2).

## From the Product Spec

| Item | Source | Phase | PR | Status | Notes |
| --- | --- | --- | --- | --- | --- |
| Energy and danceability next to BPM and key wherever the data exists | Spec, Stage 1 | 2 | — | planned | Phase 2 item 9 (track cards). ReccoBeats is the only current provider that returns them; Essentia can estimate them. On the Compatibility results it's inside `components/compatibility-card.tsx`: coordinated with the Compatibility dashboard agent (owner 01:28Z); this track builds a shared chip and the track-card side. The shared `Track` (Phase 1) carries `energy`/`danceability` on a 0–1 scale. |
| Popularity slider (underground ↔ mainstream) on search and Dig research | Spec, Stage 1 | 2 | — | planned | Phase 2 item 8: brief screen, research prompts, pool ranking, search. |
| Popularity filter on recommendations and bridges | Spec, Stage 1 | 2–3 | — | planned | coordinated — recs agent owns `lib/recs/`; consumed via `getRecommendations()`. We pass the slider value; the recs agent applies it on bridges and What's Next. |
| Recently played tracks fill in when you click into search | Spec, Stage 1 | 7 | — | planned | Needs Spotify OAuth. Today every focus on an empty search box calls `/api/spotify/recently-played` and gets a 401 (BASELINE issue 6). Phase 7 fixes it properly. |
| Seed one track → vibe questions (buttons + emoji) → starting set | Spec, Stage 2 | 2 (+3) | — | planned | Phase 2 item 7 turns the answers into a brief and runs research; Phase 3's "Build a set from this pool" turns the pool into the set. |
| Spotify history integration | Spec, Stage 2 | 7 | — | planned | Spotify OAuth (PKCE) with `user-read-recently-played` and `user-top-read`. Behind a flag, tested with mocks, setup documented. |
| Typeahead search | Spec, Stage 2 | — | `main` (pre-existing) | shipped | Already on `main`: `components/track-search.tsx` searches as you type (350 ms debounce), on Compatibility and in the Set Planner's Add Track. Phase 0 drives it in mock mode (pair 01 types "low tide" and picks from the dropdown). Phase 8 retunes the debounce to ~800 ms and adds an in-memory cache. |
| Energy Arc updates live while you drag | Spec, Stage 2 | 3 | — | planned | Today the arc redraws on drop (`onDragEnd` in `components/setlist-track-list.tsx`), not during the drag. |
| 🔥/❄️ feedback buttons | Spec, Stage 3 | 2 (+3) | — | planned | Phase 2 reactions (🔥 keep + more like this, 🧊 remove + less like this); Phase 3 reuses them in the planner. |
| Set fatigue detection (~15 min of nonstop bangers) | Spec, Stage 3 | 3 (+5) | — | planned | Phase 3 item 10 in the planner (configurable threshold, links to a fix); Phase 5 shows it live as a quiet chip. |
| BPM fatigue and key fatigue alerts | Spec, Stage 3 | 3 (+5) | — | planned | BPM: too long within ±2 BPM. Key: too long in one area of the wheel. Configurable thresholds. |
| Time awareness (peak-hour countdown from gig start/end) | Spec, Stage 3 | 3 (+5) | — | planned | Phase 3 shows where the set's peak lands against the planned peak hour; Phase 5 adds the live countdown. Phase 1 added `gigs.start_time/end_time/peak_time/timezone` for it. |
| Crowd tap reactions | Spec, Stage 3 | 5 (+6) | — | planned | 🔥 / ❄️ / 🙌 on the guest request page, live meter for the DJ, saved to `perform_events`; Phase 6 shows them in the review. |
| Chill mode (full-screen visualizer, music, recommendations, QR requests) | Spec, Stage 4 | 5 | — | planned | Phase 5 item 7. Preview playback in mock mode; Spotify Web Playback SDK behind a flag (needs OAuth + Premium). Rolling recommendations: coordinated — recs agent owns `lib/recs/`; consumed via `getRecommendations()`. |
| Perform mode dual view (DJ dashboard + crowd visualizer) | Spec, Stage 4 | 5 | — | planned | Phase 5 items 3 and 6: second window over `BroadcastChannel`, other devices over Supabase Realtime via a share token, "connected" status and auto-reconnect. |
| Color-language arc (blue building, red peak, purple comedown) | Spec, Stage 4 | 3 (+5) | — | planned | Phase 3 item 9 (option beside the cool-to-warm line); Phase 5 reuses it with a "you are here" marker. |
| Set progress indicator | Spec, Stage 4 | 5 | — | planned | Phase 5 item 8. |
| Rate the set 1–5 and add notes | Spec, Stage 5 | 6 | — | planned | Ratings feed pattern recognition ("your 5-star sets peak later"). |
| Track graveyard: "never play again" and "always play" | Spec, Stage 5 | 6 | — | planned | Phase 6 item 7: editable from the review and any track card; affects research, bench ranking and recommendations (the last two via `getRecommendations()` inputs). |
| Pattern recognition over time | Spec, Stage 5 | 6 | — | planned | Phase 6 item 2: keys and key moves, BPM ramp, most-played, always-iced, off-plan habits, as plain-English insight cards that feed the taste profile. |
| Export to a Spotify playlist | Spec, Stage 5 | 7 | — | planned | `playlist-modify-public` scope; feeds the Spotify → Soundiiz → Beatport step. Behind a flag, tested with mocks. |

## From the Bug Log

| Item | Source | Phase | PR | Status | Notes |
| --- | --- | --- | --- | --- | --- |
| Energy Arc Y-axis range too wide | Bug Log | 3 | — | planned | Fix `computeYAxisRange` in `components/energy-arc.tsx` only. Measured in `qa/BASELINE.md`: 128–136 BPM draws a 118–146 axis (3.5× the track span); a 5 BPM spread gets no padding at all. Before/after with 4, 8 and 20 tracks. |
| Energy Arc clips the last track with 6+ tracks | Bug Log | 3 | — | planned | After the Y-axis fix, together with the 160 px/track scroll. Measured: 5 of 8 nodes visible on desktop, 2 of 8 on mobile. Apply on a clean base (an earlier attempt was reverted to `3cfa62c`). |

## From the Build Log

| Item | Source | Phase | PR | Status | Notes |
| --- | --- | --- | --- | --- | --- |
| "Add to Set" button on bridge track cards | Build Log | 3 | — | planned | coordinated — recs agent owns `lib/recs/`; consumed via `getRecommendations()`. The bridge section of `components/compatibility-card.tsx` is theirs; agree on the change on the PR thread before touching it. |
| Collapsible section headers on Compatibility results | Build Log | — | Kdog128/MixInKey#10 | shipped | Owned by the "Compatibility dashboard" agent (owner instruction 2026-12-09 01:28Z); shipped in Kdog128/MixInKey#10 (`components/collapsible-section.tsx`). Defaults follow the owner's follow-up there (some sections start collapsed), not the Build Log's "all open by default". Not built by this track. |
| Analysis timeout 8 s → ~12 s with "still analyzing…" | Build Log | 8 | — | planned | BASELINE issue 8: the server features budget is 6 s (`FEATURES_OVERALL_TIMEOUT_MS`) and Deezer gets 8 s per fetch; the client has no "still analyzing" state. |
| Spotify search debounce ~800 ms + in-memory search cache | Build Log | 8 | — | planned | Current debounce is 350 ms, no cache. |
| Wire up the comparisons table (recently compared tracks), or confirm History covers it | Build Log | — | `main` (pre-existing, `4441855`) | shipped | History covers it. There is no `comparisons` table in the code; the table is `comparison_history`. Compatibility POSTs every scored pair to `/api/history` (`app/page.tsx`), which dedupes the same pair within 10 minutes (`lib/comparison-history.ts`). The History page (`app/history/page.tsx`) lists the visitor's last 50, newest first, with artwork, score, Camelot keys and relative time, and clicking a row reopens the pair on Compatibility. Phase 0 confirmed it in mock mode (pair 02). |
| Evaluate Turbopack vs Webpack | Build Log | 8 | — | planned | Reproduce or rule out the corrupted-cache panics, recommend one with evidence, switch only if clearly better. Phase 0 builds and dev runs used Turbopack without a panic. |
| Rekordbox XML import | Build Log | 3 | — | planned | Parsed in the browser into a set or a gig pool; each track enriched through the pipeline. Can't be tested against a real Rekordbox export without the owner's library; fixtures follow the documented schema. Parser goes in a reusable `lib/rekordbox/` module so Phase 12 (Rekordbox *history* import, phases 10–18 track) reuses it (owner 01:28Z). |
| Supabase Auth: optional accounts + one-time `client_id` claim | Build Log | 7 | — | planned | Guest mode keeps working. Claim is idempotent and race-safe, with tests. |

## From the Ideas Backlog

| Item | Source | Phase | PR | Status | Notes |
| --- | --- | --- | --- | --- | --- |
| Glowing Camelot wheel | Ideas: Design | 3 | — | planned | Phase 3 item 5. Inside the Compatibility card it's coordinated with the Compatibility dashboard agent (owner 01:28Z): Phase 3 builds a reusable glowing variant in `components/camelot-wheel.tsx` and leaves the wiring inside the card to them. |
| Album artwork as a blurred background on cards | Ideas: Design | 3 | — | planned | Phase 3 item 5. |
| Rich dark texture instead of flat black | Ideas: Design | 3 | — | planned | Phase 3 item 5. |
| BPM tap tempo | Ideas: Design | 4 | — | planned | Phase 4 item 4: anywhere a BPM is shown. Phase 5 reuses tap-to-resync for the BPM clock. |
| Set Planner rows: artwork across the row at 15–20% opacity with a dark overlay | Ideas: Set Planner rows | 3 | — | planned | Phase 3 item 5. |
| Multi-factor mix badges (Smooth Mix … Energy Drop) | Ideas: Mix badges | 3 | — | planned | Pure rule table in `lib/`, every rule unit-tested, replacing the BPM-only logic in `components/mix-badges.tsx` everywhere (planner, pool transitions, Perform up-next). |
| Energy Arc: maximize into a full-screen pop-up | Ideas: Energy Arc | 3 | — | planned | |
| Energy Arc: horizontal scroll at 160 px per track | Ideas: Energy Arc | 3 | — | planned | After the Y-axis fix (Bug Log). Today `MIN_PX_PER_TRACK` is 120 with no scroll cue. |
| Energy Arc: node ring colored by next-transition compatibility | Ideas: Energy Arc | 3 | — | planned | |
| Energy Arc: auto-scroll to a newly added track | Ideas: Energy Arc | 3 | — | planned | |
| Energy Arc: line colored cool-to-warm as energy builds | Ideas: Energy Arc | 3 | — | planned | |
| Energy Arc: visible cue for the drag-to-adjust handle | Ideas: Energy Arc | 3 | — | planned | |
| Energy Arc: mini Camelot wheel pop-up on node hover | Ideas: Energy Arc | 3 | — | planned | |
| "Tracks that would fit your set" (badge pre-calculated, Perfect Match first, one-click add, BPM direction) | Ideas: Recommendations | 3 | — | planned | coordinated — recs agent owns `lib/recs/`; consumed via `getRecommendations()`. Candidates come from the engine; this track shows them with its own mix badges and BPM direction and filters by pool/bench, graveyard and the popularity slider. Until the interface is posted, a labelled stub behind `lib/recs-client.ts`. |
| Last.fm `artist.getSimilar` / `track.getSimilar` / `artist.getTopTracks` for discovery | Ideas: Recommendations | 3 | — | planned | coordinated — recs agent owns `lib/recs/`; consumed via `getRecommendations()`. What's Next on `main` already uses Last.fm similar tracks and similar artists' top tracks (Kdog128/MixInKey#3, recs agent). Spotify `/recommendations` and `/audio-features` stay unused (deprecated). |
| Hybrid placeholder pool (cached tracks + hard-coded seed) | Ideas: Placeholder pool | 3 | — | planned | Phase 3 item 7. The hard-coded pool stays as seed and fallback. Mock mode's `MOCK_SEED=cache` already fills `tracks_cache` from the catalog to exercise it. |
| Recently played tracks auto-filled into search | Ideas: Stage 2–6 | 7 | — | planned | Same feature as the Stage 1 row; needs Spotify OAuth, best effort. |
| Collaborative playlist for parties | Ideas: Stage 2–6 | 5 | — | planned | Phase 5 item 5: shareable link where friends add to a gig's pool, moderated by the DJ. |
| Guest requests via QR code | Ideas: Stage 2–6 | 5 | — | planned | Phase 5 item 4: public request page, rate limiting, profanity filter, requests scored against what's playing and the rest of the set. |
| Track graveyard visualization | Ideas: Stage 2–6 | 6 | — | planned | Phase 6 item 3: iced, skipped and never-played tracks, with "bring back". |
| Mobile crowd-facing display | Ideas: Stage 2–6 | 5 | — | planned | Phase 5 item 3: crowd screen with visualizer, optional now-playing and request QR. |
| Waveform preview on hover | Ideas: Stage 2–6 | 4 | — | planned | Generated client-side from the 30 s preview and cached. |
| Set sharing with other DJs (1001Tracklists-style tracklist page) | Ideas: Stage 2–6 | 6 | — | planned | Phase 6 item 4: read-only, token-based; artwork, timestamps, BPM/key, optional SoundCloud/Mixcloud embed. |
| Rekordbox export | Ideas: Stage 2–6 | 4 | — | planned | Rekordbox XML validated against the documented schema, with Krate's library-path and filename-pattern settings (`qa/KRATE_SPEC.md` §9). USB/XDJ-XZ notes. Can't be verified in real Rekordbox in this VM. Serializer in `lib/rekordbox/`, shared with Phase 12 (owner 01:28Z). |
| Local file scanner (tracks I already own) | Ideas: Stage 2–6 | 4 | — | planned | Phase 4 item 2: File System Access API with file-input fallback; tags read in the browser; files never leave it. |
| Key/BPM detection from an uploaded audio file | Ideas: Stage 2–6 | 4 | — | planned | Phase 4 item 3: Essentia in a Web Worker with progress; user confirms before replacing a low-confidence value. |
| Beatport wishlist / buy list | Ideas: Stage 2–6 | 4 (+7) | — | planned | Phase 4: buy list (HTML/CSV of Beatport search links, only tracks not owned). Phase 7: "export to Beatport-compatible list". Beatport has no public write API, so no direct wishlist sync; explained in the UI. Owner 01:28Z: Phase 7's "Beatport wishlist" is owned by Phase 15 (Beatport cart & exact-release buy list, phases 10–18 track) — coordinated, not built here; Phase 4 keeps the simple search-link buy list and library match that Phase 15 builds on. |
| Festival Match (my taste vs a lineup) | Ideas: Stage 2–6 | 7 | — | planned | Paste a lineup (or research a festival URL via Perplexity); must-see / maybe / skip with reasons. |
| Future vision: Perform mode with a live visualizer | Ideas: Future vision | 5 | — | planned | See the Phase 5 rows below (visualizer engine, presets, Perform dashboard). |
| Future vision: post-set review with pattern recognition | Ideas: Future vision | 6 | — | planned | See the Phase 6 review-page row and the Stage 5 pattern-recognition row. |
| Personalized bridges (seed bridges with Spotify recent/top tracks) | Ideas: Personalized bridges | 7 | — | planned | coordinated — recs agent owns `lib/recs/`; consumed via `getRecommendations()`. This track supplies the OAuth-backed seeds (Phase 7); the engine uses them. |
| Last.fm `user.getTopArtists` for personalization | Ideas: Last.fm | 7 | — | planned | Optional; the user enters a Last.fm username. Feeds the taste profile. |
| Genres from Spotify `/me/top/artists` | Ideas: Genres | 7 | — | planned | When Spotify OAuth is connected. |
| Comparison history and recently compared tracks | Ideas: Comparison history | — | `main` (pre-existing, `4441855`) | shipped | Same evidence as the Build Log row: Compatibility writes `comparison_history`, History lists and reopens recent pairs. Phase 0 confirmed it in mock mode (pair 02). |
| SoundCloud and Hypeddit links on tracks (link out only) | Ideas: More sources | 7 | — | planned | Found through research; no downloading, nothing behind a login. |

## Phase deliverables not covered above

| Item | Source | Phase | PR | Status | Notes |
| --- | --- | --- | --- | --- | --- |
| Install, build, run, lint; record failures | Phase 0.1 | 0 | Kdog128/MixInKey#2 | shipped | `qa/BASELINE.md`: build OK but `ignoreBuildErrors` hides 11 tsc errors; `pnpm lint` failed on `main` (no ESLint). |
| ESLint so `pnpm lint` runs | Phase 0.1 | 0 | Kdog128/MixInKey#2 | shipped | ESLint 9 flat config with `eslint-config-next`: 0 errors, 20 warnings. Two React Compiler rules are warnings, not errors (`qa/BASELINE.md`). |
| Vitest and `pnpm test` | Phase 0 (tooling) | 0 | Kdog128/MixInKey#2 | shipped | Phase 0's 40 mock-mode tests; 137 in total when Kdog128/MixInKey#2 merged (with Phase 11 and the What's Next fix), 201 after `main`'s Phase 10 and recs-2 work. Phase 1 adds the first `lib/` suites for the cycle. |
| Mock mode (`MOCK_APIS=1`) for the existing providers | Phase 0.2 | 0 | Kdog128/MixInKey#2 | shipped | Fetch interceptor from `instrumentation.ts` with API-shaped fixtures for 10 providers (Spotify accounts + Web API, iTunes, ReccoBeats, GetSongBPM, SoundNet, MusicBrainz, AcousticBrainz, Last.fm, Deezer); in-memory supabase-js DB with a per-visitor demo seed; runtime SVG covers and synthesized WAV previews; `MOCK_FAIL`, `MOCK_SEED`, `MOCK_LATENCY`, `MOCK_LOG`, `MOCK_DB_FILE`, `MOCK_NOW`. Unknown hosts are refused. Includes the fix for a dev-server leak to the real APIs. The recs engine keeps its own fixtures (known gap, raised on Kdog128/MixInKey#2). |
| QA capture tooling (`qa/capture.mjs`, `qa/pairs.mjs`, `qa/run-capture.sh`) | Phase 0.3 + screenshot rules | 0 | Kdog128/MixInKey#2 | shipped | Full-cycle walker (later steps skip until their pages exist), before/after pair tool with frozen clock, seed, client_id and motion, and a foreground build → start → capture → stop script. Console logs in `qa/console/`. |
| Full page × state screenshot matrix | Phase 0.3 | 9 | — | planned | Deferred by the owner's screenshot override (2026-12-09 00:13Z): Phase 0 shares only before/after pairs of its own changes. `qa/capture.mjs` already walks every existing page and state on desktop and mobile (kept local). Phase 9 runs and shares the full matrix. |
| Krate teardown and `qa/KRATE_SPEC.md` | Phase 0.4 | 0 | Kdog128/MixInKey#2 | shipped | 728-line spec: routes, screens, states, copy, API surface, data model, reaction semantics, quiz, export settings, quirks, and a feature → MixInKey mapping that respects the recs boundary. 64 reference screenshots stay outside the repo. |
| `qa/BASELINE.md` (what works, console errors, top 10 issues) | Phase 0.5 | 0 | Kdog128/MixInKey#2 | shipped | Includes measured Energy Arc bugs and the GetSongBPM key printed to logs (issue 1). |
| Cycle navigation (Dig, Plan, Prep, Play, Review) + cycle indicator | Phase 1.1 | 1 | Kdog128/MixInKey#PHASE1 | shipped | Sidebar: a Cycle group (Dig → `/gigs`, Plan → `/setlist`, Perform → `/perform`; the brief's Play is labelled Perform per the owner) and a Tools group (Compatibility, Favorites, Recommendations, History). Phone: Dig · Plan · Perform · Mix + a Tools sheet. Prep and Review aren't in the nav until Phases 4/6 build them (owner: no dead-end nav entries); `lib/cycle.ts` gives them an href then. `components/cycle-indicator.tsx` (full + compact, current/done/upcoming, accessible labels) shows all 5 stages, unbuilt ones dashed. e2e: `qa/e2e/navigation.test.mjs`. Pairs 01–02. |
| Gig as the core object + migrations (10 tables, RLS by `client_id`) | Phase 1.2 | 1 | Kdog128/MixInKey#PHASE1 | shipped | Migrations `20261209020000_cycle_gigs` → `…020100_cycle_dig` → `…020200_cycle_perform` → `…020300_cycle_share` (files only; not applied to production). RLS on all 10 tables via `x-client-id`; share reads only through the SECURITY DEFINER `shared_gig()`; research runs have a lease/heartbeat and service-role-only claim functions. `pnpm test:db`: 178/178 assertions on a throwaway PG 15. `lib/gigs/` + `GET/POST /api/gigs`, `GET/PATCH/DELETE /api/gigs/[id]` (Zod), `/gigs` and `/gigs/[id]` (create, rename, date/times, notes, brief, link a saved set → Plan, stage select, delete), graceful "needs a database update" state. Pool/bench/reactions/etc. tables exist for Phases 2–7; their UI comes with those phases. Pairs 05–06. |
| Shared track model and normalizer | Phase 1.3 | 1 | Kdog128/MixInKey#PHASE1 | shipped | `lib/track.ts` (`Track`, `normalizeTrack`, `trackKey`, `toTrackResult`; `TrackResult` moved there). Favorites, Set Planner storage, search's favorites list, `metadataToTrackResult`, Recommendations and the Set Planner's add-from-What's-Next run through it; each moved function is tested deep-equal against the old code over legacy localStorage/DB shapes. Not migrated (other owners; adapted at their boundaries): `lib/recs/`, `lib/midi/`, What's Next/Bridge internals, `components/compatibility-card.tsx`. |
| Playwright e2e (`pnpm test:e2e`) in mock mode + tests for `camelot`, `compatibility-score`, `bridge-path` | Phase 1.4 | 1 | Kdog128/MixInKey#PHASE1 | shipped | `pnpm test:e2e` starts the app in mock mode itself (`qa/e2e/server.mjs`, `--test-global-setup`) unless BASE_URL is set: 13 tests (navigation desktop + phone, gigs lifecycle + needs-migration + unknown id, `/perform` + Set Planner button, Live sync at its new home, 404). Vitest: `lib/camelot.test.ts` (43 + 1 todo), `lib/compatibility-score.test.ts` (11), `lib/bridge-path.test.ts` (18 + 1 todo, tests only). Total 206 → 433 tests. `lib/` coverage 56.7% → 64.6% statements (`pnpm test:coverage`). |
| Fix the 11 tsc errors and stop ignoring build errors | Phase 0 finding → Phase 1 | 1 | Kdog128/MixInKey#PHASE1 | partial | 8 fixed in our files (`lib/audio-analysis.ts` 1, `lib/deezer.ts` 2, `lib/tracks-cache.ts` 5), no behaviour change; `tsc --noEmit` 11 → 3. The 3 left are in `components/compatibility-card.tsx` (`fetchBridgeTracks`, Bridge tracks: recs agent + Compatibility dashboard agent), so `typescript.ignoreBuildErrors` stays on until they're fixed. New `pnpm typecheck`. |
| Brief screen (plain English, gig name, chips, examples, "tracks I already want") | Phase 2.1 | 2 | — | planned | |
| Research engine (3 parallel Perplexity searches, every candidate through the pipeline, confidence + sources, durable, failure states) | Phase 2.2 | 2 | — | planned | Includes the Perplexity mock provider and a canned 50-track research run that streams in over ~20 s (ground rule 4). Needs `PERPLEXITY_API_KEY` for live runs. |
| Research cost guardrails (per-visitor + global daily caps, per-brief result cache, "research is paused") | Ground rule 5 | 2 | — | planned | Caps configurable through env. |
| Pool of 50 (4 sorts, previews, transition badges, wildcards, artwork, one-thumb mobile) | Phase 2.3 | 2 | — | planned | |
| Bench and 4 reactions, auto-refill, pool stays at 50, Krate-voice toasts | Phase 2.4 | 2 | — | planned | UI, storage, reactions and the "pool stays at 50" rule are ours. Bench ranking and refill candidates: coordinated — recs agent owns `lib/recs/`; consumed via `getRecommendations()`. |
| Taste profile quiz (10 questions) + "What MixInKey knows about you" | Phase 2.5 | 2 | — | planned | Questions verbatim in `qa/KRATE_SPEC.md` §8. |
| Gig list (status, date, pool size, cycle indicator) | Phase 2.6 | 2 | — | planned | Phase 1 ships `/gigs` with status (compact cycle indicator), date/times and the linked set; pool size arrives with Phase 2 pools. |
| Read-only share link for a pool | Krate spec (brief) | 2 | — | planned | Token-based, read-only (`share_tokens`); revoke/rotate. No PIN (brief). Phase 1 added `share_tokens` and `shared_gig(token)` (tested: read-only, exactly one gig, no client_id); the share page is Phase 2. |
| "Build a set from this pool" (length + arc shape, scored auto-order) | Phase 3.1 | 3 | — | planned | Pure set ordering is ours (greedy + local improvement), documented and unit-tested. |
| Gap filling at bad transitions | Phase 3.2 | 3 | — | planned | Pool and bench first. Bridge candidates: coordinated — recs agent owns `lib/recs/`; consumed via `getRecommendations()`. |
| Exports: M3U8 and CSV with all fields, with parse-back tests | Phase 4.1 | 4 | — | planned | Rekordbox XML and the buy list have their own rows above. |
| Prep checklist per gig (owned, no missing BPM/key, transitions acknowledged, export done → "prepped") | Phase 4.6 | 4 | — | planned | |
| Perform mode dashboard (now/next, times, mix cue, Next/Back/Swap, shortcuts, off-plan pick, wake lock, `perform_events` log) | Phase 5.1 | 5 | — | planned | Off-plan searches the pool and bench for the best-compatible track; candidates beyond them are coordinated — recs agent owns `lib/recs/`; consumed via `getRecommendations()`. Phase 11's key-shift chip is ready for the up-next slot. Since Phase 1, `/perform` is the launcher (pick a set or gig, connect a controller, the phases 10–18 track's Live sync panel); Phase 5 opens full-screen Perform mode, Chill mode and the crowd screen from it, hosting Phase 10's deck strip/live sync and Phase 11's `KeyShiftNote` (owner 01:28Z). `perform_sessions`/`perform_events` exist (Phase 1). |
| Visualizer engine: mic/line-in, preview playback, BPM clock with tap resync; FFT bands + beat detection | Phase 5.2 | 5 | — | planned | Real mic input in a club and a real GPU can't be verified in this VM; Playwright uses a fake media stream. |
| 4+ visual presets following the energy curve, photosensitivity-safe mode on by default | Phase 5.2 | 5 | — | planned | No flashing faster than 3/s; 60 fps target at 1080p, degrades gracefully. Videos uploaded, not committed (media policy). |
| Post-set review page (planned vs played, transitions, key journey, BPM/energy curve, requests, length) | Phase 6.1 | 6 | — | planned | Generated from the perform log. |
| Backup and restore with a rotatable backup token | Phase 6.5 | 6 | — | planned | Covers all visitor data. Phase 1's `share_tokens` has a `backup` scope for the token. |
| Crowd reactions in the review | Phase 6.8 | 6 | — | planned | Per-track counts and the transitions with the biggest response. |
| Spotify OAuth (PKCE) and a proper fix for the recently-played 401 | Phase 7.1 | 7 | — | planned | Powers recently played, personalized bridge seeds, genres and playlist export. Behind a flag, tested with mocks; setup steps documented. Real OAuth can't be verified without the owner's credentials. |
| Security pass (RLS tested, rate limits, Zod on every route, no secrets in client bundles) | Phase 8.1 | 8 | — | planned | |
| Lighthouse before/after on every page, fix the worst offenders | Phase 8.2 | 8 | — | planned | The artwork mosaic keeps pausing when the tab is hidden. |
| Accessibility (keyboard, focus, contrast, reduced motion, labels) | Phase 8.3 | 8 | — | planned | BASELINE lists 2 `jsx-a11y` warnings to start from. |
| Error and empty states; every provider forced to fail | Phase 8.4 | 8 | — | planned | Uses `MOCK_FAIL` (Phase 0). BASELINE issue 5: errors currently look like empty results. |
| `lib/` coverage above 70% and e2e over the full cycle | Phase 8.5 | 8 | — | planned | |
| Backoff on 429 for every provider | Phase 8.6 | 8 | — | planned | |
| Remove dead-provider code (AcousticBrainz, AudD) | Phase 8.6 | 8 | — | planned | AcousticBrainz is still called on every MusicBrainz hit (BASELINE issue 7). |
| Secrets: env var inventory and key rotation checklist (no rotation by us) | Phase 8.8 | 8 | — | planned | Includes the GetSongBPM key printed at module load (BASELINE issue 1), the RapidAPI key, the Supabase secret key and `SPOTIFY_CLIENT_SECRET`. |
| Merge every phase locally; full capture, lint, build, tests | Phase 9.1 | 9 | — | planned | Local merge branch, not pushed. |
| `qa/COMPARE.md` (baseline vs final, every original page) | Phase 9.2 | 9 | — | planned | |
| 3–5 minute walkthrough video of the whole cycle | Phase 9.3 | 9 | — | planned | Uploaded and linked, not committed (media policy overrides "commit `qa/walkthrough.webm`"). |
| `qa/FINAL_REPORT.md` | Phase 9.4 | 9 | — | planned | |
| README update for the cycle | Phase 9.5 | 9 | — | planned | Until then only short notes (Phase 0 added the mock-mode section). |
| Perform tab + `/perform` launcher; Live sync moved out of the Set Planner with a "Perform this set →" button | Owner instruction 2026-12-09 01:28Z | 1 (→ 5) | Kdog128/MixInKey#PHASE1 | shipped | `/perform` picks the working set, a gig (its linked set) or a saved set (URL state `?set=local\|<id>` / `?gig=<id>`), renders the phases 10–18 track's `LiveSyncPanel` unchanged plus a running order with now playing/up next. The Set Planner's Live sync button and panel are gone; "Perform this set →" opens `/perform?set=local` with the working set preselected. `qa/e2e/live-sync.test.mjs` passes at the new location. Pairs 03–04. |
| App 404 page in MixInKey style | KRATE_SPEC §14 (Krate quirk 4), found again in Phase 1 | 1 | Kdog128/MixInKey#PHASE1 | shipped | Next's default 404 drew black text on the dark app background (unreadable). `app/not-found.tsx` matches the app and links into the cycle and tools. Pair 07. |
