# Changelog

User-facing changes, newest first. Each entry names the phase or PR it ships in.

## Unreleased

### Phase 16 — Mashup and acapella finder

- **Mashups** (new, under Tools): pick a track and choose **Find vocals** (you have the instrumental) or **Find instrumentals** (you have the vocal).
- **Ranked by fit:** matches are within 3 BPM, in the same or a compatible key, ranked by key fit, tempo, genre and energy. A score and chips show why each one fits.
- **Key shifts:** when pitching the vocal makes the keys mix (e.g. "Vocal −1 → 8A"), the finder says so. It uses the same key-shift rules as Compatibility and the Set Planner.
- **Ready-made parts first:** it looks for acapellas and vocal mixes, or instrumentals, tools and dubs, links the ones on Spotify, and searches Beatport for each.
- **Save idea:** saves a match to a gig or a saved set, with a note. Ideas show as one card with both tracks, on the Mashups page and on the gig's page, with **Open in Studio** to build it.
- Saving ideas needs the `20261209070000_mashup_ideas.sql` database update. Until it's applied, the finder works and the ideas cards say so.

### Phase 13 — Venue memory

- **Venues** (Gigs → Venues): every room you play, with its city, room size, typical crowd, usual set times and whether it's a residency. The Blue Light and Question Mark Tavern are already there. Archive a venue to hide it; its past gigs keep it.
- **What the room has taught you:** each venue learns from the gigs you've reviewed there. It shows when the night peaks, the tempo at the peak, the genres that work, the tracks that landed with the crowd, and what got iced. It updates as soon as a gig is reviewed.
- **Your read of the room** wins: set the peak BPM range, genres, what works and what to avoid yourself, and they replace what was learned.
- **Gig page → Venue:** pick where you're playing and see the venue's profile. **Start the brief from this venue** writes it at the top of the gig's brief for you to edit.
- **Tracks that fit this room:** recommendations that mix out of the track that landed best there, with tracks iced at the venue left out and the room's peak tempo first.
- Needs the `20261209060000_venues.sql` database update. Until it's applied, the Venue card says so and gigs work as before.

### Phase 14 — Public gigs feed for your DJ site

- **Public gigs feed** (Gigs page): turn it on under the name you play as, and get two links. One is JSON for your DJ site; the other is a calendar (iCal) fans can subscribe to in Google, Apple or Outlook calendars. Only gigs you make public are in it.
- **Per gig** (gig page → Public feed): tick "Show this gig on my public feed" and choose what the public sees. That's the venue (your venue notes stay private), a flyer link, whether to show set times or the date only, and after the show a tracklist link. When MixInKey's shareable tracklist page arrives (Phase 6), a shared tracklist is attached automatically. A preview line shows exactly what your site will show.
- **Copy Lovable prompt** fills your feed links into a ready-to-paste prompt that adds a Gigs section to a Lovable site (kyn-gigs.lovable.app): upcoming gigs, past sets with tracklists, and a subscribe link. Also in `docs/DJ_SITE_SYNC.md`.
- **New links** replaces both URLs if one leaks; **Turn off** stops them. The feed is cached for 5 minutes, open to any site (CORS), and kept out of search engines.
- Needs the `20261209050000_gig_feed.sql` database update. Until it's applied, the feed cards say so and gigs work as before.

### Phase 1 — Foundations

Kdog128/MixInKey#12.

#### Added

- **Navigation around the DJ set cycle.** The sidebar now leads with the cycle (**Dig**, **Plan**, **Perform**), then the tools (Compatibility, Favorites, Recommendations, History). On phones the bar holds Dig · Plan · Perform · Mix plus a **Tools** sheet with the rest. Prep and Review join the nav when they're built.
- **Gigs** (`/gigs`). Name a gig, give it a date, start/peak/end times, venue and vibe notes and a brief, and link one of your saved sets as its set. Each gig shows where it is in **Dig → Plan → Prep → Perform → Review**; linking a set moves it from Dig to Plan, and you can set the stage by hand. Gigs need a database update (see Migrations in the PR); until it's applied the page says so and everything else keeps working.
- **Perform** (`/perform`). Pick your working set, a gig or a saved set, connect your controller, and **Live sync** follows the set, with the running order showing what's playing and what's next. Full-screen Perform mode will open from here later.
- **A real 404 page** in the app's style, with links back into the app. The old one was black text on the dark background.

