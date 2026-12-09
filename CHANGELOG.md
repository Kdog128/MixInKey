# Changelog

## Unreleased

### Added

- What's Next falls back through Last.fm similar tracks → Last.fm similar artists' top tracks → the MixInKey cache, and labels each pick with a one-line reason.
- DJ-mix segment and mashup detection ("- Mixed", "(DJ Mix)" albums, "Title A / Title B"): lookups use the original songs, every credited artist's genres, and BPM/key is flagged as approximate.
- "Try other sources" on an empty What's Next card, and re-rolls that exclude tracks you've already seen.
- Vitest test suite (`pnpm test`) and `pnpm dev:mock` (`MOCK_APIS=1`) for the recommendation engine.

### Changed

- Last.fm lookups straighten curly quotes, strip mix/edit/feat suffixes, use the lead credited artist, send `autocorrect=1`, and time out after 8 seconds.
- Recommendation searches on Spotify run at most 5 at a time, back off on 429 with `Retry-After`, and pause while Spotify is rate-limiting.
- What's Next only suggests tracks with a known BPM and key that mix from Track 2 (±10% tempo or half/double time).

### Fixed

- What's Next showed a bare "No suggestions found" for new releases like "DON'T BELIEVE IT" (John Summit, Absolutely). It now finds suggestions through similar artists, or says why there are none.
