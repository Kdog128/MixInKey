# Handoff — MixInKey phases 0–9 (the DJ set cycle track)

This file is the complete working agreement for any agent taking over **phases 0–9** (Dig → Plan → Prep → Play → Review), owned by the Murmur agent `mixinkey/dj-set-cycle-build` on `murmur/phase-N-*` branches. Read it top to bottom together with `qa/CYCLE_BRIEF.md`, then do "Next action". The newest `murmur/phase-[0-9]-*` branch holds the current copy; keep it current at the end of every step together with `qa/LOG.md` and `CHANGELOG.md`.

Other tracks in this repo (don't take them over from this file):
- **Phases 10–18** — a separate agent; its handoff is `qa/HANDOFF.md` (Phase 11 key-shift was merged into `murmur/phase-0-baseline` by the owner).
- **Recommendation engine** (`lib/recs/`, What's Next, Bridge tracks) — a separate agent on `murmur/recs-*` branches; see `qa/RECS_HANDOFF.md` and "Ownership boundary" below.

## Status

| Phase | Branch | PR | Status |
| --- | --- | --- | --- |
| 0 Baseline, mock mode, QA tooling, Krate teardown | `murmur/phase-0-baseline` (from `main`) | Kdog128/MixInKey#2 (merged by the owner at 2026-12-09 01:12Z as 22da4f2, PR head 56fec10); wrap-up docs in Kdog128/MixInKey#8 from the same branch | Done. Mock mode, in-memory DB, capture/pairs tooling, `BASELINE.md` and `KRATE_SPEC.md` are in `main`. `ROADMAP_COVERAGE.md` (111 rows: 10 shipped, 101 planned), `IDEAS.md` entries, `qa/reports/phase-0.md` and the Phase 0 CHANGELOG entry landed after the merge and ride the follow-up PR. `origin/main` (with Phase 10 and recs-2) was merged back into the branch at 9e824d1. Waiting on the recs agent's `getRecommendations()` interface (requested on Kdog128/MixInKey#2). |
| 1 Foundations | `murmur/phase-1-foundations` (from `murmur/phase-0-baseline`, `origin/main` merged in) | Kdog128/MixInKey#12 (base `main`) | Done, PR open. Cycle nav (Dig → `/gigs`, Plan, Perform → `/perform`; Prep/Review hidden until built) + cycle indicator; `/perform` launcher hosting the phases 10–18 Live sync panel (moved out of the Set Planner, which has "Perform this set →"); gigs (4 migrations, 10 tables + `setlists.gig_id`, RLS, `pnpm test:db` 178/178; `lib/gigs/`, `/api/gigs`, `/gigs`, `/gigs/[id]`); shared track model `lib/track.ts`; e2e 13 in mock mode with its own server; tsc 11 → 3 (rest in compatibility-card); styled 404. Report: `qa/reports/phase-1.md`. |
| 2 Dig | `murmur/phase-2-dig` (from `murmur/phase-1-foundations`; `origin/main` had nothing new) | Kdog128/MixInKey#15 (base `murmur/phase-1-foundations`, stacked on Kdog128/MixInKey#12) | Done, PR open. 2a backend (research engine, durable job table + worker route, caps + brief cache, pool/bench/reactions/taste APIs, `lib/mix-badges.ts`, interim `lib/recs-client.ts`, migration `20261209030000_dig_research_state.sql`) + 2b UI: `/gigs/new` (brief composer + seed-one-track), the gig page's Dig section (streaming research, log, pool of 50, bench, 4 reactions, sorts, transition badges, previews, drag, one-thumb phone layout), `/taste`, pool size on `/gigs`, popularity slider on search + Recommendations; toast/slider primitives. e2e 21, Vitest 583 + 2, test:db 187. Report: `qa/reports/phase-2.md`. Share page moved to Phase 6. |
| 3 Plan | `murmur/phase-3-plan` (from `murmur/phase-2-dig`; `origin/main` had nothing new) | — (3b opens it, base `murmur/phase-2-dig`) | **3a done, 3b next.** 3a: Energy Arc Y axis (`computeYAxisRange`, `lib/energy-arc.ts`) + clipping/160 px scroll; all 7 arc items (maximize, scroll, rings, auto-scroll, cool → warm line, drag handle, hover/focus/tap card with a glowing mini wheel); colour-language line (`lib/arc-colors.ts`, remembered Line menu); live arc while dragging rows; multi-factor badges everywhere (`TransitionBadge` in `components/mix-badges.tsx`; old `MixBadge`/`getTransitionAnalysis` deleted); row artwork, blurred card artwork, dark texture; planner 🔥/🧊 (`lib/set-feedback.ts`, gig link `?gig=`). e2e 33 (+12), Vitest 611 (+28), test:db 187, lint 0 errors. 14 before/after pairs uploaded; arc geometry (axis 118–136 / 117–135 / 111–136 for 4 / 8 / 20 tracks, 0 px clipped), AA contrast over artwork and scroll cost in `qa/reports/phase-3.md` (3b extends it). |
| 4–9 | — | — | Not started |

## Next action

**Phase 3b (rest of Plan)** on `murmur/phase-3-plan` (3a is pushed; `git log`, `qa/LOG.md` `[phase-3]`). Do `git fetch origin && git merge origin/main` first: at 3a's end `origin/main` had 18 commits this branch lacks (the phase 18 RMX PR, Kdog128/MixInKey#14, and a Vercel switch that stops builds of `murmur/*` branches, Kdog128/MixInKey#16) — a `git merge-tree` dry run at 3a's end conflicted in `CHANGELOG.md`, `app/setlist/page.tsx` (main adds an `RmxPanel` section after the track list: keep it; main's copy still has the Live sync panel that Phase 1 moved to `/perform`: keep it out), `components/app-mobile-nav.tsx` and `lib/gradient-flow-masks.ts`; keep both tracks' work, then rerun lint/test/e2e/build. Then build Phase 3 items 1, 2, 6, 7, 10, 11 (bridge "Add to Set" is the recs agent's — coordinate), 12 of `qa/CYCLE_BRIEF.md`, then CHANGELOG `### Phase 3 — Plan`, the PR (base `murmur/phase-2-dig`, stacked on Kdog128/MixInKey#15), and finish `qa/reports/phase-3.md` + coverage. Recommendations, gap-filling and bridge candidates come through `lib/recs-client.ts` (check the open PRs / `murmur/recs-*` for a posted `getRecommendations()` first; swap only that file's body).

What 3a leaves for 3b:
- **Build a set from this pool → planner:** write the ordered rows with `setSetlistTracks()` and open `/setlist?gig=<gig id>`; the planner links the working set to the gig (`setSetlistGig`, chip in the header) and its 🔥/🧊 then reach that gig's pool. New Set and loading a saved set unlink it. Saved sets don't carry `gig_id` yet (the setlist routes don't read/write it; mind the missing-column fallback if you add it).
- **Arc shape / colours:** `lib/arc-colors.ts` (`arcPhases`, `lineColors`, `PHASE_COLORS`, `coolToWarm`, `TONE_COLORS`) and `lib/energy-arc.ts` (geometry) are pure and tested — reuse them for the arc-shape scoring (Slow burn, Peak in the middle…) and the fatigue alerts rather than re-deriving phases. `lib/mix-badges.ts` `mixBadge()` / `keyCompatBetween()` take set rows directly (`camelot_label`).
- **Local 🔥/🧊** for non-gig sets is in `lib/set-feedback.ts` (`readSetFeedback`): use it to weigh "Tracks that would fit your set" (🔥 artists up, 🧊 tracks out).
- **Planner layout:** the column is `lg:max-w-5xl` now; the track-list grid has a Vibe column (`SETLIST_TRACK_GRID_CLASS` in `components/setlist-track-list.tsx`); phone rows put actions on a second line. Show badges with `<TransitionBadge variant="compact">`.
- **QA tools:** `qa/planner-sets.mjs` (`seedPlannerSet(page, "four" | "five" | "six" | "eight" | "twenty")`), `qa/arc-geometry.mjs`, `qa/contrast.mjs` (AA over artwork), and `qa/pairs.mjs` scenes can `clip(page)` and stack `rows` (with per-row `clip`) — the `phase-3` scenes in `qa/scenes.mjs` are 3a's (01–14, uploaded; links in the report); add 3b's after them and run with `--only=<3b ids>` — `--only` now replaces just those entries in `pairs.json` and appends to `qa/console/phase-3-pairs.log` (a full rerun still rewrites both). `qa/run-capture.sh` now trims committed server logs over 400 lines. For quick reruns without rebuilding, `qa/run-capture.sh --pairs --no-build --skip-capture --base-mock --base-dir=/home/murmur/wt-phase3-before --only=…` (the base worktree at 8fc8909 is built).
- **Gotchas:** `next dev` once kept serving a stale `globals.css` chunk after edits (even `touch`) — restart it. `@hello-pangea/dnd` keyboard lifting doesn't start from Playwright's Space on the grip button; e2e drags rows with the mouse. A `next-server` on :3500 (a previous preview) blocks `qa/run-capture.sh` — stop it by port. `pnpm test`'s occasional failure in `lib/dig/research.test.ts` ("streams: tracks land…", 0 pool rows after a 1 ms step) was a real gap, fixed in 3a: `verifyFromCursor` checked the clock before its first chunk, so a step that started late verified nothing; it now always verifies one chunk.
- Coordinated, not built: wiring `<CamelotWheel glow>` into `compatibility-card.tsx` (dashboard agent); the global `--muted-foreground` is 3.6–3.9:1 on the cohesive surfaces (measured; artwork surfaces lift it) — left for Phase 8's a11y pass.

At the end of the phase, update `qa/ROADMAP_COVERAGE.md`, `CHANGELOG.md`, this Status table and `qa/LOG.md`.

---


Read this together with `qa/CYCLE_BRIEF.md` (the requester's verbatim brief, with owner overrides marked). If the two conflict, the brief and the newest owner instruction win; log the conflict in `qa/LOG.md`.

## Repo + environment facts (verified 2026-12-08)

- Repo: `/home/murmur/workspace/MixInKey` (public GitHub repo `Kdog128/MixInKey`, default branch `main`). No CI configured (`.github/` absent).
- Node 24, pnpm 10. **Package manager: pnpm** (`pnpm-lock.yaml` + `pnpm-workspace.yaml`). `package-lock.json` is also tracked and in sync — when you add a dependency, run `pnpm add …` and then `npm install --package-lock-only --ignore-scripts` (add `--legacy-peer-deps` only if needed; log it) so both lockfiles stay consistent.
- `pnpm build` passes on `main` but `next.config.mjs` has `typescript.ignoreBuildErrors: true`; `npx tsc --noEmit` reports 11 errors on main (compatibility-card.tsx ×3, audio-analysis.ts ×1, deezer.ts ×2, tracks-cache.ts ×5). `pnpm lint` fails on main: ESLint isn't installed.
- Build artefacts that churn: `next-env.d.ts` and `tsconfig.tsbuildinfo` get rewritten by builds — **never commit those incidental changes** (`git checkout next-env.d.ts tsconfig.tsbuildinfo` before committing, unless you deliberately change them).
- Already installed by the orchestrator: PostgreSQL 15 (`/usr/lib/postgresql/15/bin`, `psql`), `ffmpeg`, Playwright system deps, and Playwright **1.65.2** Chromium in `~/.cache/ms-playwright/`. Pin `playwright` / `@playwright/test` to `1.65.2` in the repo so the cached browser is reused. A scratch Playwright install also exists at `/home/murmur/pw-scratch`. No Docker. 7 GB RAM, 18 cores.
- Krate reference bundle: `/home/murmur/krate-ref/` (not committed — keep it out of the repo).
- The local `main` branch is stale (7b8a93d); compare against `origin/main` (`git fetch origin` first). The Phase 0 base worktree `/home/murmur/wt-phase0-before` is a detached checkout of `origin/main` (e22ff42). For later phases pass `qa/run-capture.sh --pairs --base-dir=/home/murmur/wt-phaseN-before --base-ref=origin/<previous phase branch>` (a remote ref gives a detached checkout; a local branch that is checked out here would make `git worktree add` fail).
- Work only in `/home/murmur/workspace/...` or `/home/murmur/...`, never `/tmp`.
- Background processes die when your turn ends. Run the dev server for screenshots inside the same foreground command (start → wait for ready → run Playwright → kill), or with `nohup`/`setsid` and kill it before you finish.

## Deployment reality (learned 2026-12-09)

- **The owner merges PRs into `main` soon after they open**, and `main` deploys to production (mixinkey.vercel.app, with Vercel preview checks on PRs). So every phase must be safe to ship on its own:
  - **No dead ends:** no "coming soon" stub pages in navigation. A nav entry either leads to something useful or isn't shown yet. Not-yet-built stages can appear as disabled steps in the cycle indicator with a short explanation.
  - **Migrations aren't applied in production until the owner applies them by hand.** Every DB-backed feature must handle a missing table/column gracefully: detect PostgREST "relation … does not exist" / `42P01` / missing-column errors, show a clear "this feature needs the database update" state, log it once, and never crash the page or break existing features. Existing code shows the pattern (`isMissingClientIdColumnError`).
  - Keep existing saved data loading (setlists, favorites, history).
- Branching: start each phase from the latest `main` (or from the previous phase's branch if its PR is still open, then merge `origin/main` in). Base the PR on `main` unless it depends on an unmerged phase PR, in which case stack it on that branch and say so. Before opening the PR, `git fetch origin && git merge origin/main` (never rebase) and resolve conflicts, keeping other tracks' work.
- Other tracks also add to `main` while you work (the phases 10–18 track added `components/perform/` + `lib/midi/` and a Live sync panel in the Set Planner; the recs track keeps changing `lib/recs/`, What's Next and `lib/lastfm.ts`). Read what's new on `main` before building on top of it, and integrate rather than duplicate (e.g. Phase 5 Perform mode must host the phases 10–18 track's deck strip / live sync and Phase 11's `KeyShiftNote` for up-next).
- E2E: Phase 10 added `pnpm test:e2e` (`qa/e2e/*.test.mjs`). Extend that runner; don't add a second one. Since Phase 1 it starts the app in mock mode itself (`qa/e2e/server.mjs`, `next dev` on :3300, or `E2E_SERVER=start` on a build) unless `BASE_URL` is set; `qa/harness.mjs` hides `next dev`'s dev-tools button so phone-bar taps work.

## Branches + PRs

- Linear stack: `murmur/phase-0-baseline` from `main`; every later phase branches from the previous phase's branch (`murmur/phase-1-foundations` from phase-0, `murmur/phase-2-dig` from phase-1, …). Say so in each PR.
- Each PR's **base is the previous phase branch** (phase 0's base is `main`) so the diff is reviewable. Merge order is 0 → 9; after each merge GitHub retargets the next PR to `main` if the merged branch is deleted, otherwise retarget manually.
- PR title format: `Phase N — <short title> [murmur:mixinkey/dj-set-cycle-build]`.
- Never merge, never force-push, never touch other branches (including the platform branch `murmur/w/mixinkey/github/291210863/dj-set-cycle-build`).
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; PR bodies end with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- Use `gh pr create` (no auth changes). After creating, check mergeability (`gh pr view --json mergeable`).
- PR body sections: **Problem**, What changed, Why, How it was tested, Screenshots/videos (uploaded embeds + links), Migrations, Env vars, Known limits.
- Link files at the exact pushed commit (`https://github.com/Kdog128/MixInKey/blob/<sha>/path`). Refer to PRs as `Kdog128/MixInKey#N` or full URLs, never bare `#N`.

## Media policy (owner instruction, 2026-12-09 — overrides the brief's "commit screenshots/videos/audio")

- **Never commit media** (PNG/JPG/GIF/WEBM/MP4/MP3/WAV…) on any phase branch. The owner said: "If you've already committed media on murmur/phase-0-baseline, delete it in a new commit before you open the PR." The run's media was deleted in commit `efe9b38`; the pre-existing `screenshots/` folder from `main` stays untouched.
- Screenshots still go to `qa/screenshots/<phase-dir>/<NN>-<desc>.png` and videos to `qa/videos/<phase-dir>/…webm` **locally** — both paths are gitignored. Share them with `murmur upload --pr-embed <file>` (or MCP `upload` with `pr_embed: true`) after inspecting each file; embed key images in the PR body and list the rest as links. The phase report `qa/reports/phase-N.md` (committed) carries the one-line caption plus the uploaded URL for every capture.
- All evidence is mock/test data (non-production) — no capture approval needed. Inspect every image and watch/inspect every video (ffmpeg frame extraction is fine) before uploading.
- Mock preview audio is **synthesized at runtime** (deterministic Node synthesis served by a mock-only route, or a gitignored generation step that `dev:mock` / `start:mock` / test scripts run automatically) — no audio files in git. The generator script itself is code and stays committed.
- Before opening any PR run: `git diff --name-only <base>...HEAD | grep -iE '\.(png|jpe?g|gif|webp|webm|mp4|mp3|wav|ogg|m4a)$'` — it must print nothing (deletions of this run's earlier media are fine).

## Screenshot policy (owner instruction, 2026-12-09 00:13Z — supersedes the brief's per-phase screenshot lists)

Owner, verbatim (00:15Z, refining 00:13Z): "Only show what you changed in that phase. For each change, give one before/after pair of the same scene, same camera and same time of day, labeled with what changed. Don't post a screenshot that looks the same as one already posted. If a change has no visible difference (like a perf fix), skip the screenshot and show before/after numbers instead. Skip the full screenshot matrix until the final QA phase."

- **One pair per change.** Exactly one before/after pair for each visible change — pick the single scene/viewport that shows it best (add the other viewport only if it is itself a distinct change, e.g. a mobile-only layout fix).
- **No look-alikes.** Don't post a screenshot that looks the same as one already posted (in this phase or an earlier phase's PR). Compare before uploading; drop near-duplicates.
- **Invisible changes → numbers, not pictures.** Perf, reliability, test, security, refactor and other non-visual changes get a before/after numbers table (e.g. Lighthouse score, bundle KB, p95 ms, error count, test count, coverage %) instead of screenshots.
- **Only changed scenes.** Each phase captures only the screens/states its own changes affect. No full page×state matrix until Phase 9 (final QA), which runs the full matrix.
- **Before/after**, same scene: *before* is captured from the phase's base (previous phase branch, or `main` for Phase 0) checked out in a separate git worktree under `/home/murmur/` (e.g. `git worktree add /home/murmur/wt-before <base>`), *after* from the phase branch — same script, same steps, same data.
- **Same camera:** identical viewport (desktop 1440×900 and/or mobile 390×844 — whichever the change affects; both when layout differs), identical scroll position / element clip, same zoom.
- **Same time of day:** freeze the clock in both runs (`await page.clock.install({ time: new Date('2026-12-09T21:30:00-08:00') })` or `page.clock.setFixedTime` — pick one fixed instant per phase and reuse it), same mock seed (`MOCK_SEED`), same visitor `client_id` (set localStorage `dj-companion-client-id` before navigation), and disable motion for stills (`page.emulateMedia({ reducedMotion: 'reduce' })` and `page.screenshot({ animations: 'disabled' })`) so the animated gradient/mosaic don't differ between frames.
- **Labeled:** for each change produce one side-by-side composite PNG `qa/screenshots/<phase-dir>/<NN>-<change>.png` with a header naming what changed and "Before" / "After" labels over each half (render a tiny HTML page with both images in Playwright and screenshot it, or ffmpeg `hstack` + `drawtext`). Keep the raw `-before.png` / `-after.png` files next to it. Caption each pair in `qa/reports/phase-N.md` with what changed and its uploaded link.
- When a scene is brand new (no before exists), the "before" half shows the same route/state on the base branch (e.g. 404 or the old nav) and says so in the label.
- Videos (visualizer presets, walkthrough) follow the same rule: only for what changed; walkthrough only in Phase 9.
- `qa/capture.mjs` remains the reusable full-cycle walker (and is run each phase for console errors / health, with `--no-screenshots` or screenshots kept local and not shared); its full screenshot matrix is only shared in Phase 9.

## Owner instructions of 2026-12-09 01:28Z (Perform tab + who owns what)

Owner, verbatim: "Perform tab: in the Phase 1 navigation, label the Play stage "Perform" (sidebar and mobile nav), linking to /perform. Until Phase 5 exists, /perform is a launcher: pick a saved set or gig, connect a controller, and show the live-sync panel. Move that panel out of Set Planner, and leave a "Perform this set →" button there. From Phase 5 on, the launcher opens full-screen Perform mode, Chill mode and the crowd screen. Who owns what: the "Proceed with task" agent owns phases 10–18 of the additions (MIDI, key shift, Rekordbox history, venues, gig sync, Beatport, mashups, studio, RMX). The recs agent owns lib/recs, What's Next and Bridge Tracks. The "Compatibility dashboard" agent is redesigning compatibility-card.tsx. Don't build any of those. Call into them, and merge main before touching shared files. Record all of this in your handoff file."

What this means for phases 0–9:
- **Navigation (Phase 1):** the cycle reads **Dig → Plan → Prep → Perform → Review**. The stage the brief calls "Play" is labelled **Perform** in the sidebar and mobile nav and links to **`/perform`**. Internal names may still say "play" where they already exist; user-facing copy says Perform.
- **`/perform` launcher (Phase 1 → 5):** until Phase 5 lands, `/perform` lets the DJ pick a saved set or a gig, connect a controller, and shows the phases 10–18 track's **live-sync panel** (`components/perform/live-sync-panel.tsx`, `components/perform/deck-strip.tsx`, `lib/midi/`) — *render* it there, don't rebuild it. The panel moves **out of the Set Planner**; the Set Planner gets a **"Perform this set →"** button that opens `/perform` with that set selected. From Phase 5 the launcher opens full-screen Perform mode, Chill mode and the crowd screen.
- **Who owns what — don't build these; call into them:**
  - **"Proceed with task" agent — phases 10–18 of the additions** (`qa/HANDOFF.md`): Web MIDI controller sync (10), key-shift suggestions (11), Rekordbox *history* import → auto review (12), venue memory (13), gig sync to the DJ site / public gigs feed (14), Beatport cart & exact-release buy list (15), mashup & acapella finder (16), browser mashup/re-edit studio (17), RMX (18).
  - **Recs agent:** `lib/recs/`, What's Next, Bridge tracks (see "Ownership boundary" below).
  - **"Compatibility dashboard" agent:** redesigning `components/compatibility-card.tsx`. Don't edit that file. Brief items that live inside it (collapsible section headers on Compatibility results, energy/danceability next to BPM/key on the Compatibility results, Camelot wheel glow *inside* the card) are coordinated with that agent: build reusable pieces (e.g. a glowing wheel variant in `components/camelot-wheel.tsx` after merging `main`, energy/danceability chips as a shared component) and leave wiring inside `compatibility-card.tsx` to them, or do it only after their redesign merges and they agree.
- **Overlaps to respect:**
  - Phase 3 Rekordbox *playlist* XML import (into a set/pool) and Phase 4 Rekordbox XML export are ours; put the parser/serializer in a reusable `lib/rekordbox/` module so Phase 12 (history import) can reuse it rather than duplicate it.
  - Phase 4 local library match + a simple Beatport *search-link* buy list (HTML/CSV) are ours; Phase 15 builds the Beatport cart/exact-release list on top of our library match. Phase 7's "Beatport wishlist" is **owned by Phase 15** — record it as coordinated, don't build a second one.
  - Gigs (Phase 1) are consumed by Phase 13 (venues) and Phase 14 (public gigs feed): keep `gigs` extensible (nullable `venue_id` later is theirs to add) and don't build venues or the public feed.
  - Phase 6's shareable tracklist page is ours; Phase 14 attaches its link to the feed.
  - Phase 5 Perform mode hosts Phase 10's deck strip/live sync and Phase 11's `KeyShiftNote` for up-next.
- **Shared files** (nav, `app/setlist/page.tsx`, `CHANGELOG.md`, `qa/LOG.md`, `README.md`, `package.json`, `lib/track*.ts`, `components/track-search.tsx`, `components/camelot-wheel.tsx`): `git fetch origin && git merge origin/main` **before** touching them, and again before opening the PR.

## Ownership boundary: recommendation engine (owner instruction, 2026-12-09 00:26Z)

Owner, verbatim: "A separate agent is building the recommendation engine in lib/recs/ on murmur/recs-* branches, and it owns What's Next and Bridge tracks. Don't build a competing engine. In Phase 3 (Plan) and Phase 2 (bench), call its getRecommendations() interface. It will post the interface on your PR."

- **Don't build a recommendation/ranking engine** of our own, and **don't edit** `lib/recs/`, What's Next (`components/setlist-recommended-next.tsx`, `app/api/recommendations/next-track`, `lib/next-track-cache.ts`) or Bridge tracks (`app/api/recommendations/bridge`, `lib/bridge-path.ts`, the bridge section of `components/compatibility-card.tsx`). Never push to or touch `murmur/recs-*` branches. (Phase 1 may still add *tests* for `lib/bridge-path.ts` since the brief asks for them — tests only, no behaviour change; if `lib/bridge-path.ts` has moved into `lib/recs/` by then, test whatever exists without editing it.)
- **Call `getRecommendations()`** for: Phase 2 bench ranking + refill; Phase 3 "Tracks that would fit your set", gap filling (bridge candidates), and any other "what should come next" need in later phases (Perform off-plan pick, Chill rolling recs, guest-request scoring if it needs candidates). Our own code may still *filter/order* the engine's results by our domain signals (pool membership, reactions, taste profile, graveyard, popularity slider, arc fit) — that is applying preferences, not a competing engine. Pure set-ordering for the arc (Phase 3 auto-build from a fixed pool) and the multi-factor mix badges are ours.
- **Interface discovery:** the recs agent will post the interface as a comment on our PR(s). Each phase agent checks `gh pr view <N> --repo Kdog128/MixInKey --comments` on the open phase PRs (and `git ls-remote origin 'refs/heads/murmur/recs-*'` + read-only `git fetch origin <branch>` to read `lib/recs/`) before building against it. Isolate every call behind one adapter module (`lib/recs-client.ts`) so swapping in the real interface is a one-file change. Until the interface is posted, the adapter has a clearly-labelled stub implementation (documented in the coverage file as "waiting on recs engine interface") — the stub may reuse the existing cache-based helpers read-only but must not grow into a second engine.
- **Roadmap items inside another agent's territory** (recs, phases 10–18, Compatibility dashboard) ("Add to Set" on bridge cards, popularity filter on bridges, What's Next changes, personalized bridge seeds, Last.fm similar-track discovery for recs) — record them in `qa/ROADMAP_COVERAGE.md` as owned by the recs agent / coordinated, and only touch them through `getRecommendations()` or after the interface lands. Ask on the PR thread if a boundary is unclear; don't block on it.
- **Branch dependency:** if our code needs the engine's code to compile, don't merge their branch into ours; depend only on the posted interface (types) via the adapter, and note the merge-order dependency in the PR.

## Mock mode (designed in Phase 0, extended by every later phase)

- `MOCK_APIS=1` turns on mock mode. It must **never** touch the production Supabase project: in mock mode the server uses an in-memory DB, regardless of Supabase env vars.
- External HTTP: a server-side fetch interceptor installed from `instrumentation.ts` (`register()`) when `MOCK_APIS=1`. It matches known provider hosts (Spotify accounts/api, ReccoBeats, GetSongBPM, SoundNet/RapidAPI, MusicBrainz, Last.fm, Deezer, iTunes, and later Perplexity) and returns fixture responses **shaped exactly like the real APIs**, so the real parsing code runs. Unknown external hosts in mock mode fail loudly (logged) rather than hitting the network.
- Fixtures live in `lib/mock/` (typed, deterministic). A shared fixture catalog of realistic house / UK garage / Afro house tracks (real-sounding metadata, plausible BPM/key) is the single source for every provider fixture so the providers agree (and deliberately disagree on a few tracks, to exercise confidence scoring later).
- Artwork in mock mode: locally generated SVG covers (no network; SVG generated at runtime or by a gitignored step is preferred over committing many files). Audio previews: 3–4 synthesized, royalty-free clips produced at runtime (see Media policy) — never committed.
- Forced failure: `MOCK_FAIL=<provider>[,<provider>…]` (e.g. `MOCK_FAIL=reccobeats,deezer` or `MOCK_FAIL=all`) makes the interceptor return realistic failures (5xx/429/timeouts) for those providers. Phase 8 uses this to prove graceful degradation.
- Optional `MOCK_DB_FILE=<path>` persists the in-memory DB as JSON between restarts (gitignored default `.mock-db.json`).
- The in-memory DB implements the supabase-js query-builder subset the codebase uses (`from/select/insert/update/upsert/delete/eq/neq/in/is/not/or/ilike/order/limit/range/match/contains/gte/lte/gt/lt/filter/single/maybeSingle`, embedded `child(count)` selects). Unit-test it. Extend it (with tests) when new code needs more.

## Database

- Migrations: `supabase/migrations/<YYYYMMDDHHMMSS>_<name>.sql`, additive only (new tables/columns/indexes/functions/policies). Never alter or drop existing columns. Never touch `sf7x7_*` tables. Never apply to production.
- Existing tables use `client_id text`. New tables use `client_id text not null` for consistency, with an index on it.
- RLS: `enable row level security` on every new table. Anon/authenticated policies scope rows to the caller's client id passed as a PostgREST request header: `client_id = coalesce((current_setting('request.headers', true)::json ->> 'x-client-id'), '')`. Share-token read-only access goes through `security definer` SQL functions (or a select-only policy keyed on an `x-share-token` header) — never a write path. The server routes use the service key (bypasses RLS) **and** always filter by `client_id` themselves; RLS is defense in depth for anon-key access. Document this in the migration header.
- Test migrations against a local Postgres in the VM: `qa/db/` holds `baseline-inferred.sql` (existing tables reconstructed from the code comments — not a migration), a small Supabase-like bootstrap (roles `anon`/`authenticated`/`service_role`, `auth.uid()` stub), and `qa/db/test-migrations.sh` that applies baseline + all migrations in order and runs SQL assertions for RLS isolation and share-token read-only behaviour. Every phase that adds a migration extends the assertions.

## Code conventions

- Read the surrounding code first and follow it: dark zinc cards (`lib/ui-surfaces.ts`: `COHESIVE_CARD_CLASS`, `cohesiveCardStyle()`, `PAGE_CONTENT_CLASS`, `PAGE_SECTION_CARD_CLASS`), `PageHeader` with `GradientFlowIcon`, purple→blue gradient (`gradient-flow-text`), artwork mosaic background (`ArtworkMosaicWall`), lucide icons, shadcn/base-ui primitives in `components/ui/`. New pages should look like they were always part of the app.
- Client calls that carry visitor scope use `visitorFetch` (`lib/visitor-id.ts`).
- New API routes validate input with **Zod** (add `zod` in Phase 1) and return `{ error }` JSON with proper status codes.
- Pure logic goes in `lib/` with unit tests (Vitest from Phase 1). UI in `components/`, routes in `app/`.
- No new dependencies for what the platform/CSS already does. Justify each new dependency in the PR.
- Keep files reasonably small; no dead code; no `!important`.
- Every new public module in `lib/` gets a top-of-file doc comment (what it does, who uses it, key exports). Update it when the API changes.

## QA artefacts

- `qa/LOG.md`: append timestamped entries (`- 2026-12-08T23:59Z [phase-N] …`, UTC, use `date -u +%Y-%m-%dT%H:%MZ`) at every step start/finish, blocker, plan change, judgment call.
- `qa/ROADMAP_COVERAGE.md`: one row per roadmap item (columns: Item | Source | Phase | PR | Status (shipped/partial/blocked/planned) | Notes). Update at the end of every phase.
- `qa/IDEAS.md`: out-of-scope ideas.
- Screenshots: `qa/screenshots/<phase-dir>/<NN>-<desc>.png` (gitignored, uploaded — see Media policy) where phase-dir is `phase-0`, `phase-1`, …; desktop 1440×900, mobile 390×844; before/after pairs for changes to existing screens. Each phase report (`qa/reports/phase-N.md`) lists every screenshot with a one-line caption and its uploaded link.
- `qa/capture.mjs`: reusable Playwright walker of the full cycle in mock mode (grows each phase — steps that don't exist yet are skipped with a log line). Run it at the end of every phase for health + console errors (screenshots stay local; only Phase 9 shares the full matrix — see Screenshot policy); save console output to `qa/console/<phase-dir>.log`; fix every console error you see (or log why it can't be fixed). A companion `qa/pairs.mjs` (or a mode of capture.mjs) produces the per-phase before/after pairs.
- Playwright: from Phase 0, `playwright` is a devDependency of the repo (the requester asked for committed QA tooling). Chromium is installed with `npx playwright install --with-deps chromium`.

## Honesty

Never claim something is verified unless you ran it. Half-done work is marked partial with what's missing, in the coverage file, the phase report and the PR.

## Crash durability (added after a session crash on 2026-12-08)

- The orchestrating session can die at any time, killing every running agent. Uncommitted files survive on disk, but in-flight reasoning does not.
- **Commit and push after every meaningful step** (a module + its tests, a page, a batch of screenshots). WIP commits on the phase branch are fine — never force-push or rewrite history.
- Append a `qa/LOG.md` entry with each push saying what is done and what's next, so a restarted agent can resume.
- When you start, check `git log`, `git status` and `qa/LOG.md` for work a previous (crashed) agent left behind, and continue from it rather than redoing it.

## Shared files with the other tracks

- `CHANGELOG.md`: all three tracks add user-facing entries under `## Unreleased`, one `### Phase N — …` heading per phase (newest first). Merge conflicts there are expected; resolve by keeping every track's entries.
- `qa/LOG.md`: shared, append-only; prefix entries with your phase tag (`[phase-N]`).
- `README.md`: Phase 9 owns the overhaul; until then add only short notes.
- Mock mode: the recs engine has its own fixture catalog (`lib/recs/mock/`), separate from `lib/mock/catalog.ts`. In mock mode What's Next therefore suggests recs-catalog tracks (e.g. "DON'T BELIEVE IT") for seeds from the shared catalog. That's a fidelity gap in recs-owned code; raised with the recs agent on Kdog128/MixInKey#2, not changed by this track.