#### Changed

- **Live sync moved from the Set Planner to Perform.** The Set Planner has a **Perform this set →** button instead, which opens Perform with the set you're working on.

#### For developers

- Database migrations for gigs and the tables later phases need (pool, bench, reactions, taste profile, research runs, perform sessions and events, guest requests, share tokens), with row-level security per visitor; `pnpm test:db` checks them on a throwaway local Postgres.
- One shared track type and normalizer (`lib/track.ts`) behind favorites, the Set Planner and search; saved favorites and sets load exactly as before.
- `pnpm test:e2e` starts the app in mock mode by itself; `pnpm typecheck` and `pnpm test:coverage` are new.

### Phase 18 — RMX this set

- **RMX this set** on the Set Planner, under the track list: where a key shift, an edit or a mashup would make your set better, best first.
  - **Clash rescue:** a clashing transition gets the smallest key shift that fixes it, or the incoming vocal over the outgoing instrumental in the Studio.
  - **Energy lift:** after 4+ tracks at the same tempo and key, an energy move by key shift (e.g. a +2 jump), or a drum-only intro to punch in.
  - **Extended edit** for radio edits (under 4½ minutes), **Trim** for tracks over 8 minutes, and up to 3 **Mashup drops** for neighbours in the same key and tempo.
- **Prep checklist:** **Got it** or **Mark prepped**, dismiss and restore, and an "n to prep · n done" counter, remembered in this browser.
- **Open in Studio:** the Studio opens with the task. It shows which of your files goes on which deck and warns if a file's BPM or key doesn't match the set. One button applies the edit. The link carries names, BPM and key only, never audio.
- **Studio re-edits:** **Roll into the drop** (quantized 1-beat and ½-beat loop rolls before the drop) and an **echo-out ending** (a 2-bar echo tail on the vocal or the whole mix). Both are printed into the WAV.

### Phase 17 — Studio: mashups and re-edits in the browser

- **New Studio page.** Pick two tracks you own. Everything runs in the browser; nothing is uploaded.
- **Stem separation** into vocals, drums, bass and other with Meta's HTDemucs v4 (MIT). WebGPU on a real GPU, multi-threaded WASM otherwise, with progress shown. The 172 MB model is downloaded once and checked against its SHA-256; stems are cached in the browser.
- **Mashup editor:** track A's vocal over track B's instrumental, stretched to B's tempo and pitched into B's key with formants kept. Drag or arrow-key the vocal along B's bars, nudge in 10 ms steps, pick sections, loop-preview and export.
- **Re-edits:** intro +16 or outro +16, a 16-bar drum-only intro, radio → extended, and a long breakdown cut down to 8 bars, all on the bar grid, with an arrangement strip.
- **Ideas:** where the vocal should land and which edits help. From Claude when `ANTHROPIC_API_KEY` is set, otherwise rule-based. Only bars, sections, BPM and key are sent, never audio, and nothing changes until you press Apply.
- **Export:** 24-bit WAV named with BPM and key (`… (MixInKey Mashup) [124 BPM 8A].wav`) and tagged for Rekordbox.
- BPM and key detection is editable, and bar 1 can be moved by a beat.
- The mobile nav now fits six items. `docs/STUDIO.md` covers licences, measured processing times and limits.

### Compatibility dashboard

