# MixInKey

Harmonic mix planning for DJs — Camelot compatibility, multi-hop bridge paths, and BPM/key analysis.

Live at [mixinkey.vercel.app](https://mixinkey.vercel.app)

## Features

- **Compatibility** — scores two tracks on Camelot key, BPM, and whatever metadata is available (popularity, duration, genres, release date). No score until both tracks have BPM and key. Results are a one-screen dashboard with collapsible sections that the browser remembers. On phones they are split into Overview, Details and Next tabs.
- **Camelot wheel** — visual key relationship between the pair.
- **Studio** — split tracks you own into stems in the browser, put one track's vocal on another's instrumental (tempo- and key-matched), make extended DJ edits (with loop rolls and echo-outs), and export WAVs for Rekordbox. Nothing is uploaded. See `docs/STUDIO.md`.
- **Live sync** — connect a DJ controller (DDJ-400 built in, anything else via learn mode) over Web MIDI; now playing and up next follow the decks. See `docs/CONTROLLERS.md`.
- **Key shift** — when two keys clash, the smallest pitch shift (key lock on) that makes them mix, its pitch-fader cost with key lock off, and optional energy moves (+1, +2, +7, −1, −2). Shown on Compatibility and on clashing Set Planner transitions.
- **Bridge paths** — when keys do not mix directly, search `tracks_cache` for intermediate tracks within a BPM window.
- **What's Next** — tracks that mix out of Track 2: neighbours in your own Spotify playlists and in public playlists, then Last.fm similar tracks, then similar artists' top tracks, then the cache. Every pick is checked on Spotify for BPM and key, and an empty result says why. See `lib/recs/`.
- **Set planner** — ordered setlist with mix labels between adjacent tracks, plus Recommended Next: a track to play after the last one, from the same engine and sources as What's Next, never one already in the set. The dice steps through the picks, then looks wider.
- **Public gigs feed** — tick which gigs are public and your DJ site reads them as JSON, with a calendar (iCal) fans can subscribe to; past gigs carry their tracklist link. Ships with a ready-to-paste Lovable prompt. See `docs/DJ_SITE_SYNC.md`.
- **Venue memory** — every room you play, with what its reviewed gigs taught: when it peaks, at what tempo, what landed and what got iced. Your own read of the room wins; gig briefs and recommendations start from it. The Blue Light and Question Mark Tavern come seeded.
- **Mashup finder** — pick an instrumental and find acapellas and vocal tracks (or the reverse) within 3 BPM, in the same key or one key shift away, ranked by key, tempo, genre and energy, with Spotify and Beatport links. Save ideas to a gig or a set and open them in the Studio.
- **RMX this set** — on the Set Planner: the moments where a key shift, an edit or a mashup would make the set better (clash rescues, energy lifts, radio edits to extend, long tracks to trim, mashup drops), ranked, with a prep checklist and one click into the Studio. See `docs/RMX_PROPOSAL.md`.

## Architecture

- Next.js 16 / Supabase / Vercel.
- Six-provider fallback chain with read-through caching and negative caching: ReccoBeats → GetSongBPM → SoundNet → MusicBrainz for BPM/key, Last.fm for genres, Deezer for preview audio. Hits and misses land in `tracks_cache`.
- Client-side BPM and key detection via Essentia.js (WASM) in a Web Worker when no provider has the track. WASM is not on the server 6s features path.

## Notes

Spotify deprecated third-party access to `/v1/audio-features`, so MixInKey cannot read BPM or key from Spotify. External providers are incomplete and rate-limited; the Deezer preview + Essentia path exists for tracks those APIs do not cover. Essentia is local analysis of a 30-second preview, not a substitute for a full-file key/BPM scan.

## Development

```bash
pnpm install
pnpm dev        # live APIs (needs keys)
pnpm dev:mock   # MOCK_APIS=1: whole app on fixtures, no keys, no network, no Supabase
pnpm test       # Vitest (pnpm test:coverage for lib/ coverage)
pnpm test:e2e   # browser tests; starts the app in mock mode itself (or set BASE_URL to use yours)
pnpm test:db    # migrations + RLS assertions on a throwaway local Postgres 15 (qa/db/)
pnpm typecheck  # tsc --noEmit
pnpm lint       # ESLint
pnpm cache:build round --dry-run   # grow the shared track cache in rounds (docs/CACHE_BUILDER.md)
```

## Mock mode

`pnpm dev:mock` (or `pnpm build && pnpm start:mock`) runs the whole app with no API keys, no network and no Supabase project: a server-side fetch interceptor answers every provider with API-shaped fixtures from a ~100-track invented catalog, an in-memory database stands in for Supabase (each new visitor gets demo favorites, setlists and history), and covers and 30-second previews are generated at runtime. The recommendation engine (`lib/recs/`) uses its own fixtures in mock mode. Switches: `MOCK_SEED=demo|cache|0`, `MOCK_FAIL=<provider>[:status|timeout],…|all`, `MOCK_LATENCY=<factor>`, `MOCK_LOG=1`, `MOCK_DB_FILE=<path>`, `MOCK_NOW=<ISO time>`. Architecture and how to add a provider: `lib/mock/install.ts` and `lib/mock/providers/index.ts`.

QA: `qa/run-capture.sh --phase=<phase> [--pairs]` (Playwright walk of the app in mock mode; console log in `qa/console/`).

## Deploys

Vercel builds `main` and human branches. `vercel.json` turns off Vercel builds for `murmur/**` agent branches so they don't use up the Hobby plan's build rate limit. Agent PRs are checked with `pnpm test`, `pnpm lint` and `pnpm build` run locally, plus mock-mode QA.
