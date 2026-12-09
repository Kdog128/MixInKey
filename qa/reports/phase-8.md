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
| `GET /api/spotify/search`, `POST /api/spotify/features`, `/api/tracks/*`, `POST /api/deezer/preview` | `search`, `features`, `metadata`, `preview` | see "Pipeline reliability" | none |
| guest request / party / react, backup export / restore / pull | Phase 5c / 6 limiters (now in `lib/rate-limit.ts`) | unchanged | yes |

- **Tests.** `app/api/rate-limited-routes.test.ts` covers each route: once its IP is over the policy, it answers 429 with `Retry-After` and the policy's message, while another IP still reaches the route. It also checks the per-address email limit across IPs and that bad input is refused before it counts. `lib/rate-limit.test.ts` adds 6 tests: the window, per route, per key, the global cap, the IP fallback, and the scale in mock mode only.
- **What the user sees.** The UIs already show the JSON `error`, which for a 429 is the policy's sentence: Dig's toasts, Festival Match's error line, and Settings' inline errors.

### Secrets

`docs/SECRETS.md` lists the 40 environment variables:
- for each one: secret, public or config; where it's read; and which phase or track added it;
- the flagged ones: `SUPABASE_SECRET_KEY`, `RAPIDAPI_KEY`, and `SPOTIFY_CLIENT_SECRET` (readable in Vercel);
- one found in this pass: **`GETSONGBPM_API_KEY` was printed in full in every server log at module load**, since the baseline;
- the client-bundle check and the server-log audit;
- a note asking the owner to check RLS on the legacy tables. The anon key is public, and the app only uses it for Realtime.
- a per-key **rotation checklist**: where to rotate, which Vercel scopes to update, the redeploy, how to verify, and when to revoke the old key.

Nothing was rotated.

## 8a — Coordinated with other agents

Posted on Kdog128/MixInKey#25 (issuecomment-7557368758). We didn't edit their files.
- **Recs:**
  - `app/api/recommendations/{bridge,next-track,from-favorites}` have no Zod schemas.
  - `bridge` and `from-favorites` have no rate limit; we offered `limitRoute`.
  - Our `lib/http/backoff.ts` and their `lib/recs/limiter.ts` both exist; it's their call whether to share one.
  - `lib/lastfm.ts` logs error 6 ("artist could not be found") as an API error.
- **Phases 10–18:** `app/api/studio/suggest` keys its per-visitor daily limit on a raw client header. A fresh uuid on each request gets a fresh allowance, so only the global cap holds.
- **Compatibility dashboard:** `components/compatibility-card.tsx` on `main` (142182f) still has the 3 tsc errors, so `typescript.ignoreBuildErrors` stays.
