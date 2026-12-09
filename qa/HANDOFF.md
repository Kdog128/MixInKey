# HANDOFF — MixInKey, phases 0–9 (the DJ set cycle: Dig → Plan → Prep → Perform → Review)

**This file is a complete, self-contained prompt.** If you are a coding agent (Claude Code, Codex, OpenCode, …) taking over the phases 0–9 track, read this file top to bottom and then do **"Exact next action"**. You need nothing else: the full original brief, every rule change the owner has sent since, the status of every phase with PR links, what is half-finished, the open problems and the working agreement are all below. Keep this file and `qa/LOG.md` current at the end of every step (the owner requires it).

> **Two tracks share this repo and both keep a `qa/HANDOFF.md` on their own branches.** This one is the **phases 0–9** track (branches `murmur/phase-[0-9]-*`, Murmur agent `mixinkey/dj-set-cycle-build`). The **phases 10–18** track (MIDI, key shift, Rekordbox history, venues, gig sync, Beatport, mashups, studio, RMX — agent "Proceed with task", branches `murmur/phase-1[0-8]-*`) keeps its own `qa/HANDOFF.md` on its newest branch; the copy that was on `main` when this branch merged it is preserved here as `qa/HANDOFF_PHASES_10-18.md`. Don't take over the other track from this file. A third agent owns the recommendation engine (`lib/recs/`, What's Next, Bridge tracks; `qa/RECS_HANDOFF.md`) and a fourth redesigns `components/compatibility-card.tsx` ("Compatibility dashboard").

**How a stalled run is resumed (owner instruction):** if a run stops on limits, the owner (or the orchestrator) starts a Codex or OpenCode task on `Kdog128/MixInKey` with the prompt *"Read qa/HANDOFF.md on the newest murmur/phase-\* branch and follow it exactly. Keep updating qa/LOG.md and qa/HANDOFF.md as you go."* For this track, "newest branch" means the highest-numbered **`murmur/phase-[0-9]-*`** branch (today: `murmur/phase-7-integrations`; once Phase 8 starts, `murmur/phase-8-hardening`). From a Murmur agent this is `mcp__murmur__spawn` with `backend: "codex"` (or `"opencode"`), `workspace: "mixinkey"`, `repos: [{clone_url: "https://github.com/Kdog128/MixInKey", branch: "<that branch>"}]`, and that prompt as the description.

---

## Status (updated 2026-12-09 17:30Z)

| Phase | Branch | PR | Status |
| --- | --- | --- | --- |
| 0 Baseline, mock mode, QA tooling, Krate teardown | `murmur/phase-0-baseline` (from `main`) | Kdog128/MixInKey#2 (merged by the owner at 2026-12-09 01:12Z as 22da4f2, PR head 56fec10); wrap-up docs in Kdog128/MixInKey#8 from the same branch | Done. Mock mode, in-memory DB, capture/pairs tooling, `BASELINE.md` and `KRATE_SPEC.md` are in `main`. `ROADMAP_COVERAGE.md` (111 rows: 10 shipped, 101 planned), `IDEAS.md` entries, `qa/reports/phase-0.md` and the Phase 0 CHANGELOG entry landed after the merge and ride the follow-up PR. `origin/main` (with Phase 10 and recs-2) was merged back into the branch at 9e824d1. Waiting on the recs agent's `getRecommendations()` interface (requested on Kdog128/MixInKey#2). |
| 1 Foundations | `murmur/phase-1-foundations` (from `murmur/phase-0-baseline`, `origin/main` merged in) | Kdog128/MixInKey#12 (base `main`) | Done, PR open. Cycle nav (Dig → `/gigs`, Plan, Perform → `/perform`; Prep/Review hidden until built) + cycle indicator; `/perform` launcher hosting the phases 10–18 Live sync panel (moved out of the Set Planner, which has "Perform this set →"); gigs (4 migrations, 10 tables + `setlists.gig_id`, RLS, `pnpm test:db` 178/178; `lib/gigs/`, `/api/gigs`, `/gigs`, `/gigs/[id]`); shared track model `lib/track.ts`; e2e 13 in mock mode with its own server; tsc 11 → 3 (rest in compatibility-card); styled 404. Report: `qa/reports/phase-1.md`. |
| 2 Dig | `murmur/phase-2-dig` (from `murmur/phase-1-foundations`; `origin/main` had nothing new) | Kdog128/MixInKey#15 (base `murmur/phase-1-foundations`, stacked on Kdog128/MixInKey#12) | Done, PR open. 2a backend (research engine, durable job table + worker route, caps + brief cache, pool/bench/reactions/taste APIs, `lib/mix-badges.ts`, interim `lib/recs-client.ts`, migration `20261209030500_dig_research_state.sql`) + 2b UI: `/gigs/new` (brief composer + seed-one-track), the gig page's Dig section (streaming research, log, pool of 50, bench, 4 reactions, sorts, transition badges, previews, drag, one-thumb phone layout), `/taste`, pool size on `/gigs`, popularity slider on search + Recommendations; toast/slider primitives. e2e 21, Vitest 583 + 2, test:db 187. Report: `qa/reports/phase-2.md`. Share page moved to Phase 6. |
| 3 Plan | `murmur/phase-3-plan` (from `murmur/phase-2-dig`; `origin/main` merged in at 2d9133a and again before the PR) | Kdog128/MixInKey#21 (base `murmur/phase-2-dig`, stacked on Kdog128/MixInKey#15) | Done, PR open. 3a: Energy Arc Y axis + 160 px scroll, all 7 arc items, colour-language line (`lib/arc-colors.ts`), live arc while dragging, multi-factor badges everywhere, row artwork, card blur, texture, planner 🔥/🧊. 3b: `lib/plan/` (auto-build = greedy + annealed local search over a documented objective, never worse than greedy; pacing; gap fill; set fits) + `lib/rekordbox/` (streaming XML parser); gig page "Build a set from this pool" / "Build a starting set" → `/setlist?gig=<id>`; planner pacing chips (thresholds per browser), Fill the gaps, Tracks that would fit your set, Import from Rekordbox (set or pool); hybrid placeholder pool (`GET /api/placeholders`); `POST /api/plan/candidates` through `lib/recs-client.ts`; `AddToSetButton` for the bridge cards. No migrations. Report: `qa/reports/phase-3.md`. |
| 4 Prep | `murmur/phase-4-prep` (from `murmur/phase-3-plan`; `origin/main` had nothing new) | Kdog128/MixInKey#22 (base `murmur/phase-3-plan`, stacked on Kdog128/MixInKey#21) | Done, PR open. Exports (Rekordbox XML checked against AlphaTheta's format + library folder / filename pattern / DJ name settings, M3U8, CSV with every field, Beatport buy list HTML/CSV — all parsed back in tests), local library match (File System Access + folder input, tags read in the browser, "You own N of M; K to buy", IndexedDB tag index), key/BPM from your own file (Essentia worker with progress, confirm to replace), tap tempo on every BPM in our territory, waveform on hover (memory + IndexedDB cache), Prep checklist per gig → **prepped**, `/prep`, Prep in the nav. No migration (Phase 1's `gigs.prep`, `taste_profiles.export_settings`), no new dependency. Vitest 1098 + 2, e2e 48, test:db 187. Report: `qa/reports/phase-4.md`. |
| 5 Perform | `murmur/phase-5-perform` (from `murmur/phase-4-prep`; `origin/main` and `origin/murmur/phase-4-prep` had nothing new) | Kdog128/MixInKey#23 (base `murmur/phase-4-prep`, stacked on Kdog128/MixInKey#22) | Done, PR open. **5a** Perform mode core (full screen from `/perform`, mix cue, off-plan pick, wake lock, perform log API + local outbox, live set intelligence, the phases 10–18 controller sync and Phase 11 key-shift hosted). **5b** live visualizer (mic/line-in → preview → BPM clock with tap resync, FFT bands + onsets → beat tracker, 4 presets on the energy curve, photosensitivity-safe mode on measured luminance, frame governor), crowd screen (BroadcastChannel + read-only crowd token, Realtime when configured), dual-view status, QR via `uqr`. **5c** guest requests by QR (scored queue with best slot, accept/dismiss, played), crowd reactions + live meter, party playlist on the gig page (approve → pool), Chill mode (previews + visualizer, rolling recs, QR requests; Spotify SDK seam behind a flag). No migrations. Vitest 1293 + 2, e2e 67, test:db 189, capture 44 ok. Report: `qa/reports/phase-5.md`. |
| 6 Review | `murmur/phase-6-review` (from `murmur/phase-5-perform`; `origin/main` had nothing new) | Kdog128/MixInKey#24 (base `murmur/phase-5-perform`, stacked on Kdog128/MixInKey#23) | Done, PR open. **6a** post-set review (`/gigs/<id>/review`), pattern recognition + insight cards (`/review`) feeding `taste_profiles.learned.sets`, status flow played → reviewed, Review in the nav. **6b** never/always-play lists (list menu on every track card; effects on research, bench, recs via `lib/recs-client.ts`), track graveyard `/review/graveyard` with bring-back, tracklist page `/t/<token>` + pool page `/s/<token>`, backup & restore (`/settings`), Perform side-panel focus fix. One migration `20261209040000_review_share.sql`. Vitest 1429 + 2, e2e 76, test:db 210, capture 54 ok. Report: `qa/reports/phase-6.md`. |
| 7 Integrations | `murmur/phase-7-integrations` (from `murmur/phase-6-review`; `origin/main` had nothing new) | Kdog128/MixInKey#25 (base `murmur/phase-6-review`, stacked on Kdog128/MixInKey#24) | Done, PR open. **7a** Spotify sign-in with PKCE behind `SPOTIFY_OAUTH` (sealed cookie, the recently-played 401 fixed), recently played in search, top-artist genres + Last.fm `user.getTopArtists` into `learned.listening`, personal seeds (`GET /api/me/spotify/seeds`), Send to Spotify. **7b** optional accounts behind `ACCOUNTS` (Supabase Auth with PKCE, sealed `mik_account` cookie) with the one-time, idempotent, race-safe `client_id` claim (adopt or merge on a second device), SoundCloud/Hypeddit link-outs, Festival Match (`/festival`), the buy list's Beatport note (wishlist = Phase 15). Migrations `20261209045000_festival_lookups.sql`, `20261209046000_accounts_claim.sql`. Vitest 1588 + 2, e2e 84, test:db 265, capture 56 ok / 0 console errors. Verified in mock mode only. Report: `qa/reports/phase-7.md`; setup: `docs/SPOTIFY_SETUP.md`, `docs/ACCOUNTS_SETUP.md`. |
| 8 Hardening | `murmur/phase-8-hardening` (from `murmur/phase-7-integrations`) | — (8b opens it) | **8a done** (security, pipeline reliability, bundler, secrets — `qa/reports/phase-8.md` "8a"); **8b in progress** since 17:25Z (Lighthouse, accessibility, forced failures, coverage, full-cycle e2e, carry-overs, PR) |
| 9 Final QA | — | — | Not started |

Merge order for this track: Kdog128/MixInKey#12 → #15 → #21 → #22 → #23 → #24 → #25 → … Each PR is stacked on the previous phase's branch while that PR is open; after a merge, retarget the next PR to `main` (GitHub does it automatically when the merged branch is deleted). The phases 10–18 PRs Kdog128/MixInKey#18 → #19 → #20 are stacked on `murmur/phase-1-foundations` too.

## Current phase and step

