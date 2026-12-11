# Accounts setup (Supabase Auth)

How to turn on optional accounts (Phase 7b) for MixInKey. Until you do,
production behaves exactly as before: the Settings page shows no Account card,
nothing talks to Supabase Auth, and every visitor stays in guest mode.

**Status:** built and tested end to end in mock mode only (a mock Supabase Auth
and the mock database's emulation of the claim). The claim function itself is
tested on a real local Postgres 15 (`pnpm test:db`), including concurrent
claims from two sessions. It hasn't run against your Supabase project, because
the build VM has no keys and migrations are never applied to production by
this run. The first real sign-in is the test.

## What it does

- **Guest mode stays the default.** A visitor's data lives under the browser's
  random `client_id` (localStorage `dj-companion-client-id`), as before. A
  visitor who never signs in sees no difference.
- **Sign-in** is Supabase Auth with PKCE: an emailed magic link, and optionally
  OAuth providers (Google, GitHub, …). Both land on
  `/api/auth/callback/account?code=…`; the server swaps the code (with the PKCE
  verifier it kept in a 15-minute sealed cookie) for a session.
- **The session** is one sealed (AES-256-GCM), httpOnly, SameSite=Lax cookie,
  `mik_account` (180 days): access token, refresh token, user id and email.
  Tokens never reach browser JavaScript, client bundles or logs. No Supabase
  client library runs in the browser and nothing is in localStorage. Routes
  that act for the account refresh the access token a minute before it expires
  and then ask Supabase who it belongs to (`GET /auth/v1/user`) — that's the
  JWT verification: signature, expiry and a revoked session are Supabase's to
  judge. A session Supabase rejects is dropped.
- **The claim** (Settings → Account, after sign-in) is a one-time move of the
  browser's guest data onto the account, always with a preview of counts and a
  confirm step:
  - **First device:** "Claim this browser's data". The browser's `client_id`
    becomes the account's **canonical id**. Nothing moves; the rows simply
    belong to the account from now on.
  - **Another device**, when the account already has data:
    - **Use my account's data here** (adopt): the browser switches to the
      canonical id. Its own guest data isn't touched — it stays under the old
      id, which the browser remembers and goes back to on sign-out. No
      database write.
    - **Merge into my account**: the device's rows move to the canonical id
      (its `client_id` is rewritten; row ids and links between rows stay the
      same, so share links keep working). Where both sides have the same
      thing — a favorite of the same track, or a taste profile — the
      account's wins and the device's copy stays behind under the old id
      (reported as "kept"); nothing is deleted.
    - A device with no guest data just switches (adopt), after a confirm.
  - **Sign out** ends the Supabase session and the cookie. The browser goes
    back to its remembered guest id, or to a fresh empty one when its data
    now lives in the account. Sign in again to get the account's data back.

### Guarantees of the claim

The claim runs in Postgres as `claim_client_data(user_id, client_id, mode)`
(security definer, `search_path ''`, executable by `service_role` only). The
route `POST /api/account/claim` validates its body with Zod, takes the
visitor id from the `x-client-id` header, checks the browser's claim key (below),
verifies the user's session with Supabase, and calls the function with the
secret key and the verified user id.

| Guarantee | How | Tested by |
| --- | --- | --- |
| Atomic | one function call is one transaction | `pnpm test:db` |
| Race-safe | transaction-scoped advisory locks on the account, then on the visitor id (always in that order, so no deadlocks): two tabs or two devices claiming at once run one after the other and the second sees the first's result | `pnpm test:db` runs three two-session races: two accounts on one visitor id (second waits, gets `taken`), one account's two devices claiming first at once (one canonical id, the other `needs_merge`), two tabs merging the same device (second gets `already`, rows moved once) |
| Idempotent | a repeat by the same account answers `already` with the recorded result (same counts, same `claimed_at`) and changes nothing | `pnpm test:db`, Vitest (mock + routes), e2e `accounts.test.mjs` |
| Exclusive | `client_claims` has one row per claimed visitor id, ever (primary key); another account gets `taken`; `account_links` has unique keys on both the account and the canonical id — these hold even if something bypassed the locks | `pnpm test:db` |
| Covers everything | every per-visitor table: the backup's tables (`lib/backup/format.ts` `BACKUP_TABLES`; set tracks follow their set) plus `share_tokens`, `research_runs` and `festival_lookups` | `pnpm test:db` checks that every `public` table with a `client_id` column is covered |
| Private | RLS on both new tables: a signed-in user reads only their own link and claims; anon reads nothing; nobody but the function writes; the preview never reveals another account's counts | `pnpm test:db` |
| Only the id's own browser | a visitor id is a bearer id, so knowing one isn't enough to claim it. Each browser keeps a random claim key next to its id (localStorage, never in a URL) and registers its SHA-256 in `visitor_claim_keys` (`20261211000000`) on its first page; the first key registered for an id stays. The claim, a merge and the preview need the matching `x-claim-key`, else 403 and nothing changes. An id that hasn't been back since this shipped is registered by the first claim that brings a key | Vitest (routes: a stranger's account with the id gets 403 for claim and merge and no preview), `pnpm test:db` (server-only table, first registration stays) |

