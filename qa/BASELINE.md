# Baseline audit (Phase 0)

The state of MixInKey before the Dig → Plan → Prep → Play → Review build, measured on `main` (`7b8a93d`) and on `murmur/phase-0-baseline` with mock mode. Every number below was measured in this VM; how is noted beside it.

## Build, lint, types, tests

| Check | `main` | `murmur/phase-0-baseline` |
| --- | --- | --- |
| `pnpm install` | OK | OK |
| `pnpm build` | OK, but `next.config.mjs` sets `typescript.ignoreBuildErrors: true`, so type errors never fail a build | OK (same setting; Phase 1 owns it) |
| `pnpm lint` | **fails**: `eslint: not found` (no ESLint dependency or config) | **0 errors, 20 warnings** (ESLint 9 flat config, `eslint-config-next` 16.2.6) |
| Same code under stock `eslint-config-next` | n/a | 9 errors, 13 warnings (see below for what was configured) |
| `npx tsc --noEmit` | **11 errors** | **11 errors**, unchanged (Phase 1 fixes them) |
| `pnpm test` | no test runner | **73 passing** (40 mock-mode tests from Phase 0, plus 33 key-shift tests from Kdog128/MixInKey#4, which the owner merged into this branch) |
| `qa/run-capture.sh --phase=phase-0 --pairs` | n/a | exit 0: 14 steps ok, 0 failed, 12 skipped (cycle pages don't exist yet) |

**Lint configuration** (`eslint.config.mjs`): two React Compiler rules from `eslint-plugin-react-hooks` 7 are set to *warn* rather than *error*. They flag existing components that need per-component refactors, not one-line fixes:
- `react-hooks/set-state-in-effect`: 7 hits.
- `react-hooks/refs`: 2 hits, both false positives on `@hello-pangea/dnd`'s `innerRef` callback.

Unused variables prefixed with `_` are allowed, because that is the codebase's omit-a-field idiom. The 20 warnings:

| Rule | Count |
| --- | --- |
| `@next/next/no-img-element` | 7 |
| `react-hooks/set-state-in-effect` | 7 |
| `react-hooks/exhaustive-deps` | 2 |
| `react-hooks/refs` | 2 |
| `jsx-a11y/role-has-required-aria-props` | 1 |
| `jsx-a11y/role-supports-aria-props` | 1 |

**Type errors (11):**

| File | Errors | What they are |
| --- | --- | --- |
| `components/compatibility-card.tsx` (around line 234) | 3 | Bridge responses are typed `type: string` where `BridgeTracksResponse` wants `"path" \| "partial"` |
| `lib/audio-analysis.ts:271` | 1 | `string \| undefined` passed as `string` |
| `lib/deezer.ts:193-194` | 2 | `best` narrowed to `never` after the search loop, so TS thinks the `best_positive_score` branch is unreachable |
| `lib/tracks-cache.ts` (lines 207, 257, 339, 374, 382) | 5 | supabase-js can't infer row types from the runtime-built select string, so the casts go through `GenericStringError` |

## What works and what's broken today

**Keyless `main`** (no API keys, no Supabase: the experience a fresh clone or a key outage gives):
- The pages, navigation, empty states and Camelot UI render. That's all.
- **Search** returns HTTP 500 (`Spotify credentials are not configured`). The UI shows *"No tracks found for 'low tide'"*, so the error looks like an empty result (issue 5).
- **Compatibility, What's Next, bridges and the Essentia fallback** can't be reached, because no track can be selected.
- **Set Planner:** `/api/setlists` answers 503 and the Saved Sets menu says *"No saved sets yet"*.
- **Favorites and History** render empty states.
- **The artwork mosaic** is blank: the artwork wall gets 0 URLs.

**Mock mode** (`MOCK_APIS=1`, this branch): every existing feature works end to end with no keys and no network, verified in Chromium through the real UI. Search goes through the Spotify fixture, with the iTunes fallback when Spotify is forced to 429. These all work:
- Two-track Compatibility (score, Camelot wheel, factor comparison, Mixing Tip)
- What's Next (Last.fm `track.getsimilar` → Spotify search → cache)
- Recommendations from favorites
- Seeded History, Favorites and saved setlists, including Energy Arc rendering
- The artwork mosaic
- The Deezer preview → Essentia fallback

**Production** (mixinkey.vercel.app) was not captured. The owner's screenshot override limits Phase 0 to before/after pairs of its own changes, and no production data was touched.

## Console errors

Collected with `qa/capture.mjs` against a production build in mock mode: desktop and mobile, 14 steps, every existing page. Verbatim and grouped (`qa/console/phase-0.log`). All are pre-existing app behaviour; Phase 0 introduced none.

| Count | Message | Source | Cause |
| --- | --- | --- | --- |
| 10 | `Failed to load resource: the server responded with a status of 404 (Not Found)` (`GET /_vercel/insights/script.js`), plus `[Vercel Web Analytics] Failed to load script from /_vercel/insights/script.js…` | `app/layout.tsx` (`@vercel/analytics`) | The analytics script only exists on Vercel. Noise locally and in tests. |
| 4 | `Failed to load resource: the server responded with a status of 401 (Unauthorized)` (`GET /api/spotify/recently-played`) | `components/track-search.tsx:152` | Every focus on an empty search box asks for recently played tracks. Without Spotify OAuth that's a 401 each time (issue 6). |
| 1 | `requestfailed POST /api/recommendations/next-track — net::ERR_ABORTED` | `components/setlist-recommended-next.tsx` | In-flight request cancelled when the capture navigates away. Benign. |

Server side, the same run logs `[getsongbpm] process.env.GETSONGBPM_API_KEY: …` at module load, including twice during `next build` (`qa/console/phase-0-server-head.log`, lines 13, 17 and 60). That is issue 1.

Keyless `main` logs `[supabase] Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY` on every DB-backed request, and `Error: Spotify credentials are not configured…` with a stack trace for every search (`qa/console/phase-0-server-base.log`).

## Energy Arc bugs, measured

Measured on the seeded 8-track "UKG Peak Hour" set (tracks at 128–136 BPM) in a production build, by reading the DOM of `.energy-arc-scroll` and its `<svg>`.

**Y-axis range** (`computeYAxisRange`, `components/energy-arc.tsx:182`). The function does apply `TIGHT_BPM_SPAN` (5) and `BPM_AXIS_PADDING` (10), but the two branches disagree badly:

| Track BPM spread | Axis the chart draws | Axis span ÷ track span | Notes |
| --- | --- | --- | --- |
| 128–136 (8 BPM), seeded "UKG Peak Hour" | **118–146** (28 BPM) | **3.5×** | The tracks use 29% of the plot height. The 145 and 146 tick labels are 1 BPM apart and overlap. |
| 122–128 (6 BPM) | 112–138 (26 BPM) | 4.3× | |
| 122–127 (5 BPM) | 122–127 (5 BPM) | 1.0× | No padding at all. Nodes sit on the top and bottom gridlines, and 48 px artwork overflows the plot. |
| 120–124 (4 BPM), seeded "Friday Warm-up" | 119–124 | 1.25× | The 124 BPM node sits on the top gridline. |

There is a cliff between a spread of 5 BPM (5-BPM axis) and 6 BPM (26-BPM axis). The bug log's "112–146 for 122–127" matches a 122–136 spread under these constants. The fix is in `computeYAxisRange` only: a proportional pad of about 4 BPM a side (122–127 → about 118–131, close to the bug log's "about 118–136" target).

**Clipping with 6+ tracks.** `computeViewWidth` gives each track at least 120 px (`MIN_PX_PER_TRACK`), and the chart scrolls horizontally inside its card (`overflow-x: auto`, thin scrollbar, no cue).

| Viewport | Container | Chart (8 tracks) | Nodes fully visible |
| --- | --- | --- | --- |
| Desktop 1440×900 | 652 px | 960 px | **5 of 8** |
| Mobile 390×844 | 290 px | 960 px | **2 of 8** |

At 6 tracks the chart is 720 px against the 652 px desktop container, so the last node is cut at the right edge, matching the bug log. Phase 3 fixes the Y axis first, then the clipping, then the 160 px-per-track scroll.

## Top 10 issues, ranked by severity

1. **API key printed to logs.** `lib/getsongbpm.ts:8` runs `console.log("[getsongbpm] process.env.GETSONGBPM_API_KEY:", process.env.GETSONGBPM_API_KEY)` at module load. It fires in every server process and during `next build`, which is verified in this run's build log. On Vercel the key therefore ends up in build and function logs. The fix is a one-line deletion, scheduled for the Phase 8 security pass and rotation checklist (out of Phase 0's QA-only scope).
2. **Type errors hidden from builds.** `next.config.mjs` sets `typescript.ignoreBuildErrors: true`, and 11 real errors are hidden (table above). `lib/deezer.ts:193` even shows TS treating a fallback branch as unreachable. Owner: Phase 1.
3. **Energy Arc Y axis** (`components/energy-arc.tsx:182`). Axis span is 3.5× the track span for an 8 BPM set, collapses to no padding at a 5 BPM spread or less, and tick labels collide. Numbers above. Owner: Phase 3.
4. **Energy Arc clips tracks 6 and up** (`components/energy-arc.tsx:135`, `MIN_PX_PER_TRACK` 120). On desktop 5 of 8 nodes are visible, on mobile 2 of 8, with no scroll cue. Owner: Phase 3.
5. **Errors look like empty results.** `components/track-search.tsx:187-197` never checks `res.ok`, so a 500 (missing credentials, Spotify 5xx) shows "No tracks found". `app/api/spotify/search/route.ts` falls back to iTunes only on 429, not on 5xx or auth failures. `/api/setlists` 503 likewise shows "No saved sets yet". Owner: Phase 8 error states, with Phase 0 `MOCK_FAIL` to prove them.
6. **Recently played requested on every focus without OAuth.** `components/track-search.tsx:152` → `app/api/spotify/recently-played/route.ts` returns 401 for anyone not connected (everyone today). That's a console error and a wasted request per focus. There is also no visible way to connect Spotify. Owner: Phase 7 (OAuth).
7. **Dead provider still on the hot path.** Every MusicBrainz hit calls AcousticBrainz (`lib/musicbrainz.ts:139` → `lib/acousticbrainz.ts`), which shut down in 2022. That spends up to 800 ms of the 6 s features budget per track, after a 1.1 s MusicBrainz throttle that serializes lookups. Owner: Phase 8.
8. **Analysis budget too tight for cold lookups.** `app/api/spotify/features/route.ts:9` returns whatever it has after 6 s (`FEATURES_OVERALL_TIMEOUT_MS`). Deezer search and preview downloads each get 8 s (`lib/deezer.ts`, `DEEZER_FETCH_MS`). The client has no analysis timeout or "still analyzing" state of its own; the Build Log's "8 s" most likely refers to these. In mock mode a preview-only track takes about 6.5 s from search to an Essentia result. Real network latency puts first lookups at the edge, and they "vanish" (Build Log). Owner: Phase 8 (about 12 s plus "still analyzing…").
9. **Deezer ISRC matching probably never fires.** `lib/deezer.ts:115` sends `q=isrc:<ISRC>`, which is not a documented Deezer search filter, and Deezer search results carry no `isrc` field. The `isrc_exact` branch can't match, so matching relies on title, artist and duration scores. Unverified against live Deezer; the mock assumes the documented behaviour. Owner: Phase 8 (pipeline reliability).
10. **React Compiler lint debt.** There are 7 `set-state-in-effect` and 2 `refs` findings (errors under the stock config, warnings here), mostly in `components/track-search.tsx`, `components/setlist-track-list.tsx` and `app/page.tsx`. There are also 7 `<img>` warnings. Cascading renders aren't visible yet, but they will be as pages grow. Owner: Phases 1 and 8.

