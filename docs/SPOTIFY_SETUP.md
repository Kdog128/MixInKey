# Spotify sign-in setup

How to turn on "Connect Spotify" (Phase 7a) for MixInKey. Until you do,
production behaves exactly as before: the Settings card, the export dialog's
Spotify target and recently played in search stay hidden, and nothing asks
Spotify for a user token.

**Status:** built and tested end to end in mock mode only. It hasn't run against
real Spotify credentials, because the build VM has no keys. The first real sign-in
is the test.

## What it does

The sign-in uses the authorization code flow with PKCE (S256). The server sends
`client_id` and `code_verifier` to Spotify's token endpoint, so **sign-in never
uses the client secret**. The secret is still used for client-credentials search
(`lib/spotify-auth.ts`).

It asks for these scopes:

| Scope | Used for |
| --- | --- |
| `user-read-recently-played` | Recently played tracks in the empty search box |
| `user-top-read` | Top artists (genres for the taste profile), plus top tracks as personal seeds |
| `playlist-modify-public` | Exporting a set or pool to a new public playlist |
| `playlist-read-private` | The recs engine's What's Next, which reads your own playlists |

Exports are public playlists. A private playlist would need
`playlist-modify-private`, which MixInKey doesn't request.

Tokens are kept in one sealed (AES-256-GCM), httpOnly, SameSite=Lax cookie
named `mik_spotify`. Its key comes from `SPOTIFY_TOKEN_SECRET`.

- Tokens never reach browser JavaScript, client bundles or logs.
- Nothing is stored in Supabase, so there's no migration.
- The access token is refreshed one minute before it expires.
- The cookie lasts 180 days. Spotify's refresh tokens expire 6 months after the
  first authorization, so after that the DJ has to reconnect.

## 1. Spotify dashboard

1. Open <https://developer.spotify.com/dashboard> and select MixInKey's app (or
   create one: Web API).
2. Under **Settings → Redirect URIs**, add the callback for every place you'll
   sign in from. It must match exactly, including the port, with no trailing slash:
   - production: `https://mixinkey.vercel.app/api/auth/callback/spotify`
   - local dev: `http://127.0.0.1:3000/api/auth/callback/spotify`. Spotify no
     longer accepts `localhost`, so use the loopback IP and open the app at
     `http://127.0.0.1:3000`.
   - each Vercel preview URL you want to test on, if any. Preview URLs change per
     deploy, so it's usually easier to test on production with the flag on.
3. Save. Copy the **Client ID**.

## 2. Allow-list (Personal tier)

Spotify renamed its tiers on 2026-12-08 (see `qa/SPOTIFY_ACCESS.md`):

- Development Mode is now **Personal**. It needs a Premium owner and allows the
  owner plus **5 allow-listed users**.
- Extended Quota is now **Business**. It needs a registered business and
  Spotify's approval.

On Personal, add each DJ who should be able to connect under **Settings → User
Management** (name and the email of their Spotify account). Anyone else can
finish Spotify's consent screen, but the Web API then answers 403. MixInKey
catches that on the callback (`?spotify=not_allowlisted`) and explains it:
"Spotify refused this account … only its owner and up to 5 allow-listed
accounts can connect." The same message appears if a 403 comes later, for
example when exporting.

## 3. Environment variables (Vercel → Project → Settings → Environment Variables)

| Variable | Value | Notes |
| --- | --- | --- |
| `SPOTIFY_OAUTH` | `1` | The feature flag, read at runtime on the server. The browser asks `GET /api/me/spotify`, so no `NEXT_PUBLIC_` copy is needed. Remove it (or set `0`) to turn sign-in off again. |
| `SPOTIFY_CLIENT_ID` | the dashboard's Client ID | Already set for search. |
| `SPOTIFY_TOKEN_SECRET` | 32+ random characters, e.g. `openssl rand -base64 48` | Seals the session cookie. Server only, never `NEXT_PUBLIC_`. Changing it signs every DJ out (their cookies stop unsealing). |
| `SPOTIFY_REDIRECT_URI` | optional | Defaults to `<the origin the browser used>/api/auth/callback/spotify`. Set it only if you need one fixed URI, e.g. behind a proxy. |
| `SPOTIFY_CLIENT_SECRET` | unchanged | Not used by sign-in, still used by client-credentials search. |

