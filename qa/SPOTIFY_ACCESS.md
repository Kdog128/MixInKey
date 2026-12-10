# Spotify Web API access (checked 2026-12-09)

What the Spotify Web API still lets a third-party app like MixInKey do, and
how the recommendation engine is designed around it. Sources are Spotify's
own docs, changelogs and developer blog, checked on 2026-12-09.

**Not tested with MixInKey's credentials.** The build VM has no Spotify keys.
Run `node scripts/check-spotify-access.mjs` with `SPOTIFY_CLIENT_ID` and
`SPOTIFY_CLIENT_SECRET` set to probe each endpoint below with the app's real
credentials. It makes about 11 requests and never prints the token.

## The short version

- **Tiers were renamed on 2026-12-08.** Development Mode is now the
  **Personal** tier and Extended Quota is now **Business**. Every new app
  starts on Personal. Personal needs a Premium owner and allows the owner plus
  5 allow-listed users. Business needs a registered business, identity checks
  and approval; it no longer needs 250k monthly users.
  ([blog 2026-12-08](https://developer.spotify.com/blog/2026-12-08-updates-to-spotify-for-developers),
  [blog 2026-02-06](https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security))
- **On Personal, an app can't read the contents of other people's playlists.**
  Client-credentials tokens can't read any playlist's items. A user's token can
  read only playlists that user owns or collaborates on.
  ([Feb 2026 changelog](https://developer.spotify.com/documentation/web-api/references/changes/february-2026),
  [migration guide](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide))
- So the "people who played X also played Y" signal **cannot come from public
  Spotify playlists** unless MixInKey is on Business, or its app predates the
  February 2026 cut-off and is still grandfathered. Spotify postponed the cuts
  for existing apps on 2026-03-09 and published no new date.

## Endpoints

| Endpoint | Personal tier (Development Mode) | Business tier (Extended Quota) | Used by MixInKey |
| --- | --- | --- | --- |
| `GET /search?type=track` | Works. `limit` is 1–10 (was 50) | Works, `limit` up to 50 | Track search, recs verification (`limit=5`) |
| `GET /search?type=album` with `tag:new` | Works like track search (`limit` 1–10) | Works | New releases where the feed is gone: one search per artist, at most 4 per request, kept 6 hours |
| `GET /search?type=playlist` | Works with an app token; returns playlist metadata and track count only | Works | Finding playlists for co-occurrence |
| `GET /playlists/{id}/items` (replaces `/tracks`) | Only playlists the signed-in user owns or collaborates on; 403 otherwise, including with app tokens | Works; no owner restriction documented | Co-occurrence (public lists: probed; DJ's own lists: works) |
| `GET /playlists/{id}` | Metadata only unless it's the user's playlist | Works | — |
| `GET /me/playlists` | Works with `playlist-read-private` | Works | DJ's own playlists |
| Spotify-owned editorial/algorithmic playlists | `/items` returns 404 | 404 unless the app had extended access before 2024-11-27 | Skipped (owner `spotify` filtered out) |
| `GET /tracks/{id}`, `/artists/{id}`, `/albums/{id}` | Works (single item) | Works | Track metadata |
| `GET /tracks?ids=` and other batch endpoints | Removed per the Feb 2026 changelog; the reference still lists them; reported 403 on 2026-12-06 | Works (50 ids) | Not used |
| `GET /recommendations` | Unavailable since 2024-11-27 | Deprecated and restricted to apps grandfathered before 2024-11-27 | Not used |
| `GET /audio-features`, `/audio-analysis` | Unavailable since 2024-11-27 | Deprecated and restricted | Not used (BPM/key come from ReccoBeats, GetSongBPM, SoundNet, MusicBrainz, Essentia) |
| `GET /artists/{id}/related-artists` | Unavailable since 2024-11-27 | Deprecated and restricted | Not used (Last.fm `artist.getSimilar` instead) |
| `GET /artists/{id}/top-tracks` | Removed (Feb 2026) | Works | Not used (Last.fm `artist.getTopTracks` instead) |
| `GET /browse/new-releases`, `/browse/categories`, featured/category playlists | Removed or unavailable | Featured/category playlists restricted; the rest works | New releases (What's Next "New this week"): tried first; on a 403/404 not asked again for a day |
| `GET /users/{id}`, `GET /users/{id}/playlists` | Removed (Feb 2026) | Works | Not used |

Sources: [Personal reference](https://developer.spotify.com/personal/documentation/web-api),
[Business reference](https://developer.spotify.com/business/documentation/web-api),
[2024-11-27 changes](https://developer.spotify.com/blog/2024-11-27-changes-to-the-web-api),
[Feb 2026 changelog](https://developer.spotify.com/documentation/web-api/references/changes/february-2026),
[playlists concept](https://developer.spotify.com/personal/documentation/web-api/concepts/playlists),
[scopes](https://developer.spotify.com/personal/documentation/web-api/concepts/scopes).
The batch-endpoint conflict comes from [kellnerd/harmony#291](https://github.com/kellnerd/harmony/issues/291) (2026-12-06).

## Fields removed for Personal-tier apps

- **Track:** `popularity`, `available_markets`, `linked_from` and `preview_url` are gone. `external_ids` (ISRC) was removed in February, restored in March 2026, and is now marked deprecated.
- **Album:** `popularity`, `label` and `album_group` are gone.
- **Artist:** `popularity` and `followers` are gone. `genres` is missing from the Personal schema but isn't listed as removed, so plan on not having it. This may be why "Artist Genres" shows "—" for some tracks. MixInKey falls back to Last.fm tags for every credited artist.
- **User:** `country`, `email`, `product` and `followers` are gone. Use `account_id`.

([Feb 2026](https://developer.spotify.com/documentation/web-api/references/changes/february-2026), [Mar 2026](https://developer.spotify.com/documentation/web-api/references/changes/march-2026), [May 2026](https://developer.spotify.com/documentation/web-api/references/changes/may-2026))

## Rate limits

- No numbers are published on any tier. Personal adds account-level quotas shared by all of a developer's apps, and batch endpoints count one unit per item. ([rate limits, Personal](https://developer.spotify.com/personal/documentation/web-api/concepts/rate-limits-personal), [Business](https://developer.spotify.com/business/documentation/web-api/concepts/rate-limits), [Jul 2026](https://developer.spotify.com/documentation/web-api/references/changes/july-2026))
- Both rate limits and an exhausted quota return `429` with `Retry-After` in whole seconds. A quota error has `"reason": "QUOTA_EXCEEDED"`, and Spotify says not to retry it automatically.
- The old "rolling 30-second window" wording is no longer on the current pages.
- User refresh tokens now expire 6 months after the user first authorizes ([blog 2026-06-18](https://developer.spotify.com/blog/2026-06-18-refresh-token-expiration)).

## How the recommendation engine uses this

- **Every recommendation call to Spotify goes through one guard** (`lib/recs/spotify.ts`):
  - at most 5 requests in flight;
  - a rolling budget of `SPOTIFY_RECS_BUDGET` requests per 30 seconds (default 60) — calls over budget are skipped, not queued;
  - 429s retry with backoff, and any 429 pauses every recommendation call until `Retry-After` has passed.

  Track searches are memoized, and each request spends at most 30 searches, sent in chunks of 8 that stop once enough picks are verified. The app's own search box doesn't go through the guard, so recommendation traffic backs off first.
- **Public playlist co-occurrence** (`lib/recs/playlists.ts`):
  - The engine tries Spotify first: playlist search, then `/items`.
  - The first 401/403/404 on `/items` switches to **Deezer public playlists** for 12 hours. Deezer's API needs no key and has user-made playlists.
  - On a Business-tier or grandfathered app, the Spotify path keeps working with no code change.
  - Searches and playlist contents are cached for 3 days (1 day when empty) in `playlist_scan_cache`.
- **The DJ's own playlists** need `playlist-read-private`, which this branch adds to the OAuth scopes, so DJs who connected before must reconnect. The engine reads the DJ's owned and collaborative playlists and treats neighbours of the seed as the strongest signal. On Personal, only the owner and 5 allow-listed users can sign in at all. These playlists are memoized in memory for 30 minutes and never stored.
- **Not used at all:** `/recommendations`, `/audio-features`, related artists, artist top tracks, and editorial playlists. Last.fm and the BPM/key provider chain cover those roles.

## Open questions

1. Is MixInKey's Spotify app Personal, Business, or a pre-2026-02-11 app that still has the old endpoints? `scripts/check-spotify-access.mjs` answers this in one run.
2. Does a Business-tier app get `/items` for arbitrary public user playlists? The official docs don't say; forum staff suggest only approved partners do.
3. Spotify's new Terms take effect 2027-01-07. Check their data-aggregation, caching and ML clauses before relying on Spotify-sourced co-occurrence.
