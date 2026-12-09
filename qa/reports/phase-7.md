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