Also seen, but below the top 10:
- The Vercel analytics 404 outside Vercel.
- Spotify `preview_url` is always null for new apps, so previews rely entirely on Deezer.
- The "Live APIs" footer badges also show in mock mode (logged in `qa/IDEAS.md`).

## Mock-mode fidelity notes

- **Shapes.** Every fixture follows the provider's documented JSON, field for field where the app reads it, and the app's own parsers run unchanged. The 16 provider tests in `lib/mock/providers.test.ts` call the real client modules against the fixtures. Where the docs are silent I chose and flagged:
  - Last.fm "not found": HTTP 200 with `{ error: 6 }`. Invalid key: 403 with `{ error: 10 }`.
  - SoundNet unknown track: 404 with `{ error }`.
  - GetSongBPM missing key: 401.
  - Deezer `isrc:` queries: no results.
  - AcousticBrainz: 404 for everything.
- **Deliberate differences from the real APIs:**
  - Image URLs are same-origin paths (`/api/mock/artwork/<album>.svg?size=…`), not CDN URLs. That required one product change: the artwork wall's `^https?://` filter now also accepts root-relative paths (`lib/tracks-cache.ts`).
  - Deezer previews are 16-bit WAV (`audio/wav`), not MP3. The preview route relabels them `audio/mpeg`, and the browser's `decodeAudioData` sniffs the content anyway.
  - Spotify `preview_url` is null (realistic). Spotify artist `genres` are populated, whereas many real artists now return none.
  - The in-memory DB's default timestamps end in `Z`, not Postgres's `+00:00`.
