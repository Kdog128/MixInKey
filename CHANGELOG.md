# Changelog

User-facing changes, newest first. Each entry names the phase or PR it ships in.

## Unreleased

### Compatibility dashboard

- **Compatibility:** the two-track result is now a dashboard that fits about one screen instead of one long column. At 1440×900 a compatible pair is 1132 px tall (was 2409) and a clashing pair 1221 px (was 2988).
- A slim header stays at the top while you scroll. It shows both tracks (artwork, title, BPM, key), with **Add to Set** under each title. The "Added … to set" message appears there too.
- The top row has the verdict on the left: a smaller score ring, the key relationship, the mixing tip and the score weighting, with **Key Shift** below them. The Camelot wheel is on the right.
- **Track Comparison** is now a table: Factor | Track 1 | Track 2 | Match. BPM and key are always visible. **More factors** (duration, release date, popularity) and **Genres** (genre match and the full artist genres) are folded rows. **What's Next** and **Bridge Tracks** are compact lists next to the table. **Live APIs** is a single line at the bottom.
- Every section can be collapsed or expanded from its header, by mouse or keyboard. A collapsed header shows a one-line summary, e.g. "More factors · Duration divergent · Release, popularity compatible", and a colored dot when it holds a warning. **Expand all**, **Collapse all** and **Reset layout** sit in the header. Your choices are remembered in this browser.
- Defaults: the verdict, BPM and key, What's Next or Bridge Tracks, and the wheel (on desktop) start open. Key Shift opens by itself only when the keys clash. More factors, Genres, Live APIs, the score weighting and the wheel (on phones) start collapsed.
- Tablets get two columns wherever they fit. Phones get **Overview | Details | Next** tabs (arrow keys move between them) instead of one long scroll.

### Phase 11 — Key-shift suggestions

- **Compatibility:** a new **Key Shift** card under the Mixing Tip. When two keys clash, it names the smallest pitch shift (key lock on) that makes them mix, e.g. "Shift Track 2 +1 semitone, then 4A → 5A is an energy boost." It also shows what the same move costs on the pitch fader with key lock off (percent, resulting BPM and the DDJ-400/XDJ-XZ tempo range it needs) and how far a key-lock-off beatmatch drags the key on its own.
- **Energy moves** (optional, behind a toggle on the Key Shift card): +1 boost, +2 jump, +7 lift, −1 cool and −2 drop, each with the shift that lands Track 2 there.
- **Set Planner:** a clashing transition gets a "Shift −1 → 9A" chip under its mix badge (full advice on hover or keyboard focus); on phones the advice shows as a line under the row.
- Shifts are capped at ±3 semitones; past that the card says to use a bridge track instead.

### What's Next fix — Kdog128/MixInKey#3 (merged to `main`)

#### Added

- What's Next uses playlist co-occurrence ("people who played X also played Y"): tracks placed near Track 2 in user-made public playlists, from Spotify when the app may read them and from Deezer otherwise. Scans are cached in a new `playlist_scan_cache` table (migration in `supabase/migrations/`, not applied).
- When Spotify is connected, What's Next uses tracks next to Track 2 in the DJ's own playlists first. Connecting now also asks for `playlist-read-private`.
- `qa/SPOTIFY_ACCESS.md`: what the Spotify Web API still allows, and `scripts/check-spotify-access.mjs` to probe the app's credentials.
- What's Next falls back through Last.fm similar tracks → Last.fm similar artists' top tracks → the MixInKey cache, and labels each pick with a one-line reason.
- DJ-mix segment and mashup detection ("- Mixed", "(DJ Mix)" albums, "Title A / Title B"): lookups use the original songs, every credited artist's genres, and BPM/key is flagged as approximate.
- "Try other sources" on an empty What's Next card, and re-rolls that exclude tracks you've already seen.
- Vitest test suite (`pnpm test`) and `pnpm dev:mock` (`MOCK_APIS=1`) for the recommendation engine.

#### Changed

- Every recommendation call to Spotify shares one guard: 5 in flight, a rolling budget of `SPOTIFY_RECS_BUDGET` per 30 s (default 60) that skips rather than queues, and a pause after any 429.
- Last.fm lookups straighten curly quotes, strip mix/edit/feat suffixes, use the lead credited artist, send `autocorrect=1`, and time out after 8 seconds.
- Recommendation searches on Spotify run at most 5 at a time, back off on 429 with `Retry-After`, and pause while Spotify is rate-limiting.
- What's Next only suggests tracks with a known BPM and key that mix from Track 2 (±10% tempo or half/double time).

#### Fixed

- What's Next showed a bare "No suggestions found" for new releases like "DON'T BELIEVE IT" (John Summit, Absolutely). It now finds suggestions through similar artists, or says why there are none.