- **Compatibility:** the two-track result is now a dashboard that fits about one screen instead of one long column. At 1440×900 a compatible pair is 1132 px tall (was 2409) and a clashing pair 1221 px (was 2988).
- A slim header stays at the top while you scroll. It shows both tracks (artwork, title, BPM, key), with **Add to Set** under each title. The "Added … to set" message appears there too.
- The top row has the verdict on the left: a smaller score ring, the key relationship, the mixing tip and the score weighting, with **Key Shift** below them. The Camelot wheel is on the right.
- **Track Comparison** is now a table: Factor | Track 1 | Track 2 | Match. BPM and key are always visible. **More factors** (duration, release date, popularity) and **Genres** (genre match and the full artist genres) are folded rows. **What's Next** and **Bridge Tracks** are compact lists next to the table. **Live APIs** is a single line at the bottom.
- Every section can be collapsed or expanded from its header, by mouse or keyboard. A collapsed header shows a one-line summary, e.g. "More factors · Duration divergent · Release, popularity compatible", and a colored dot when it holds a warning. **Expand all**, **Collapse all** and **Reset layout** sit in the header. Your choices are remembered in this browser.
- Defaults: the verdict, BPM and key, What's Next or Bridge Tracks, and the wheel (on desktop) start open. Key Shift opens by itself only when the keys clash. More factors, Genres, Live APIs, the score weighting and the wheel (on phones) start collapsed.
- Tablets get two columns wherever they fit. Phones get **Overview | Details | Next** tabs (arrow keys move between them) instead of one long scroll.

### Phase 10 — Controller sync (Live sync)

- **Live sync** in the Set Planner (a new header button): connect a DJ controller over Web MIDI (Chrome/Edge), and now playing and up next follow the decks. Back and Next always override it.
- **DDJ-400 built in**, from Pioneer's MIDI message list: PLAY, CUE, LOAD, channel faders and crossfader. **Read positions** asks the DDJ-400 for its fader positions over SysEx.
- **Learn mode** for any other controller (including the XDJ-XZ in controller mode): nine controls, saved in the browser, with a live MIDI monitor.
- **Deck strip:** both decks with a LIVE badge, play state and level; the crossfader position; and a confidence score that drops mid-blend, with unread faders, or when a deck overruns its track.
- **Session log** with exact times for loads, track starts and stops, blend start and end, and now-playing changes, as `PerformEvent`s ready for `perform_events`.
- `docs/CONTROLLERS.md` covers browser and OS limits, the DDJ-400 map, and what works on the XDJ-XZ and what needs Pro DJ Link.

### Phase 0 — Baseline audit, mock mode and QA tooling

Kdog128/MixInKey#2. No new features for DJs yet; this makes the app runnable and testable without any API keys.

#### Added

- **Mock mode.** `pnpm dev:mock` (or `pnpm build && pnpm start:mock`) runs the whole app with no API keys, no network and no Supabase project. Search, Compatibility, What's Next, Recommendations, History, Favorites, the Set Planner, the artwork mosaic and the preview → Essentia fallback all work on a ~100-track invented house / UK garage / Afro house catalog. Each new visitor starts with demo favorites, saved sets and history. Covers and 30-second previews are generated at runtime; no media is committed.
  - Every external provider (Spotify, iTunes, ReccoBeats, GetSongBPM, SoundNet, MusicBrainz, AcousticBrainz, Last.fm, Deezer) gets responses shaped like the real API, so the real parsing code runs. Any other host is refused.
  - In mock mode the server always uses an in-memory database, even if Supabase keys are set, so it can never write to production.
  - `MOCK_FAIL=<provider>[:status|timeout],…` (or `all`) makes providers fail with realistic 429/5xx/timeouts, for testing error states. `MOCK_SEED=demo|cache|0`, `MOCK_LATENCY=<factor>`, `MOCK_LOG=1`, `MOCK_DB_FILE=<path>` and `MOCK_NOW=<ISO time>` control the seed data, speed, logging, persistence and clock.
- **Linting:** `pnpm lint` now works (ESLint 9 with `eslint-config-next`; it failed before because ESLint wasn't installed).
- **Tests:** `pnpm test` (Vitest) covers the mock database, the demo seed and every mocked provider.
- **QA tooling:** `qa/run-capture.sh --phase=<phase> [--pairs]` builds the app, starts it in mock mode, walks every page in Playwright on desktop and mobile, records the browser console, and can shoot labeled before/after screenshot pairs against the base branch.
- **Docs:** `qa/BASELINE.md` (baseline audit and top 10 issues), `qa/KRATE_SPEC.md` (Krate teardown), `qa/ROADMAP_COVERAGE.md`, `qa/IDEAS.md` and `qa/reports/phase-0.md`.

#### Changed

- The artwork mosaic also accepts same-origin cover paths, not only `http(s)://` URLs.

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
