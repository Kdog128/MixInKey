# Phase 7 report — Integrations

Branch `murmur/phase-7-integrations` (from `murmur/phase-6-review`; `origin/main` and `origin/murmur/phase-6-review` had nothing new when Phase 7 started). Kdog128/MixInKey#24 (Phase 6) is still open, so the Phase 7 PR will stack on `murmur/phase-6-review`. Phase 7 is built in two passes:

- **7a** (this section): Spotify sign-in, and Last.fm personalization.
- **7b**: optional Supabase Auth accounts with the `client_id` claim, SoundCloud/Hypeddit links, Festival Match, the Beatport wishlist recorded as Phase 15's, and the PR.

## 7a — Spotify sign-in (PKCE) + Last.fm personalization

No migration. Tokens live in a sealed cookie and the listening signals are a new key in `taste_profiles.learned`. No new dependency: sealing uses `node:crypto`. Everything Spotify is behind **`SPOTIFY_OAUTH=1`**, which is off in production and on by default in mock mode. Setup for the owner is in `docs/SPOTIFY_SETUP.md`.

### Why recently played answered 401

`components/track-search.tsx` calls `GET /api/spotify/recently-played` every time an empty search box gets focus. Two things made that a 401, and a console error, every time:

1. **Nobody ever had a user token.** An authorization-code flow existed (`/api/auth/spotify`, client secret, no PKCE), but nothing in the UI linked to it, so the route answered 401 to every visitor by design (BASELINE issue 6).
2. **A connected session would have dropped to 401 after an hour anyway.** The access-token and expiry cookies were set with `maxAge = expires_in`. The browser deleted them the moment the token expired, so `getUserAccessToken()` returned null at `if (!accessToken)`. The refresh branch only ran in the last 30 seconds before expiry, so the 30-day refresh-token cookie was effectively never used.

