# Phase 8 report — Hardening

Branch `murmur/phase-8-hardening` (from `murmur/phase-7-integrations`; Kdog128/MixInKey#25 is still open, so this branch stacks on it). Phase 8 is built in two passes:

- **8a** (this section): the security pass, pipeline reliability, Turbopack vs Webpack, and the secrets checklist.
- **8b**: Lighthouse before/after, accessibility, forced-failure runs per provider, `lib/` coverage, the full-cycle e2e and the PR.

Most of 8a is invisible, so its evidence is numbers (owner rule: "If a change has no visible difference, skip the screenshot and show before/after numbers instead"). The one visible change, the "still analyzing…" state, has a before/after pair.

## 8a — Security

### Numbers

| Check | Before (Phase 7 head) | After (8a) |
| --- | --- | --- |
| `pnpm test:db` (RLS + share-token assertions on local Postgres) | 265 | 287 (section 13 + updated sections 1, 6, 11, and a catch-all: every table the migrations add has RLS on) |
| Share tokens: `shared_gig()` answers a **tracklist** token through the anon key | yes (the pool leaks) | no (`null`); pool tokens unchanged |
| Anon/authenticated insert or update of `perform_sessions` naming **another visitor's** saved set | allowed by RLS (only the route checked) | refused by RLS (restrictive policy) and by the route |
| A claimed `client_id` sent without its account's session (stranger replay) | full read/write | 401 `account_required`, no data, no write |
| Routes reading per-visitor data through the account-bound reader | 0 | 40 route files (`readVisitor`) |
| Costly route handlers with a per-caller rate limit (429 + `Retry-After`) | 6 (guest request, party suggestion, crowd react; backup export, restore, pull) | 6 + 8 here (research, Festival match, plan candidates, listening, Spotify playlist, sign-in email, backup token POST + DELETE) + the provider routes in "Pipeline reliability" |
| Secret env var names in `.next/static` | 0 | 0 (1 chunk names `ANTHROPIC_API_KEY` in the Studio's hint text, no value) |
| Secret-shaped values in `.next/static` (JWT, `sb_secret_`, `service_role`, `pplx-`, `sk-ant-`, `x-rapidapi-key`, `client_secret`) | 0 | 0 |
| Server logs printing a secret value | 1 (`[getsongbpm] process.env.GETSONGBPM_API_KEY: <key>` at module load) | 0 |

### RLS and share tokens

`supabase/migrations/20261209060000_share_scope_set_owner.sql` is additive. It replaces one function body and adds a helper and two policies:

- **`shared_gig(p_token)`** keeps the same signature, `returns jsonb`, `stable security definer`, fixed `search_path` and grants (anon + authenticated, not PUBLIC). It now answers only a live **pool** token. Before, Phase 1's version also accepted `tracklist` tokens, so anyone holding a tracklist link could call it directly with the anon key and get the gig's pool. Our API never did that: `lib/review/share-store.ts` reads a tracklist token through `shared_tracklist()`, which already checked its scope. The mock DB's `shared_gig` matches.
- **`perform_sessions.setlist_id`.** `setlists` predates RLS, and its policies in production are unknown, so a policy can't read it as anon. Phase 1 therefore checked the set only in the route (`lib/perform/store.ts`, tested in `perform-routes.test.ts`). The migration adds `mixinkey_owns_setlist(uuid)` (security definer, fixed search_path) and two **restrictive** policies (insert and update) on `perform_sessions`. Through the anon or authenticated key, a session may only name the caller's own saved set. The Phase 1 permissive policy is untouched. The restrictive ones AND with it, and the service role isn't affected.

`qa/db/assertions.sql` section 13 adds 22 checks, the last a catch-all that fails if any table the migrations add has RLS off:
- A pool token still opens its gig's pool (`scope: pool`).
- A live, revoked or expired tracklist token, a revoked or expired pool token, and backup, crowd or unknown tokens all get `null` from `shared_gig`.
- A pool token gets `null` from `shared_tracklist`.
- The tracklist token still opens `shared_tracklist`.
- Anon can't re-scope a token.
- The function keeps its attributes and grants.
- The two restrictive policies exist.
- Ownership: A can start a session on its own set, or with no set. A can't name B's set on insert or on update. B can't touch A's sessions. No header means no session. The service role isn't limited.

Sections 6 and 11 now expect `null` for tracklist tokens, and section 1 counts permissive policies only.

### Claimed client ids bound to the account session

**The rule** (`lib/account/visitor.ts`, `readVisitor`, used by 40 route files in place of `readVisitorClientId`) applies while `ACCOUNTS` is on:

| Request carries | Unclaimed (guest) id | Claimed id (in `client_claims`) |
| --- | --- | --- |
| no account cookie | works (as before) | **401** `{ code: "account_required" }`, no data |
| the claiming account's sealed `mik_account` cookie | works | works |
| another account's cookie | works | **401** |

- **What counts as claimed.** An id is claimed if it's the account's canonical id or a device id that was merged into it. Both are rows in `client_claims` (one row per claimed id, ever).
- **How the session is checked.** The cookie is sealed with `ACCOUNT_SESSION_SECRET` at sign-in, after Supabase has verified the user. Its user id is checked without a Supabase round trip per request, and signing out clears the cookie.
- **When there's no binding.** Accounts off, the accounts migration missing, or no database. Turning accounts off must never lock anyone out of their data.
- **Database errors.** Any database error other than a missing table fails closed (503).
- **Cost.** One indexed lookup per visitor id, cached in memory. Owners are kept, because claims are permanent (bounded LRU). "Not claimed" is kept for 15 s, so a claim made on another server instance binds within 15 s. One made on this instance binds at once, because the claim route calls `rememberClaim`.
- **Routes with their own rule:**
  - `/api/account` (status) reads the raw id for its preview, which already shows another account's claim only as "taken". It gains `locked`.
  - `/api/account/claim` keeps answering `taken`.
  - `/api/plan/candidates` drops the never/always lists for a refused id but still answers.
- **What the user sees.** `visitorFetch` fires `mixinkey:account-required` once per page, which shows an app-wide toast (not on Settings). Settings' account card shows a locked notice with **Start fresh as a guest**. That reuses the sign-out path, so the browser goes back to its remembered guest id or a fresh one.
- **When a real user hits this:** their session cookie expired after 180 days, or Supabase revoked the session, or they cleared cookies but kept localStorage.

**Tests:**
- Route tests (`app/api/account/account-routes.test.ts`, 8 new):
  - A claimed id works only with its account's session, including the `?client_id=` fallback and writes.
  - Another account's session is refused.
  - A merged device id is bound.
  - Sign-out rebinds.
  - A claim made on another instance binds once the cache expires.
  - `locked` is set correctly.
  - Guest ids are unchanged.
  - Accounts off means no binding, a missing table means no binding, and a DB error gives 503.
- e2e (`qa/e2e/accounts.test.mjs`, test 2): a stranger's browser replays the owner's claimed id and gets 401 from `/api/gigs`, `/api/setlists`, `/api/favorites`, `/api/taste` and `/api/backup/token`. It sees the toast and no gig name. Settings shows the locked notice, and "Start fresh as a guest" gives an empty guest id. The owner is unaffected and logs no console errors.

### Rate limits

`lib/rate-limit.ts`:
- The Phase 5c guest limiter moved here and is shared by the guest and backup routes.
- `limitRoute(request, name)` reads one `ROUTE_LIMITS` table. Each policy has:
  - a per-IP rule (the IP is salted and hashed, never kept raw; on Vercel it comes from `x-forwarded-for`, which Vercel overwrites);
  - an optional per-instance global cap;
  - an optional per-key rule (the email address on the sign-in email route).
- A refused call costs nothing.
- The limits live in server memory, per instance. That's best effort on Vercel, like the 5c guest limits. The durable caps stay in the database: the Dig daily caps (research and Festival lookups) and the guest request history.
- `RATE_LIMIT_SCALE` multiplies every limit **in mock mode only**, so the e2e and capture runs (all from 127.0.0.1) don't trip them and production can't switch them off.

| Route | Policy | Limit | Before 8a |
| --- | --- | --- | --- |
| `POST /api/gigs/[id]/research` (Perplexity) | `research` | 10 / 10 min per IP | daily caps only |
| `POST /api/festival/match` (Perplexity, Last.fm) | `festival` | 12 / 10 min per IP | Dig caps for the URL lookup only |
| `POST /api/plan/candidates` (recs engine → Last.fm, Spotify…) | `candidates` | 30 / min per IP | none |
| `POST /api/taste/listening` (Last.fm or Spotify) | `listening` | 10 / 10 min per IP | none |
| `POST /api/me/spotify/playlist` (the DJ's Spotify) | `playlist` | 10 / 10 min per IP | none |
| `POST /api/auth/account` (Supabase sends an email) | `signInEmail` | 6 / 10 min per IP + 3 / 10 min per address | Supabase's own limits only |
| `POST`/`DELETE /api/backup/token` | `backupToken` | 20 / 10 min per IP | none |
| `GET /api/spotify/search` (Spotify) | `search` | 30 / 10 s and 600 / 10 min per IP; 3000 / min per instance | none |
| `POST`/`GET /api/spotify/features`, `POST /api/tracks/analysis`, `POST /api/tracks/essentia` (ReccoBeats, GetSongBPM, SoundNet, MusicBrainz, Last.fm) | `features` | 60 / min and 1500 / h per IP; 2000 / min per instance | none |
| `POST /api/tracks/metadata`, `GET /api/tracks/artwork-wall`, `GET /api/spotify/recently-played` | `metadata` | 60 / min per IP; 2000 / min per instance | none |
| `POST /api/deezer/preview` | `preview` | 120 / min per IP; 3000 / min per instance | none |
| guest request / party / react, backup export / restore / pull | Phase 5c / 6 limiters (now in `lib/rate-limit.ts`) | unchanged | yes |

- **Tests.** `app/api/rate-limited-routes.test.ts` covers each route: once its IP is over the policy, it answers 429 with `Retry-After` and the policy's message, while another IP still reaches the route. It also checks the per-address email limit across IPs and that bad input is refused before it counts. `lib/rate-limit.test.ts` adds 6 tests: the window, per route, per key, the global cap, the IP fallback, and the scale in mock mode only.
- **What the user sees.** The UIs already show the JSON `error`, which for a 429 is the policy's sentence: Dig's toasts, Festival Match's error line, and Settings' inline errors.

### Zod on every route we own

Full inventory, one row per route file: `qa/reports/phase-8-routes.md`. It covers inputs, Zod before → after, the rate-limit policy and the claimed-id binding.

| Of the 67 routes we own (4 mock-only) | Phase 7 head | 8a |
| --- | --- | --- |
| Every input validated with Zod (body, query, path params) | 33 | 55 |
| No input to validate | 9 | 9 |
| Path token checked by a regex only | 5 | 0 |
| Read by hand, wholly or partly | 18 | 1 (`auth/account` GET: a provider allow-list plus `safeReturnTo`) |
| Mock allow-lists (artwork, audio) | 2 | 2 |

**Coordinated, not ours:** `app/api/recommendations/{bridge,next-track,from-favorites}` (recs) and `app/api/studio/suggest` (phases 10–18; validated with its own schema).

**Shared helpers:**
- `parseQuery(request, schema)` next to `parseJsonBody` in `lib/gigs/http.ts`.
- `oauthCallbackParams` (`lib/spotify-oauth.ts`).
- `savedSetlistSchema` (`lib/setlist.ts`).
- `isShareToken`, now backed by Zod.

**Bugs fixed on the way:**
- `PUT /api/favorites` with no `tracks` list deleted all of the visitor's favorites. It's now a 400, and nothing is deleted.
- A `setlists/[id]` id that isn't a uuid reached Postgres and came back as a 500 with the database's message. It's now a 404 before any query.
- Invalid JSON sent to setlists, favorites or history gave a 500. It's now a 400.

**Kept lenient on purpose:**
- Saved-set rows with empty or `rekordbox:` ids, because the planner makes them.
- Legacy favorites rows.
- The legacy body `client_id`.

**Tests:**
- Bad-input route tests in `app/api/{setlists,favorites,history,placeholders}`.
- Bad-input cases in the crowd, Spotify and account route tests.
- The provider routes' 400s in the pipeline tests (below).

### Secrets

`docs/SECRETS.md` lists the 40 environment variables:
- for each one: secret, public or config; where it's read; and which phase or track added it;
- the flagged ones: `SUPABASE_SECRET_KEY`, `RAPIDAPI_KEY`, and `SPOTIFY_CLIENT_SECRET` (readable in Vercel);
- one found in this pass: **`GETSONGBPM_API_KEY` was printed in full in every server log at module load**, since the baseline;
- the client-bundle check and the server-log audit;
- a note asking the owner to check RLS on the legacy tables. The anon key is public, and the app only uses it for Realtime.
- a per-key **rotation checklist**: where to rotate, which Vercel scopes to update, the redeploy, how to verify, and when to revoke the old key.

Nothing was rotated.

## 8a — Pipeline reliability

### 429 backoff for every provider

`lib/http/backoff.ts` `providerFetch(provider, …)`:
- honours `Retry-After`, given in seconds or as an HTTP date;
- otherwise backs off exponentially with jitter;
- caps each wait and the total, so routes stay inside their time budgets;
- has a per-provider **cooldown circuit**: after a 429, calls to that provider answer a local 429 without sending anything until the cooldown ends, so every caller's existing "provider failed" path runs unchanged.

Spotify has one circuit for the app token and the user calls, because Spotify rate-limits per app. The mock interceptor's forced 429s now carry `Retry-After` (`MOCK_RETRY_AFTER`, default 1 s). We didn't import or edit `lib/recs/limiter.ts`, which belongs to the recs agent.

Proved with `MOCK_FAIL=<provider>:429` (Vitest). In every row, a call made while the provider is cooling down sends no request, and the first call after the cooldown succeeds.

| Provider (what the test calls) | Requests before giving up | Waits | Cooldown |
| --- | --- | --- | --- |
| Spotify app token (`getSpotifyToken`) | 2 | 1 s | 1 s |
| Spotify search route | 1 | none: a 30 s `Retry-After` is too long to wait | 30 s, answers from iTunes meanwhile |
| ReccoBeats (2 endpoints) | 4 | 1 s + 1 s | 1 s |
| GetSongBPM | 2 | 1 s | 1 s |
| SoundNet (RapidAPI) | 2 | 1 s | 1 s |
| MusicBrainz | 1 (no retry) | — | 1 s; its throttling 503 → 10 s |
| Last.fm (`user.getTopArtists`, our calls) | 3 | 1 s + 1 s | 1 s |
| Deezer | 3 | 1 s + 1 s | 1 s |
| Perplexity (Dig research, Festival Match) | 3 | 1 s + 1 s | 1 s, then `rate_limited` |
| iTunes (while Spotify is also cooling down) | 2 | 1 s | 1 s |

`lib/lastfm.ts` is shared with the recs track and returns empty on any error. We didn't edit it. Our own Last.fm calls skip Last.fm while it's cooling down, and the one-line opt-in for that file is on the coordination comment.

### Analysis timeout and "still analyzing…"

| | Phase 7 | 8a |
| --- | --- | --- |
| Server features budget (`FEATURES_OVERALL_TIMEOUT_MS`) | 6 s | 11 s |
| Browser wait for a lookup (`lib/features-client.ts`) | none, so a slow lookup could hang | gives up at 12 s |
| What a slow first lookup shows | "Analyzing tracks…" for as long as it takes | after 4 s, "Still analyzing… First lookups can take up to 12 seconds…" (Compatibility's loading card, Set Planner's Add Track) |
| A lookup held 7 s (e2e `qa/e2e/pipeline.test.mjs`) | — | the result still arrives |

The timing is unit-tested in `lib/features-client.test.ts`.

### Search: debounce and caches

| | Phase 7 | 8a |
| --- | --- | --- |
| Typeahead debounce | 350 ms | 800 ms |
| Browser memory | none | answers kept 5 min (60 queries). A query it has seen shows at once with no request. A longer query is narrowed at once from the closest earlier answer while the request waits out the debounce. |
| Server cache (`app/api/spotify/search`) | none | LRU, 500 entries. Spotify answers live 10 min, iTunes fallbacks 1 min. Identical searches in flight share one call. |
| A 429 or failure | "No tracks found" | "Search is busy. Try again in 9 s.", and the results already shown stay |
| Guest search and Rekordbox import on a 429 | treated as no result / failure | guest search explains it; the import waits out `Retry-After` and says so |

Fixed on the way: a late answer for an old query no longer reopens the dropdown after a track is picked.

**Tests:**
- Fake-timer debounce and memory tests.
- LRU tests.
- `qa/e2e/pipeline.test.mjs` (4 tests).

### Provider routes

`spotify/search`, `spotify/features` (GET + POST), `spotify/recently-played`, `deezer/preview` and `tracks/{analysis,metadata,essentia,artwork-wall}`:
- None of the 9 had Zod or a rate limit before.
- After: 8 have Zod (recently-played takes no input), and all 9 are limited.
- Policies: `search`, `features`, `metadata`, `preview`. No numbers changed in `lib/rate-limit.ts`.
- Bad input is a 400 naming the field, checked before the limit, so it costs nothing.

### Dead providers removed

- **AcousticBrainz is gone.** That covers `lib/acousticbrainz.ts`, its call from `lib/musicbrainz.ts`, the mock fixtures, and `run-capture.sh`'s env stripping. There were no AudD remnants.
- **MusicBrainz otherwise behaves as before.** It now returns only a recording id; it hasn't given BPM or key since AcousticBrainz shut down in 2022.
- **For 8b or later:** the MusicBrainz step is now pure delay (1.1 s spacing plus 800 ms), so it's worth removing.

### Secrets in logs

**Removed:**
- The GetSongBPM key printed at module load.
- GetSongBPM's raw response-body log.
- The signed Deezer preview URLs and search URLs in logs.
- The tracks-cache row dump.

**Added:** `lib/http/redact.ts` `errorText` masks `api_key`, `token`, other key-like query values and bearer tokens in error messages. It's used by the GetSongBPM, SoundNet, Deezer and Last.fm user clients; a "Failed to parse URL" error would otherwise have printed the GetSongBPM key.

**Capped:** Spotify and features failure bodies are logged up to 200 characters.

### Before/after pairs (the visible changes)

Shot with `qa/run-capture.sh --pairs` (scene set `phase-8a` in `qa/scenes.mjs`):
- Base: `/home/murmur/wt-phase8-before` at `origin/murmur/phase-7-integrations`.
- Both halves in mock mode, with a frozen clock and a fixed client id.

The only console errors in `qa/console/phase-8a-pairs.log` are the injected 429s.

1. **"Still analyzing…"** (desktop 1440×900). Both halves are the same two tracks, 5 s after the second pick, with every features lookup held for 9 s. Before: "Analyzing tracks…". After: "Still analyzing… First lookups can take up to 12 seconds…".
   ![Still analyzing](https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/353d964d-4754-43f0-8b1e-f34b81a4eaa8)
2. **A rate-limited search** (desktop 1440×900, Spotify search answers 429 with `Retry-After: 9`, injected). Before: "No tracks found for 'umoya'". After: "Search is busy. Try again in 9 s.", with the results already shown kept.
   ![Rate-limited search](https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/ca5b3de8-268e-4996-bc69-5ef37f37998e)

## 8a — Turbopack vs Webpack

Full write-up: `docs/BUNDLER.md`. Measured with `qa/bench/bundler.mjs` (build, dev, HMR, serve and stress modes).

**Recommendation: keep Turbopack**, Next 16's default for `next dev` and `next build`. Nothing was switched: the scripts and `next.config.mjs` are unchanged. `--webpack` builds and runs this app, so it's a working fallback.

Numbers are medians of 3. The two bundlers ran interleaved, at load 0–5.3 on 18 vCPUs; runs taken under other agents' load are reported separately in the doc.

| Measure | Turbopack | webpack |
| --- | --- | --- |
| `next build`, clean `.next` | **6.4 s** | 22.3 s |
| `next build`, `.next/cache` kept | **6.5 s** | 14.5 s |
| `.next` after a clean build | **84 MB** | 686 MB |
| dev cold: first `/` 200 | **2.9 s** | 5.3 s |
| dev warm: first `/` 200 | **0.8 s** | 3.5 s |
| dev warm: first `/gigs` | **67 ms** | 1.7 s |
| HMR: edit → browser (n=9) | **82 ms** | 780 ms |
| `next start`: 8 pages/APIs; e2e navigation + gigs + plan | 8/8, 16/16 | 8/8, 16/16 |

**Panic reproduction:**
- **Cache abuse didn't corrupt anything.** Across 38 dev restarts with edits, 36 SIGKILLs (mid-compile, mid-start, and while the cache was being saved), 3 caches left by another branch and 6 branch switches under a running server, neither bundler ever corrupted its cache.
- **Concurrent runs are refused cleanly.** A second `next build` or `next dev` in the same directory gets Next's lock error ("Another … is already running").
- **The recorded panics reproduce exactly one way.** If `node_modules/next` disappears under a running Turbopack dev server (what `pnpm add` or `pnpm install` does), the server dies with `FATAL … Next.js package not found`. The text matches the 01:27Z (Phase 17) and 14:20Z panics. A restart fixes it, and nothing is corrupted.
- **webpack has its own failure.** While recompiling under load, it served 7 HTTP 500s (`Manifest file is empty`).
- **Two Turbopack compile stalls didn't reproduce.** Both happened under load 44–84 or right after a 486-file branch switch. A server started on a copy of the stalled cache was fast, so the cache wasn't corrupt.
- **Side finding.** In Turbopack dev, any file written under the project root re-runs PostCSS/Tailwind, gitignored or not.

**Runbook** (in the doc):
- Stop dev servers before `pnpm add`, `pnpm install` or a dependency-changing branch switch.
- `rm -rf .next/dev/types` clears the TS1128 seen in 7a.
- `rm -rf .next/dev/cache` clears a stall.
- `rm -rf .next/dev` or `rm -rf .next` is the last resort.

## 8a — Coordinated with other agents

Posted on Kdog128/MixInKey#25 (issuecomment-7557368758). We didn't edit their files.
- **Recs:**
  - `app/api/recommendations/{bridge,next-track,from-favorites}` have no Zod schemas.
  - `bridge` and `from-favorites` have no rate limit; we offered `limitRoute`.
  - Our `lib/http/backoff.ts` and their `lib/recs/limiter.ts` both exist; it's their call whether to share one.
  - `lib/lastfm.ts` logs error 6 ("artist could not be found") as an API error.
- **Phases 10–18:** `app/api/studio/suggest` keys its per-visitor daily limit on a raw client header. A fresh uuid on each request gets a fresh allowance, so only the global cap holds.
- **Compatibility dashboard:** `components/compatibility-card.tsx` on `main` (142182f) still has the 3 tsc errors, so `typescript.ignoreBuildErrors` stays.
- **Edited later on the same comment:** `lib/lastfm.ts` can't back off on 429 (it returns empty on any error). The opt-in is `providerFetch("lastfm", …)`.

## 8a — Checks

| Check | Phase 7 head | 8a |
| --- | --- | --- |
| `pnpm lint` | 0 errors / 19 warnings | 0 errors / 19 warnings |
| `pnpm test` (Vitest) | 1588 + 2 todo | 1707 + 2 todo |
| `pnpm test:db` | 265 | 287 |
| `pnpm test:e2e` (`E2E_SERVER=start`) | 84/84 | 89/89 (+ accounts binding, + 4 pipeline) |
| `pnpm build` | passes | passes (Turbopack, about 6–8 s) |
| `pnpm typecheck` | the 3 compatibility-card errors | the same 3 |
| `.next/static` secrets grep | clean | clean (101 files) |
| Media check, `next-env.d.ts` / `tsconfig.tsbuildinfo` churn | none | none |

The e2e run was on the merged security, Zod and pipeline tree (2ae5b83). The bundler merge after it adds only a doc, a bench script and a `.gitignore` line. An earlier full run under load average 35–85, while three helpers built and tested at the same time, failed 5 tests on timeouts and one renderer crash; all of them pass on a quiet machine.

## For 8b

- **Lighthouse and accessibility.** Compatibility's content runs under the fixed sidebar at 1440×900 ("TRACK 1" is cut off). This predates 8a and is the same on the Phase 7 base.
- **Forced failures.** `MOCK_FAIL=<provider>:429` now recovers through the backoff circuit, so the 8b runs should also use `:500` and `:timeout` to see the degraded states. Forced 429s carry `Retry-After` (`MOCK_RETRY_AFTER`, default 1 s). `supabase-auth` is a provider too.
- **Rate limits in long runs.** Every request in e2e and capture comes from 127.0.0.1. `qa/e2e/server.mjs` and `qa/run-capture.sh` set `RATE_LIMIT_SCALE=20` (mock mode only); any new runner that starts a server needs it too. Route tests that call limited routes repeatedly reset the limiter (`resetRouteLimits`, also in `vitest.setup.ts`).
- **Accounts.** A test that claims an id must keep the account cookie for later requests with that id. Without it, every per-visitor route answers 401 `account_required`, by design.
- **Known gaps:**
  - `/api/tracks/essentia` still lets any caller write a BPM/key into the shared `tracks_cache`. It's validated and rate-limited, but the cache can still be poisoned. A fix needs a design call: trust only confirmed values, or keep them per visitor.
  - Backup restore "replace" isn't atomic.
  - `shared_tracklist()` returns no link-outs.
  - The MusicBrainz step is now a pure delay.
- **Bundler.** Stop dev servers before `pnpm add` or `pnpm install`. QA scripts that write into the repo while `next dev` runs re-trigger PostCSS on every write.
