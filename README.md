# MixInKey

Harmonic mix planning for DJs, organised around the set cycle: **dig** for tracks for a gig, **plan** the set, **prep** it for the decks, **perform** it, then **review** what happened. Camelot compatibility, BPM and key analysis, and recommendations run underneath every stage.

Live at [mixinkey.vercel.app](https://mixinkey.vercel.app). No login: each browser is a visitor with its own data (a random id sent as `x-client-id`, scoped by row-level security).

## Features

The sidebar groups them as **Core** (Compatibility, Set Planner, Recommendations, Favorites, History), **Gigs** (Gigs, Prep, Perform), **Create** (Studio, Mashups) and **You** (Taste profile, Venues). On a phone: a bottom bar plus a More sheet.

### Dig: gigs, briefs and research (`/gigs`)
- **Gigs:** every set starts as a gig with a brief ("Describe the night": room, crowd, times, vibe) or from one seed track.
- **Research:** live web research (Perplexity) finds tracks for the brief, verified for BPM and key, into a **pool of 50** plus a bench. You react with 🔥/🧊, lock tracks, and refill.
- **Taste profile** (`/taste`): learned from your reactions and plays; it steers research and recommendations.
- **Venue memory** (`/gigs/venues`): what each room taught (when it peaks, at what tempo, what landed). Your own read of the room wins.
- **Public gigs feed:** your DJ site reads your public gigs as JSON, and fans can subscribe to the iCal (`docs/DJ_SITE_SYNC.md`).

### Plan (`/setlist`)
- **Build a set** from a gig's pool to an arc shape (slow burn, peak in the middle, around the wheel, custom) and a length. **Another take** reshuffles it.
- **Set Planner:** a draggable setlist with multi-factor mix badges between tracks and an Energy Arc.
- **Pacing alerts:** set, BPM and key fatigue, and where the peak lands.
- **Fill the gaps** suggests tracks that bridge each rough mix, and **Recommended Next** a track to follow the last one.
- **Key shift:** the smallest pitch shift that makes clashing keys mix.
- **RMX this set:** the moments an edit, key shift or mashup would improve.
- **Rekordbox import:** pick your `rekordbox.xml` in the browser; it never leaves it.

### Prep (`/prep`)
- **Prep checklist** per gig: tracks owned, no missing BPM or key, no unresolved red transitions, an export downloaded.
- **Exports:** Rekordbox XML, M3U8, CSV and a Beatport buy list.
- **Match your music folder:** tags are read in the browser and nothing is uploaded.
- **BPM and key from your own file** (Essentia, in the browser), **tap tempo** on every BPM, and **waveforms** on hover.

### Perform (`/perform`)
- **Perform mode:** full-screen now playing and up next, mix cue, set progress, live pacing chips, **off-plan picks**, and a perform log for the review.
- **Live visualizer** (mic or line-in, preview, or BPM clock) and a **crowd screen** for a projector or any device via a link.
- **Guest requests by QR**, scored against what's playing; **crowd reactions**; and a **party playlist** friends fill before the night.
- **Chill mode** for house parties: previews, an auto-queue and guest requests.
- **Live sync:** a DJ controller over Web MIDI (DDJ-400 built in, anything else via learn mode; `docs/CONTROLLERS.md`).

### Review
Post-set review, patterns across gigs, the track graveyard, tracklist sharing and backup all arrive with Kdog128/MixInKey#31 (Phases 6–8), which isn't on `main` yet. So do Spotify sign-in, optional accounts and Festival Match.

### Tools
- **Compatibility** (`/`): scores two tracks on Camelot key, BPM and metadata, shown as a one-screen dashboard (tabs on a phone) with the Camelot wheel.
- **What's Next:** tracks that mix out of Track 2, from DJ sets, Beatport charts, playlists, Last.fm and your cache. Every pick is verified for BPM and key and held to a style and release bar. **Ask AI for picks** has Claude propose more, which MixInKey's own tools must verify (`lib/recs/`).
- **Bridge tracks:** intermediate tracks when two keys don't mix directly.
- **MCP server** at `/api/mcp`: Claude apps and other MCP clients can ask MixInKey for tracks that mix out of a song (`docs/MCP.md`).
- **Studio** (`/studio`): stems, vocal-over-instrumental mashups and extended DJ edits, in the browser, exported as WAV (`docs/STUDIO.md`).
- **Mashups** (`/mashups`): acapellas and instrumentals within 3 BPM and a compatible key, saved as ideas to a gig or set.
- **Favorites, History, Recommendations:** tracks you've hearted, pairs you've compared, and tracks that mix with your favorites.

## Architecture

- **Next.js 16** (App Router, Turbopack), **Supabase** (Postgres with row-level security per visitor), **Vercel**. Each visitor's data is scoped by `client_id = mixinkey_client_id()` (from the `x-client-id` header) in RLS. Share links (crowd, requests, party) are random tokens with their own scopes (`lib/share-tokens.ts`).
- **BPM/key providers**, with read-through and negative caching in `tracks_cache`: ReccoBeats → GetSongBPM → SoundNet → MusicBrainz for BPM and key, Last.fm for genres, Deezer for 30-second previews. When no provider has a track, Essentia.js (WASM) analyses the preview in a Web Worker. Spotify's `/audio-features` is deprecated for third-party apps, so MixInKey never reads BPM or key from Spotify.
- **Recommendation engine** (`lib/recs/`): parallel sources, a quality bar, verification of every pick, and AI picks with daily cost caps (`recs_ai_usage`).
- **Paid APIs are capped**: Perplexity (Dig research) per visitor and per day; Claude (AI picks, research) per visitor and globally per day; the Studio assist per day; MCP per token. Each cap has an env var (below).
- **Modules:** `lib/<area>/` per feature (`dig`, `plan`, `prep`, `perform`, `visualizer`, `crowd`, `requests`, `chill`, `midi`, `studio`, `rmx`, `mashups`, `venues`, `gig-feed`, `export`, `library`, `rekordbox`, `recs`), each with a README or module doc.
- **Database:** `supabase/migrations/`. Production is migrated by hand and every file is safe to re-run; see `docs/MIGRATIONS.md`.

## Mock mode

`pnpm dev:mock` (or `pnpm build && pnpm start:mock`) runs the whole app with **no API keys, no network and no Supabase**:
- a server-side fetch interceptor answers every provider with API-shaped fixtures from a ~100-track invented catalog;
- an in-memory database stands in for Supabase, and each new visitor gets demo favorites, setlists, gigs and history;
- covers and previews are generated at runtime;
- the recommendation engine and Claude use their own fixtures.

Switches: `MOCK_SEED=demo|cache|0`, `MOCK_FAIL=<provider>[:status|timeout],…|all`, `MOCK_LATENCY=<factor>`, `MOCK_LOG=1`, `MOCK_DB_FILE=<path>`, `MOCK_NOW=<ISO time>`. How it works and how to add a provider: `lib/mock/install.ts`, `lib/mock/providers/index.ts`.

## Tests

```bash
pnpm install
pnpm dev          # live APIs (needs keys)
pnpm dev:mock     # MOCK_APIS=1, see above
pnpm test         # Vitest unit tests (pnpm test:coverage for lib/ coverage)
pnpm test:e2e     # Playwright e2e in mock mode; starts the app itself (E2E_SERVER=start uses an existing build; BASE_URL uses yours)
pnpm test:db      # every migration applied twice on a throwaway local Postgres 15, then the RLS assertions and qa/db/check-schema.sql
pnpm typecheck    # tsc --noEmit
pnpm lint         # ESLint
pnpm cache:build round --dry-run   # grow the shared track cache in rounds (docs/CACHE_BUILDER.md)
```

QA tooling: `qa/run-capture.sh --phase=<phase> [--pairs]` (a Playwright walk of the app in mock mode; console log in `qa/console/`). The UI audit and design tokens are in `qa/UI_AUDIT.md` and `docs/DESIGN_SYSTEM.md`.

## Environment variables

All optional: without a key, its feature is off or falls back, and mock mode needs none. Set them in Vercel → Production. Never commit values.

| Variable | For |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SECRET_KEY` | the database (server routes use the secret key, the crowd screen uses Realtime with the anon key) |
| `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `SPOTIFY_MARKET`, `SPOTIFY_REDIRECT_URI`, `SPOTIFY_RECS_BUDGET` | search, track metadata, your playlists in What's Next; recs' Spotify calls per 30 s |
| `LASTFM_API_KEY` | genres, similar tracks and artists |
| `GETSONGBPM_API_KEY`, `RAPIDAPI_KEY` (SoundNet), `MUSICBRAINZ_USER_AGENT` | BPM/key providers |
| `PERPLEXITY_API_KEY`, `PERPLEXITY_MODEL`, `PERPLEXITY_TIMEOUT_MS`, `DIG_DAILY_CAP_PER_VISITOR`, `DIG_DAILY_CAP_GLOBAL`, `DIG_CACHE_TTL_HOURS` | Dig research and its caps (defaults 5 / 100 per day, 48 h cache) |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | the Dig worker calling itself when deployment protection is on |
| `ANTHROPIC_API_KEY` or `AI_GATEWAY_API_KEY`, `RECS_AI_PROVIDER`, `RECS_AI_MODEL` | Claude for AI picks and recs research |
| `RECS_AGENT_ENABLED`, `RECS_AGENT_VISITOR_DAILY_CAP`, `RECS_AGENT_GLOBAL_DAILY_CAP`, `RECS_AGENT_MAX_TOOL_CALLS`, `RECS_AGENT_MAX_ITERATIONS`, `RECS_AGENT_TIMEOUT_MS`, `RECS_AGENT_CACHE_TTL_HOURS`, `RECS_AGENT_EFFORT`, `RECS_AGENT_WEB_SEARCH` | AI picks' switch and limits (defaults 5 / 100 runs per day, 20 tool calls, 45 s) |
| `RECS_RESEARCH_ENABLED`, `RECS_RESEARCH_DAILY_CAP`, `RECS_RESEARCH_EFFORT`, `RECS_RESEARCH_TIMEOUT_MS`, `RECS_AI_FALLBACKS` | DJ-set and Beatport research for What's Next |
| `MCP_TOKEN`, `MCP_RATE_PER_MINUTE`, `MCP_DAILY_CAP` | the MCP server (off without a token) |
| `STUDIO_ASSIST_DAILY_LIMIT`, `STUDIO_ASSIST_GLOBAL_DAILY_LIMIT` | Studio's AI assist caps |
| `NEXT_PUBLIC_STEM_MODEL_URL`, `NEXT_PUBLIC_STEM_MODEL_SHA256` | the Studio stem model (`docs/STUDIO.md`) |
| `GUEST_FINGERPRINT_SALT` | salts the hashed guest ids that rate limits use |
| `NEXT_PUBLIC_SPOTIFY_PLAYBACK` | Spotify playback in Chill mode (needs Spotify sign-in, coming in #31) |
| `ORPHAN_SETLISTS_OWNER_CLIENT_ID` | the visitor that auto-claims setlists saved before per-visitor scoping (`app/api/setlists/route.ts`) |
| `ACOUSTICBRAINZ_API_URL` | dead provider; #31 removes it, so delete it from Vercel then |

**Never set in production:** `MOCK_APIS` and any `MOCK_*`.

## Deploys

Vercel builds `main` (production) and human branches. `vercel.json` turns off Vercel builds for `murmur/**` agent branches, so agent PRs are checked locally (`pnpm test`, `pnpm lint`, `pnpm build`, e2e in mock mode) and by Macroscope review. Release process, migrations per PR and current status: `qa/RELEASE_HANDOFF.md`.
