# Phase 0 report — baseline audit, mock mode and QA tooling

Branch `murmur/phase-0-baseline` (from `main`), PR Kdog128/MixInKey#2, merged by the owner on 2026-12-09 at 01:12Z (22da4f2, PR head 56fec10). This report, `qa/ROADMAP_COVERAGE.md`, the Phase 0 `qa/IDEAS.md` entries and the CHANGELOG entry were written after that merge and ship in Kdog128/MixInKey#8 from the same branch. Every number here was measured in this VM on 2026-12-09 against `main` as it was before the merge (e22ff42); how is noted beside it.

## What changed, and why

Phase 0 is QA tooling: it makes the existing app runnable and measurable with no keys, so every later phase can be built, tested and screenshotted on fixtures. It adds no user-facing features.

- **Mock mode (`MOCK_APIS=1`, `pnpm dev:mock`, `pnpm start:mock`).** Today a fresh clone, a reviewer or a key outage gets an app where search returns 500 and nothing past the empty states can be reached. Mock mode runs everything with no keys, no network and no Supabase:
  - **External APIs.** A server-side fetch interceptor (`lib/mock/fetch.ts`, installed from `instrumentation.ts`) answers 10 providers with fixtures shaped like their real APIs: Spotify accounts and Web API, iTunes, ReccoBeats, GetSongBPM, SoundNet, MusicBrainz, AcousticBrainz, Last.fm and Deezer. Because of that the app's own parsers run unchanged.
  - **Fixtures.** All of them come from one ~100-track house / UK garage / Afro house catalog (`lib/mock/catalog.ts`), with deliberate gaps and disagreements so confidence scoring has something to find later.
  - **Network isolation.** Unknown hosts are refused and logged.
  - **Database.** `createSupabaseServerClient()` returns an in-memory supabase-js–compatible client (`lib/mock/db/`), so mock mode can never touch the production project, even if Supabase env vars are set. Each new visitor gets demo favorites, two saved setlists and comparison history.
  - **Media at runtime.** Covers are SVGs generated at runtime (`/api/mock/artwork/[id]`), and the four 30-second preview clips are synthesized in memory (`lib/mock/audio.ts`, `/api/mock/audio/[clip]`). No media is committed (owner instruction).
  - **Switches:** `MOCK_FAIL`, `MOCK_SEED`, `MOCK_LATENCY`, `MOCK_LOG`, `MOCK_DB_FILE` and `MOCK_NOW` (see the env table below).
- **A mock-mode leak, found and fixed.** After every server hot reload, `next dev` restores the `fetch` it started with, which silently sent mock-mode requests to the real APIs. It was seen as Spotify's own "Missing/invalid/expired access token" 401. `globalThis.fetch` is now an accessor that wraps whatever gets assigned to it, and a test covers it.
- **One product change, which mock mode needs.** The artwork wall's `^https?://` filter (`lib/tracks-cache.ts`) also accepts same-origin paths, so locally served covers show in the mosaic. Absolute URLs behave as before.
- **Lint and tests.**
  - `pnpm lint` failed on `main` because ESLint wasn't installed. There is now an ESLint 9 flat config (`eslint.config.mjs`, `eslint-config-next`). Two React Compiler rules are warnings, not errors, because they need per-component refactors (`qa/BASELINE.md`).
  - Vitest (`pnpm test`) runs 40 new mock-mode tests: the in-memory DB, the demo seed, and the real provider clients against the fixtures.
- **QA tooling.**
  - `qa/capture.mjs` walks the cycle in mock mode, desktop and mobile, and records the browser console. Steps for pages that don't exist yet are skipped with a log line.
  - `qa/pairs.mjs` + `qa/scenes.mjs` produce labeled before/after composites with a frozen clock, a fixed seed and `client_id`, and motion off.
  - `qa/run-capture.sh` does build → start → capture → stop in one foreground command, keyless, and refuses to run if a `.env` file would leak keys in.
  - `scripts/check-mock-audio.mjs` reports what Essentia detects on the synthesized clips.
- **Docs.**
  - `qa/BASELINE.md`: what works, what's broken, console errors, measured Energy Arc bugs, top 10 issues.
  - `qa/KRATE_SPEC.md`: Krate teardown, summarized below.
  - `qa/ROADMAP_COVERAGE.md`: 111 rows, 10 shipped, 101 planned.
  - `qa/IDEAS.md`.
  - `qa/CYCLE_BRIEF.md` + `qa/CYCLE_HANDOFF.md`: the brief verbatim with owner overrides, and the working agreement for whoever picks up Phase 1.
  - A README section on mock mode.