Redeploy after changing them. With the flag on but a variable missing,
Settings says which variable names are missing (never their values), and
`/api/auth/spotify` answers 503.

## 4. Test it

1. Probe what the app's credentials can reach (client credentials; about 11
   requests; it never prints the token):

   ```sh
   SPOTIFY_CLIENT_ID=… SPOTIFY_CLIENT_SECRET=… node scripts/check-spotify-access.mjs
   ```

   It tells you whether the app is on Personal or Business, or is an older
   grandfathered app, and which endpoints answer. The user endpoints
   (`/me/player/recently-played`, `/me/top/*`, `POST /me/playlists`,
   `POST /playlists/{id}/items`) need a user token, so the script can't probe
   them. Check them with step 2.
2. Open **Settings → Spotify → Connect Spotify** and approve. You should land back
   on Settings with "Spotify connected" and your top artists synced. Then check
   each of these:
   - click into an empty search box on Compatibility: recently played opens;
   - Taste → "From your listening" shows "Spotify top artists · last 6 months";
   - a gig's Prep (or the Set Planner) → Export → **Send to Spotify** gives an
     **Open in Spotify** link to the new public playlist.
3. **Disconnect** forgets the connection in that browser. To revoke MixInKey's
   access completely, remove it under **Manage apps** on your Spotify account
   page. Spotify has no revoke endpoint that MixInKey could call.

### Locally without keys (mock mode)

`pnpm dev:mock` turns sign-in on by default (`SPOTIFY_OAUTH=0` turns it off).

- Connect goes to a mock consent page (`/api/mock/spotify/authorize`) instead of
  accounts.spotify.com.
- The mock token endpoint checks the PKCE verifier against the challenge, and
  the mock Web API answers `/me`, recently played, top artists and tracks,
  playlist create and add.
- `MOCK_FAIL=spotify:403` simulates an account that isn't allow-listed;
  `spotify:429` simulates rate limiting.

Tests: `app/api/me/spotify/spotify-routes.test.ts`, `lib/spotify-oauth.test.ts`,
`lib/spotify-user.test.ts` and `qa/e2e/spotify.test.mjs`.

## Limits and errors you may see

| Situation | What MixInKey shows |
| --- | --- |
| Account not on the allow-list (403) | "Spotify refused this account …" (sign-in, export, top artists) |
| Connection made before a scope was added | Settings: "This connection is missing a permission …" with **Reconnect Spotify** |
| Refresh token rejected (revoked, or older than 6 months) | The session is cleared, the DJ is shown as not connected, and Settings offers **Connect** |
| 429 rate limit | "Spotify is rate-limiting requests. Try again in N seconds." (`Retry-After`) |
| 429 `QUOTA_EXCEEDED` | "MixInKey's Spotify quota is used up for now." (not retried) |
| Artists without `genres` (Personal-tier schema) | Genres come from Last.fm tags for the top 8 artists |
| Tracks without a Spotify id (iTunes, Rekordbox imports, local files) | Left off the playlist and listed under the result |

## Security notes

- **Rotate `SPOTIFY_CLIENT_SECRET`.** It was flagged as readable in Vercel.
  The full key rotation checklist is in `docs/SECRETS.md`. Sign-in doesn’t use the
  secret, so rotating it doesn't sign anyone out; rotating
  `SPOTIFY_TOKEN_SECRET` does.
- PKCE codes are bound to a verifier kept in a second sealed cookie
  (`mik_spotify_login`, path `/api/auth`, 10 minutes). `state` is checked on
  the callback, and the return path must be a same-site path.
- Chill mode's Spotify Web Playback SDK (`NEXT_PUBLIC_SPOTIFY_PLAYBACK`) is
  still not wired to this sign-in. It would need the `streaming` scope and an
  access token in the browser, which this design keeps out on purpose.
