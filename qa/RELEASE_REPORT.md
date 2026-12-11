# Release report

The release agent (`mixinkey/release-cleanup`), 2026-12-10, 00:07–01:30 UTC so far. History: `qa/RELEASE_LOG.md`. Live status and next actions: `qa/RELEASE_HANDOFF.md`.

**Bottom line:**
- Every stranded branch's work is on `main` or in an open PR.
- My 7 open PRs are reviewed and at the merge gate, except the 3 UI PRs, which are still being written.
- Production (ab1294e) has no crashes, failed requests, overflow or broken links.
- Part 7 (a full verification of `main`) can't be done honestly until the owner merges #31 and the release PRs. It's the first item under next steps.

## PRs I opened

| PR | What | Status |
| --- | --- | --- |
| Kdog128/MixInKey#50 | Rescue AI picks + MCP server (stranded #28) | **Merged** 00:38 |
| Kdog128/MixInKey#108 | The Macroscope findings on #50 that #102 and #65 (via #120) didn't cover: invalid `submit_picks`, the MCP tool's BPM/key merge, the paired-track cache key, `cache_pool` tempo | **Merged** 23:50 (its deploy was canceled when the next commit started; 667e963, which contains it, deployed fine) |
| Kdog128/MixInKey#98 | Venue e2e checks the room's recommendations again | **Merged** 23:00 (deploy green) (my documented review; Macroscope skipped it as test-only) |
| Kdog128/MixInKey#100 | Every migration re-runnable; `test:db` applies twice; read-only `qa/db/check-schema.sql`; `docs/MIGRATIONS.md` | **Merged** 23:20 |
| Kdog128/MixInKey#104 | Dead guest links stop polling; no hidden app nav or artwork wall under full-screen guest/crowd pages | **Merged** 23:00 (deploy green) |
| Kdog128/MixInKey#105 | `qa/UI_AUDIT.md` + `docs/DESIGN_SYSTEM.md` (docs only) | **Merged**. #109's plain look is still open; if it merges, `docs/DESIGN_SYSTEM.md` §2.5 needs to follow it |
| Kdog128/MixInKey#118 | Layout pass: phone rows that fit, no text on the artwork wall (UI-09, UI-10) | Ready to merge |
| Kdog128/MixInKey#125 | Accessibility: text below AA 26% → 0.6% (desktop) and 35% → 0.2% (phone); focus ring 2.05 → 6.97:1; phone targets under 24 px 183 → 58; skip link; reduced motion | Ready to merge (Macroscope's one finding fixed, re-review passed) |
| UI PR B1 (gradient/glow) | — | Dropped: the owner's Kdog128/MixInKey#109 does it |
| `murmur/release-docs` | README, ROADMAP "what's live", this report, log, handoff | Opened last, merge last |
| Kdog128/MixInKey#154 | Give `tracks_cache_quality` a version of its own (#112 reused `recs_golden`'s); add a test that fails on any shared version | **Merged** 00:12; its new version raced #144's, which is fixed by #155 |
| Kdog128/MixInKey#155 | Move `tracks_cache_quality` to the free `20261210060000` (fixes `pnpm test` on `main`) | Ready to merge |
| Kdog128/MixInKey#156 | Grant the recs lab's 3 tables to the server: #145's grants missed them (fixes `test:db` on `main`, 298 → 310/310) | Ready to merge, **apply `20261210070000_recs_golden_grants.sql` first** |
| Kdog128/MixInKey#90, #96 | Sidebar fit | Closed: superseded by the owner's #68 and the dedicated sidebar PR #93 |

Every PR above had a Macroscope review with no open findings, or my own documented review where Macroscope skipped. The 9 findings Macroscope posted on #50 after it merged are fixed in #108.

## Stranded work (Part 1)

| Branch | Outcome |
| --- | --- |
| Phase 6 + 7 (`murmur/phase-1-foundations`) | Carried by Kdog128/MixInKey#31 (phases 0–9 agent), together with Phase 8. Not duplicated; I commented its sidebar overflow and a tested patch for its 5 non-re-runnable policies. |
| AI picks + MCP (`murmur/recs-2a-quality`) | On `main` via #50 |
| Mashups (`murmur/phase-13-venues` / `phase-16-mashups`) | On `main` via Kdog128/MixInKey#37 (another agent) |
| `murmur/phase-11-key-shift` leftover | Nothing to rescue: `main`'s RMX doc is the later version |
| Recs part 4 (`murmur/recs-3-agent-and-mcp`) | In Kdog128/MixInKey#65 → `main` |

