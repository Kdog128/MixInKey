# Phase 8a — API route inventory (input validation, rate limits, claimed-id binding)

Every `app/api/**/route.ts` (71 files) as of the 8a Zod pass on `murmur/phase-8-hardening`. Companion to `qa/reports/phase-8.md`.

**Columns**
- **Owner**: ours, mock-only (ours, 404 outside `MOCK_APIS=1`), recs (the recommendation engine agent), phases 10–18 (the other track). Not-ours routes are listed as coordinated, not changed.
- **Inputs**: what the route reads from the request besides cookies and the visitor id. The visitor id (`x-client-id`, `?client_id=`, legacy body `client_id`) is a strict UUID check in `parseVisitorClientId` (`lib/visitor-id.ts`, a browser module, so a regex rather than Zod) and goes through `readVisitor` for the claimed-id binding.
- **Zod before → after**: *full* means every input goes through a Zod schema or a Zod-backed helper (`parseJsonBody`, `parseQuery`, `isGigId`, `isUuid`, `isShareToken`, `oauthCallbackParams`) and bad input gets a 400 `{ error }` naming the first problem. Path ids that can't exist answer 404 instead, as the gig routes always have (a uuid column would make Postgres error). *no input*: nothing to validate. *regex*: a strict hand-written regex, no Zod. *none / partial*: read by hand.
- **Rate limit**: the `limitRoute` policy in `lib/rate-limit.ts` `ROUTE_LIMITS`, the guest limiter (`lib/requests/store.ts`) or the backup limiter (`lib/backup/http.ts`).
- **Binding**: whether the route reads the visitor id through `readVisitor` (`lib/account/visitor.ts`), so a claimed id only works with its account's session. *n.a.* means the route has no per-visitor data: it's public by token, a cookie session, or static.