Mock mode runs the same rules in `lib/mock/db/claim.ts` (one synchronous call
can't interleave with another, which stands in for the locks), unit-tested
with concurrent `Promise.all` claims.

**Claimed ids are bound to the account (Phase 8).** Once a `client_id` is
claimed (it's in `client_claims`: the account's canonical id, or a device id
merged into it), every route that reads visitor data accepts it only with that
account's sealed `mik_account` cookie (`lib/account/visitor.ts`). A request
without it — a stranger replaying the id, or this browser after its session
ended — gets a 401 `{ code: "account_required" }` and no data; the app shows a
toast and Settings offers to sign in again or start fresh as a guest. Guest
(unclaimed) ids are unchanged bearer ids. The database holds the same line
for the public anon key: from `20261209110000_claimed_ids_need_account.sql`,
RLS treats a claimed `x-client-id` as no id unless the request carries the
claiming account's Supabase Auth JWT, so PostgREST with the anon key and a
claimed id opens nothing (`qa/db/assertions-claimed-ids.sql`). The app's
binding is off while `ACCOUNTS` is off or the migration isn't applied, so turning accounts off never locks
anyone out of their data. A claim made on one server instance binds on the
others within 15 s (the "not claimed" answer is cached that long).

## 1. Apply the migration

Apply in order, after the earlier ones (`20261209010000_playlist_scan_cache.sql`
→ `20261209020000_cycle_gigs.sql` → `20261209020100_cycle_dig.sql` →
`20261209020200_cycle_perform.sql` → `20261209020300_cycle_share.sql` →
`20261209030500_dig_research_state.sql` → `20261209040000_review_share.sql` → `20261209045000_festival_lookups.sql` (Festival Match, same PR)):

- `supabase/migrations/20261209046000_accounts_claim.sql` — additive: two
  tables (`account_links`, `client_claims`) with RLS, and three functions
  (`client_data_counts`, `account_claim_preview`, `claim_client_data`).
- Later, in `qa/RELEASE_PLAN.md`'s order: `20261209080000_accounts_claim_all_tables.sql`
  (the claim covers every table with a `client_id`) and
  `20261209110000_claimed_ids_need_account.sql` (RLS: a claimed id needs its
  account's session).

Until it's applied, a signed-in DJ sees "Claiming data needs this site's
database update" and keeps working in guest mode.

## 2. Supabase Auth settings (Dashboard → Authentication)

1. **Sign In / Providers → Email:** enabled. "Confirm email" can stay on (the
   magic link confirms it). Leave "Secure email change" on.
2. **URL Configuration:**
   - **Site URL:** `https://mixinkey.vercel.app`
   - **Redirect URLs** (allow-list; the app always asks for
     `<origin>/api/auth/callback/account`):
     - `https://mixinkey.vercel.app/api/auth/callback/account`
     - `http://127.0.0.1:3000/api/auth/callback/account` and
       `http://localhost:3000/api/auth/callback/account` (local development)
     - Vercel previews, if you want sign-in there:
       `https://*-<your-vercel-scope>.vercel.app/api/auth/callback/account`
3. **Emails → Magic Link template:** keep `{{ .ConfirmationURL }}` (the
   default). With PKCE, Supabase sends the browser to the redirect URL with
   `?code=…`.
4. **Rate limits:** the built-in email service sends only a few emails an
   hour. For real use, set up custom SMTP (Authentication → Emails → SMTP) and
   raise "Rate limit for sending emails". The app shows "Too many sign-in
   emails just now" on a 429.
5. **OAuth providers (optional):** enable each one in Sign In / Providers with
   that provider's client id and secret, and add Supabase's callback
   (`https://<project-ref>.supabase.co/auth/v1/callback`) in the provider's
   console. Then list them in `ACCOUNT_OAUTH_PROVIDERS`.

## 3. Environment variables (Vercel → Settings → Environment Variables)

| Variable | Value | Notes |
| --- | --- | --- |
| `ACCOUNTS` | `1` | Turns accounts on. Anything else (or unset) keeps them off. Mock mode has them on unless `ACCOUNTS=0`. |
| `ACCOUNT_SESSION_SECRET` | 32+ random characters (`openssl rand -base64 48`) | Seals the `mik_account` cookie. Server only — never `NEXT_PUBLIC_`. Rotating it signs everyone out. |
| `ACCOUNT_OAUTH_PROVIDERS` | e.g. `google,github` | Optional. Supabase provider ids to offer next to the email link. |
| `NEXT_PUBLIC_SUPABASE_URL` | already set | The project URL; Auth lives at `<url>/auth/v1`. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | already set | Sent as `apikey` to Supabase Auth (the publishable key works too). |
| `SUPABASE_SECRET_KEY` | already set | The claim RPCs run with it, server side. |

Until `ACCOUNTS=1` and the secrets are set, the Account card says which env
var names are missing (never their values) and sign-in routes answer 503.

## 4. Check it

1. Deploy, open Settings → Account, enter your email, click the link in the
   email. You land on Settings, signed in.
2. The card previews what this browser has (gigs, sets, pool tracks, …). Claim
   it and confirm.
3. On another browser or device, sign in with the same email: choose "Use my
   account's data here" (or "Merge into my account" if that browser has guest
   data worth keeping). Your gigs appear there.
4. In Supabase's table editor, `account_links` has one row for you and
   `client_claims` one row per browser you claimed or merged.

## Routes

| Route | What |
| --- | --- |
| `POST /api/auth/account` `{ email, return_to? }` | Sends the magic link (mock mode answers the link as `mock_link`) |
| `GET /api/auth/account?provider=google` | Redirects to an OAuth provider |
| `GET /api/auth/callback/account` | Swaps the code for the session, back to Settings with `?account=signed_in` (or `denied` / `state` / `failed`) |
| `GET /api/account` | Flag, who's signed in, and the claim preview for this browser's `x-client-id` |
| `DELETE /api/account` | Sign out |
| `POST /api/account/claim` `{ mode: "claim" \| "merge" }` | The claim (401 signed out, 409 taken, 503 before the migration) |
| `GET /api/mock/account/verify` | Mock mode only: plays the email click |

Code: `lib/account/` (`model.ts`, `supabase-auth.ts`, `session.ts`, `store.ts`,
`client.ts`), `components/settings/account-card.tsx` +
`account-claim.tsx`, the mock Auth in `lib/mock/providers/supabase-auth.ts` and
the claim emulation in `lib/mock/db/claim.ts`.
