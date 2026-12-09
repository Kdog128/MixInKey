# Changelog

## Unreleased

### Added

- What's Next uses playlist co-occurrence ("people who played X also played Y"): tracks placed near Track 2 in user-made public playlists, from Spotify when the app may read them and from Deezer otherwise. Scans are cached in a new `playlist_scan_cache` table (migration in `supabase/migrations/`, not applied).
- When Spotify is connected, What's Next uses tracks next to Track 2 in the DJ's own playlists first. Connecting now also asks for `playlist-read-private`.
- `qa/SPOTIFY_ACCESS.md`: what the Spotify Web API still allows, and `scripts/check-spotify-access.mjs` to probe the app's credentials.
- What's Next falls back through Last.fm similar tracks → Last.fm similar artists' top tracks → the MixInKey cache, and labels each pick with a one-line reason.
- DJ-mix segment and mashup detection ("- Mixed", "(DJ Mix)" albums, "Title A / Title B"): lookups use the original songs, every credited artist's genres, and BPM/key is flagged as approximate.
- "Try other sources" on an empty What's Next card, and re-rolls that exclude tracks you've already seen.
- Vitest test suite (`pnpm test`) and `pnpm dev:mock` (`MOCK_APIS=1`) for the recommendation engine.

### Changed

- Every recommendation call to Spotify shares one guard: 5 in flight, a rolling budget of `SPOTIFY_RECS_BUDGET` per 30 s (default 60) that skips rather than queues, and a pause after any 429.
- Last.fm lookups straighten curly quotes, strip mix/edit/feat suffixes, use the lead credited artist, send `autocorrect=1`, and time out after 8 seconds.
- Recommendation searches on Spotify run at most 5 at a time, back off on 429 with `Retry-After`, and pause while Spotify is rate-limiting.
- What's Next only suggests tracks with a known BPM and key that mix from Track 2 (±10% tempo or half/double time).

### Fixed

- What's Next showed a bare "No suggestions found" for new releases like "DON'T BELIEVE IT" (John Summit, Absolutely). It now finds suggestions through similar artists, or says why there are none.