| Route | Methods | Owner | Inputs | Zod before → after | Rate limit | Binding |
| --- | --- | --- | --- | --- | --- | --- |
| `account/claim` | POST | ours | body `{ mode }` | full → full | — | own rule (another account's id answers `taken`) |
| `account` | GET, DELETE | ours | — | no input | — | own rule (raw id for the preview; `locked` via `readVisitor`) |
| `auth/account` | GET, POST | ours | GET `?provider&return_to`, POST body `{ email, return_to }` | partial → partial (POST Zod; GET's query checked by hand: provider allow-list, `safeReturnTo`) — main agent | `signInEmail` (POST) | n.a. |
| `auth/callback/account` | GET | ours | `?code&error` | none → full (`oauthCallbackParams`; malformed → outcome `state`) | — | n.a. |
| `auth/callback/spotify` | GET | ours | `?code&state&error` | none → full (`oauthCallbackParams`) | — | n.a. |
| `auth/spotify` | GET | ours | `?return_to` | none → full (`parseQuery`, ≤ 512 chars; then `safeReturnTo`) | — | n.a. |
| `backup/import` | POST | ours | body `{ mode, backup }` (JSON or gzip, ≤ 25 MB) | full → full | backup `restore` (per visitor) | yes |
| `backup/pull/[token]` | GET | ours | path token | regex → full (`isShareToken`) | backup pull (per IP + per link) | n.a. (the link is the key) |
| `backup` | GET | ours | — | no input | backup `export` (per visitor) | yes |
| `backup/token` | GET, POST, DELETE | ours | body `{ rotate? }` | full → full — main agent | `backupToken` (POST, DELETE) | yes |
| `deezer/preview` | POST | ours | body | none → full | `preview` | n.a. |
| `dig/runs/[id]` | GET | ours | path id | full → full | — | yes |
| `dig/runs/[id]/tick` | POST | ours | path id | full → full | — (worker step) | yes (`workerScope` for the run) |
| `dig/status` | GET | ours | — | no input | — | yes |
| `export-settings` | GET, PUT | ours | body (export settings) | full → full | — | yes |
| `favorites` | GET, PUT | ours | body `{ tracks[], client_id? }` | partial → full (a non-list body used to wipe the visitor's favorites; now 400, nothing deleted; rows still read leniently) | — | yes |
| `festival/match` | POST | ours | body (lineup / URL) | full → full — main agent | `festival` | yes |
| `festival` | GET | ours | — | no input | — | yes |
| `gigs/[id]/bench/[trackId]/promote` | POST | ours | path ids, body | full → full | — | yes |
| `gigs/[id]/order` | POST | ours | path id, body | full → full | — | yes |
| `gigs/[id]/party/[requestId]` | POST | ours | path ids, body | full → full | — | yes |
| `gigs/[id]/party` | GET, POST, DELETE | ours | path id, body | full → full | — | yes |
| `gigs/[id]/pool/[trackId]/lock` | POST | ours | path ids, body | full → full | — | yes |
| `gigs/[id]/pool/[trackId]/react` | POST | ours | path ids, body | full → full | — | yes |
| `gigs/[id]/pool/[trackId]/reading` | POST | ours | path ids, body | full → full | — | yes |
| `gigs/[id]/pool/import` | POST | ours | path id, body | full → full | — | yes |
| `gigs/[id]/research` | POST | ours | path id | full → full — main agent | `research` (+ the durable Dig caps) | yes |
| `gigs/[id]/review` | GET, PUT | ours | path id, body | full → full | — | yes |
| `gigs/[id]` | GET, PATCH, DELETE | ours | path id, body | full → full | — | yes |
| `gigs/[id]/share` | GET, POST, DELETE | ours | path id, `?scope`, body | full → full | — | yes |
| `gigs` | GET, POST | ours | body | full → full | — | yes |
| `graveyard/archive` | GET, POST | ours | body | full → full | — | yes |
| `graveyard` | GET, PUT | ours | body | full → full | — | yes |
| `guest/[token]/react` | POST | ours | path token, body, `x-guest-device` | regex + Zod body → full (`isShareToken`; the device header stays a regex, ignored when malformed) | guest react limiter (guest + IP + room) | n.a. (public, by token) |
| `guest/[token]` | GET, POST | ours | path token, body, `x-guest-device` | regex + Zod body → full | guest request / party limiters (+ durable caps) | n.a. (public, by token) |
| `history` | GET, POST | ours | body `{ track1_spotify_id, track2_spotify_id, score, client_id? }` | none → full (invalid JSON was a 500) | — | yes |
| `me/spotify/playlist` | POST | ours | body | full → full — main agent | `playlist` | n.a. (Spotify cookie) |
| `me/spotify` | GET, DELETE | ours | — | no input | — | n.a. (Spotify cookie) |
| `me/spotify/seeds` | GET | ours | — | no input | — | n.a. (Spotify cookie) |
| `mock/account/verify` | GET | mock-only | `?email&provider&challenge&redirect_to` | none → full | — | n.a. |
| `mock/artwork/[id]` | GET | mock-only | path id | allow-list (the mock catalog's album ids), unchanged | — | n.a. |
| `mock/audio/[clip]` | GET | mock-only | path clip, `Range` | allow-list (clip names) + range regex, unchanged | — | n.a. |
| `mock/spotify/authorize` | GET | mock-only | `?redirect_uri&code_challenge&code_challenge_method&state&scope` | none → full | — | n.a. |
| `perform/crowd/[token]` | GET | ours | path token, `?screen` | regex → full (`isShareToken`, `parseQuery`; a malformed `screen` is now a 400 instead of ignored) | — | n.a. (public, by token) |
| `perform/sessions/[id]/crowd-token` | POST, DELETE | ours | path id, body | full → full | — | yes |
| `perform/sessions/[id]/crowd` | PUT | ours | path id, body | full → full | — | yes |
| `perform/sessions/[id]/events` | POST | ours | path id, body | full → full | — | yes |
| `perform/sessions/[id]/requests/[requestId]` | PATCH | ours | path ids, body | full → full | — | yes |
| `perform/sessions/[id]/requests` | GET, POST, PUT, DELETE | ours | path id, body | full → full | — | yes |
| `perform/sessions/[id]` | GET, PATCH | ours | path id, body | full → full | — | yes |
| `perform/sessions` | GET, POST | ours | `?gig`, body | full → full | — | yes |
| `placeholders` | GET | ours | `?kind` | none → full (an unknown kind is now a 400, not tracks) | — | n.a. (no per-visitor data) |
| `plan/candidates` | POST | ours | body | full → full — main agent | `candidates` | yes (a refused id just loses its lists) |
| `recommendations/bridge` | POST | recs | body, query | none (coordinated, not ours) | — | n.a. |
| `recommendations/from-favorites` | POST | recs | body | none (coordinated, not ours) | — | n.a. |
| `recommendations/next-track` | POST | recs | body, query | none (coordinated, not ours) | own in-memory guard | n.a. |
| `review` | GET | ours | — | no input | — | yes |
| `setlists/[id]` | GET, PUT, DELETE | ours | path id, body `{ name, tracks[] }` | none → full (a non-uuid id used to reach Postgres and come back as a 500 with its error; now 404 before any query) | — | yes |
| `setlists` | GET, POST | ours | body `{ name, tracks[] }` | none → full (`savedSetlistSchema`: name 1–200 chars, 1–1000 rows, integer positions; empty/synthetic row ids kept) | — | yes |
| `share/[token]` | GET | ours | path token | regex → full (`isShareToken`) | — | n.a. (public, by token) |
| `spotify/features` | GET, POST | ours | body, query | none → full | `features` | n.a. |
| `spotify/recently-played` | GET | ours | — | no input | `metadata` | n.a. (Spotify cookie) |
| `spotify/search` | GET | ours | `?q` | none → full | `search` | n.a. |
| `studio/suggest` | POST | phases 10–18 | body | full (`AssistInputSchema`; coordinated, not ours) | own daily caps (per visitor + global) | n.a. |
| `taste/listening` | POST, DELETE | ours | body, `?source` | full → full — main agent | `listening` | yes |
| `taste/reset` | POST | ours | — | no input | — | yes |
| `taste` | GET, PUT | ours | body `{ answers }` | full → full | — | yes |
| `tracks/analysis` | POST | ours | body | none → full | `features` | n.a. |
| `tracks/artwork-wall` | GET | ours | query | none → full | `metadata` | n.a. |
| `tracks/essentia` | POST | ours | body | none → full | `features` | n.a. |
| `tracks/metadata` | POST | ours | body | none → full | `metadata` | n.a. |

## Totals

71 route files: 63 ours, 4 mock-only (ours) and 4 coordinated (3 recs, 1 phases 10–18).

| Of the 67 routes we own | Before (Phase 7 head) | After 8a (Zod pass + pipeline fork) |
| --- | --- | --- |
| Every input validated with Zod (*full*) | 33 | 55 |
| No input to validate | 9 | 9 (incl. `spotify/recently-played`) |
| Path token checked by a regex only (share, backup pull, crowd, 2 × guest) | 5 | 0 |
| Read by hand, wholly or partly (*none / partial*) | 18 | 1 (`auth/account` GET: `?provider` against the configured allow-list, `?return_to` through `safeReturnTo`) |
| Mock allow-list (artwork, audio) | 2 | 2 |

Rate limits: before 8a, 6 handlers (guest request / party / react; backup export / restore / pull). After: those 6, plus 8 handlers in the main agent's pass (`research`, `festival`, `candidates`, `listening`, `playlist`, `signInEmail`, `backupToken` × 2), plus 9 provider routes (`search`; `features` on features GET + POST, analysis and essentia; `metadata` on metadata, artwork-wall and recently-played; `preview`).

**New in the 8a Zod pass**
- Helpers: `parseQuery(request, schema)` next to `parseJsonBody` in `lib/gigs/http.ts` (one 400 format for bodies and query strings), `oauthCallbackParams` in `lib/spotify-oauth.ts`, `savedSetlistSchema` in `lib/setlist.ts`, and `isShareToken` now Zod-backed (`lib/share-tokens.ts`).
- Route tests for bad input:
  - `app/api/setlists/setlists-routes.test.ts`: 10 bad bodies on POST and PUT, 3 bad ids on GET/PUT/DELETE, and the round trip with empty and synthetic row ids.
  - `app/api/favorites/route.test.ts`: 5 bad bodies, none of which wipe the list; lenient legacy rows; the body `client_id`.
  - `app/api/history/route.test.ts`: 5 bad bodies.
  - `app/api/placeholders/route.test.ts`.
  - The crowd `?screen` cases in `app/api/perform/crowd-routes.test.ts`.
  - The OAuth start/callback and mock consent cases in `app/api/me/spotify/spotify-routes.test.ts`.
  - The account callback and mock link cases in `app/api/account/account-routes.test.ts`.
  - `oauthCallbackParams` in `lib/spotify-oauth.test.ts`.