**Phase 8b is in progress** (started 2026-12-09 17:25Z) on `murmur/phase-8-hardening` (pushed; it stacks on `murmur/phase-7-integrations`, because Kdog128/MixInKey#25 is still open). 8b runs as the main agent plus three helper forks, each in its own local worktree and local branch (not pushed; they commit there as they go; the main agent merges them):
- `/home/murmur/wt-8b-failures` on branch `phase-8b-failures` — the forced-failure matrix runner (`MOCK_FAIL=<p>:500|:timeout`, ports 3500–3519) and fixes for every "broken" step in our territory; matrix in `qa/reports/phase-8-failures.md`.
- `/home/murmur/wt-8b-tests` on branch `phase-8b-tests` — `lib/` coverage above 70 %, the full-cycle e2e (`E2E_PORT=3320`), carry-overs (atomic restore "replace", `/api/tracks/essentia` cache trust, the MusicBrainz step, the harness `ERR_ABORTED` count).
- `/home/murmur/wt-8b-a11y` on branch `phase-8b-a11y` — axe on every page, keyboard through the cycle (+ e2e), focus rings, contrast to AA, reduced motion, labels on custom controls, the Compatibility/sidebar overlap at 1440×900, and the pairs for those visible fixes.
- Main agent: Lighthouse before/after (scratch tool at `/home/murmur/lh-scratch`, servers :3110 after / :3210 before), perf fixes, the mosaic measurement, then merging the forks, capture, docs, checks and the PR.
If you resume after a crash: `git -C <worktree> log --oneline murmur/phase-8-hardening..` shows what each fork committed; merge finished work with `git merge --no-ff <branch>` and redo the rest. Nothing else is half-finished. The helper worktrees and branches (`wt-8a-pipeline`, `wt-8a-zod`, `wt-8a-bundler`) are merged and removed. The finish checks on the merged tree: lint 0 errors / 19 warnings, Vitest 1707 + 2 todo, test:db 287/287, e2e 89/89 (`E2E_SERVER=start`), build passes, tsc only the 3 compatibility-card errors, `.next/static` secrets grep clean, media check empty, no churn.

**What 8a built** (details in `qa/reports/phase-8.md`; route inventory in `qa/reports/phase-8-routes.md`):
- **RLS.** Migration `supabase/migrations/20261209060000_share_scope_set_owner.sql`:
  - `shared_gig()` answers pool tokens only, with the same signature and grants.
  - `mixinkey_owns_setlist()` plus two restrictive policies, so `perform_sessions.setlist_id` can only name the caller's own set.
  - `qa/db/assertions.sql` section 13 has a catch-all: every table the migrations add must have RLS on.
- **Claimed ids are bound to the account.** `lib/account/visitor.ts` `readVisitor` is used in every per-visitor route; the rule is in its header and in `docs/ACCOUNTS_SETUP.md`.
  - A claimed id needs its account's sealed `mik_account` cookie; without it the route answers 401 `account_required`.
  - The Dig worker's self-fetch passes with `workerProof` (`x-mixinkey-worker`, an HMAC scoped to the run).
  - `/api/account` reports `locked`; Settings shows a locked notice, and the app shows a toast (`ACCOUNT_REQUIRED_EVENT` from `visitorFetch`).
- **Rate limits.** `lib/rate-limit.ts` `limitRoute` + `ROUTE_LIMITS` covers every route that costs money: 429 + `Retry-After`; `RATE_LIMIT_SCALE` works in mock mode only.
- **Zod on every route we own.** 55 of 67 fully validated (`parseQuery`, `parseJsonBody`). Recs and Studio routes are coordinated.
- **Pipeline.**
  - `lib/http/backoff.ts` `providerFetch`: 429 backoff plus a cooldown circuit per provider.
  - Analysis: the server waits 11 s, the browser 12 s, with "Still analyzing…" after 4 s (`lib/features-client.ts`).
  - Search: 800 ms debounce, browser memory, and a server LRU.
  - AcousticBrainz removed.
  - Keyed logs redacted (`lib/http/redact.ts`).
- **Bundler.** Keep Turbopack (`docs/BUNDLER.md`, `qa/bench/bundler.mjs`).
- **Secrets.** `docs/SECRETS.md`: inventory, exposures and the owner's rotation checklist. Nothing was rotated.
- **Coordination.** A comment on Kdog128/MixInKey#25 (issuecomment-7557368758) for the recs, phases 10–18 and dashboard agents.

**What 8b must know:** see `qa/reports/phase-8.md` "For 8b".
- `RATE_LIMIT_SCALE=20` must be set by any new server runner.
- Forced 429s now recover, so test failures with `:500` and `:timeout` too.
- Claimed ids need the account cookie.
- Compatibility runs under the sidebar at 1440×900 (predates 8a).
- Open gaps: `/api/tracks/essentia` can poison the shared cache; the restore "replace" isn't atomic.

**Phase 7 recap.** **Claim design (7b):** the account's first claimed `client_id` becomes its canonical id (`account_links`); nothing moves. Another device either **adopts** the canonical id (browser switches its `dj-companion-client-id`; its guest id is remembered and restored on sign-out; no DB write) or **merges** its guest rows into it (`claim_client_data(user, client, 'merge')` re-keys `client_id` on every per-visitor table; the account's favorites/taste profile win, the device's duplicates stay behind as "kept"). `client_claims` has one row per claimed visitor id ever (PK) — idempotent ("already"), exclusive ("taken"), serialised by advisory locks (account, then visitor id). Server routes call it with the service key after verifying the Supabase JWT (`/auth/v1/user`).

**What 7a built** (details in `qa/reports/phase-7.md` "7a" and `docs/SPOTIFY_SETUP.md`):
- **Sign-in:** `lib/spotify-oauth.ts` (flag `SPOTIFY_OAUTH` read at runtime — on by default in mock mode, `SPOTIFY_OAUTH=0` turns it off; PKCE S256; `authorizeUrl` → the mock consent page in mock mode; `exchangeCode`/`refreshTokens` with `client_id` + verifier, no secret; `requestOrigin` — use it for any redirect: Next's `nextUrl` rewrites 127.0.0.1 to localhost), `lib/sealed-cookie.ts` (`seal`/`unseal`, AES-256-GCM — reusable for 7b), `lib/spotify-session.ts` (`beginLogin`, `completeLogin`, `readSpotifySession`, `getUserAccessToken` — the recs engine's What's Next uses it, keep the signature — `clearSpotifySession`, `spotifyStatus`). Cookies: `mik_spotify` (180 days) and `mik_spotify_login` (path `/api/auth`, 10 min). Routes: `/api/auth/spotify`, `/api/auth/callback/spotify`, `GET/DELETE /api/me/spotify`, `GET /api/me/spotify/seeds`, `POST /api/me/spotify/playlist`, `/api/mock/spotify/authorize` (mock only); `/api/spotify/recently-played` answers 200 `connected: false` when not connected.
- **Uses:** `lib/spotify-user.ts` (`getRecentlyPlayed`, `getTopArtists` with the Last.fm genre fallback, `personalSeeds`, `personalContext`, `exportPlaylist`, `userErrorFrom`, `spotifyErrorResponse`), `lib/spotify-playlist.ts` (pure `playlistPlan`, `chunk`), `lib/spotify-client.ts` (browser: `useSpotifyStatus`, `fetchSpotifyStatus`, `spotifyConnectUrl`, `disconnectSpotify`, `takeSpotifyReturn`, `exportToSpotify`). UI: `components/settings/spotify-connection.tsx` (+ `SpotifyReturnToast` in `components/app-shell.tsx`), `components/prep/spotify-export.tsx` in the export dialog, `components/track-search.tsx` (recently played only when connected). `lib/recs-client.ts` `seedRuns` + `personal` input, passed from `/api/plan/candidates` and `lib/dig/refill.ts`.
- **Listening signals:** `lib/dig/taste.ts` `learned.listening` (`ListeningSignals`, `listeningSignals`, `applyListening`, `LASTFM_PERIODS`, `periodLabel`; weights within ±2), `lib/lastfm-user.ts` (`fetchLastfmTopArtists`, `parseTopArtists`), `POST/DELETE /api/taste/listening` (`source: "lastfm" | "spotify"`), Taste "From your listening" (`components/dig/taste-profile.tsx`), `components/settings/lastfm-connection.tsx`.
- **Mock:** `lib/mock/providers/spotify.ts` (PKCE-verified codes `mock.<challenge>.<scopes>`, refresh tokens carry their scopes, `/v1/me`, `/v1/me/top/{artists,tracks}`, `POST /v1/me/playlists`, `POST /v1/playlists/{id}/items`), `lib/mock/providers/lastfm.ts` (`user.gettopartists`; "nobody…" users are unknown).
- **Checks at 7a done:** lint 0 errors / 19 warnings, Vitest 1468 + 2 todo, test:db 210/210, e2e 78/78 (`E2E_SERVER=start`), build passes, tsc only the 3 compatibility-card errors, `.next/static` secrets grep clean, media check empty. (A stale `.next/dev/types/validator.ts` from an interrupted `next dev` once broke `pnpm typecheck` with TS1128 — delete `.next/dev/types` if you see it.)
- **Tests/evidence:** Vitest `lib/spotify-oauth.test.ts`, `lib/spotify-user.test.ts`, `app/api/me/spotify/spotify-routes.test.ts` (the whole flow with a cookie jar), `lib/lastfm-user.test.ts`, `app/api/taste/listening-routes.test.ts`, `lib/recs-client.test.ts` (`seedRuns`), taste tests; e2e `qa/e2e/spotify.test.mjs`, `qa/e2e/lastfm.test.mjs`; scenes `phase-7a` (4 composites, uploaded, captions + links in the report).
- **Coordination:** the recs agent was told about the seeds on Kdog128/MixInKey#24 (comment 7554558080); `lib/recs/` and the bridge code are untouched.

**What 7b built** (details in `qa/reports/phase-7.md` "7b", `docs/ACCOUNTS_SETUP.md`, `lib/festival/README.md`):
- **Accounts** (behind `ACCOUNTS`; on in mock mode unless `ACCOUNTS=0`): `lib/account/` — `model.ts` (`CLAIM_TABLES`, claim result/preview schemas, `claimStep`), `supabase-auth.ts` (GoTrue REST with PKCE: magic link, providers from `ACCOUNT_OAUTH_PROVIDERS`, token, `/user` as the JWT check, logout; mock host `mixinkey-mock.supabase.co`), `session.ts` (sealed `mik_account` + `mik_account_login` cookies, `verifiedAccount`), `store.ts` (the RPCs, `needs_update` when they're missing), `client.ts` (`switchToAccount` / `signOut` switch the visitor id via `setVisitorClientId` in `lib/visitor-id.ts`). Routes `/api/auth/account`, `/api/auth/callback/account`, `/api/account` (GET/DELETE), `/api/account/claim`, `/api/mock/account/verify` (mock only). UI `components/settings/account-card.tsx` + `account-claim.tsx`. Mock `lib/mock/providers/supabase-auth.ts` (`MOCK_FAIL=supabase-auth` works) + `lib/mock/db/claim.ts`.
- **The claim:** migration `20261209046000_accounts_claim.sql` (`account_links`, `client_claims`; `claim_client_data` / `account_claim_preview` / `client_data_counts`, security definer, service role only). Answers `claimed` / `already` / `taken` / `needs_merge` / `merged`. Tests: `qa/db/assertions.sql` + three two-session races in `qa/db/test-migrations.sh`; `qa/db/bootstrap.sql` has an `auth.users` stub. **A later migration that adds a per-visitor (`client_id`) table must add it to the claim function** — `pnpm test:db` fails otherwise.
- **Link-outs:** `lib/track-links.ts` + `components/track-links.tsx`; research keeps SoundCloud/Hypeddit pages in `sources`; pills on pool/bench rows, Set Planner rows of a gig's set, review transitions and `/s/<token>` (not `/t/<token>`: `shared_tracklist()` returns no sources).
- **Festival Match:** `lib/festival/` (README), `/api/festival`, `/api/festival/match`, `/festival` in Tools, migration `20261209045000_festival_lookups.sql` (lookup ledger + per-URL cache; the Dig caps count it).
- **Beatport:** the buy-list note (`BEATPORT_LIMIT`, `lib/export/buy-list.ts`) in the export dialog, Prep and the buy-list page. The wishlist itself is Phase 15's (the other track).
- **Evidence:** e2e `accounts`, `track-links`, `festival`; `PHASE_7B` scenes (4 pairs, uploaded, captions in the report); `qa/capture.mjs` signs in + claims on Settings and matches the example lineup on `/festival`.

What 6a/6b built: see `qa/reports/phase-6.md` and `lib/review/README.md`, `lib/graveyard/README.md`, `lib/backup/README.md` (post-set review + patterns + the taste feed `learned.sets`; never/always lists, graveyard, `/t` + `/s` share pages, backup & restore on `/settings`; migration `20261209040000_review_share.sql`).

What 5c built (details in `qa/reports/phase-5.md` "5c", `lib/requests/README.md`, `lib/chill/README.md`): `lib/requests/` (scoring + best slot, profanity, rate limiter, reactions, model, store, http), `lib/share-tokens.ts` (generic live/rotate/revoke/resolve — reuse it for Phase 6's `tracklist` and `backup` tokens), routes `app/api/guest/[token]/**` (public), `app/api/perform/sessions/[id]/requests/**`, `app/api/gigs/[id]/party/**`; `components/requests/` (queue, meter, QR, `useGuestRequests`), `components/guest/` (`/request/[token]`, `/party/[token]`), `components/party/` (gig page section); Chill mode `lib/chill/` + `components/chill-mode/`; e2e `guest-requests`, `party-playlist`, `chill-mode`; scenes `PHASE_5C` (base Phase 4) / `PHASE_5C_DJ` (base 5b).

What 5a built (details in `qa/reports/phase-5.md` and `lib/perform/README.md`): `lib/perform/` (set state machine, timing + mix cue, peak clock, live intelligence, off-plan, perform-log model/store/outbox, `usePerformSession`, wake lock/full screen), `app/api/perform/sessions/**`, `components/perform-mode/` (Perform mode: a base-ui modal `Dialog` at z-[100] over the launcher), `components/perform-launcher/perform-session.tsx` (owns the session), `qa/e2e/perform-mode.test.mjs`.

What 5b built (details in `qa/reports/phase-5.md` "5b"):
- `lib/visualizer/`: pure and tested — `dsp.ts` (FFT, `analyserModel`, bands, RMS, flux, `OnsetDetector`), `clock.ts` (BPM clock, `resync`, `tapClock`), `beat.ts` (`BeatTracker`), `safety.ts` (`FlashLimiter`/`FlashGuard`), `palette.ts` (energy curve → colours/intensity, `artworkPalette`), `perf.ts` (`FrameGovernor`, `renderSize`), `settings.ts` (presets, sources in priority order, `VisualizerSettings`); browser — `engine.ts` (`VisualizerEngine`; stats on `data-*`), `audio.ts` (mic / preview), `use-running.ts` (mosaic pause).
- `components/visualizer/`: `visualizer.tsx` (`Visualizer` host), `presets/` (wheel, particles, tunnel, minimal), `use-audio-source.ts`, `use-perform-visuals.ts` (the DJ's choice in localStorage `mixinkey:perform-visuals`, the tap clock, the scene), `visuals-panel.tsx` (the Visuals tab).
- `lib/crowd/`: `protocol.ts` (`CrowdState`, messages, `crowdLink`/`djLink` reducers, `pollDelay`), `store.ts` (crowd tokens, publish, public read), `screens.ts` (in-memory screen count), `realtime-config.ts`, `realtime.ts`, `qr.ts` (`uqr`). Routes: `app/api/perform/sessions/[id]/crowd` (PUT), `…/crowd-token` (POST/DELETE), `app/api/perform/crowd/[token]` (GET, public).
- `components/crowd/`: `crowd-screen.tsx` (`CrowdView`, `ChannelCrowdScreen`), `token-crowd-screen.tsx`, `use-crowd-link.ts` (DJ side, same device), `use-remote-crowd.ts` (DJ side, other devices), `crowd-controls.tsx`, `remote-crowd.tsx`, `qr-code.tsx`. Pages `app/perform/crowd/page.tsx` (`?link=<pick key>`), `app/crowd/[token]/page.tsx`.
- Perform mode: header Visuals button + `V`, side panel tab "visuals", panel/background visualizer, crowd chip; launcher "Open crowd screen" + status; `TapPad`/`TapTempo` `onTaps`.
- Tests/evidence: 75 new Vitest tests (`lib/visualizer/*.test.ts`, `lib/crowd/*.test.ts`, `app/api/perform/crowd-routes.test.ts`), e2e `qa/e2e/crowd-screen.test.mjs` (2) + `qa/e2e/visualizer.test.mjs` (4, fake mic via `--use-file-for-fake-audio-capture`), `qa/visualizer-videos.mjs` (12 videos + `--measure`), `qa/video-flashes.mjs`, scenes `PHASE_5B` in `qa/scenes.mjs` (base worktree `/home/murmur/wt-phase5a` at 6ac74d1).

**Perform mode keys** (for anything Phase 6 adds there): shortcuts are an `onKeyDown` on Perform mode's popup (DOM-contained: base-ui's portal stops arrow keys before `window`); `V` Visuals, `R` Requests, `O` Off-plan, `S` Swap, `F` full screen. Chill mode's keys live on its popup too, so its buttons use `aria-disabled` rather than `disabled` where focus matters.

## Exact next action

1. `git fetch origin`. Check Kdog128/MixInKey#25 and #24 for comments, and check `origin/main` for anything new. Merge it in if there is; keep this track's `qa/HANDOFF.md`.
2. Build **8b** on `murmur/phase-8-hardening`. Commit, push and add a `[phase-8]` LOG line after each step.
   - **Lighthouse before and after on every page**, desktop and mobile. "Before" is `/home/murmur/wt-phase8-before` (at `origin/murmur/phase-7-integrations`). Put the table in the report, and fix the worst offenders. The artwork mosaic must stay cheap and keep pausing when the tab is hidden.
   - **Accessibility:**
     - keyboard through the whole cycle;
     - focus states;
     - contrast;
     - `prefers-reduced-motion` turns the visualizer down;
     - labels on custom controls.
   - **Error and empty states.** Prove them by running the cycle with each mock provider forced to fail: `MOCK_FAIL=<p>:500` and `:timeout` for each of `spotify`, `reccobeats`, `getsongbpm`, `soundnet`, `musicbrainz`, `lastfm`, `deezer`, `itunes`, `perplexity` and `supabase-auth`.
   - **`lib/` coverage above 70 %** (`pnpm test:coverage`).
   - **e2e over the full cycle**, from brief to review.
   - **Carry-overs:**
     - Backup restore "replace" isn't atomic: add a definer function, or keep it documented.
     - `/api/tracks/essentia` can poison the shared cache.
     - Link-outs on `/t/<token>` (optional).
     - `qa/harness.mjs` counts `net::ERR_ABORTED` from the walker's own navigation as a failed request.
3. **Then:**
   - `qa/run-capture.sh --phase=phase-8`;
   - the CHANGELOG `### Phase 8 — Hardening` entry;
   - report and coverage updates;
   - every check (`pnpm lint`, `pnpm test`, `pnpm test:db`, `pnpm test:e2e` with `E2E_SERVER=start`, `pnpm build`, the secrets grep, the media check, no churn);
   - merge `origin/main` and `origin/murmur/phase-7-integrations`;
   - open the PR: base `murmur/phase-7-integrations` while Kdog128/MixInKey#25 is open, title `Phase 8 — Hardening: … [murmur:mixinkey/dj-set-cycle-build]`. In the body, embed the two 8a pairs from the report.

## Open problems

- **Recs interface not posted.** The recs agent hasn't published `getRecommendations()` (requested on Kdog128/MixInKey#2, comment 7536612181). `lib/recs-client.ts` is the single interim adapter: it calls the recs engine's published `recommendNextTracks()` read-only and applies our filters. When the interface lands, swap that file's body only.
- **3 `tsc` errors in `components/compatibility-card.tsx`** (owned by the Compatibility dashboard agent) keep `typescript.ignoreBuildErrors: true`; the one-line fix is described in Kdog128/MixInKey#12. Don't add new type errors (`pnpm typecheck` should show only those 3).
- **Migrations are files only.** Nothing has been applied anywhere but the throwaway local Postgres (`pnpm test:db`). Production deploys from `main` without them, so every DB-backed feature must show a "needs the database update" state instead of failing. Apply order so far: `supabase/migrations/20261209020000_cycle_gigs.sql`, `20261209020100_cycle_dig.sql`, `20261209020200_cycle_perform.sql`, `20261209020300_cycle_share.sql`, `20261209030500_dig_research_state.sql`, `20261209040000_review_share.sql`, `20261209045000_festival_lookups.sql`, `20261209046000_accounts_claim.sql`, `20261209060000_share_scope_set_owner.sql` (Phase 8a) (after the recs agent’s `20261209010000_playlist_scan_cache.sql`).
- **Phase 1's `shared_gig()`** answered a pool for a tracklist token when called directly with the anon key — fixed in Phase 8a (`20261209060000_share_scope_set_owner.sql`, test:db section 13).
- **Claimed `client_id`s** were bearer ids in 7b — bound to the account session on every route in Phase 8a (`lib/account/visitor.ts`). Guest ids stay bearer ids by design.
- **Not verified for real:** the Perplexity API (no key in the VM; mock mode only — Dig research and Festival Match's festival-page lookup), Spotify sign-in and the Last.fm user API (Phase 7a: mock mode only; `docs/SPOTIFY_SETUP.md` is the owner's setup), Supabase Auth and the claim against the real project (Phase 7b: mock Auth; the claim function is tested on local Postgres; `docs/ACCOUNTS_SETUP.md`), a real Rekordbox import/export, a real music library, real microphones/GPUs. Say so in every PR.
- **Spotify sign-in is off in production** until the owner sets `SPOTIFY_OAUTH=1`, `SPOTIFY_TOKEN_SECRET` and the dashboard redirect URIs/allow-list. Personal tier: owner + 5 allow-listed accounts. Chill mode's Spotify playback (`NEXT_PUBLIC_SPOTIFY_PLAYBACK`) is still not wired.
- **Accounts are off in production** until the owner applies the migrations, sets `ACCOUNTS=1` + `ACCOUNT_SESSION_SECRET` and Supabase Auth's redirect URLs (`docs/ACCOUNTS_SETUP.md`).
- **Mock-mode catalog gap:** the recs engine's mock providers use their own catalog (`lib/recs/mock/`), so in mock mode What's Next and recs-backed candidates suggest tracks the rest of the app doesn't know. Raised with the recs agent; not ours to change.
- **Orchestrator crashes:** the orchestrating session has crashed several times, killing running agents mid-step. Commit + push after every meaningful step and log it, so the next agent can resume.
- **SWC drops a JSX text's leading space when the text contains an HTML entity** (`foo</span> it&apos;s` renders "foo" + "it's" with no space). Use ’ or a template string instead of `&apos;` after an element or expression. Fixed in our files in Phase 4; still in `components/studio/track-slot.tsx` ("the {n}MB model", the phases 10–18 track's file — not ours to edit).
- **Shared filename:** both tracks use `qa/HANDOFF.md`. When merging `main` into this track, keep this track's `qa/HANDOFF.md` and refresh `qa/HANDOFF_PHASES_10-18.md` from `main`'s copy; mention it in the PR.

---

## Rule changes from the owner since the brief (verbatim, oldest first — each overrides the brief where they conflict)

1. **2026-12-09 00:06Z** — "supabase is restored" (the production Supabase project was unpaused; context only — nothing in this track may touch production data or schema).
2. **00:09Z** — "If you've already committed media on murmur/phase-0-baseline, delete it in a new commit before you open the PR." → No media (PNG/JPG/GIF/WEBM/MP4/MP3/WAV/…) is ever committed; see Media policy.
3. **00:13Z** — "Screenshots from here on: only show what you changed in that phase. For every change, give a before/after pair of the same scene, same camera and same time of day, labeled with what changed. Skip the full screenshot matrix until the final QA phase."
4. **00:15Z** — "Only show what you changed in that phase. For each change, give one before/after pair of the same scene, same camera and same time of day, labeled with what changed. Don't post a screenshot that looks the same as one already posted. If a change has no visible difference (like a perf fix), skip the screenshot and show before/after numbers instead. Skip the full screenshot matrix until the final QA phase."
5. **00:15Z** — "you get full permissions do whatever the fuck you want" (read as: keep going without pausing; the brief's guardrails — no merging, no production DB changes, no secrets, no media — still apply).
6. **00:16Z** — "Keep qa/HANDOFF.md up to date at the end of every step. It should be a complete, self-contained prompt that a different coding agent (Codex or OpenCode) could take over with: the full original brief, every rule change I've sent since, which phases are done (with their PR links), the current phase and step, what's half-finished on which branch, open problems, and the exact next action. Write it so the next agent needs nothing else. Then if a run stops on limits, start a Codex or OpenCode task on the same repo with: Read qa/HANDOFF.md on the newest murmur/phase-\* branch and follow it exactly. Keep updating qa/LOG.md and qa/HANDOFF.md as you go."
7. **00:26Z** — "A separate agent is building the recommendation engine in lib/recs/ on murmur/recs-\* branches, and it owns What's Next and Bridge tracks. Don't build a competing engine. In Phase 3 (Plan) and Phase 2 (bench), call its getRecommendations() interface. It will post the interface on your PR."
8. **01:28Z** — "Three updates, then keep going: Perform tab: in the Phase 1 navigation, label the Play stage "Perform" (sidebar and mobile nav), linking to /perform. Until Phase 5 exists, /perform is a launcher: pick a saved set or gig, connect a controller, and show the live-sync panel. Move that panel out of Set Planner, and leave a "Perform this set →" button there. From Phase 5 on, the launcher opens full-screen Perform mode, Chill mode and the crowd screen. Who owns what: the "Proceed with task" agent owns phases 10–18 of the additions (MIDI, key shift, Rekordbox history, venues, gig sync, Beatport, mashups, studio, RMX). The recs agent owns lib/recs, What's Next and Bridge Tracks. The "Compatibility dashboard" agent is redesigning compatibility-card.tsx. Don't build any of those. Call into them, and merge main before touching shared files. Record all of this in your handoff file."
9. **Observed, not stated:** the owner merges PRs into `main` soon after they open, and `main` deploys to production — see "Deployment reality".

---

## Working agreement (conventions every phase follows)

### Repo + environment facts (verified 2026-12-08)

- Repo: `/home/murmur/workspace/MixInKey` (public GitHub repo `Kdog128/MixInKey`, default branch `main`). No CI configured (`.github/` absent).
- Node 24, pnpm 10. **Package manager: pnpm** (`pnpm-lock.yaml` + `pnpm-workspace.yaml`). `package-lock.json` is also tracked and in sync — when you add a dependency, run `pnpm add …` and then `npm install --package-lock-only --ignore-scripts` (add `--legacy-peer-deps` only if needed; log it) so both lockfiles stay consistent.
- `pnpm build` passes on `main` but `next.config.mjs` has `typescript.ignoreBuildErrors: true`; `npx tsc --noEmit` reports 11 errors on main (compatibility-card.tsx ×3, audio-analysis.ts ×1, deezer.ts ×2, tracks-cache.ts ×5). `pnpm lint` fails on main: ESLint isn't installed.
- Build artefacts that churn: `next-env.d.ts` and `tsconfig.tsbuildinfo` get rewritten by builds — **never commit those incidental changes** (`git checkout next-env.d.ts tsconfig.tsbuildinfo` before committing, unless you deliberately change them).
- Already installed by the orchestrator: PostgreSQL 15 (`/usr/lib/postgresql/15/bin`, `psql`), `ffmpeg`, Playwright system deps, and Playwright **1.65.2** Chromium in `~/.cache/ms-playwright/`. Pin `playwright` / `@playwright/test` to `1.65.2` in the repo so the cached browser is reused. A scratch Playwright install also exists at `/home/murmur/pw-scratch`. No Docker. 7 GB RAM, 18 cores.
- Krate reference bundle: `/home/murmur/krate-ref/` (not committed — keep it out of the repo).
- The local `main` branch is stale (7b8a93d); compare against `origin/main` (`git fetch origin` first). The Phase 0 base worktree `/home/murmur/wt-phase0-before` is a detached checkout of `origin/main` (e22ff42). For later phases pass `qa/run-capture.sh --pairs --base-dir=/home/murmur/wt-phaseN-before --base-ref=origin/<previous phase branch>` (a remote ref gives a detached checkout; a local branch that is checked out here would make `git worktree add` fail).
- Work only in `/home/murmur/workspace/...` or `/home/murmur/...`, never `/tmp`.
- Background processes die when your turn ends. Run the dev server for screenshots inside the same foreground command (start → wait for ready → run Playwright → kill), or with `nohup`/`setsid` and kill it before you finish.

### Deployment reality (learned 2026-12-09)

- **The owner merges PRs into `main` soon after they open**, and `main` deploys to production (mixinkey.vercel.app, with Vercel preview checks on PRs). So every phase must be safe to ship on its own:
  - **No dead ends:** no "coming soon" stub pages in navigation. A nav entry either leads to something useful or isn't shown yet. Not-yet-built stages can appear as disabled steps in the cycle indicator with a short explanation.
  - **Migrations aren't applied in production until the owner applies them by hand.** Every DB-backed feature must handle a missing table/column gracefully: detect PostgREST "relation … does not exist" / `42P01` / missing-column errors, show a clear "this feature needs the database update" state, log it once, and never crash the page or break existing features. Existing code shows the pattern (`isMissingClientIdColumnError`).
  - Keep existing saved data loading (setlists, favorites, history).
- Branching: start each phase from the latest `main` (or from the previous phase's branch if its PR is still open, then merge `origin/main` in). Base the PR on `main` unless it depends on an unmerged phase PR, in which case stack it on that branch and say so. Before opening the PR, `git fetch origin && git merge origin/main` (never rebase) and resolve conflicts, keeping other tracks' work.
- Other tracks also add to `main` while you work (the phases 10–18 track added `components/perform/` + `lib/midi/` and a Live sync panel in the Set Planner; the recs track keeps changing `lib/recs/`, What's Next and `lib/lastfm.ts`). Read what's new on `main` before building on top of it, and integrate rather than duplicate (e.g. Phase 5 Perform mode must host the phases 10–18 track's deck strip / live sync and Phase 11's `KeyShiftNote` for up-next).
- E2E: Phase 10 added `pnpm test:e2e` (`qa/e2e/*.test.mjs`). Extend that runner; don't add a second one. Since Phase 1 it starts the app in mock mode itself (`qa/e2e/server.mjs`, `next dev` on :3300, or `E2E_SERVER=start` on a build) unless `BASE_URL` is set; `qa/harness.mjs` hides `next dev`'s dev-tools button so phone-bar taps work.

### Branches + PRs

- Linear stack: `murmur/phase-0-baseline` from `main`; every later phase branches from the previous phase's branch (`murmur/phase-1-foundations` from phase-0, `murmur/phase-2-dig` from phase-1, …). Say so in each PR.
- Each PR's **base is the previous phase branch** (phase 0's base is `main`) so the diff is reviewable. Merge order is 0 → 9; after each merge GitHub retargets the next PR to `main` if the merged branch is deleted, otherwise retarget manually.
- PR title format: `Phase N — <short title> [murmur:mixinkey/dj-set-cycle-build]`.
- Never merge, never force-push, never touch other branches (including the platform branch `murmur/w/mixinkey/github/291210863/dj-set-cycle-build`).
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; PR bodies end with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- Use `gh pr create` (no auth changes). After creating, check mergeability (`gh pr view --json mergeable`).
- PR body sections: **Problem**, What changed, Why, How it was tested, Screenshots/videos (uploaded embeds + links), Migrations, Env vars, Known limits.
- Link files at the exact pushed commit (`https://github.com/Kdog128/MixInKey/blob/<sha>/path`). Refer to PRs as `Kdog128/MixInKey#N` or full URLs, never bare `#N`.

### Media policy (owner instruction, 2026-12-09 — overrides the brief's "commit screenshots/videos/audio")

- **Never commit media** (PNG/JPG/GIF/WEBM/MP4/MP3/WAV…) on any phase branch. The owner said: "If you've already committed media on murmur/phase-0-baseline, delete it in a new commit before you open the PR." The run's media was deleted in commit `efe9b38`; the pre-existing `screenshots/` folder from `main` stays untouched.
- Screenshots still go to `qa/screenshots/<phase-dir>/<NN>-<desc>.png` and videos to `qa/videos/<phase-dir>/…webm` **locally** — both paths are gitignored. Share them with `murmur upload --pr-embed <file>` (or MCP `upload` with `pr_embed: true`) after inspecting each file; embed key images in the PR body and list the rest as links. The phase report `qa/reports/phase-N.md` (committed) carries the one-line caption plus the uploaded URL for every capture.
- All evidence is mock/test data (non-production) — no capture approval needed. Inspect every image and watch/inspect every video (ffmpeg frame extraction is fine) before uploading.
- Mock preview audio is **synthesized at runtime** (deterministic Node synthesis served by a mock-only route, or a gitignored generation step that `dev:mock` / `start:mock` / test scripts run automatically) — no audio files in git. The generator script itself is code and stays committed.
- Before opening any PR run: `git diff --name-only <base>...HEAD | grep -iE '\.(png|jpe?g|gif|webp|webm|mp4|mp3|wav|ogg|m4a)$'` — it must print nothing (deletions of this run's earlier media are fine).

### Screenshot policy (owner instruction, 2026-12-09 00:13Z — supersedes the brief's per-phase screenshot lists)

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

### Owner instructions of 2026-12-09 01:28Z (Perform tab + who owns what)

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

### Ownership boundary: recommendation engine (owner instruction, 2026-12-09 00:26Z)

Owner, verbatim: "A separate agent is building the recommendation engine in lib/recs/ on murmur/recs-* branches, and it owns What's Next and Bridge tracks. Don't build a competing engine. In Phase 3 (Plan) and Phase 2 (bench), call its getRecommendations() interface. It will post the interface on your PR."

- **Don't build a recommendation/ranking engine** of our own, and **don't edit** `lib/recs/`, What's Next (`components/setlist-recommended-next.tsx`, `app/api/recommendations/next-track`, `lib/next-track-cache.ts`) or Bridge tracks (`app/api/recommendations/bridge`, `lib/bridge-path.ts`, the bridge section of `components/compatibility-card.tsx`). Never push to or touch `murmur/recs-*` branches. (Phase 1 may still add *tests* for `lib/bridge-path.ts` since the brief asks for them — tests only, no behaviour change; if `lib/bridge-path.ts` has moved into `lib/recs/` by then, test whatever exists without editing it.)
- **Call `getRecommendations()`** for: Phase 2 bench ranking + refill; Phase 3 "Tracks that would fit your set", gap filling (bridge candidates), and any other "what should come next" need in later phases (Perform off-plan pick, Chill rolling recs, guest-request scoring if it needs candidates). Our own code may still *filter/order* the engine's results by our domain signals (pool membership, reactions, taste profile, graveyard, popularity slider, arc fit) — that is applying preferences, not a competing engine. Pure set-ordering for the arc (Phase 3 auto-build from a fixed pool) and the multi-factor mix badges are ours.
- **Interface discovery:** the recs agent will post the interface as a comment on our PR(s). Each phase agent checks `gh pr view <N> --repo Kdog128/MixInKey --comments` on the open phase PRs (and `git ls-remote origin 'refs/heads/murmur/recs-*'` + read-only `git fetch origin <branch>` to read `lib/recs/`) before building against it. Isolate every call behind one adapter module (`lib/recs-client.ts`) so swapping in the real interface is a one-file change. Until the interface is posted, the adapter has a clearly-labelled stub implementation (documented in the coverage file as "waiting on recs engine interface") — the stub may reuse the existing cache-based helpers read-only but must not grow into a second engine.
- **Roadmap items inside another agent's territory** (recs, phases 10–18, Compatibility dashboard) ("Add to Set" on bridge cards, popularity filter on bridges, What's Next changes, personalized bridge seeds, Last.fm similar-track discovery for recs) — record them in `qa/ROADMAP_COVERAGE.md` as owned by the recs agent / coordinated, and only touch them through `getRecommendations()` or after the interface lands. Ask on the PR thread if a boundary is unclear; don't block on it.
- **Branch dependency:** if our code needs the engine's code to compile, don't merge their branch into ours; depend only on the posted interface (types) via the adapter, and note the merge-order dependency in the PR.

### Mock mode (designed in Phase 0, extended by every later phase)

- `MOCK_APIS=1` turns on mock mode. It must **never** touch the production Supabase project: in mock mode the server uses an in-memory DB, regardless of Supabase env vars.
- External HTTP: a server-side fetch interceptor installed from `instrumentation.ts` (`register()`) when `MOCK_APIS=1`. It matches known provider hosts (Spotify accounts/api, ReccoBeats, GetSongBPM, SoundNet/RapidAPI, MusicBrainz, Last.fm, Deezer, iTunes, and later Perplexity) and returns fixture responses **shaped exactly like the real APIs**, so the real parsing code runs. Unknown external hosts in mock mode fail loudly (logged) rather than hitting the network.
- Fixtures live in `lib/mock/` (typed, deterministic). A shared fixture catalog of realistic house / UK garage / Afro house tracks (real-sounding metadata, plausible BPM/key) is the single source for every provider fixture so the providers agree (and deliberately disagree on a few tracks, to exercise confidence scoring later).
- Artwork in mock mode: locally generated SVG covers (no network; SVG generated at runtime or by a gitignored step is preferred over committing many files). Audio previews: 3–4 synthesized, royalty-free clips produced at runtime (see Media policy) — never committed.
- Forced failure: `MOCK_FAIL=<provider>[,<provider>…]` (e.g. `MOCK_FAIL=reccobeats,deezer` or `MOCK_FAIL=all`) makes the interceptor return realistic failures (5xx/429/timeouts) for those providers. Phase 8 uses this to prove graceful degradation.
- Optional `MOCK_DB_FILE=<path>` persists the in-memory DB as JSON between restarts (gitignored default `.mock-db.json`).
- The in-memory DB implements the supabase-js query-builder subset the codebase uses (`from/select/insert/update/upsert/delete/eq/neq/in/is/not/or/ilike/order/limit/range/match/contains/gte/lte/gt/lt/filter/single/maybeSingle`, embedded `child(count)` selects). Unit-test it. Extend it (with tests) when new code needs more.

### Database

- Migrations: `supabase/migrations/<YYYYMMDDHHMMSS>_<name>.sql`, additive only (new tables/columns/indexes/functions/policies). Never alter or drop existing columns. Never touch `sf7x7_*` tables. Never apply to production.
- Existing tables use `client_id text`. New tables use `client_id text not null` for consistency, with an index on it.
- RLS: `enable row level security` on every new table. Anon/authenticated policies scope rows to the caller's client id passed as a PostgREST request header: `client_id = coalesce((current_setting('request.headers', true)::json ->> 'x-client-id'), '')`. Share-token read-only access goes through `security definer` SQL functions (or a select-only policy keyed on an `x-share-token` header) — never a write path. The server routes use the service key (bypasses RLS) **and** always filter by `client_id` themselves; RLS is defense in depth for anon-key access. Document this in the migration header.
- Test migrations against a local Postgres in the VM: `qa/db/` holds `baseline-inferred.sql` (existing tables reconstructed from the code comments — not a migration), a small Supabase-like bootstrap (roles `anon`/`authenticated`/`service_role`, `auth.uid()` stub), and `qa/db/test-migrations.sh` that applies baseline + all migrations in order and runs SQL assertions for RLS isolation and share-token read-only behaviour. Every phase that adds a migration extends the assertions.

### Code conventions

- Read the surrounding code first and follow it: dark zinc cards (`lib/ui-surfaces.ts`: `COHESIVE_CARD_CLASS`, `cohesiveCardStyle()`, `PAGE_CONTENT_CLASS`, `PAGE_SECTION_CARD_CLASS`), `PageHeader` with `GradientFlowIcon`, purple→blue gradient (`gradient-flow-text`), artwork mosaic background (`ArtworkMosaicWall`), lucide icons, shadcn/base-ui primitives in `components/ui/`. New pages should look like they were always part of the app.
- Client calls that carry visitor scope use `visitorFetch` (`lib/visitor-id.ts`).
- New API routes validate input with **Zod** (add `zod` in Phase 1) and return `{ error }` JSON with proper status codes.
- Pure logic goes in `lib/` with unit tests (Vitest from Phase 1). UI in `components/`, routes in `app/`.
- No new dependencies for what the platform/CSS already does. Justify each new dependency in the PR.
- Keep files reasonably small; no dead code; no `!important`.
- Every new public module in `lib/` gets a top-of-file doc comment (what it does, who uses it, key exports). Update it when the API changes.

### QA artefacts

- `qa/LOG.md`: append timestamped entries (`- 2026-12-08T23:59Z [phase-N] …`, UTC, use `date -u +%Y-%m-%dT%H:%MZ`) at every step start/finish, blocker, plan change, judgment call.
- `qa/ROADMAP_COVERAGE.md`: one row per roadmap item (columns: Item | Source | Phase | PR | Status (shipped/partial/blocked/planned) | Notes). Update at the end of every phase.
- `qa/IDEAS.md`: out-of-scope ideas.
- Screenshots: `qa/screenshots/<phase-dir>/<NN>-<desc>.png` (gitignored, uploaded — see Media policy) where phase-dir is `phase-0`, `phase-1`, …; desktop 1440×900, mobile 390×844; before/after pairs for changes to existing screens. Each phase report (`qa/reports/phase-N.md`) lists every screenshot with a one-line caption and its uploaded link.
- `qa/capture.mjs`: reusable Playwright walker of the full cycle in mock mode (grows each phase — steps that don't exist yet are skipped with a log line). Run it at the end of every phase for health + console errors (screenshots stay local; only Phase 9 shares the full matrix — see Screenshot policy); save console output to `qa/console/<phase-dir>.log`; fix every console error you see (or log why it can't be fixed). A companion `qa/pairs.mjs` (or a mode of capture.mjs) produces the per-phase before/after pairs.
- Playwright: from Phase 0, `playwright` is a devDependency of the repo (the requester asked for committed QA tooling). Chromium is installed with `npx playwright install --with-deps chromium`.

### Honesty

Never claim something is verified unless you ran it. Half-done work is marked partial with what's missing, in the coverage file, the phase report and the PR.

### Crash durability (added after a session crash on 2026-12-08)

- The orchestrating session can die at any time, killing every running agent. Uncommitted files survive on disk, but in-flight reasoning does not.
- **Commit and push after every meaningful step** (a module + its tests, a page, a batch of screenshots). WIP commits on the phase branch are fine — never force-push or rewrite history.
- Append a `qa/LOG.md` entry with each push saying what is done and what's next, so a restarted agent can resume.
- When you start, check `git log`, `git status` and `qa/LOG.md` for work a previous (crashed) agent left behind, and continue from it rather than redoing it.

### Shared files with the other tracks

- `CHANGELOG.md`: all three tracks add user-facing entries under `### Unreleased`, one `#### Phase N — …` heading per phase (newest first). Merge conflicts there are expected; resolve by keeping every track's entries.
- `qa/LOG.md`: shared, append-only; prefix entries with your phase tag (`[phase-N]`).
- `README.md`: Phase 9 owns the overhaul; until then add only short notes.
- Mock mode: the recs engine has its own fixture catalog (`lib/recs/mock/`), separate from `lib/mock/catalog.ts`. In mock mode What's Next therefore suggests recs-catalog tracks (e.g. "DON'T BELIEVE IT") for seeds from the shared catalog. That's a fidelity gap in recs-owned code; raised with the recs agent on Kdog128/MixInKey#2, not changed by this track.


---

## The original brief (verbatim; owner overrides are marked inline with "Owner override")


You're working on **Kdog128/MixInKey**, a harmonic mix-planning web app for DJs, live at mixinkey.vercel.app. It runs on Next.js 16 (App Router, TypeScript, Tailwind 4, shadcn), Supabase and Vercel. Read `README.md`, `app/`, `lib/` and `components/` before you change anything.

What it does today:
- **Compatibility:** scores 2 tracks on Camelot key and BPM, with a Camelot wheel visual.
- **Bridge tracks:** when 2 keys don't mix, suggests 1–2 tracks to mix between them. Includes dice re-roll and per-card lock, cached in `bridge_cache`.
- **Set Planner:** drag-and-drop setlist with mix badges and an Energy Arc chart.
- **What's Next:** recommends the next track for a set.
- **Favorites, Recommendations and History pages.**
- **BPM/key pipeline:** ReccoBeats → GetSongBPM → SoundNet → MusicBrainz, then Last.fm for genres and Deezer for 30-second previews, with Essentia.js (WASM, Web Worker) as a fallback that analyses the preview audio. Hits and misses are cached in `tracks_cache`.
- **Per-visitor data:** history, setlists and favorites are scoped by an anonymous `client_id` (`lib/visitor-id.ts`). There are no accounts.

**The goal of this run:** turn MixInKey into a complete, end-to-end DJ tool that covers the whole life of a set:

> **Dig → Plan → Prep → Play → Review**
> Brief a gig and get a researched track pool → shape it into a set → get it ready for the decks → perform it with a live visualizer → review what actually happened, which feeds back into the next dig.

This means rebuilding **Krate** inside MixInKey (it's a separate app I built in Perplexity Computer; see below), adding a **Perform mode with a live visualizer**, and building **every item on the backlog** listed below.

This is a deliberately long, deep task. Work through every phase in order without stopping to ask me questions. If something blocks you, log it, pick the most reasonable path, and keep going. I care more about depth, screenshots and honest notes than about speed.

---

### Krate: what it is and how to use the reference

Krate is my gig-research app, live at krate.pplx.app. A **compiled build** of it is attached (or at `reference/krate/`). It's only the built frontend: `index.html`, one minified JS bundle and one CSS file. **There's no server code in it.** The research engine and the `/api/*` routes aren't included. Use the bundle to study the UI flow, copy and states: unminify it, grep the strings, and serve it statically to take screenshots if that helps. Then **rebuild the features natively in MixInKey's codebase**, using its design system, components and data pipeline. Don't paste in minified code, and don't add Vite or a second app.

(Orchestrator note: the bundle is extracted at `/home/murmur/krate-ref/` — `index.html`, `assets/index-3YwK-Cje.js`, `assets/index-B5vm3bmN.css`. It is NOT committed to the repo.)

What Krate does (this list comes from the bundle, so treat it as the spec):

- **Gig brief.** The user describes a gig in plain English ("Describe the night": room, crowd, vibe, tracks they already want). Optional: a gig name, genre/style chips, and examples (Halloween, Fourth of July, rooftop/day party).
- **Live research.** "Three parallel web searches, then every candidate is checked against Beatport and friends for BPM and key." It takes about 1–3 minutes. Tracks **stream in as they're verified**, and a research log shows progress. Each track has its **BPM/key confidence and sources**. The research keeps running on the server if the tab drops ("Your gig is safe; research keeps running on the server"). It uses a Perplexity API key on the server.
- **Pool of 50.** "Krate digs the 50." The pool always stays at 50. Sort options: current order, by BPM (low to high), by energy (warm-up to peak), around the Camelot wheel. There's a 30-second preview per track and optional transition badges.
- **Bench and reactions.** A bench holds replacement candidates ranked by your reactions. Reactions on a track:
  - 🔥 Keep + find more like this
  - 🧊 Remove + find less like this
  - Skip: remove, no effect on curation
  - Keep, no effect on curation

  Removed tracks are replaced from the bench, which refills automatically. Some picks are **wildcards**, labelled "Deliberately outside your usual taste, still fits the brief."
- **Taste profile.** A 10-question gut-check quiz: How do you build a night (slow burn / long arc vs bangers from minute one)? Peak-time weapon of choice? Throwback era? Vocals? Hip-hop/R&B edits? Pop remixes and Top 40 bootlegs? Latin, reggaeton and Afro house? Disco, funk and nu-disco? Bass music moments? Crowd-pleasers vs underground? It can be retaken any time. A "What Krate knows about you" page shows what it learned from your reactions, with a reset button.
- **Exports.** CSV with all fields, a buy list (Beatport links), and **Rekordbox XML** with settings for library path and filename pattern.
- **Gig list.** All past gigs and their pools.
- **Share.** Read-only share links for a pool.
- **Backup and restore.** Restore from a file, with a rotatable backup token. *(Krate also had a PIN lock. MixInKey is a public, visitor-scoped app, so **don't** build the PIN. Use the existing `client_id` scoping and read-only share tokens instead.)*

**The big upgrade over Krate:** every track Krate finds has to go through **MixInKey's own BPM/key pipeline** (providers → cache → Essentia), so pool tracks get cross-checked numbers, previews, artwork and Camelot data. That lets them flow straight into Compatibility, Bridge tracks and the Set Planner.

---

### Who it's for

I DJ house, UK garage and Afro house as DJ KYN in San Francisco. My workflow is: **Spotify (discover) → Soundiiz → Beatport (buy) → Rekordbox (analyze/practice) → USB → Club**. At home I use a **Pioneer DDJ-400** with Rekordbox, and at the club an **XDJ-XZ** (USB, or a laptop if needed). I also get tracks from SoundCloud, Hypeddit and local files. Every feature should fit that workflow. Exports should work in Rekordbox and on a USB stick going into an XDJ-XZ.

**Dead ends, don't revisit:** AudD, Tunebat (Cloudflare blocks it), AcousticBrainz (shut down), Spotify `/audio-features` and `/recommendations` (deprecated for third-party apps).

---

### The full roadmap (all of this ships in this run)

This list comes from my Notion workspace: the Product Spec, Ideas Backlog, Build Log next steps, Bug Log and project context notes. **Build every item.** Where an item depends on something outside your control (real OAuth credentials, a platform with no public API), build the best honest version, mark it in the coverage file, and explain the limit.

Keep a **coverage file**, `qa/ROADMAP_COVERAGE.md`: one row per item below, with columns for phase, PR, status (shipped / partial / blocked) and notes. Update it at the end of every phase. No item gets dropped silently.

### From the Product Spec (the original 5-stage vision)

- **Stage 1 — Compatibility:**
  - show energy and danceability next to BPM and key wherever the data exists
  - a **popularity slider (underground ←→ mainstream)** that filters search, recommendations, bridges and Dig research
  - recently played tracks fill in automatically when you click into search
- **Stage 2 — Set Planner:** **seed one track and the app asks vibe questions** using buttons and emoji, not a chat box, then builds a starting set from the answers. Also: Spotify history integration, typeahead search, an Energy Arc that updates live while you drag.
- **Stage 3 — Energy Arc + recommendations:**
  - 🔥/❄️ feedback buttons
  - **set fatigue detection** (an alert after about 15 minutes of nonstop bangers)
  - **BPM fatigue and key fatigue alerts** (too long at one tempo, or stuck in one area of the wheel)
  - **time awareness** (a peak-hour countdown based on the gig's start and end time)
  - **crowd tap reactions**
- **Stage 4 — Perform mode and Chill mode:**
  - **Chill mode:** full-screen visualizer, music playing, recommendations, and QR code guest requests
  - **Perform mode:** a dual view, with the DJ's dashboard on one screen and the crowd visualizer on another
  - the **color-language arc** (blue = building, red = peak, purple = comedown)
  - a **set progress indicator**
- **Stage 5 — Post-set review:**
  - **rate the set 1–5 and add notes**
  - **track graveyard** split into "never play again" and "always play"
  - **pattern recognition** over time
  - **export to a Spotify playlist** (so it can go on through Soundiiz to Beatport)

### From the Bug Log (still open)

- **Energy Arc Y-axis range is too wide.** It shows a fixed span like 112–146 even when the tracks are 122–127; it should be about 118–136. Only fix `computeYAxisRange` in `components/energy-arc.tsx` (the `BPM_AXIS_PADDING` / `TIGHT_BPM_SPAN` constants aren't being applied). Don't touch `SVG_HEIGHT` or the layout.
- **Energy Arc clips the last track off the right edge with 6 or more tracks.** Fix this after the Y-axis fix, together with the horizontal scroll item below. An earlier attempt at the scroll broke the chart geometry and was reverted to commit `3cfa62c`, so apply it carefully on top of a clean base.

### From the Build Log ("next session" items never done)

- **"Add to Set" button on bridge track cards**
- **Collapsible section headers** on the Compatibility results (all open by default; click to collapse)
- Raise the analysis timeout from 8s to about 12s and show a **"still analyzing…"** message, so slow first lookups don't vanish
- Spotify search **debounce of ~800 ms plus an in-memory search cache**, to stop 429 errors
- **Wire up the `comparisons` table** in the UI (recently compared tracks), or confirm the History page already covers it
- **Evaluate Turbopack vs Webpack**: there have been recurring corrupted-cache panics. Recommend one with evidence, and only switch if it's clearly better.
- **Rekordbox XML import** (bring an existing Rekordbox playlist into a gig or set) as well as export
- **Supabase Auth** (it was deferred while I was the only user): optional accounts so data syncs across devices, with a one-time claim of the existing `client_id` data. Guest mode keeps working.

### From the Ideas Backlog

- **Design:** glowing Camelot wheel; album artwork as a blurred background on cards; a rich dark texture instead of flat black; **BPM tap tempo**.
- **Set Planner rows:** album artwork across the full row at 15–20% opacity, with a dark overlay behind the text.
- **Mix badges:** replace the current BPM-only logic with multi-factor labels:

  | Condition | Badge |
  | --- | --- |
  | BPM change < 3, key compatible | Smooth Mix |
  | BPM change < 3, key adjacent | Subtle Shift |
  | BPM up 3–6, key compatible | Building Energy |
  | BPM up 3–6, key adjacent | Energy Push |
  | BPM down meaningfully | Wind Down |
  | BPM change 6+ either way | Hard Transition |
  | Large BPM drop only | Energy Drop |

- **Energy Arc:**
  - maximize into a full-screen pop-up
  - horizontal scroll at a fixed 160 px per track (fix the Y axis first)
  - a node ring colored by the compatibility of the next transition
  - auto-scroll to a newly added track
  - the connecting line colored cool-to-warm as energy builds
  - a visible cue for the drag-to-adjust handle
  - a mini Camelot wheel pop-up on node hover
- **Recommendations:** "Tracks that would fit your set," based on the last track in the set, with the mix badge pre-calculated, sorted Perfect Match first, one click to add, and BPM direction shown (building or winding down). Use Last.fm `artist.getSimilar` / `track.getSimilar` / `artist.getTopTracks` for discovery. (Spotify `/recommendations` and `/audio-features` are deprecated for third-party apps, so don't depend on them.)
- **Placeholder pool:** a mix of real cached tracks from `tracks_cache` and the hard-coded pool, which stays as the seed and fallback.
- **Stage 2–6 ideas:**
  - recently played tracks auto-filled into search (needs Spotify OAuth; best effort)
  - collaborative playlist for parties
  - guest requests via QR code
  - track graveyard visualization
  - mobile crowd-facing display
  - waveform preview on hover
  - set sharing with other DJs (a 1001Tracklists-style tracklist page)
  - Rekordbox export
  - local file scanner (tracks I already own)
  - key/BPM detection from an uploaded audio file
  - Beatport wishlist / buy list
  - Festival Match (my taste vs a festival lineup)
- **Future vision:** Perform mode with a live visualizer, and post-set review with pattern recognition.
- **Personalized bridges:** when Spotify OAuth exists, seed bridge suggestions with the user's recent or top tracks.
- **Last.fm, more uses:** `user.getTopArtists` for personalization.
- **Genres for modern artists:** when Spotify OAuth is connected, also pull genres from `/me/top/artists`.
- **Comparison history** and **recently compared tracks**.
- **More sources:** SoundCloud and Hypeddit links on tracks where they can be found (link out only; no downloading).

Soundiiz and Beatport don't offer public write APIs. Build buy lists with Beatport search links and exports that those tools can import. Don't scrape anything behind a login.

---

### Ground rules

1. **Branches and PRs.** One branch and one PR per phase, branched from `main`, named like `murmur/phase-2-dig`. If a later phase needs an earlier one, branch from the earlier phase's branch and say so in the PR. Don't merge anything, don't force-push, and don't touch other branches.
2. **Database.** Every schema change is a SQL file in `supabase/migrations/` that **only adds** new tables, columns and indexes, with **RLS on and policies scoped to `client_id`** (or to share tokens for read-only views). Never drop or alter existing columns. Never touch tables starting with `sf7x7_`, because that's a different app in the same project. **Don't apply migrations to the production Supabase project.** Test them against a local Postgres or Supabase instance in your VM, or a Supabase branch if one is available. I'll apply them after review.
3. **Secrets.** Never commit keys or `.env` files, and never print secret values in logs or PRs. Read keys from env: Spotify, Supabase, RapidAPI/SoundNet, GetSongBPM, Last.fm, and a new `PERPLEXITY_API_KEY`.
4. **Mock mode is required.** You probably won't have all the API keys. Build `MOCK_APIS=1`, which serves realistic fixtures for every external provider (Perplexity research, ReccoBeats, SoundNet, GetSongBPM, MusicBrainz, Last.fm, Deezer, Spotify), including a canned 50-track research run that streams in over about 20 seconds. **The whole Dig → Review cycle must work end to end in mock mode**, so every screenshot can be taken without keys. Commit 3–4 short royalty-free or generated audio clips for previews and visualizer testing, never copyrighted audio. *(Owner override 2026-12-09: don't commit the audio files — synthesize them at runtime; see CONVENTIONS.md "Media policy".)*
5. **Cost guardrails.** This is a public site running on my keys. The Perplexity research route needs a per-visitor daily cap, a global daily cap (configurable through env), result caching per normalized brief, and a clear "research is paused" state when a cap is hit.
6. **Audio.** Use only 30-second previews from the existing providers, plus audio the user provides themselves (microphone/line-in, or local files they pick). Never download or store full tracks on the server. Local files stay in the browser.
7. **Keep what works.** Compatibility, Bridge tracks, What's Next, Set Planner, Favorites and History must keep working, and existing saved setlists and favorites must still load. Keep the current visual language: dark zinc cards, the purple-to-blue animated gradient, and the artwork mosaic background. New pages should look like they were always part of the app.
8. **You can run things.** My old Cursor rules said "no Playwright, no dev server." They don't apply here. In your VM, run the dev server, run Playwright, and take as many screenshots as you need.
9. **Stay in scope.** Build what's listed. Put any other ideas in `qa/IDEAS.md`.

---

### Screenshots: how to take them

> **Owner override (2026-12-09, 00:13Z) — screenshot scope:** "Screenshots from here on: only show what you changed in that phase. For every change, give a before/after pair of the same scene, same camera and same time of day, labeled with what changed. Skip the full screenshot matrix until the final QA phase." Refined at 00:15Z: "Only show what you changed in that phase. For each change, give one before/after pair of the same scene, same camera and same time of day, labeled with what changed. Don't post a screenshot that looks the same as one already posted. If a change has no visible difference (like a perf fix), skip the screenshot and show before/after numbers instead. Skip the full screenshot matrix until the final QA phase." This supersedes the per-phase screenshot lists below (Phase 0 item 3's full matrix, Phase 2/3/5 matrices); the full matrix happens only in Phase 9. See CONVENTIONS.md "Screenshot policy".
>
> **Owner override (2026-12-09):** no media is committed to the repo — see CONVENTIONS.md "Media policy". Screenshots/videos are still captured to `qa/screenshots/…` / `qa/videos/…` locally (gitignored), shared via Murmur PR uploads, and captioned in each phase report. Mock audio is synthesized at runtime instead of committed.

- Use Playwright with headless Chromium, at 1440×900 desktop and 390×844 mobile.
- Save to `qa/screenshots/<phase>/<NN>-<short-description>.png`, and give each one a one-line caption in that phase's report.
- Use **before/after pairs** for every change to an existing screen.
- For the visualizer, also record a **short video** of 10–20 seconds (Playwright video or canvas capture) for each visual preset, and commit them as `.webm` files.
- Write a reusable script, `qa/capture.mjs`, that walks the full cycle in mock mode (brief → pool → reactions → set → exports → perform → review) and screenshots each step. Run it at the end of every phase.
- Save the browser console output for every run, and fix every error you see.
- Embed the key screenshots in each PR description.

---

### Phase 0 — Baseline audit and Krate teardown (QA tooling only)

1. Install, build and run the app, plus `npm run lint` and `npm run build`. Record any failures.
2. Add `MOCK_APIS=1` with fixtures for the **existing** providers only, so the current app runs with no keys.
3. Screenshot every page and state as it is today (empty, one track, results, error states, mobile).
4. **Krate teardown:** unminify the bundle and serve it statically. Screenshot every Krate screen you can reach (some will be empty without the server). Write `qa/KRATE_SPEC.md`: every screen, state, piece of copy, API route the client calls and data shape you can infer, and how each one maps onto MixInKey.
5. Write `qa/BASELINE.md`: what works, what's broken, every console error, and your top 10 issues ranked by severity.

PR: `murmur/phase-0-baseline`

### Phase 1 — Foundations

1. **Information architecture.** Restructure navigation around the cycle: **Dig, Plan, Prep, Play, Review**, with Compatibility, Favorites and History still reachable. Update the sidebar and mobile nav. Add a small "cycle" indicator so a gig moves visibly through the 5 stages.
2. **Gig as the core object.** A gig has a name, brief, date, venue/vibe notes, status (digging → planned → prepped → played → reviewed), its pool, its set(s), its perform log and its review. Write the migrations for `gigs`, `gig_pool_tracks`, `gig_bench_tracks`, `track_reactions`, `taste_profiles`, `research_runs` (status, log lines, counts), `perform_sessions`, `perform_events`, `guest_requests` and `share_tokens`. All of them get RLS by `client_id`.
3. **Shared track model.** Write one TypeScript type and normalizer used everywhere: title, artist, BPM, key, Camelot, energy, genres, artwork, preview URL, sources, confidence and provider. Migrate the existing code onto it without changing behavior.
4. **Test setup.** Add Vitest (or the Node test runner) for `lib/`, and Playwright for end-to-end tests, with `npm test` and `npm run test:e2e` both running in mock mode. Add tests for `lib/camelot.ts`, `lib/compatibility-score.ts` and `lib/bridge-path.ts` first.

PR: `murmur/phase-1-foundations`

### Phase 2 — Dig (Krate, rebuilt inside MixInKey)

> **Owner override (2026-12-09 00:26Z):** "A separate agent is building the recommendation engine in lib/recs/ on murmur/recs-* branches, and it owns What's Next and Bridge tracks. Don't build a competing engine. In Phase 3 (Plan) and Phase 2 (bench), call its getRecommendations() interface. It will post the interface on your PR." See CONVENTIONS.md "Ownership boundary".

1. **Brief screen** with plain-English input, an optional gig name, genre/style chips, example briefs, and "tracks I already want" (using the existing track search).
2. **Research engine.** Run 3 parallel Perplexity searches from different angles (for example, Beatport edits of mainstream tracks, underground picks that fit, and era/throwback picks shaped by the taste profile). Extract candidates as structured output and dedupe them.
   - Run **every candidate through MixInKey's BPM/key pipeline**. Store both Krate-style web sources and provider data. Mark agreement or disagreement as a **confidence score**, and show the sources.
   - It has to be **durable**: a run keeps going and saves progress if the tab closes, and reopening the gig picks up where it left off. Choose Vercel Workflow, or a job table plus a worker route with polling or streaming, and justify the choice in the PR. Tracks appear live as each one is verified, with a research log panel.
   - Handle failures: a provider times out, the cap is hit, there's no key, or nothing gets verified ("Nothing verified. Check the research log, then re-dig.").
3. **Pool of 50** with all 4 sorts, previews, transition badges (using the new multi-factor logic from Phase 3), wildcards with their label, and artwork. On mobile it stays usable with one thumb.
4. **Bench and reactions** with all 4 reactions exactly as specified. 🔥 and 🧊 change future research and bench ranking. The bench refills automatically, and the pool stays at 50. Every reaction gets a toast in Krate's voice ("Fire. Finding more like this for the bench." / "Iced. Replaced and steering away from that lane.").
5. **Taste profile**: the 10-question quiz, retakeable, plus a "What MixInKey knows about you" page showing quiz answers and learned signals, with a reset button. The profile shapes research prompts and ranking.
6. **Gig list**: all gigs with status, date, pool size and a cycle indicator.
7. **Second way in: seed one track.** Instead of writing a brief, the user picks one track and answers 4–6 **vibe questions using buttons and emoji** (no chat box): room size, time slot, crowd, energy target, vocals, and so on. That becomes a brief and starts the same research flow.
8. **Popularity slider (underground ←→ mainstream)** on the brief screen. It shapes the research prompts and pool ranking, and is also available in search, recommendations and bridges.
9. Show **energy and danceability** on track cards wherever a provider returns them.

Screenshots: every step of a brief → streaming research → finished pool → reactions → bench refill, plus the taste quiz and profile page, desktop and mobile.

PR: `murmur/phase-2-dig`

### Phase 3 — Plan

> **Owner override (2026-12-09 00:26Z):** recommendations, gap-filling candidates and bridge suggestions come from the separate recs agent's `getRecommendations()` (`lib/recs/`); it owns What's Next and Bridge tracks. See CONVENTIONS.md "Ownership boundary".

1. **Pool → set handoff.** "Build a set from this pool": choose a set length (in minutes or number of tracks) and an arc shape (Slow burn / long arc, Bangers from minute one, Peak in the middle, Around the Camelot wheel, Custom). Auto-order the tracks to fit the arc while maximizing harmonic compatibility. Write it as a scored search (greedy plus local improvement is fine), document it, and unit-test it. The result opens in the Set Planner, where it can still be dragged around.
2. **Gap filling.** Where a transition scores badly, offer bridge tracks from the pool and bench first, then from the existing bridge engine.
3. **Multi-factor mix badges** from the table above, replacing the old logic everywhere. Unit-test every rule.
4. **All 7 Energy Arc items**: maximize pop-up, horizontal scroll at 160 px per track with the Y-axis fix, compatibility node rings, auto-scroll, cool-to-warm line color, drag handle cue, Camelot mini-wheel on hover.
5. **Set Planner rows** with the artwork background treatment. Also ship the **glowing Camelot wheel**, the **artwork background blur on cards**, and the **rich dark texture**.
6. **"Tracks that would fit your set"** recommendations as specified, drawing on the gig's bench, the pool, the cache and Last.fm similar tracks.
7. **Hybrid placeholder pool** (cache plus seed).
8. **Energy Arc bugs first:** fix the Y-axis range (`computeYAxisRange` only), then the clipping with 6+ tracks, then horizontal scroll. Screenshot before/after with sets of 4, 8 and 20 tracks.
9. **Color-language arc**: blue = building, red = peak, purple = comedown. It's an option alongside the cool-to-warm line, and the same colors are used in Perform mode.
10. **Fatigue and pacing alerts** in the planner:
    - **set fatigue** (more than ~15 minutes of peak-energy tracks in a row)
    - **BPM fatigue** (too long within ±2 BPM)
    - **key fatigue** (too long in one area of the wheel)
    - **time awareness**: given the gig's start/end time and planned peak hour, show where the set's peak falls relative to it

    Thresholds are configurable. Each alert links to a suggested fix.
11. **Bridge cards get "Add to Set"**, and **Compatibility results get collapsible section headers**.
12. **Rekordbox XML import** brings a Rekordbox playlist into a set or a gig pool. Parse it in the browser and enrich each track through the pipeline.

Screenshots: before/after for the arc, the badges, the rows and the wheel; an auto-built set for each arc shape, with its Energy Arc.

PR: `murmur/phase-3-plan`

### Phase 4 — Prep

1. **Exports.** Rekordbox XML (validated against Rekordbox's documented XML schema, with library path and filename pattern settings like Krate had), M3U8, CSV with all fields, and a Beatport buy list as an HTML/CSV of search links. Write tests that parse each export back in.
2. **Local library match.** Using the browser File System Access API, with a file-input fallback, the user picks their music folder. Read the tags in the browser (title, artist, BPM, key if tagged) and match them to the set and pool: "You own 32 of 50; 18 to buy." The buy list only includes what's missing. Files never leave the browser.
3. **Key/BPM from an uploaded file.** The user drops in a file and Essentia analyses it in a Web Worker, with progress shown. The result can replace a low-confidence value (the user confirms).
4. **BPM tap tempo** tool, available anywhere a BPM is shown.
5. **Waveform preview on hover** for any track with a preview, generated client-side and cached.
6. **Prep checklist per gig**: all tracks owned, no missing BPM/key, no red transitions left (or each one acknowledged), export done. The gig moves to **prepped** when it's complete.

PR: `murmur/phase-4-prep`

### Phase 5 — Play: Perform mode and the live visualizer

This is the centerpiece. Make it beautiful and useful in a dark booth.

1. **Perform mode** (full screen, large type, high contrast, readable from 1 m away):
   - now playing (artwork, title, artist, BPM, Camelot) and up next with its mix badge
   - elapsed time and remaining time for the set
   - a **mix cue** showing when to start the transition, based on planned track lengths
   - big Next / Back / Swap buttons, keyboard shortcuts (space, arrows), and an **off-plan** action that searches the pool and bench for the best-compatible track for right now
   - wake lock so the screen doesn't sleep
   - everything is logged to `perform_events` with timestamps: track started, skipped, swapped, off-plan, requests accepted
2. **Live visualizer.** These are the audio sources, in priority order:
   1. **Microphone / line-in** (`getUserMedia`, with a device picker) so it reacts to the actual set coming out of the mixer or the room.
   2. **Preview playback** for testing.
   3. **No audio:** a **BPM-locked clock** driven by the current track's BPM, with **tap to resync the phase** so it still pulses on the beat.

   Build Web Audio analysis (FFT bands, onset/beat detection that falls back to the BPM clock) and at least **4 visual presets** in WebGL or canvas, for example:
   - a Camelot-wheel ring that glows on the current key
   - an artwork-color particle field
   - bass-driven tunnel or bars
   - a minimal strobe-safe preset

   The preset's palette and intensity follow the planned **energy curve** (cooler and calmer in warm-up, hotter at peak). Add a **photosensitivity-safe mode**: no flashing faster than 3 times per second, on by default. Target 60 fps at 1080p on a laptop GPU and degrade gracefully.
3. **Crowd-facing display.** "Open crowd screen" opens a second window or tab, synced over `BroadcastChannel` (and over Supabase Realtime for a different device, through a share token). It shows the visualizer, the current track if the DJ chooses to show it, and a QR code for requests.
4. **Guest requests via QR.** A public request page linked to the session, with no login. Guests search and request a track, with rate limiting and a profanity filter. The DJ sees a request queue where each request is **scored for compatibility with what's playing now** and with the remaining set, and can accept (it slots into the set at the best position) or dismiss it.
5. **Collaborative party playlist.** A shareable link where friends add tracks to a gig's pool ahead of time (moderated by the DJ).
6. **Dual view.** Perform mode is the DJ's dashboard on one screen and the crowd visualizer on the other (point 3). Make the pairing clear and reliable: show a "connected" status, and reconnect automatically.
7. **Chill mode** for house parties and pre-games, where nobody is mixing:
   - full-screen visualizer
   - music playing: preview playback in mock mode, plus Spotify Web Playback SDK behind a flag if OAuth and Premium are available (best effort; document the limits)
   - rolling recommendations that stay harmonically compatible with what's playing
   - the QR request flow
8. **Live set intelligence in Perform mode:**
   - **color-language arc** with a "you are here" marker
   - **set progress indicator**
   - **peak-hour countdown**
   - live **fatigue alerts** (set, BPM, key) shown as quiet, glanceable chips, not pop-ups
9. **Crowd tap reactions.** On the crowd request page, guests can tap 🔥 / ❄️ / 🙌 during the current track. The DJ sees a live reaction meter, reactions are saved in `perform_events`, and they feed into the review.

Video for each preset in each audio source mode (mic simulated with a fake media stream in Playwright, plus preview and BPM clock). Screenshots of Perform mode at each stage of a set, the crowd screen, the request page on mobile, and the DJ's request queue.

PR: `murmur/phase-5-play`

### Phase 6 — Review

1. **Post-set review page**, generated from the perform log:
   - planned vs played, as side-by-side timelines
   - every transition with its badge, including which ones were off-plan
   - the key journey around the Camelot wheel (animated)
   - the BPM/energy curve, planned vs actual
   - requests taken
   - set length
2. **Pattern recognition across all of the DJ's sets:**
   - favorite keys and key moves
   - typical BPM ramp
   - most-played tracks and artists
   - tracks always iced or never played
   - how often they go off-plan, and when
   - in plain-English insight cards, like "You leave the plan most in the last 20 minutes."

   Insights feed back into the **taste profile** and future research, which closes the loop.
3. **Track graveyard visualization**: tracks that got iced, skipped or never played, shown as a graveyard or archive you can bring tracks back from.
4. **Shareable tracklist page** (read-only, token-based, 1001Tracklists-style): artwork, timestamps, BPM/key, and an embedded SoundCloud/Mixcloud link if the DJ adds one.
5. **Backup and restore** for all of a visitor's data (JSON export/import, plus a rotatable backup token), like Krate's.
6. **Rate the set 1–5 and add notes** on the review page. Ratings feed into pattern recognition (for example, "your 5-star sets peak later").
7. **Graveyard split** into "never play again" and "always play" lists, editable from the review and from any track card. Both lists affect future research, bench ranking and recommendations.
8. **Crowd reactions in the review**: per-track reaction counts from the crowd tap feature, and which transitions got the biggest response.

PR: `murmur/phase-6-review`

### Phase 7 — Integrations and stretch items (best effort, honest notes)

1. **Spotify OAuth** (PKCE) with the scopes `user-read-recently-played`, `user-top-read` and `playlist-modify-public`. It powers:
   - recently played tracks filling in search automatically
   - personalized bridge seeds
   - genres from `/me/top/artists`
   - **export a set or pool to a Spotify playlist** (the Spotify → Soundiiz → Beatport step of my workflow)

   Recently played used to return 401; fix it properly. If it can't be tested without real credentials, build it behind a flag, test it with mocks, and document the setup steps for me.
2. **Optional accounts (Supabase Auth)** with a one-time claim of the existing `client_id` data onto the account. Guest mode keeps working. Treat the claim as permanent and risky: make it idempotent, prevent two claims racing, and test it.
3. **SoundCloud and Hypeddit links** on track cards where they can be found through research (link out only).
4. **Last.fm `user.getTopArtists`** as an optional personalization source (the user enters their Last.fm username).
5. **Festival Match**: paste a lineup (or a festival page URL, researched through Perplexity), and score each artist against the taste profile and set history. Output: must-see, maybe, skip, with reasons.
6. **Beatport wishlist**: there's no public write API, so build "export to Beatport-compatible list" plus search links, and explain the limit in the UI.

PR: `murmur/phase-7-integrations`

### Phase 8 — Hardening

1. **Security pass:** RLS on every new table, tested (one visitor can't read another's data, and share tokens are read-only); rate limits on every route that costs money; input validation with Zod on every API route; no secrets in client bundles (check the build output).
2. **Performance:** Lighthouse on every page (desktop and mobile) before and after, with a table in the PR. Fix the worst offenders. The artwork mosaic has to stay cheap (it already pauses when the tab is hidden; keep that).
3. **Accessibility:** keyboard navigation through the whole cycle, focus states, color contrast, `prefers-reduced-motion` (which turns the visualizer down), and screen reader labels on custom controls.
4. **Error and empty states** everywhere. Every external provider failing must degrade gracefully. Prove it by running the cycle with each mock provider forced to fail.
5. Bring test coverage of `lib/` above 70%, and make the e2e tests cover the full cycle in mock mode.
6. **Pipeline reliability:**
   - analysis timeout raised from 8s to ~12s, with a "still analyzing…" state
   - Spotify search debounce of ~800 ms plus an in-memory cache
   - backoff on 429s for every provider
   - remove dead code for the dead-end providers (AcousticBrainz, AudD) if any is still there
7. **Turbopack vs Webpack**: reproduce or rule out the corrupted-cache panics, then recommend one with evidence. Only switch if it's clearly better.
8. **Secrets:** list every env var that was ever exposed or flagged (the RapidAPI key, the Supabase secret key, and `SPOTIFY_CLIENT_SECRET`, which was flagged as readable in Vercel) and write a **key rotation checklist** for me. Don't rotate anything yourself.

PR: `murmur/phase-8-hardening`

### Phase 9 — Final QA and report

1. On a local branch that merges every phase branch (don't push it), run the full `qa/capture.mjs` cycle, plus lint, build and all tests.
2. Write `qa/COMPARE.md`: baseline vs final screenshots side by side for every original page.
3. Record one **3–5 minute walkthrough video** of the whole cycle in mock mode: brief → research streaming in → reactions → auto-built set → exports → Perform mode with the visualizer and a guest request → review page with insights. Commit it as `qa/walkthrough.webm`.
4. Write `qa/FINAL_REPORT.md`:
   - each phase in 2–3 lines, with its PR link
   - what you verified and how
   - what you **could not** verify: anything that needs real API keys, real Spotify OAuth, a real Rekordbox import, real mic input in a club, or a real GPU
   - the migrations I need to apply, in order
   - the env vars I need to set, and the key rotation checklist
   - the final state of `qa/ROADMAP_COVERAGE.md`: every roadmap item, with which PR shipped it, or why it's partial or blocked
   - the PR merge order and any conflicts between PRs
   - remaining bugs, ranked
   - your top 5 ideas from `qa/IDEAS.md`
5. Update `README.md` for the new cycle (features, architecture, mock mode, and how to run the tests).

PR: `murmur/phase-9-final-qa`

---

### Reporting

- Keep a running log in `qa/LOG.md`. Add a timestamped entry every time you start or finish a step, hit a blocker, change plan, or make a judgment call. I'll read this afterwards to see how you worked.
- Each PR description should cover what changed, why, how it was tested, screenshots or videos, migrations, env vars, and known limits.
- Be honest. Don't say anything is verified unless you ran it. If something is half done, say so.

### Done means

- 10 PRs open (phases 0–9), each passing lint, build and tests in mock mode
- The full Dig → Plan → Prep → Play → Review cycle works end to end in mock mode
- Screenshots for every phase, visualizer videos, and the walkthrough video
- `qa/LOG.md`, `qa/BASELINE.md`, `qa/KRATE_SPEC.md`, `qa/ROADMAP_COVERAGE.md`, `qa/IDEAS.md`, `qa/COMPARE.md` and `qa/FINAL_REPORT.md` written
- Every roadmap item in the coverage file is marked shipped, partial (with what's missing) or blocked (with why)
- No secrets committed, no production database changes, nothing merged