**Also on this branch, not Phase 0 work:** Phase 11 key-shift suggestions (Kdog128/MixInKey#4, from the parallel phases 10–18 track), which the owner merged into this branch, and `main`'s What's Next fix (Kdog128/MixInKey#3, recs agent), merged in to stay current. Their files are `lib/key-shift*`, `components/key-shift.tsx`, the key-shift parts of `components/compatibility-card.tsx` and `components/setlist-track-list.tsx`, a `lib/camelot.ts` helper and `qa/HANDOFF.md`. The pairs below caption Phase 0's own changes only.

## Before/after pairs

Each pair has the same route, the same steps, a 1440×900 viewport, the browser clock frozen at 2026-12-09T21:30:00-08:00, the same `client_id`, and motion disabled. *Before* is `main` (e22ff42) with no API keys, which is today's keyless experience. *After* is this branch with `MOCK_APIS=1`. Both were produced by `qa/run-capture.sh --phase=phase-0 --pairs`.

| # | Caption | Link |
| --- | --- | --- |
| 01 | Compatibility with no keys. Before: searching "low tide" shows "No tracks found" (the search route returned 500). After: both tracks resolve, the report renders (81/100, Camelot wheel 8A → 7A, Energy Drop) and the artwork mosaic fills with generated covers. | [01-compatibility-results.png](https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/148be8d4-7ced-44d5-b590-9e07c8d4b320) |
| 02 | History. Before: "No comparisons yet". After: the visitor's five seeded comparisons from the in-memory DB, with covers, scores, Camelot keys and relative times. | [02-history-seeded.png](https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/903e0578-76d5-41bf-9cec-8790787e838f) |
| 03 | Set Planner. Before: Saved Sets says "No saved sets yet" (the setlists API answers 503). After: the seeded "UKG Peak Hour" loads (8 tracks, 48 min) and its Energy Arc draws. | [03-set-planner-saved-set.png](https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/f5b83521-8799-465d-aa35-14817fd55153) |

**Not paired:** the artwork mosaic on its own, a look-alike (its *before* repeats pair 01's empty page, and pair 01's *after* already shows the covers); Favorites and Recommendations, which show the same change, seeded in-memory data, that pairs 02 and 03 already show. Mobile isn't shown, because Phase 0 changes no layout.

## Numbers

**Checks.** `main` is `origin/main` at e22ff42, measured in a separate worktree.

| Check | `main` | This branch |
| --- | --- | --- |
| `pnpm lint` | fails: `eslint: not found` | **0 errors**, 20 warnings |
| Same code under stock `eslint-config-next` | n/a | 9 errors, 13 warnings (2 rules relaxed, see BASELINE) |
| `npx tsc --noEmit` | 11 errors | 11 errors, unchanged (Phase 1 fixes them and drops `ignoreBuildErrors`) |
| `pnpm test` | 64 passing, 7 files | **137 passing**, 11 files |
| `pnpm build` | OK | OK |
| Media files added vs `main` | — | 0 |

**Where the 137 tests come from**

| Source | Files | Tests |
| --- | --- | --- |
| Phase 0: `lib/mock/db/client.test.ts`, `lib/mock/db/seed.test.ts`, `lib/mock/providers.test.ts` | 3 | 40 (18 + 6 + 16) |
| Phase 11 (Kdog128/MixInKey#4): `lib/key-shift.test.ts` | 1 | 33 |
| `main` (Kdog128/MixInKey#3): `lib/recs/*`, `lib/lastfm.test.ts`, the next-track route | 7 | 64 |

**Keyless app, before → after.** From the pairs run and `qa/capture.mjs`.

| Measure | `main`, no keys | This branch, `MOCK_APIS=1` |
| --- | --- | --- |
| Track search ("low tide") | HTTP 500, shown as "No tracks found" | results from the Spotify fixture |
| Comparisons in History for a new visitor | 0 | 5 (seed) |
| Saved sets for a new visitor | 0 (`/api/setlists` 503) | 2 (seed) |
| Covers in the artwork mosaic | 0 | 63–64 unique |
| `qa/capture.mjs` (14 steps × desktop + mobile) | n/a | 14 ok, 0 failed, 12 skipped (cycle pages don't exist yet) |
| Browser console errors in the capture | n/a | 14, all pre-existing: 10 × Vercel analytics 404, 4 × recently-played 401. 0 page errors. |

**Mock-mode leak fix.**

| Measure | Before the fix | After |
| --- | --- | --- |
| Provider requests that reach the real network after `fetch` is reassigned (what `next dev` does on every server hot reload) | all of them (seen live as Spotify's real 401) | 0 (test "survives fetch being reassigned"; unknown hosts are refused and logged) |

**Essentia on the synthesized preview clips.** From `scripts/check-mock-audio.mjs` and a real in-browser run.

| Path | Result |
| --- | --- |
| Node, the worker's exact calls, 44.1 kHz | 4/4 BPM within ±0.2, 4/4 keys exact |
| Node, modelled 48 kHz browser resample | 4/4 BPM within ±0.2, 4/4 keys exact |
| Real in-browser fallback, headless Chromium | 122.1 A minor, 123.9 F♯ minor, 128.0 C major, 131.8 D minor → cached as 122 8A, 124 11A, 128 8B, 132 7A, all as intended. About 6.5 s per track from search to cached result. |

Clip synthesis takes about 0.6–0.8 s per clip. These are clean synthetic clips; real previews are mixed music, so accuracy on them will be lower.

## Krate teardown (`qa/KRATE_SPEC.md`)

Krate's compiled build (one minified Vite/React bundle, no server code) was pretty-printed and read in full, and its copy strings were extracted. It was served statically with Playwright answering its `/api/*` calls from inferred fixtures, so every screen could be reached. The spec marks each claim as verified from the bundle **[V]**, inferred **[I]**, or fixture content **[F]**. It covers:

- **Routes and screens.** Five hash routes: brief composer, gig list, gig page, read-only share view and taste page, plus a 404. Every screen, state, empty/error state and copy string is written out, including the 14-entry toast catalogue and the exact reaction semantics (🔥 / 👍 / 👎 / 🧊, lock, promote, "pool stays at 50").
- **API surface.** 28 endpoints, with request and response shapes, the polling mechanics (2.5 s gig, 3 s list), and the preview resolution order.
- **Data model.** Exact columns and defaults from the Drizzle SQLite schema that leaked into the bundle.
- **The rest.** The 10 taste-quiz questions verbatim, the Rekordbox export settings (library path, filename pattern tokens), and share and backup token behaviour.
- **Quirks not to copy.** Uncolored transition badges, raw `429: {…}` errors, a light-theme 404, a hard-coded DJ name, an in-memory auth token, single toasts, no provider IDs.
- **Mapping.** Every Krate feature → its MixInKey phase, route, component and table. Bench ranking, refill and "find more like this" go through the recs agent's `getRecommendations()`, not a Dig-local engine. The PIN lock isn't built; `client_id` scoping and share tokens replace it.

The 64 reference screenshots are internal build reference for Phase 2. They stay outside the repo and aren't shared as PR evidence.

## What was verified, and how

- `pnpm lint`, `npx tsc --noEmit`, `pnpm test` and `pnpm build` on this branch, and the same checks on `origin/main` in a worktree (tables above).
- `qa/run-capture.sh --phase=phase-0 --pairs`: production builds of both trees, keyless, with the head in mock mode. The capture walks every existing page on desktop and mobile. Console output is in `qa/console/phase-0.log`, `phase-0-pairs.log`, and the server and build logs `phase-0-server-{head,base}.log`.
- I opened all three composites before uploading them. Each one is labeled, shows the same scene, camera and clock on both halves, and isn't a look-alike.
- Earlier in the phase, in Chromium through the real UI in mock mode: two-track Compatibility, What's Next, Recommendations from favorites, seeded History, Favorites and setlists with the Energy Arc, the artwork mosaic, and the Deezer preview → Essentia fallback on the four preview-only catalog tracks. `MOCK_FAIL` forced failures are exercised by unit tests (`lib/mock/providers.test.ts`), and `MOCK_FAIL=spotify` drives the iTunes fallback.
- The media check `git diff --name-only --diff-filter=AM main...HEAD | grep -iE '\.(png|jpe?g|gif|webp|webm|mp4|mp3|wav|ogg|m4a)$'` prints nothing.

## Known limits

- **What's Next in mock mode uses the recs engine's own fixture catalog** (`lib/recs/mock/`), not the shared one. For seeds from the shared catalog it suggests tracks from the recs catalog (e.g. "DON'T BELIEVE IT"), which have no matching covers or previews. That code is recs-owned. The gap was raised with the recs agent on Kdog128/MixInKey#2 together with the interface request (https://github.com/Kdog128/MixInKey/pull/2#issuecomment-7536612181), and is listed in `qa/IDEAS.md`.
- **Mock fidelity choices** where the provider docs are silent: Last.fm "not found" as HTTP 200 `{error: 6}`, SoundNet unknown as 404, Deezer `isrc:` queries return nothing, AcousticBrainz is always 404. Deezer previews are WAV, relabelled `audio/mpeg`. Image URLs are same-origin. Spotify `preview_url` is null, as it is for new apps. Details are in `qa/BASELINE.md`.
- **Fixed per-provider latency**, so provider races resolve the same way every run. `MOCK_LATENCY` scales it.
- **The interceptor sits outside Next's fetch patching**, so Next's data cache never sees provider calls. Every provider call uses `cache: "no-store"` already.
- **Not verified:** anything against the live provider APIs or production Supabase (no keys in this VM, and no production capture under the owner's screenshot rule), and Essentia accuracy on real, mixed previews.
- **Not fixed here (QA-only phase):** the 11 type errors (Phase 1), the GetSongBPM key printed to logs at module load (Phase 8 security pass and rotation checklist), and the Energy Arc bugs (Phase 3).
- **Deferred to Phase 9:** the full page × state screenshot matrix, by the owner's screenshot override. `qa/capture.mjs` already captures it locally.