- **Agreement.** Providers draw from one ~100-track catalog (`lib/mock/catalog.ts`), so they mostly agree. Some tracks are missing per provider on purpose (negative caching, the Essentia-only path, fully unknown tracks), and some carry overrides: a few BPM off, half or double time, relative or adjacent keys, so confidence scoring has disagreements to find.
- **Latency.** Fixed per provider: Spotify 90 ms, accounts 120 ms, Deezer 140 ms, AcousticBrainz 150 ms, ReccoBeats 160 ms, Last.fm 210 ms, iTunes 220 ms, MusicBrainz 320 ms (plus the app's own 1.1 s throttle), GetSongBPM 420 ms, SoundNet 650 ms. `MOCK_LATENCY` scales them all. Provider races resolve the same way every run.
- **Network isolation.** Any host without a provider is refused like an unreachable network (`TypeError: fetch failed`) and logged. Loopback passes through.
  - A leak found during Phase 0: `next dev` restores its startup `fetch` after each server hot reload, which sent mock-mode requests to the real APIs.
  - The fix: `globalThis.fetch` is now an accessor that wraps any reassignment. Covered by a test.
  - A side effect: the interceptor sits outside Next's fetch patching, so Next's data cache never sees provider calls. Every one of them uses `cache: "no-store"` anyway.
- **Audio.** Essentia on the synthesized clips detects every intended tempo and key:

  | Path | Result |
  | --- | --- |
  | Node, the worker's exact calls, 44.1 kHz | 4/4 BPM within ±0.2, 4/4 keys exact |
  | Node, modelled 48 kHz browser resample | 4/4 BPM within ±0.2, 4/4 keys exact |
  | Real in-browser fallback, headless Chromium | 122.1 A minor, 123.9 F♯ minor, 128.0 C major, 131.8 D minor → cached 122 8A, 124 11A, 128 8B, 132 7A, all as intended |

  Real previews are mixed music, so detection accuracy on them is lower than on these clean clips.