**The fix:**
- One sealed session cookie that lives as long as the refresh token (180 days; Spotify's refresh tokens expire 6 months after first authorization). The access token inside it is refreshed a minute before it expires, and concurrent refreshes on one instance share a single request.
- "Not connected" is now a quiet `200 { tracks: [], connected: false }` instead of an error.
- The search box only asks for recently played when the shared status says a Spotify account is connected.
- The base run of the pairs logged the 401 as its only console error. The head run logged none.

### What changed, and why

1. **Sign-in: authorization code + PKCE.** Code is in `lib/spotify-oauth.ts` and `lib/spotify-session.ts`.
   - **PKCE:** an S256 challenge from a 64-byte verifier, a `state` check, and a same-site return path. The verifier, state and return path wait in a second sealed cookie (`mik_spotify_login`, path `/api/auth`, 10 minutes).
   - **No client secret in sign-in.** The token exchange and refresh send `client_id` + `code_verifier`.
   - **Scopes:** `user-read-recently-played`, `user-top-read`, `playlist-modify-public`, plus `playlist-read-private`, which the recs engine's What's Next already used to read the DJ's own playlists. `playlist-modify-private` is not requested: exports are public playlists for the Soundiiz hand-off.
   - **Loopback origin:** `requestOrigin` builds redirect URIs and redirects from the Host / X-Forwarded headers. Next's `nextUrl` rewrites 127.0.0.1 to localhost, which split the cookies in the first route test and would break Spotify's loopback redirect URI (Spotify refuses `localhost`).
   - **Routes:**
     - `GET /api/auth/spotify?return_to=` (404 with the flag off; 503 naming missing env vars)
     - the callback (`?spotify=connected|denied|state|not_allowlisted|failed`)
     - `GET/DELETE /api/me/spotify` (status, disconnect; never tokens)
2. **Token storage: one sealed httpOnly cookie** (`mik_spotify`, AES-256-GCM, key from `SPOTIFY_TOKEN_SECRET`). It is not a server-side store keyed by `client_id`, for three reasons:
   - `client_id` sits in localStorage and travels as a header, so it isn't a secret. Anyone who learned one would get that visitor's Spotify.
   - A table would need a migration that production doesn't have.
   - A cookie is stateless on Vercel.

   Tokens never reach browser JavaScript (`document.cookie` can't see the cookie, which the e2e asserts), client bundles (checked by grep, see Numbers) or logs. The app-token log line that printed an 8-character token prefix (`lib/spotify-auth.ts`) no longer does. `getUserAccessToken()` keeps its signature for the recs engine.
3. **Settings → Spotify** (`components/settings/spotify-connection.tsx`):
   - Connect, or Reconnect when a scope is missing.
   - "Connected as …", **Update top artists**, **Disconnect** (with the note to also remove the app on Spotify's Manage apps page).
   - The Personal-tier note: only the owner and up to 5 allow-listed accounts can connect.
   - With the flag on but env vars missing, it lists the missing names.
   - A sign-in that lands back on any page shows a toast explaining the outcome (`SpotifyReturnToast` in the app shell, `takeSpotifyReturn`). On success it also pulls the top artists into the taste profile.
4. **Recently played in search.** Click into an empty search box anywhere (Compatibility, Set Planner, brief composer…) and the last 8 plays open under "Recently Played". Typeahead works as before without a connection. If typing starts while the list loads, the search keeps the dropdown.
5. **Genres from `/me/top/artists`** go into the taste profile's learned signals as `learned.listening.spotify`, labelled "Spotify top artists · last 6 months". They shape research prompts and bench ranking, show on Taste under "From your listening", can be removed per source, and are cleared by Reset. Personal-tier apps may get artists without `genres` (`qa/SPOTIFY_ACCESS.md`); those borrow Last.fm tags for the top 8.
6. **Personal seeds** (`lib/spotify-user.ts`):
   - `personalSeeds()` returns recently played, then short-term top tracks, one entry per track, with BPM/key from `tracks_cache` where known. `GET /api/me/spotify/seeds` exposes the same list.
   - `personalContext()` returns the seeds plus the user token. It never throws, and the seeds are memoized per Spotify user for 10 minutes.
   - Our candidate requests pass this through `lib/recs-client.ts` only, via `seedRuns`. The DJ's first recent/top track with a BPM and key takes the last of the 3 seed slots, labelled "Your Spotify: …", and the token goes to the engine's own-playlists path (`recommendNextTracks({ userToken })`).
   - That covers `/api/plan/candidates` (Plan fits, gap fill, Perform off-plan, Chill rolling recs) and Dig refill. Refill only gets the seeds when its step runs inside the DJ's request; otherwise it gets nothing.
   - `lib/recs/` and the bridge code are untouched. The recs agent was told the seeds exist for their bridges ([comment on Kdog128/MixInKey#24](https://github.com/Kdog128/MixInKey/pull/24#issuecomment-7554558080)).
7. **Export to a Spotify playlist.** Phase 4's export dialog (gig Prep and Set Planner) has **Send to Spotify**:
   - It makes a new public playlist on the DJ's account with `POST /me/playlists`, then adds tracks with `POST /playlists/{id}/items`, 100 per request. These are the February 2026 endpoints, checked against Spotify's changelog.
   - The result shows **Open in Spotify** and lists the tracks with no Spotify id (iTunes picks, Rekordbox imports, local files).
   - The copy names the step: "Step one of Spotify → Soundiiz → Beatport". Without a connection the target is a Connect link back to the same page.
   - It doesn't tick the Prep checklist's "Export done", which is about the Rekordbox/USB files.
8. **Clear errors** (`userErrorFrom`):

   | Spotify answer | Code | What the DJ sees |
   | --- | --- | --- |
   | 401 | `expired` | The session is cleared and the DJ is shown as not connected |
   | 403 | `not_allowlisted` | "Spotify refused this account … only its owner and up to 5 allow-listed accounts …" |
   | 403 mentioning a scope | `scope` | Asked to reconnect |
   | 429 | `rate_limited` | "Try again in N seconds", with `Retry-After` |
   | 429 `QUOTA_EXCEEDED` | `rate_limited` | Says so; not retried |
   | anything else | `failed` | "Spotify didn't answer…" |

9. **Last.fm `user.getTopArtists`.** Built by a helper fork against a fixed interface and merged at 469aec8.
   - **Fetch:** `lib/lastfm-user.ts` gets the top artists and parses Last.fm's one-or-many shapes. Genres come from the artist tags of the top 8, with catch-alls like "electronic" and "dance" left out.
   - **Taste signals:** `learned.listening.lastfm`. Artists lean in by 2 / 1.5 / 1 by rank; when both sources list an artist, the stronger one counts. Genres are worth 0.5 per artist, up to 2.
   - **Route:** `POST /api/taste/listening` takes `{ source: "lastfm", username, period }` or `{ source: "spotify" }`. `DELETE ?source=` removes one source.
   - **Settings → Last.fm card:** username, period, Sync, Remove.
   - **It degrades gracefully:**
     - no `LASTFM_API_KEY`, or an invalid key → 503 `no_key` with a message;
     - unknown user → 404 "There's no Last.fm user called …";
     - private profile → `failed`;
     - no scrobbles in the period → 422.
10. **Mock mode** covers the whole flow:
    - a mock consent page (`/api/mock/spotify/authorize`) with Agree / Cancel. It accepts only this app's callback as `redirect_uri`.
    - a mock token endpoint that verifies the PKCE verifier against the challenge carried in the code, and returns the granted scopes on refresh;
    - mock `/me`, recently played, top artists and tracks, playlist create, and add-items (400 above 100 uris);
    - Last.fm `user.gettopartists`: every username works except ones containing "nobody".

    `MOCK_FAIL=spotify:403` or `spotify:429` exercises the errors.

### Before/after pairs

Both sides ran in mock mode with the same clock (2026-12-09 21:30 PT), seed and per-scene visitor (`qa/run-capture.sh --phase=phase-7a --pairs --skip-capture --base-mock --base-dir=/home/murmur/wt-phase7-before --base-ref=origin/murmur/phase-6-review`; scenes `phase-7a` in `qa/scenes.mjs`). The base is Phase 6 (`origin/murmur/phase-6-review` at 589d844). In each after shot, the scene connects through the mock consent page first.

| # | Change | Viewport | Upload |
| --- | --- | --- | --- |
| 01 | **Settings gets listening connections:** Spotify (connected as the mock DJ, Update top artists, Disconnect, the allow-list note) and Last.fm (djkyn synced, 12 top artists) above Backup & restore. Before: Settings with Backup & restore only | desktop 1440×900 | [01-settings-connections](https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/8c21a088-72a3-4acf-8488-7c3e697003ec) |
| 02 | **Recently played fills the empty search box** once Spotify is connected. Before: focusing it asked the route, got a 401 and opened nothing | desktop 1440×900, clipped to the search | [02-search-recently-played](https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/d7686dac-94af-40c1-b051-0b5adc21f025) |
| 03 | **The export dialog's Send to Spotify** target, after making the playlist ("Set" is on Spotify with 8 tracks · Open in Spotify). Before: the same dialog without it | desktop 1440×900, clipped to the dialog | [03-export-spotify](https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/c2062b20-cfdc-4f04-b6ee-29a220c4cd59) |
| 04 | **Taste's "From your listening":** Spotify top artists · last 6 months and Last.fm · djkyn · last 12 months, each with its artists, genre weights and Remove. Before: the learned card ends at "From your sets" | desktop 1440×900, clipped to the card | [04-taste-listening](https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/32861cda-acdf-4e5f-9c05-24bc0261350a) |

I inspected every composite before uploading it; the raw halves are in `qa/screenshots/phase-7a/`, which is gitignored. Two shots were redone:

- The first export shot failed a step because the "Playlist on Spotify" toast is also a dialog. The scene now finds the Export dialog by name and dismisses the toast.
- In pair 02 the rotating placeholder hint differs between the halves (Peggy Gou vs Calvin Harris). That's the existing animated placeholder, not a change.

Pair 04's before shows the whole learned card because the base page is short; the after is scrolled to "From your sets", where the new group starts.

Console (`qa/console/phase-7a-pairs.log`): the base logged the recently-played 401 and its console error; the head logged no console errors.

### Numbers

| Check | Phase 6 | 7a |
| --- | --- | --- |
| Console errors focusing an empty search box (pairs run) | 1 × 401 per focus | 0 (no request unless connected) |
| Vitest | 1429 + 2 todo | 1468 + 2 todo (128 files) |
| `pnpm test:db` | 210 | 210 (no migration) |
| E2E | 76 | 78/78 (`E2E_SERVER=start`, production build in mock mode; +2: `spotify`, `lastfm`), and again for `spotify`, `lastfm`, `backup` after the last Settings change |
| Lint | 0 errors / 19 warnings | 0 errors / 19 warnings |
| tsc | 3 (compatibility-card) | 3 (compatibility-card) |
| Secrets in `.next/static` (after `pnpm build`) | — | 0 files mention `SPOTIFY_CLIENT_SECRET`, `client_secret`, `SPOTIFY_TOKEN_SECRET`, the mock cookie key, `mik_spotify`, `aes-256-gcm` or `LASTFM_API_KEY`; the one chunk with `code_verifier` / `refresh_token` is supabase-js’s own auth client (already shipped for Realtime), not ours |

### Limits

- **Mock mode only.** Nothing here has run against real Spotify or Last.fm credentials, because the VM has no keys. `docs/SPOTIFY_SETUP.md` has the dashboard, redirect URI, allow-list and env steps, plus how to probe with `scripts/check-spotify-access.mjs`. The first real sign-in is the test.
- **Personal tier:** only the owner and 5 allow-listed Spotify accounts can connect. Everyone else gets the explained 403.
- **Spotify gives no BPM/key**, so a personal seed works only when `tracks_cache` already knows the track. Recently played and top tracks still show either way.
- **Exports are public playlists** (scope `playlist-modify-public`).
- **Disconnect** forgets the connection in this browser only. Spotify has no revoke endpoint, so the DJ removes the app on Spotify's Manage apps page.
- **Chill mode's Web Playback SDK seam** (`NEXT_PUBLIC_SPOTIFY_PLAYBACK`) is still unwired. It needs the `streaming` scope and a token in the browser, which this design keeps out.
- **Personalized bridges** are partial. The seeds are exposed, and our own candidates use them, but the bridge cards are the recs agent's to wire.

## 7b — Accounts with a one-time data claim, SoundCloud/Hypeddit links, Festival Match

Two migrations, in apply order:

1. `supabase/migrations/20261209045000_festival_lookups.sql`: the Festival Match lookup ledger and URL cache.
2. `supabase/migrations/20261209050000_accounts_claim.sql`: accounts and the claim.

 No new dependency: Supabase Auth is called over REST with `fetch`, and the session is sealed with 7a's `lib/sealed-cookie.ts`. Accounts are behind **`ACCOUNTS=1`**, which is off in production and on by default in mock mode. Setup for the owner is in `docs/ACCOUNTS_SETUP.md`.

### Accounts and the claim

**Design.** Guest mode is unchanged: a visitor's data lives under the browser's random `client_id`. Signing in (Supabase Auth with PKCE: an emailed magic link, or OAuth providers from `ACCOUNT_OAUTH_PROVIDERS`) stores the session in one sealed httpOnly cookie, `mik_account`. The server verifies it on every account route by asking Supabase who the access token belongs to (`GET /auth/v1/user`), after refreshing it when it's within a minute of expiry. The claim then works like this:

- **First device:** "Claim this browser's data". The browser's `client_id` becomes the account's **canonical id** (`account_links`). Nothing moves.
- **Any later device** sees both sides' counts and chooses:
  - **Use my account's data here** (adopt). The browser switches to the canonical id, with no database write. Its own guest id is remembered and comes back on sign-out.
  - **Merge into my account.** `claim_client_data(…, 'merge')` rewrites `client_id` on every per-visitor table. Row ids and the links between rows stay the same, so share links keep resolving. Where both sides have the same favorite, or both have a taste profile, the account's copy wins and the device's stays behind under the old id, reported as "kept". Nothing is deleted.
- **Every choice** shows a preview of counts and needs an explicit confirm. When the RPC is missing (production before the migration), the card says "needs this site's database update" and the browser stays in guest mode.

**Guarantees** (the function is `security definer`, `search_path ''`, and only `service_role` can execute it. `POST /api/account/claim` validates its body with Zod, takes the visitor id from `x-client-id` and the user id from the verified session):

| Guarantee | Mechanism | Evidence |
| --- | --- | --- |
| Atomic | one function call = one transaction | `pnpm test:db` |
| Race-safe | `pg_advisory_xact_lock` on the account, then on the visitor id, always in that order | three two-session races in `qa/db/test-migrations.sh`. A holder keeps its claim's transaction open for 1 s; the contender waits for it, then answers `taken` (two accounts, one id), `needs_merge` (one account's two devices claiming first at once) or `already` with the rows moved once (two tabs merging the same device) |
| Idempotent | a repeat answers `already` with the recorded result (same counts, same `claimed_at`) | `pnpm test:db`, Vitest (mock emulation + routes), e2e |
| Exclusive | primary key on `client_claims.client_id` (one claim per visitor id, ever); unique keys on `account_links` | `pnpm test:db` (a refused claim writes nothing; the keys hold without the locks) |
| Complete | every `public` table with a `client_id` column is counted and moved (`setlist_tracks` follow their set) | `pnpm test:db` asserts it against the schema |
| Private | RLS on both tables (own rows for `authenticated`, nothing for `anon`, no write policies); the preview never shows another account's counts; anon/authenticated can't execute the functions | `pnpm test:db` |

Mock mode emulates the same three functions in `lib/mock/db/claim.ts`. Each call runs to the end synchronously, which stands in for the locks. Its tests fire concurrent `Promise.all` claims.

**Judgment calls:**
- The session lives in our own sealed cookie, not `@supabase/ssr`. That means no new dependency, the tokens never sit in browser storage, and it matches 7a's Spotify session.
- Adopting needs no database write, so a device can switch without claiming anything.
- Signing out returns the browser to its remembered guest id, or to a fresh, empty one when its data now lives in the account. A shared computer therefore stops showing the account's data.
- **Known limit:** a claimed `client_id` stays a bearer id, exactly as in guest mode. Accounts add sync across devices, not a lock on the data. Binding claimed ids to their session on every route is listed for Phase 8's security pass.

### SoundCloud and Hypeddit links

Built in a helper worktree and merged (`phase-7b-links`).

- **Research:** it keeps the first SoundCloud and Hypeddit page it finds among a candidate's web sources when it trims them (4 per search, 6 merged), and the prompt asks for official pages. The links live in the existing `sources` jsonb, so there's no migration.
- **Host checks:** `lib/track-links.ts` re-checks every link each time it's shown. Allowed: https on `soundcloud.com` / `www.` / `m.` / `on.soundcloud.com` and `hypeddit.com` / `www.`. http is upgraded and the fragment is dropped. Rejected: look-alike domains, logins in the URL, ports, trailing dots, `javascript:`/`data:`, bare home pages and anything over 500 characters.
- **Where the pills show:** 20 px pills on the title line ("Listen on SoundCloud: <title>" / "Open on Hypeddit: <title>", new tab, `noopener noreferrer`, never a download) on:
  - pool and bench rows;
  - Set Planner rows of a gig's set (through the gig's pool and bench, because set rows store only a Spotify id);
  - the review's transitions;
  - the `/s/<token>` pool page, which exposes only the checked links.
- **Where they don't:**
  - `/t/<token>`: `shared_tracklist()` returns no sources, and changing it needs a migration.
  - The Spotify export's "missing" list: those tracks never came through research.
- **Mock data:** mock research cites SoundCloud on about 21 and Hypeddit on about 11 of the 101 catalog tracks.

### Beatport wishlist — coordinated with Phase 15

Not built here. The owner gave the Beatport cart and wishlist to the phases 10–18 track's Phase 15 (01:28Z). What this track provides:

- Phase 4's buy list (Beatport search links as HTML/CSV, only what the library scan didn't find).
- `toBuy` / `beatportSearchUrl` and the library match, for Phase 15 to build on.
- Since 7b, the plain explanation wherever the buy list is offered: "Beatport has no public API that lets other apps add tracks to your cart or wishlist, so MixInKey can't do it for you: each track links to a Beatport search, and you add it from there." It appears in the export dialog, Prep's library panel and the buy-list page's footer.

### Festival Match

Built in a helper worktree and merged (`phase-7b-festival`). The page is `/festival`, in Tools. Code: `lib/festival/` (README), `app/api/festival/**`, `components/festival/`.

- **Lineup in.** You can paste a lineup or give a festival page.
  - `parseLineup` splits acts on lines, commas, semicolons, bullets, pipes and spaced dashes.
  - "b2b", "b3b", "vs" and lower-case "x" split an act into the artists who play it. "&" never splits, because of duos and "& Friends" billings; scoring tries each side only when nobody knows the whole name.
  - Day, date and stage headers become each act's day and stage. Set times, bracketed notes and filler ("+ many more", "TBA") are dropped.
  - Acts are deduped by folded name, at most 150.
  - **Festival page:** the URL must be http(s), on a public host, without credentials, and not login-walled (Facebook, Instagram, Threads and X are refused). Then one Perplexity search reads the public lineup. MixInKey never fetches the page itself.
- **Score per artist** (`affinity.ts` + `match.ts`, pure, documented weights):
  - **The DJ's own data**, within ±6:
    - Spotify/Last.fm top artists: 3 / 2.5 / 2 by rank (`learned.listening`).
    - 🔥/🧊 in Dig: 0.6 × score.
    - Played sets from the perform logs: 0.5 + 0.5 per set, at most 3.
    - Crowd taps: +1 / −1.5.
    - Review ratings: ±0.5.
    - Never / always lists: ∓/± (1.5 + 0.5 per track), at most 3.
    - Favorites: 0.5 each, at most 1.5.
  - **Last.fm similar artists the DJ knows** (`artist.getSimilar`, through our `lib/lastfm.ts`): 0.35 × match × affinity. At most +1.5 (+1 when the DJ's own data already speaks about the artist), at least −1.
  - **Their sound:** Last.fm tags against the taste profile's style weights (quiz, learned styles, listening genres), 0.75 × the sum, between −1.5 and +2.
  - An act scores as its best artist.
- **Tiers:**
  - **must-see** at 2.5 or more;
  - **skip** at −1 or less, or when nothing ties the artist to the DJ and their known sound scores 0 or less;
  - **maybe** otherwise. That includes every artist nobody knows anything about: a low-confidence "No data on them yet", never a skip.
- **Confidence:** 1 per kind of direct signal, + 0.5 per similar artist that moved the score (at most 1), + 0.5 for a known sound. High at 2.5 or more, medium at 1 or more, else low.
- **Costs:**
  - **The Dig caps:** a festival-page lookup is one Perplexity search, recorded in `festival_lookups`, and `lib/dig/caps.ts` counts those rows next to research runs (`DIG_DAILY_CAP_PER_VISITOR`, `DIG_DAILY_CAP_GLOBAL`).
  - **The cache:** a looked-up page (normalized URL) is reused for any visitor for `DIG_CACHE_TTL_HOURS` without searching.
  - **When lookups pause:** no key, a hit cap or the missing migration shows the existing "research is paused" box.
  - **Pasting is free:** it never spends anything and always works.
  - **Last.fm** looks up the first 60 artists, 6 at a time, cached for a day.
- **Degrades:** before the migrations every source reads as empty, so production still matches on favorites. Without `LASTFM_API_KEY` the match uses only the DJ's own data.
- **Judgment calls:**
  - The festival lookup needed its own small table: a dig's research run needs a gig, and the caps need a durable ledger.
  - The helper named it `20261209050500`; it's renamed to `20261209045000` so it applies before the accounts migration, whose claim also moves its rows.
  - Similar-artist evidence alone gives a maybe, never a must-see.
  - The DJ's top listening artists weigh more here than in Dig's ranking.

### Before/after pairs (7b)

Both sides ran in mock mode with the same clock (2026-12-09 21:30 PT), seed and per-scene visitor. The command was `qa/run-capture.sh --phase=phase-7b --pairs --skip-capture --base-mock --base-dir=/home/murmur/wt-phase7-before`, with scenes `phase-7b` in `qa/scenes.mjs`. The base is Phase 6 (`origin/murmur/phase-6-review` at 589d844). None of them looks like a 7a pair:

- the account pair is the phone layout of the Account card (7a's Settings pair was the desktop page top);
- the buy-list pair is a tight crop of the export dialog's format list (7a's was the Spotify target at the dialog's foot).

| # | Change | Viewport | Upload |
| --- | --- | --- | --- |
| 01 | **Settings → Account: claim with preview + confirm.** Signed in through the mock magic link; the card previews this browser's 7 gigs, 2 sets, 134 pool tracks, 10 bench tracks, 6 favorites… and asks "Claim … for dj.kyn@example.com? This is a one-time move" before anything happens. Before: Phase 6 Settings (Backup & restore only) | phone 390×844, scrolled to the card | [01-account-claim-preview](https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/08f1f129-b6c8-41bb-a7cf-e979b3857d0a) |
| 02 | **SoundCloud / Hypeddit link-outs on pool rows** (Blue Light Friday, rows 27–30: SoundCloud on Two Step Romance and Pager, Hypeddit on Flip the Script). Before: the same rows without them | desktop 1440×900, clipped to the rows | [02-pool-link-outs](https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/100648d7-0963-483b-868f-c1531a1c0705) |
| 03 | **The buy list explains Beatport's limit** ("Beatport has no public API that lets other apps add tracks to your cart or wishlist…"). Before: only "No library scan yet…" | desktop 1440×900, clipped to the export formats | [03-buy-list-limit](https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/cf05e596-c100-4181-92d3-77efe0b5b79f) |
| 04 | **Festival Match** (`/festival`): the example lineup against the quiz, Last.fm djkyn, 5 played sets, 🔥/🧊 and favorites — 10 must-see (Kito Reyes, Dex Carrow, Hollis & Grey… each with reasons and "High confidence"), 5 maybe (Odessa Kline "Your crowds iced them", Nova Reyes "No data on them yet", low confidence), 0 skip ("Nothing to skip"). Before: `/festival` was the 404 page | desktop 1440×900, scrolled to the results | [04-festival-match](https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/8522c431-7f71-4161-99d2-ff47b6df1ce7) |

I inspected every composite before uploading it. The raw halves are in `qa/screenshots/phase-7b/`, which is gitignored.

- **Reshot after the first run:**
  - pair 01 had a half-cut description line at the top, and the preview labels were title case;
  - pair 02 showed rows 41–44, where only one row had icons;
  - pair 03's crop cut the note text, and later the "Download" eyebrow.
- **Not a separate pair:** the claim's second-device screens (choose / adopt / merge) look like pair 01's card. The e2e covers them instead.

Console (`qa/console/phase-7b-pairs.log`): the base logged the `/festival` 404 (its only console error); the head logged no console errors.


### Numbers (7b)

| Check | 7a | 7b (the PR) |
| --- | --- | --- |
| Vitest | 1468 + 2 todo (128 files) | 1588 + 2 todo (137 files) |
| `pnpm test:db` | 210 | 265: +11 for `festival_lookups`, +44 for accounts, including three two-session races |
| E2E (`E2E_SERVER=start`, production build in mock mode) | 78/78 | 84/84 (+`accounts`, +3 `track-links`, +2 `festival`) |
| Lint | 0 errors / 19 warnings | 0 errors / 19 warnings |
| tsc | 3 (compatibility-card) | 3 (compatibility-card) |
| Secrets in `.next/static` (after `pnpm build`) | 0 | 0. No file mentions `SUPABASE_SECRET_KEY`, `ACCOUNT_SESSION_SECRET`, `mik_account`, `SPOTIFY_CLIENT_SECRET`, `SPOTIFY_TOKEN_SECRET`, `client_secret`, `LASTFM_API_KEY`, `PERPLEXITY_API_KEY`, `service_role`, the mock cookie/signing keys or `aes-256-gcm` |
| Console errors in the pairs run (head) | 0 | 0 |
| `qa/run-capture.sh --phase=phase-7` (`qa/console/phase-7.log`) | — (Phase 6: 54 ok; 6 console errors, all the recently-played 401) | 56 ok, 0 failed, 0 skipped (+ Festival Match on both viewports; Settings now signs in and claims). 0 console errors, 0 page errors. 6 warnings, the same Canvas2D `willReadFrequently` hint from Phase 5's visualizer as in Phase 6. 1 failed request: an in-flight `GET /api/gigs/<id>/party` that the walker's own navigation from the gig page to Taste aborted (`net::ERR_ABORTED`). The run before it, orphaned by the crashed session, had none |

### Limits (7b)

- **Mock mode only.** Supabase Auth, Perplexity festival research and Last.fm similar artists haven't run against real credentials. The claim function itself is tested on a real local Postgres 15, concurrency included. Migrations are files only.
- **A claimed `client_id` is still a bearer id,** as in guest mode. Accounts add sync across devices, not a lock on the data. Binding claimed ids to the session on every route is Phase 8's security pass.
- **Merges keep the account's copy where both sides have one** (favorites of the same track, the taste profile). The device's copy stays behind under its old id; nothing is merged key by key.
- **Link-outs** don't show on `/t/<token>`: `shared_tracklist()` returns no sources, and adding them needs a migration.
- **Festival Match** only knows what Perplexity can read on public pages. An artist with no data stays a low-confidence maybe.