## Review findings and fixes

- **Part 2 (retroactive review) was reassigned** by the owner to the review agent. Its report is `qa/CODE_REVIEW.md` + `qa/CODE_REVIEW_REPORT.md` in Kdog128/MixInKey#99, with 26 fix PRs (#62, #63, #70–#89, #91, #92, #94, #95).
- My own findings:

| Finding | Severity | Fix |
| --- | --- | --- |
| Migrations weren't re-runnable (14 bare `create policy`); re-running `cycle_gigs` / `venues` would silently reset production's `search_path = ''` on 3 functions | High (production DB safety) | #100 |
| #31's own 5 bare policies | High | Patch posted on #31 |
| MCP `Bearer <token> extra` bypassed rate limits (Macroscope on #50) | High (cost) | #102 (merged) |
| AI picks: invalid Camelot key → 500 after spending a run; invalid `submit_picks` ends the run; BPM dropped on partial lookups (Macroscope on #50) | High | #108 |
| 6 more AI picks / MCP findings | Medium | deadline and usage race: #102 (merged); exclude: #65 via #120 (merged); cache key and cache_pool: #108 |
| Expired guest links poll forever (production crawl) | Low | #104 (merged) |
| Hidden app nav in the tab order under full-screen guest/crowd pages; ~60 unseen cover images on a guest's phone | Medium (a11y, data) | #104 (merged) |
| Sidebar would scroll at all 3 laptop sizes once #31 adds 3 items | Medium | Kdog128/MixInKey#93 (dedicated agent); my #96 closed in its favour |
| `qa/e2e/navigation.test.mjs` and 6 other e2e tests broken by #68 on `main` (65/73) | Medium (CI signal) | Fixed in #31 (17c77c4) and #93 |
| `main` had 3 `tsc` errors (`fetchBridgeTracks`) | Low | #50 / #68 |
| #61's migration version collides with #31's and targets a stranded branch | Medium | Commented: close it |
| What's Next: 2 tracks by one artist (MEDUZA) and a seed track returned | Medium | Repro and tests posted on the recs agent's Kdog128/MixInKey#66 (active in `lib/recs`) |
| UI: muted text 3.5–4.1:1, 18 font sizes, tap targets 21×16 px, gradient and glow everywhere | Medium–High (a11y) | `qa/UI_AUDIT.md`; PRs D, C, B1 |

## Migrations (the owner applies them; I applied none)

**On `main` now (merged Dec 10):** `010000` … `070000`, plus `20261210000000_dig_renumber` (#91), `20261210010000_recs_golden` and `20261210020000_recs_record_reaction` (the recs chain, #120). All 13 apply twice cleanly in `pnpm test:db` (295/295 assertions).

To confirm production has every one, run `qa/db/check-schema.sql` (read-only; 52 objects) in the Supabase SQL editor.

**Also merged Dec 11:** `20261210030000_perform_sessions_setlist_owner` (#144), `20261210040000_data_api_grants` (#145, **urgent** on a project with Supabase's new no-default-grants setting), `20261210050000_research_runs_outlive_gig` (#147) and `tracks_cache_quality` (now `20261210060000`, #155).

**Still pending:** Kdog128/MixInKey#156: `20261210070000_recs_golden_grants`, before merging it. Kdog128/MixInKey#31: `20261209040000_review_share`, `045000_festival_lookups`, `046000_accounts_claim`, `047000_share_scope_set_owner`, `080000_accounts_claim_all_tables`, `090000_backup_restore_replace` and `100000_taste_learned_patch`, in that order, before merging it. Their versions sort before the Dec 10 files above, which is fine: every file is independent and re-runnable.

## Env vars to set

- **For what's on `main`:** see the README table. Production currently has MCP off (`MCP_TOKEN` unset, `/api/mcp` → 503), which is safe.
- **To turn things on:** `ANTHROPIC_API_KEY` (AI picks; capped 5 per visitor / 100 a day by default), `MCP_TOKEN` (MCP), `PERPLEXITY_API_KEY` (Dig research).
- **With #31:** `SPOTIFY_OAUTH=1` + `SPOTIFY_TOKEN_SECRET` (+ redirect URIs), `ACCOUNTS=1` + `ACCOUNT_SESSION_SECRET`. Delete `ACOUSTICBRAINZ_API_URL`.
- **Never in production:** `MOCK_*`.

## Not verified

- Real Spotify OAuth, a real Rekordbox import or export, a real DDJ-400, real mic input, a real GPU (stems, visualizer), and live Claude and Perplexity calls. All of these were exercised only in mock mode.
- The migrations against production's real schema; only the inferred baseline was tested. `docs/MIGRATIONS.md` has the `supabase db dump` + `BASELINE_SQL` check.
- Review pages (#31) in a browser on `main`, because they aren't there yet.

## Remaining bugs, ranked

0. **Fixed on `main`:** `npx tsc --noEmit` failed on `main` (1 error, `scripts/cache-builder/panel.ts`): #116's cache builder predates the 4 provider fields #120 added to `RecsProviders`. The build still passes (`ignoreBuildErrors`), and Kdog128/MixInKey#153 (another agent) fixes it.
1. `main`'s e2e suite is red (8 of 73) until #31 / #93 land, because #68's UI change outran its tests.
2. What's Next can return 2 tracks by one artist, and a seed track (recs agent).
3. In mock mode the recs engine returns no picks for any demo-catalog track. That hides What's Next, Recommended Next, venue recs and Dig refill from mock QA (recs track).
4. Accessibility: fixed in #125 once merged. What's left is listed in #125 (e.g. 58 phone targets under 24 px in files other PRs own).
5. UI consistency: type scale, button hierarchy, gradient and glow (PRs B1, C in progress; A and B2 not started).

## Stale branches you can delete

`murmur/compat-dashboard`, `murmur/phase-0-baseline`, `murmur/phase-10-midi`, `murmur/phase-11-key-shift`, `murmur/phase-13-venues`, `murmur/phase-14-gig-feed`, `murmur/phase-16-mashups`, `murmur/phase-17-studio`, `murmur/phase-18-rmx`, `murmur/phase-18-rmx-build`, `murmur/phase-2-dig`, `murmur/phase-3-plan`, `murmur/phase-4-prep`, `murmur/phase-5-perform`, `murmur/recs-1-whats-next-fix`, `murmur/recs-2-spotify-playlists`, `murmur/recs-2b-sets-and-beatport`, `murmur/release-ai-picks-mcp`, `murmur/w/mixinkey/github/291210863/center-object`, `murmur/w/mixinkey/github/291210863/push-past-vercel-issues`. Also `macroscope-test` and `pre-scope` (PR #1, fully in `main`).

Keep until #31 merges: `murmur/phase-1-foundations`, `phase-6-review`, `phase-7-integrations`. Keep until #65 merges: `murmur/recs-2a-quality`, `recs-3-agent-and-mcp`.

## Integration check (02:08 UTC)

`main` + #104 + #118 + #125 merged locally (only `CHANGELOG.md` conflicts):
- build passes, tsc 0 errors, 1473 unit tests pass;
- e2e for full-screen pages, guest requests, Studio, Perform mode and Prep: 15/17. The two failures are the known off-plan test (fixed in #31) and the timing-sensitive tap-tempo test, which passes when re-run alone.

A mock-mode preview of that integration build runs on this VM (port 3500, behind Murmur sign-in) while it's up.

## The 5 most valuable next steps

1. **Merge #31** after applying its 7 migrations. It brings Review, Spotify sign-in, accounts and the Phase 8 security fixes, and repairs `main`'s e2e. Then #93 (sidebar). Then run Part 7: full mock e2e on `main` and a read-only production smoke of every page, including Review.
2. **Merge #154** (two migrations shared a version). #153 (tsc on `main`), #108 and #100 are merged. #98, #104 and 23 of the review agent's fix PRs are merged.
3. **Decide on #109's look**, merge #118 and #125, then do type scale (A) and components (B2) on top of whichever look you keep.
4. **Recs quality:** have the recs agent land the one-per-artist and seed-exclusion fix with tests, and make the engine return picks for the mock catalog so mock QA covers recommendations.
5. **Check production's schema against the files** (`qa/db/check-schema.sql`, read-only) after each migration batch, and once with `supabase db dump` + `BASELINE_SQL=… pnpm test:db`.
