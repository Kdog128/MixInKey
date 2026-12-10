# Release log

The release agent's timestamped steps, blockers and judgment calls (Murmur agent `mixinkey/release-cleanup`, branches `murmur/release-*`). Newest last. Current state and next steps: `qa/RELEASE_HANDOFF.md`.

## 2026-12-10

- **00:07** Started. Read `README.md`, `CHANGELOG.md`, `qa/HANDOFF.md`, `qa/HANDOFF_PHASES_10-18.md`, `qa/RECS_HANDOFF.md`, `qa/ROADMAP_COVERAGE.md` and `qa/LOG.md`, plus `qa/RELEASE_PLAN.md` on `murmur/phase-8-hardening`.
  - Three other agents were active within the last minute: phases 0–9 (`dj-set-cycle-build`), phases 10–18 (`proceed-with-task`) and recs (`build-recommendation-engine`).
- **00:08** Owner: a separate review agent handles Part 2 (retroactive review). Part 2 is skipped; its comments on my PRs are treated like Macroscope findings.
- **00:09** Judgment call, Part 1.1 (Phase 6+7 rescue) and Part 5 (Phase 8): not mine. Kdog128/MixInKey#31 (`murmur/phase-8-hardening` → `main`, by the phases 0–9 agent, pushed 00:07) already carries Phases 6, 7 and 8, with its own release plan. Per the brief ("if no agent has pushed in the last 2 hours"), I coordinate through comments instead of taking it over.
- **00:12** Part 1.2: `murmur/release-ai-picks-mcp` = `main` + `murmur/recs-2a-quality` (#28's AI picks + MCP).
  - Conflicts: `CHANGELOG.md` (kept both sections) and `package-lock.json` (took `main`'s, regenerated with `npm install --package-lock-only`).
  - `main` had 3 `tsc` errors in `fetchBridgeTracks`; fixed with a return-type annotation, the same line recs-4 uses.
- **00:15** e2e on the release branch: 68/71. The same 3 tests fail on a clean `main` build (gig feed, venues, Perform off-plan count), so they're pre-existing.
- **00:16** Opened Kdog128/MixInKey#50. It immediately conflicted: #30 had merged.
  - Resolution: #30 moved the source badges into `components/next-track-evidence.tsx`. Took `main`'s side and added `agent: "AI pick"` there, since `NextTrackSource` includes `agent`.
  - Verified AI picks in the browser (mock mode, recs fixture pair with the two upstream routes stubbed), desktop + mobile, with no console errors.
- **00:30** Merged `main` again (#37, mashups). Only `CHANGELOG.md` conflicted (kept both). Mergeable.
- **00:31** Part 1.3 (mashups): Kdog128/MixInKey#37 by another agent (`merge-mashup-finder`) brought Phase 16 to `main`, merged ~00:30. Not duplicated.
- **00:32** Part 1.4: `murmur/phase-11-key-shift`'s leftover commit (RMX proposal) adds nothing. `main`'s `docs/RMX_PROPOSAL.md` is the later "built" version and records the dropped live-pads idea. `git merge-tree` confirms merging it changes nothing.
- **00:34** Commented on Kdog128/MixInKey#34 (recs-4 → recs-2a-quality) to explain how to avoid stranding Part 4 again: retarget to `main` once #50 merges.
- **00:35** Spawned helpers: a read-only production crawl, the UI audit (no code), and a fix for the e2e failures.
- **00:42** Opened Kdog128/MixInKey#90 (sidebar fit + collapsible Tools, cookie-backed so there's no flash).
- **00:45** #50 merged. Kdog128/MixInKey#68 (owner's UI cleanup) merged: the nav is now Core / Gigs / Create / You. There's no Cycle/Tools group, so the owner's own merge supersedes the brief's Cycle/Tools wording.
  - Closed #90 as superseded. Commented on Kdog128/MixInKey#60, another agent's overlapping sidebar PR.
- **00:50** Measured #68's sidebar: it fits today's 12 items, but with Review + Festival Match + Settings from #31 (15 items, simulated locally) it scrolls at 1440×900, 1280×800 and 1280×720.
  - Opened Kdog128/MixInKey#96: rows 4 px tighter, compact rows from 820 px, and fit tests at the 3 sizes.
  - Also updated `qa/e2e/navigation.test.mjs`, which #68 left on the old structure, so it was failing.
- **00:51** Part 3.3: the recs agent touched `lib/recs` within the last hour, so I posted the MEDUZA / seed-leak repro and the suggested tests on its newest PR (Kdog128/MixInKey#66) instead of changing `lib/recs`.
- **00:52** Commented on #31: the 15-item sidebar overflow, and the `navigation.test.mjs` merge it will need.
- **00:53** Part 6.1: Kdog128/MixInKey#1 already shows as merged (00:15; its head is in its base). Nothing to close.
- **00:55** Part 6.2: classified every `murmur/*` branch; stale list in `qa/RELEASE_HANDOFF.md`.
- **00:56** Part 6.3: versions unique and ordered. Added a second pass to `pnpm test:db`; it failed on 14 bare `create policy` statements, which are now guarded.
  - Found that re-running `cycle_gigs` / `venues` would reset production's `search_path = ''` on 3 functions, so the files now pin it. Assertions prove it.
  - Added `qa/db/check-schema.sql` (read-only production check) and `docs/MIGRATIONS.md`. Installed PostgreSQL 15 in the VM for this.
- **00:57** #31's own files have 5 more bare policies. Tested a patch on its head (16 files twice, 357/357) and posted it on #31 rather than pushing to its branch.
- **00:58** Opened Kdog128/MixInKey#100. Dropped the `tsbuildinfo` untracking and the `vitest.config.mts` exclude from it, because both conflicted with #31; they're deferred until #31 lands.
- **01:00** e2e helper: Kdog128/MixInKey#98. The gig-feed failure was already fixed by #37 (my first run used an older build); the PR fixes the venue test.
  - It also found that in mock mode the recs engine returns no picks for any demo-catalog track. That's for the recs track.
- **01:01** Production crawl (read-only, deployment ab1294e): 21 routes × 2 viewports. No crashes, no failed same-origin requests, no overflow, no broken links. Two real bugs:
  - expired guest links poll forever;
  - the hidden app nav is focusable under the full-screen guest/crowd pages.
- **01:02** Macroscope reviewed #50 *after* it merged and found 9 issues (3 High) in recs code. The recs PRs don't touch those files, so a helper is fixing them in `murmur/release-fix-ai-picks-review`, with tests and replies on each thread.
- **01:06** Opened Kdog128/MixInKey#104 for the two crawl bugs: dead links stop polling, and there's no app chrome or artwork wall under full-screen pages (63 cover images → 0 on a guest's phone). The e2e tests fail on `main` and pass on the branch.
- **01:07** Macroscope correctness passed with no findings on #96 and #100. Posted "Ready to merge. Apply these migrations first: none" on both.
- **01:08** UI audit done: 17 findings. Opened Kdog128/MixInKey#105 (docs only: `qa/UI_AUDIT.md`, `docs/DESIGN_SYSTEM.md`), which asks the owner two questions (card tint, logo gradient).
  - Spawned helpers for UI PR D (accessibility) and C (layout). Builds are serialized with `flock /home/murmur/build.lock` because the VM has 7 GB of RAM.
- **01:12** README rewritten for what's live: features by cycle stage, architecture, mock mode, tests, every env var `main` reads. Added a "What's live on production" section to `qa/ROADMAP_COVERAGE.md`, placed outside #31's hunks so it merges cleanly. Both on `murmur/release-docs`.
- **01:14** Kdog128/MixInKey#93 (another owner-spawned agent, `restructure-sidebar-navigation`) restructures the sidebar again: Gigs becomes one link and the cycle stages become gig-page tabs. It brings its own fit tests at the same 3 sizes and rewrites the nav e2e tests. Closed my #96 as superseded so the owner reviews one sidebar PR. Told #93 about #104's full-screen early return; they merge cleanly apart from `CHANGELOG.md`.
- **01:15** Part 2 owner: the review agent's report is `qa/CODE_REVIEW.md` + `qa/CODE_REVIEW_REPORT.md` (Kdog128/MixInKey#99), with 26 fix PRs (#62, #63, #70–#89, #91, #92, #94, #95). #91 adds migration `20261210000000_dig_renumber.sql`. Lesson from its handoff: `@macroscope-app review this PR` on a PR Macroscope already reviewed bills again, so only force a review where it was skipped.
- **01:21** Helper PR Kdog128/MixInKey#108 fixes all 9 of #50's Macroscope findings, each with a test. Macroscope correctness passed with no findings; posted the merge gate. The approvability check wants a human because of the MCP auth change.
- **01:22** Baseline e2e on `main` ab1294e: 65/73. The 8 failures are from #68's UI change (removed back links, renamed Taste heading, new nav). #31 (17c77c4) and #93 already adapt those tests, so not duplicated.
- **01:23** Spawned a helper for UI PR B1 (gradient only for page identity, no coloured glow). The card-tint flattening is a separate commit, pending the owner's answer on #105.
- **01:25** Migration sweep of all open PRs: #91's `20261210000000_dig_renumber` passes the double-apply harness. #61's `20261209080000_accounts_claim_phases_10_18` collides with #31's version and targets a stranded branch; commented to close it. Consolidated apply order in `qa/RELEASE_HANDOFF.md`.
- **01:28** CHANGELOG: added the missing entry for the owner's #68, named #50 on the AI picks entry, and noted under `## Unreleased` that `main` is live.
- **01:34** Helper opened Kdog128/MixInKey#118 (layout pass, UI-09 and UI-10): History, the research bar and the Compatibility pinned header fit on phones, and nothing sits on the artwork wall (7 → 0 text elements). Macroscope correctness passed with no findings; posted the merge gate. Items it left: Compatibility → `PageHeader` (#103 moves that page), the Set Planner overflow menu (new behaviour), pool rows (#31).
- **01:39** Found the owner's Kdog128/MixInKey#109 ("Calmer look", dedicated agent, 93 files): flat surfaces, plain titles, no gradient or glow. Stopped my B1 helper (gradient/glow) before it pushed, since it would duplicate #109. Told the accessibility helper to stay out of #109's areas. Commented on #105 that #109 answers its two questions and that `docs/DESIGN_SYSTEM.md` §2.5 will follow whichever direction the owner merges.
- **01:52** #104: moved the artwork-wall check from `AppShell` into `ArtworkMosaicWall`. The behaviour is the same, but `AppShell` (which #31 and #109 both edit) is untouched, so it now conflicts with them only in `CHANGELOG.md`. Re-verified: build, 1473 unit tests, 13/13 guest/crowd e2e.
- **02:00** Helper opened Kdog128/MixInKey#125 (accessibility pass, UI-01/03/06/16/17). Text below AA: 26% → 0.6% (desktop), 35% → 0.2% (phone). Focus ring contrast 2.05 → 6.97:1. Phone targets under 24 px: 183 → 58. Skip link added. It is coordinated with #109 (same `--muted-foreground` value; only `CHANGELOG.md` conflicts).
- **02:02** Macroscope found 1 Medium on #125: the reduced-motion overrides came before the animation rules they were meant to stop. Moved the block to the end of `globals.css`, verified in Chromium (`animation-name: none` under reduce), replied on the thread, and asked Macroscope to re-run.
